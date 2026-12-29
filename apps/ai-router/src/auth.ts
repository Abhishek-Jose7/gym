import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { z } from "zod";
import { timingSafeEqualStr, type Env } from "./env";

export const CredentialsSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Enter a valid email or username (at least 3 characters)")
    .max(120, "Too long")
    .refine(
      (v) =>
        /^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v) ||
        /^[a-zA-Z0-9_.-]+$/.test(v),
      "Enter a valid email address or username"
    ),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
});

export const GoogleCredentialSchema = z.object({
  credential: z.string().min(20, "Missing Google sign-in token").max(4096, "Invalid Google sign-in token"),
});

const GOOGLE_ONLY_SENTINEL = "!google-oauth-only";
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
type JwtKeyResolver = Parameters<typeof jwtVerify>[1];

export interface AuthResult {
  ok: true;
  userId: string;
  username?: string;
  claims?: JWTPayload;
  mode: "jwt" | "dev_bypass";
}

export interface AuthFailure {
  ok: false;
  status: 401 | 500;
  error: string;
}

const PBKDF2_ITERATIONS = 100_000; // Cloudflare Workers Web Crypto max supported iteration count
const JWT_ISSUER = "lockin-api";
const TOKEN_TTL = "30d";
// Fixed dummy PBKDF2 targets (16-byte salt, 32-byte digest) so unknown usernames
// execute the exact same 100k-iteration check as existing accounts.
const DUMMY_PASSWORD_SALT_B64 = "AAAAAAAAAAAAAAAAAAAAAA==";
const DUMMY_PASSWORD_HASH_B64 = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getSecretKeyBytes(env: Env): Uint8Array | null {
  const raw = env.JWT_SECRET?.trim();
  if (!raw || raw.length < 16) return null;
  return new TextEncoder().encode(raw);
}

export async function hashPassword(
  password: string,
  saltB64?: string
): Promise<{ hashB64: string; saltB64: string }> {
  const salt = saltB64
    ? new Uint8Array(b64ToBytes(saltB64))
    : crypto.getRandomValues(new Uint8Array(16));

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256
  );

  return {
    hashB64: bytesToB64(new Uint8Array(derived)),
    saltB64: bytesToB64(salt),
  };
}

export async function verifyPassword(
  password: string,
  expectedHashB64: string,
  saltB64: string
): Promise<boolean> {
  const { hashB64 } = await hashPassword(password, saltB64);
  return timingSafeEqualStr(hashB64, expectedHashB64);
}

export async function issueSessionToken(
  env: Env,
  user: { id: string; username: string }
): Promise<string> {
  const secretBytes = getSecretKeyBytes(env);
  if (!secretBytes) throw new Error("JWT_SECRET_NOT_CONFIGURED");
  const aud = env.JWT_AUDIENCE || "lockin-app";

  return new SignJWT({ username: user.username })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(JWT_ISSUER)
    .setAudience(aud)
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(TOKEN_TTL)
    .sign(secretBytes);
}

export async function registerUserInD1(
  env: Env,
  usernameRaw: string,
  password: string
): Promise<{ ok: true; token: string; user: { id: string; username: string } } | { ok: false; status: number; error: string }> {
  if (!getSecretKeyBytes(env)) {
    return { ok: false, status: 500, error: "JWT_SECRET_NOT_CONFIGURED" };
  }
  const username = usernameRaw.trim().toLowerCase();
  const existing = await env.DB.prepare(
    "SELECT id FROM users WHERE username = ?1"
  )
    .bind(username)
    .first<{ id: string }>();

  if (existing) {
    return { ok: false, status: 409, error: "USERNAME_TAKEN" };
  }

  const id = crypto.randomUUID();
  const { hashB64, saltB64 } = await hashPassword(password);
  await env.DB.prepare(
    "INSERT INTO users (id, username, password_hash, password_salt, created_at_ms) VALUES (?1, ?2, ?3, ?4, ?5)"
  )
    .bind(id, username, hashB64, saltB64, Date.now())
    .run();

  const token = await issueSessionToken(env, { id, username });
  return { ok: true, token, user: { id, username } };
}

