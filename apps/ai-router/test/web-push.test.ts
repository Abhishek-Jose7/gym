import { describe, expect, it } from "vitest";
import { b64uToBytes, bytesToB64u, encryptWebPushPayload, signVapidJwt } from "../src/web-push";

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number): Promise<Uint8Array> {
  const k1 = await crypto.subtle.importKey("raw", salt as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const prk = new Uint8Array(await crypto.subtle.sign("HMAC", k1, ikm as BufferSource));
  const k2 = await crypto.subtle.importKey("raw", prk as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const info1 = new Uint8Array(info.length + 1);
  info1.set(info);
  info1[info.length] = 1;
  return new Uint8Array(await crypto.subtle.sign("HMAC", k2, info1 as BufferSource)).slice(0, len);
}

describe("Web Push RFC 8291 (aes128gcm) & VAPID ES256", () => {
  it("encrypts payload that decrypts cleanly with subscriber P-256 private key", async () => {
    const uaKeys = (await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    )) as CryptoKeyPair;
    const uaPubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeys.publicKey));
    const authSecret = new Uint8Array(16);
    crypto.getRandomValues(authSecret);

    const plaintext = JSON.stringify({ title: "Lunch time", body: "Snap or log your meal" });
    const packet = await encryptWebPushPayload(
      { p256dh: bytesToB64u(uaPubRaw), auth: bytesToB64u(authSecret) },
      plaintext
    );

    // Parse RFC 8188 header: salt(16) || rs(4) || idlen(1) || as_pub(65) || ciphertext
    const salt = packet.slice(0, 16);
    const rs = new DataView(packet.buffer, packet.byteOffset + 16, 4).getUint32(0, false);
    const idLen = packet[20];
    expect(rs).toBe(4096);
    expect(idLen).toBe(65);
    const asPubRaw = packet.slice(21, 21 + idLen);
    const ciphertext = packet.slice(21 + idLen);

    const asPubKey = await crypto.subtle.importKey(
      "raw",
      asPubRaw as BufferSource,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      []
    );
    const ecdhSecret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: asPubKey }, uaKeys.privateKey, 256)
    );
    const enc = new TextEncoder();
    const info = new Uint8Array(14 + uaPubRaw.length + asPubRaw.length);
    info.set(enc.encode("WebPush: info\0"), 0);
    info.set(uaPubRaw, 14);
    info.set(asPubRaw, 14 + uaPubRaw.length);

    const ikm = await hkdf(authSecret, ecdhSecret, info, 32);
    const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
    const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

    const aesKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["decrypt"]);
    const decrypted = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce as BufferSource }, aesKey, ciphertext as BufferSource)
    );

    expect(decrypted[decrypted.length - 1]).toBe(2);
    expect(new TextDecoder().decode(decrypted.slice(0, -1))).toBe(plaintext);
  });

  it("signs verifiable ES256 VAPID JWT with proper mailto normalization", async () => {
    const pair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"]
    )) as CryptoKeyPair;
    const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const jwt = await signVapidJwt("https://fcm.googleapis.com/fcm/send/test-123", {
      publicKey: bytesToB64u(pubRaw),
      privateKey: jwk.d!,
      subject: "mailto: <user@example.com>",
    });

    const parts = jwt.split(".");
    expect(parts).toHaveLength(3);
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      b64uToBytes(parts[2]) as BufferSource,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    expect(ok).toBe(true);

    const payload = JSON.parse(new TextDecoder().decode(b64uToBytes(parts[1]))) as { aud: string; sub: string };
    expect(payload.aud).toBe("https://fcm.googleapis.com");
    expect(payload.sub).toBe("mailto:user@example.com");
  });
});
