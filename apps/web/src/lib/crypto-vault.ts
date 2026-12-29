import { db } from "./db";
import type { EncryptedPhotoRecord } from "@/types/db";

/**
 * Pure Web Crypto AES-GCM helpers (testable in Node & browser).
 * Personal body progress photos are encrypted client-side and NEVER transmitted
 * to cloud servers or any third-party AI API.
 */
export async function generateVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export function arrayBufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function encryptBytesAesGcm(
  key: CryptoKey,
  plaintext: Uint8Array
): Promise<{ ivB64: string; ciphertextB64: string }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const plainCopy = new Uint8Array(plaintext);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plainCopy.buffer
  );
  return {
    ivB64: arrayBufferToBase64(iv),
    ciphertextB64: arrayBufferToBase64(cipherBuf),
  };
}

export async function decryptBytesAesGcm(
  key: CryptoKey,
  ivB64: string,
  ciphertextB64: string
): Promise<Uint8Array> {
  const iv = new Uint8Array(base64ToUint8Array(ivB64));
  const cipher = new Uint8Array(base64ToUint8Array(ciphertextB64));
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    cipher.buffer
  );
  return new Uint8Array(plainBuf);
}

async function getOrCreatePrimaryKey(): Promise<CryptoKey> {
  const existing = await db.vault_keys.get("primary");
  if (existing) return existing.key;
  const key = await generateVaultKey();
  await db.vault_keys.put({
    id: "primary",
    key,
    created_at: new Date().toISOString(),
  });
  return key;
}

async function derivePassphraseKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const mat = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt.buffer as ArrayBuffer, iterations: 100_000, hash: "SHA-256" },
    mat,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function saveEncryptedProgressPhoto(input: {
  keyId: string;
  logicalDate: string;
  weightKg: number | null;
  blob: Blob;
}): Promise<EncryptedPhotoRecord> {
  const [cryptoKey, rawBuffer] = await Promise.all([
    getOrCreatePrimaryKey(),
    input.blob.arrayBuffer(),
  ]);
  const bytes = new Uint8Array(rawBuffer);
  const { ivB64, ciphertextB64 } = await encryptBytesAesGcm(cryptoKey, bytes);

  const rec: EncryptedPhotoRecord = {
    key: input.keyId,
    logical_date: input.logicalDate,
    weight_kg: input.weightKg,
    iv_b64: ivB64,
    ciphertext_b64: ciphertextB64,
    mime_type: input.blob.type || "image/webp",
    created_at: new Date().toISOString(),
  };

  await db.encrypted_photos.put(rec);
  return rec;
}

export async function loadDecryptedProgressPhotoUrl(rec: EncryptedPhotoRecord): Promise<string> {
  const cryptoKey = await getOrCreatePrimaryKey();
  const plain = await decryptBytesAesGcm(cryptoKey, rec.iv_b64, rec.ciphertext_b64);
  const blob = new Blob([plain.buffer as ArrayBuffer], { type: rec.mime_type });
  return URL.createObjectURL(blob);
}

export async function deleteEncryptedProgressPhoto(keyId: string): Promise<void> {
  await db.encrypted_photos.delete(keyId);
}

/**
 * Exports all local progress photos into a passphrase-encrypted `.lockin` archive
 * (decrypted in memory, re-wrapped with user's backup passphrase so restoring on a new phone works!).
 */
export async function exportEncryptedVaultBackup(passphrase: string): Promise<{ blob: Blob; count: number }> {
  if (passphrase.trim().length < 6) {
    throw new Error("Backup passphrase must be at least 6 characters.");
  }
  const photos = await db.encrypted_photos.toArray();
  const deviceKey = await getOrCreatePrimaryKey();
  const payloadItems: Array<{
    key: string;
    logical_date: string;
    weight_kg: number | null;
    mime_type: string;
    created_at: string;
    raw_b64: string;
  }> = [];

  for (const rec of photos) {
    const plain = await decryptBytesAesGcm(deviceKey, rec.iv_b64, rec.ciphertext_b64);
    payloadItems.push({
      key: rec.key,
      logical_date: rec.logical_date,
      weight_kg: rec.weight_kg,
      mime_type: rec.mime_type,
      created_at: rec.created_at,
      raw_b64: arrayBufferToBase64(plain),
    });
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const backupKey = await derivePassphraseKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify({ v: 1, items: payloadItems }));
  const { ivB64, ciphertextB64 } = await encryptBytesAesGcm(backupKey, encoded);

  const archive = {
    format: "lockin-encrypted-vault",
    version: 1,
    exported_at: new Date().toISOString(),
    salt_b64: arrayBufferToBase64(salt),
    iv_b64: ivB64,
    ciphertext_b64: ciphertextB64,
  };
  return {
    blob: new Blob([JSON.stringify(archive)], { type: "application/octet-stream" }),
    count: payloadItems.length,
  };
}

export async function restoreEncryptedVaultBackup(
  archiveText: string,
  passphrase: string
): Promise<number> {
  const parsed = JSON.parse(archiveText) as {
    format?: string;
    salt_b64: string;
    iv_b64: string;
    ciphertext_b64: string;
  };
  if (parsed.format !== "lockin-encrypted-vault") {
    throw new Error("Invalid .lockin vault file.");
  }
  const salt = base64ToUint8Array(parsed.salt_b64);
  const backupKey = await derivePassphraseKey(passphrase, salt);
  const plain = await decryptBytesAesGcm(backupKey, parsed.iv_b64, parsed.ciphertext_b64);
  const decoded = JSON.parse(new TextDecoder().decode(plain)) as {
    items: Array<{
      key: string;
      logical_date: string;
      weight_kg: number | null;
      mime_type: string;
      created_at: string;
      raw_b64: string;
    }>;
  };

  const deviceKey = await getOrCreatePrimaryKey();
  let restored = 0;
  for (const item of decoded.items) {
    const raw = base64ToUint8Array(item.raw_b64);
    const { ivB64, ciphertextB64 } = await encryptBytesAesGcm(deviceKey, raw);
    await db.encrypted_photos.put({
      key: item.key,
      logical_date: item.logical_date,
      weight_kg: item.weight_kg,
      iv_b64: ivB64,
      ciphertext_b64: ciphertextB64,
      mime_type: item.mime_type,
      created_at: item.created_at,
    });
    restored++;
  }
  return restored;
}
