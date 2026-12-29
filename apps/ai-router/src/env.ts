export interface Env {
  DB: D1Database;
  AI: Ai;

  // Vars
  ALLOWED_ORIGINS?: string;
  ALLOW_DEV_BYPASS_AUTH?: string;
  JWT_AUDIENCE?: string;
  MAX_MEAL_SCANS_PER_DAY?: string;
  MAX_MEAL_TEXT_PER_DAY?: string;
  MAX_COACH_CALLS_PER_DAY?: string;
  MAX_VISUALS_PER_DAY?: string;

  // Secrets (JSON array OR comma-separated list for provider keys)
  JWT_SECRET?: string;
  GEMINI_KEYS?: string;
  GROQ_KEYS?: string;
  NVIDIA_KEYS?: string;
  VAAYA_KEYS?: string;
  OPENROUTER_KEYS?: string;
  ADMIN_TOKEN?: string;
  GOOGLE_CLIENT_ID?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

/**
 * Parses a Wrangler secret storing either a JSON array (e.g. `["k1","k2"]`)
 * or a comma-separated string (`k1,k2`) into a clean non-empty key list.
 */
export function parseKeyPool(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter((s) => s.length > 0);
      }
    } catch {
      // Fall through to comma parsing
    }
  }

  return trimmed
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter((s) => s.length > 0);
}

export function getDailyCap(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/**
 * Constant-time string comparison to prevent timing side-channels.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}
