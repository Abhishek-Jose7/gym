import { db } from "./db";
import type { EncryptedPhotoRecord } from "@/types/db";

/**
 * Pure Web Crypto AES-GCM helpers (testable in Node & browser).
 * Personal body progress photos are encrypted client-side and NEVER transmitted
 * to Supabase Storage or any third-party AI API (PRD Section 2 & 9).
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

/**
 * Encrypts a progress photo and stores ciphertext exclusively in IndexedDB.
 */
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
