import { describe, expect, it, vi } from "vitest";
import { loginUserInD1, registerUserInD1, verifyAuth } from "../src/auth";
import type { Env } from "../src/env";

function createUsersD1() {
  const users = new Map<
    string,
    { id: string; username: string; password_hash: string; password_salt: string; created_at_ms: number }
  >();
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async first() {
              if (sql.includes("FROM users WHERE username")) {
                return users.get(String(args[0]).toLowerCase()) ?? null;
              }
              return null;
            },
            async run() {
              if (sql.includes("INSERT INTO users")) {
                const [id, username, password_hash, password_salt, created_at_ms] = args as [
                  string,
                  string,
                  string,
                  string,
                  number,
                ];
                users.set(username.toLowerCase(), {
                  id,
                  username,
                  password_hash,
                  password_salt,
                  created_at_ms,
                });
              }
              return { success: true };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
}

function makeEnv(): Env {
  return {
    DB: createUsersD1(),
    AI: {} as Ai,
    JWT_SECRET: "unit-test-super-secret-key-at-least-32-chars",
    JWT_AUDIENCE: "lockin-app",
    ALLOW_DEV_BYPASS_AUTH: "false",
  };
}

describe("Standalone Cloudflare D1 Auth (Zero Emails, Zero Supabase)", () => {
  it("registers user with salted PBKDF2-SHA256 hash, issues HS256 JWT, and rejects duplicate usernames", async () => {
    const env = makeEnv();
    const reg = await registerUserInD1(env, "Abhi_Lifts", "StrongPass!99");
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;
    expect(reg.user.username).toBe("abhi_lifts");

    // Verify JWT works on protected routes
    const authRes = await verifyAuth(
      new Request("https://api.test/api/sync/pull", {
        headers: { Authorization: `Bearer ${reg.token}` },
      }),
      env
    );
    expect(authRes.ok).toBe(true);
    if (authRes.ok) expect(authRes.userId).toBe(reg.user.id);

    // Duplicate username rejected (case-insensitive)
    const dup = await registerUserInD1(env, "ABHI_LIFTS", "OtherPass!99");
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.status).toBe(409);
  });

  it("logs in with correct password and rejects wrong password or tampered token", async () => {
    const env = makeEnv();
    await registerUserInD1(env, "lifter1", "CorrectHorse1!");

    const bad = await loginUserInD1(env, "lifter1", "WrongPassword1!");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.status).toBe(401);

    const good = await loginUserInD1(env, "lifter1", "CorrectHorse1!");
    expect(good.ok).toBe(true);
    if (!good.ok) return;

    const tampered = await verifyAuth(
      new Request("https://api.test", {
        headers: { Authorization: `Bearer ${good.token}x` },
      }),
      env
    );
    expect(tampered.ok).toBe(false);
  });

  it("runs PBKDF2 on unknown usernames to prevent timing-based enumeration", async () => {
    const env = makeEnv();
    const deriveSpy = vi.spyOn(crypto.subtle, "deriveBits");
    const res = await loginUserInD1(env, "nobody_here", "SomePassword123!");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(401);
      expect(res.error).toBe("INVALID_CREDENTIALS");
    }
    expect(deriveSpy).toHaveBeenCalledTimes(1);
    deriveSpy.mockRestore();
  });

  it("supports explicit dev bypass only when ALLOW_DEV_BYPASS_AUTH is true", async () => {
    const env = { ...makeEnv(), ALLOW_DEV_BYPASS_AUTH: "true" };
    const res = await verifyAuth(
      new Request("https://api.test", { headers: { "X-Dev-User-Id": "local-dev" } }),
      env
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.mode).toBe("dev_bypass");
  });
});
