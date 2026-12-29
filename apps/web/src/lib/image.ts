export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: "image/webp" | "image/jpeg";
  width: number;
  height: number;
  byteSize: number;
}

/**
 * Performs 100% client-side image resizing and WebP compression (max 768px, ~40-80 KB)
 * via canvas so the Cloudflare Worker stays well under its 10ms free CPU cap.
 */
export async function compressImageForAi(
  file: Blob,
  maxDimension: number = 768,
  targetQuality: number = 0.78
): Promise<CompressedImageResult> {
  const bitmap = await loadImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.drawImage(bitmap, 0, 0, width, height);

  // Try WebP first; fall back to JPEG on older Safari builds lacking WebP encode
  let mimeType: "image/webp" | "image/jpeg" = "image/webp";
  let quality = targetQuality;
  let dataUrl = canvas.toDataURL("image/webp", quality);
  if (!dataUrl.startsWith("data:image/webp")) {
    mimeType = "image/jpeg";
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }

  // Iteratively trim quality if base64 payload exceeds ~245 KB (keeps safely <280 KB Worker limit)
  while (dataUrl.length > 245_000 && quality > 0.4) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL(mimeType, quality);
  }

  const base64 = dataUrl.split(",")[1] ?? "";
  const byteSize = Math.ceil((base64.length * 3) / 4);
  return { dataUrl, base64, mimeType, width, height, byteSize };
}

function loadImageBitmap(file: Blob): Promise<{ width: number; height: number } & CanvasImageSource> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image"));
    };
    img.src = url;
  });
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