export async function loginUserInD1(
  env: Env,
  usernameRaw: string,
  password: string
): Promise<{ ok: true; token: string; user: { id: string; username: string } } | { ok: false; status: number; error: string }> {
  if (!getSecretKeyBytes(env)) {
    return { ok: false, status: 500, error: "JWT_SECRET_NOT_CONFIGURED" };
  }
  const username = usernameRaw.trim().toLowerCase();
  const row = await env.DB.prepare(
    "SELECT id, username, password_hash, password_salt FROM users WHERE username = ?1"
  )
    .bind(username)
    .first<{ id: string; username: string; password_hash: string; password_salt: string }>();

  const isGoogleOnly = row?.password_salt === GOOGLE_ONLY_SENTINEL;
  const valid = await verifyPassword(
    password,
    row && !isGoogleOnly ? row.password_hash : DUMMY_PASSWORD_HASH_B64,
    row && !isGoogleOnly ? row.password_salt : DUMMY_PASSWORD_SALT_B64
  );
  if (!row || isGoogleOnly || !valid) {
    return { ok: false, status: 401, error: "INVALID_CREDENTIALS" };
  }

  const token = await issueSessionToken(env, { id: row.id, username: row.username });
  return { ok: true, token, user: { id: row.id, username: row.username } };
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string,
  keySet?: JwtKeyResolver
): Promise<{ ok: true; email: string; sub: string } | { ok: false; error: string }> {
  try {
    const { payload } = await jwtVerify(idToken, keySet ?? GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: expectedClientId,
    });
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!email || !sub || payload.email_verified !== true) {
      return { ok: false, error: "GOOGLE_EMAIL_NOT_VERIFIED" };
    }
    return { ok: true, email, sub };
  } catch {
    return { ok: false, error: "INVALID_GOOGLE_TOKEN" };
  }
}

export async function loginOrRegisterGoogleUserInD1(
  env: Env,
  idToken: string,
  keySet?: JwtKeyResolver
): Promise<
  | { ok: true; token: string; user: { id: string; username: string }; isNewUser: boolean }
  | { ok: false; status: number; error: string }
> {
  if (!getSecretKeyBytes(env)) {
    return { ok: false, status: 500, error: "JWT_SECRET_NOT_CONFIGURED" };
  }
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return { ok: false, status: 503, error: "GOOGLE_AUTH_NOT_CONFIGURED" };
  }

  const verified = await verifyGoogleIdToken(idToken, clientId, keySet);
  if (!verified.ok) {
    return { ok: false, status: 401, error: verified.error };
  }

  const existing = await env.DB.prepare("SELECT id, username FROM users WHERE username = ?1")
    .bind(verified.email)
    .first<{ id: string; username: string }>();

  if (existing) {
    const token = await issueSessionToken(env, { id: existing.id, username: existing.username });
    return { ok: true, token, user: { id: existing.id, username: existing.username }, isNewUser: false };
  }

  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO users (id, username, password_hash, password_salt, created_at_ms) VALUES (?1, ?2, ?3, ?4, ?5)"
  )
    .bind(id, verified.email, GOOGLE_ONLY_SENTINEL, GOOGLE_ONLY_SENTINEL, Date.now())
    .run();

  const token = await issueSessionToken(env, { id, username: verified.email });
  return { ok: true, token, user: { id, username: verified.email }, isNewUser: true };
}

/**
 * Verifies a Worker-issued HS256 JWT (`Authorization: Bearer <jwt>`).
 * Zero external JWKS network round-trip; checks signature, `exp`, `aud`, and `sub`.
 */
export async function verifyAuth(
  request: Request,
  env: Env
): Promise<AuthResult | AuthFailure> {
  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token) {
    if (env.ALLOW_DEV_BYPASS_AUTH === "true") {
      const devId = request.headers.get("X-Dev-User-Id")?.trim() || "dev-local-user";
      return { ok: true, userId: devId, username: devId, mode: "dev_bypass" };
    }
    return { ok: false, status: 401, error: "MISSING_BEARER_TOKEN" };
  }

  const secretBytes = getSecretKeyBytes(env);
  if (!secretBytes) {
    return { ok: false, status: 500, error: "JWT_SECRET_NOT_CONFIGURED" };
  }

  const expectedAud = env.JWT_AUDIENCE || "lockin-app";

  try {
    const { payload } = await jwtVerify(token, secretBytes, {
      issuer: JWT_ISSUER,
      audience: expectedAud,
      algorithms: ["HS256"],
    });

    if (typeof payload.sub !== "string" || payload.sub.trim().length === 0) {
      return { ok: false, status: 401, error: "INVALID_JWT_SUB" };
    }

    return {
      ok: true,
      userId: payload.sub,
      username: typeof payload.username === "string" ? payload.username : undefined,
      claims: payload,
      mode: "jwt",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "JWT_VERIFY_FAILED";
    const code = /exp/i.test(msg) ? "JWT_EXPIRED" : "INVALID_JWT";
    return { ok: false, status: 401, error: code };
  }
}
