/**
 * Pure Web Crypto RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256) Web Push sender.
 * Zero Node-only dependencies — runs natively inside Cloudflare Workers.
 */

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface PushPayload {
  title: string;
  body: string;
  tag?: string;
}

export interface PushSendResult {
  ok: boolean;
  status: number;
  gone: boolean;
  error?: string;
}

const ENC = new TextEncoder();

export function b64uToBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const normalized = b64u.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const bin = atob(normalized + "=".repeat(padLen));
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64u(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const buf = new ArrayBuffer(total);
  const out = new Uint8Array(buf);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, data as BufferSource);
  return new Uint8Array(sig);
}

async function hkdfExtract(salt: Uint8Array, ikm: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return hmacSha256(salt, ikm);
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const t = await hmacSha256(prk, concatBytes(info, new Uint8Array([1])));
  return t.slice(0, length);
}

export async function signVapidJwt(endpoint: string, vapid: VapidConfig): Promise<string> {
  const origin = new URL(endpoint).origin;
  const pubBytes = b64uToBytes(vapid.publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 4) {
    throw new Error("INVALID_VAPID_PUBLIC_KEY");
  }
  const x = bytesToB64u(pubBytes.slice(1, 33));
  const y = bytesToB64u(pubBytes.slice(33, 65));
  const d = vapid.privateKey.trim();

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x, y, d, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  const header = bytesToB64u(ENC.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const sub = vapid.subject.replace(/^mailto:\s*<(.+)>$/i, "mailto:$1").trim();
  const payload = bytesToB64u(ENC.encode(JSON.stringify({ aud: origin, exp, sub })));
  const signingInput = `${header}.${payload}`;
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    ENC.encode(signingInput)
  );
  return `${signingInput}.${bytesToB64u(new Uint8Array(sig))}`;
}

export async function encryptWebPushPayload(
  sub: Pick<PushSubscriptionInput, "p256dh" | "auth">,
  plaintext: string
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublicBytes = b64uToBytes(sub.p256dh);
  const authSecret = b64uToBytes(sub.auth);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 4) {
    throw new Error("INVALID_SUB_P256DH");
  }
  if (authSecret.length !== 16) {
    throw new Error("INVALID_SUB_AUTH");
  }

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes as BufferSource,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );

  const asKeyPair = (await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  )) as CryptoKeyPair;

  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaPublicKey },
    asKeyPair.privateKey,
    256
  );
  const ecdhSecret = new Uint8Array(sharedBits);

  // RFC 8291 key schedule
  const prkKey = await hkdfExtract(authSecret, ecdhSecret);
  const keyInfo = concatBytes(ENC.encode("WebPush: info\0"), uaPublicBytes, asPublicRaw);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);

  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);

  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, ENC.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, ENC.encode("Content-Encoding: nonce\0"), 12);

  // RFC 8188 record (delimiter 0x02 marks final record)
  const payloadBytes = concatBytes(ENC.encode(plaintext), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce as BufferSource },
      aesKey,
      payloadBytes as BufferSource
    )
  );

  const rsBytes = new Uint8Array(new ArrayBuffer(4));
  new DataView(rsBytes.buffer).setUint32(0, 4096, false);
  const idLen = new Uint8Array([asPublicRaw.length]); // 65

  return concatBytes(salt, rsBytes, idLen, asPublicRaw, ciphertext);
}

export async function sendWebPushNotification(
  sub: PushSubscriptionInput,
  payload: PushPayload,
  vapid: VapidConfig
): Promise<PushSendResult> {
  try {
    const jwt = await signVapidJwt(sub.endpoint, vapid);
    const body = await encryptWebPushPayload(sub, JSON.stringify(payload));
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${jwt}, k=${vapid.publicKey.trim()}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "3600",
        Urgency: "normal",
      },
      body,
    });
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status, gone: false };
    }
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      status: res.status,
      gone: res.status === 404 || res.status === 410,
      error: errText.slice(0, 180) || `HTTP_${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      gone: false,
      error: err instanceof Error ? err.message : "PUSH_FAILED",
    };
  }
}
