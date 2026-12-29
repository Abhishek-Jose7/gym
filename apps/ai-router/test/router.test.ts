import { describe, expect, it, vi } from "vitest";
import type { AlertRecord, CooldownRecord, CooldownStore } from "../src/cooldowns";
import type { Env } from "../src/env";
import { buildMinifiedCoachPrompt } from "../src/prompts";
import {
  buildTextCoachProviders,
  buildVisionProviders,
  type ProviderSpec,
} from "../src/providers";
import { consumeUserDailyCap } from "../src/rate-limit";
import { AllRoutesExhaustedError, routeWithMultiModelFailover } from "../src/router";
import { CoachLiveOutputSchema, parseAndValidateJson } from "../src/schemas";
import { nextMidnightMs } from "../src/time";

class MemoryCooldownStore implements CooldownStore {
  cooldowns = new Map<string, CooldownRecord>();
  alerts: AlertRecord[] = [];

  async isCoolingDown(slotKey: string, nowMs: number): Promise<boolean> {
    const rec = this.cooldowns.get(slotKey);
    return Boolean(rec && rec.untilMs > nowMs);
  }

  async setCooldown(rec: CooldownRecord): Promise<void> {
    this.cooldowns.set(rec.slotKey, rec);
  }

  async logAlert(alert: AlertRecord): Promise<void> {
    this.alerts.push(alert);
  }
}

function makeOpenAiOk(text: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content: text } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

function makeGeminiOk(text: string): Response {
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

function makeMockEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    AI: {
      run: vi.fn(async () => ({ response: '{"ok":true}' })),
    } as unknown as Ai,
    GEMINI_KEYS: '["g1","g2"]',
    GROQ_KEYS: '["q1","q2"]',
    NVIDIA_KEYS: '["n1"]',
    VAAYA_KEYS: '["v1"]',
    OPENROUTER_KEYS: '["o1"]',
    ...overrides,
  };
}

describe("2D Key × Model Multi-Provider AI Router", () => {
  it("configures live working model ladders for Vision and Text waterfalls", () => {
    const env = makeMockEnv();
    const vision = buildVisionProviders(env);
    expect(vision.map((p) => p.id)).toEqual(["google", "groq", "nvidia", "openrouter", "cf_ai"]);
    expect(vision[0].resetTz).toBe("PT");
    expect(vision[0].dailyScope).toBe("model");
    expect(vision[0].models).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.8-flash",
    ]);
    expect(vision[1].models).toEqual(["qwen/qwen3.8-27b"]);
    expect(vision[2].models).toEqual(["nvidia/nemotron-3.5-super-vl-120b-a12b"]);
    expect(vision[3].models).toContain("openrouter/free");
    expect(vision[4].models).toEqual(["@cf/meta/llama-3.2-11b-vision-instruct"]);

    const coach = buildTextCoachProviders(env);
    expect(coach.map((p) => p.id)).toEqual([
      "google",
      "groq",
      "nvidia",
      "vaaya",
      "openrouter",
      "cf_ai",
    ]);
    expect(coach[0].resetTz).toBe("PT");
    expect(coach[0].dailyScope).toBe("model");
    expect(coach[0].models).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.8-flash",
    ]);
    expect(coach[1].models).toEqual([
      "qwen/qwen3.8-27b",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
    ]);
    expect(coach[2].models).toEqual([
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "qwen/qwen4-35b-a3b",
    ]);
    expect(coach[3].resetTz).toBe("IST");
    expect(coach[3].dailyScope).toBe("key");
    expect(coach[5].adapter).toBe("cf_binding");
  });

  it("model-slot daily 429 stays on same key and steps down to model[1]", async () => {
    const env = makeMockEnv();
    const store = new MemoryCooldownStore();
    const providers: ProviderSpec[] = [
      {
        id: "google",
        baseUrl: "https://example.com",
        keys: ["k0"],
        models: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
        resetTz: "PT",
        dailyScope: "model",
        adapter: "gemini",
      },
    ];

    const calls: string[] = [];
    const fixedNow = Date.parse("2026-06-15T18:00:00Z");

    const res = await routeWithMultiModelFailover(
      env,
      store,
      providers,
      { kind: "text", systemPrompt: "", userText: "", maxTokens: 100 },
      (raw) => JSON.parse(raw) as { ok: boolean },
      {
        nowMs: () => fixedNow,
        pickStartIndex: () => 0,
        dispatcher: async (_e, _p, _k, model) => {
          calls.push(model);
          if (model === "gemini-3.8-flash") {
            return new Response("Daily RPD quota exceeded", { status: 429 });
          }
          return makeGeminiOk('{"ok":true}');
        },
      }
    );

    expect(calls).toEqual(["gemini-3.8-flash", "gemini-3.6-flash"]);
    expect(res.model).toBe("gemini-3.6-flash");
    expect(store.cooldowns.has("google:0:gemini-3.8-flash")).toBe(true);
    expect(store.cooldowns.has("google:0:*")).toBe(false);
    const slotRec = store.cooldowns.get("google:0:gemini-3.8-flash")!;
    expect(slotRec.untilMs).toBe(nextMidnightMs("PT", fixedNow));
    expect(slotRec.reason).toBe("429_DAILY_QUOTA");
  });

  it("key-wide daily 429 (Vaaya 200K TPD) skips remaining models on same key immediately", async () => {
    const env = makeMockEnv();
    const store = new MemoryCooldownStore();
    const providers: ProviderSpec[] = [
      {
        id: "vaaya",
        baseUrl: "https://example.com",
        keys: ["vk0", "vk1"],
        models: ["gpt-oss-120b", "deepseek-v4.1-flash", "gemma-4-26b"],
        resetTz: "IST",
        dailyScope: "key",
        adapter: "openai",
      },
    ];

    const calls: string[] = [];
    const fixedNow = Date.parse("2026-06-15T12:00:00Z");

    const res = await routeWithMultiModelFailover(
      env,
      store,
      providers,
      { kind: "text", systemPrompt: "", userText: "", maxTokens: 100 },
      (raw) => JSON.parse(raw) as { ok: boolean },
      {
        nowMs: () => fixedNow,
        pickStartIndex: () => 0,
        dispatcher: async (_e, _p, apiKey, model) => {
          calls.push(`${apiKey}:${model}`);
          if (apiKey === "vk0") {
            return new Response("Daily tokens per day TPD limit exceeded", { status: 429 });
          }
          return makeOpenAiOk('{"ok":true}');
        },
      }
    );

    // vk0 gets marked key-wide on first attempt; vk1 succeeds on model[0]
    expect(calls).toEqual(["vk0:gpt-oss-120b", "vk1:gpt-oss-120b"]);
    expect(res.keyIdx).toBe(1);
    expect(store.cooldowns.get("vaaya:0:*")?.untilMs).toBe(nextMidnightMs("IST", fixedNow));
  });

  it("transient RPM 429 parses Retry-After header and sets short model cooldown", async () => {
    const env = makeMockEnv();
    const store = new MemoryCooldownStore();
    const providers: ProviderSpec[] = [
      {
        id: "groq",
        baseUrl: "https://example.com",
        keys: ["gsk0", "gsk1"],
        models: ["gpt-oss-20b"],
        resetTz: "UTC",
        dailyScope: "model",
        adapter: "openai",
      },
    ];

    const fixedNow = Date.parse("2026-06-15T12:00:00Z");
    const res = await routeWithMultiModelFailover(
      env,
      store,
      providers,
      { kind: "text", systemPrompt: "", userText: "", maxTokens: 100 },
      (raw) => JSON.parse(raw) as { ok: boolean },
      {
        nowMs: () => fixedNow,
        pickStartIndex: () => 0,
        dispatcher: async (_e, _p, apiKey) => {
          if (apiKey === "gsk0") {
            return new Response("Rate limit reached for RPM", {
              status: 429,
              headers: { "Retry-After": "42" },
            });
          }
          return makeOpenAiOk('{"ok":true}');
        },
      }
    );

    expect(res.keyIdx).toBe(1);
    const cd = store.cooldowns.get("groq:0:gpt-oss-20b")!;
    expect(cd.reason).toBe("429_RPM_TPM");
    expect(cd.untilMs).toBe(fixedNow + 42_000);
  });

  it("401/403 quarantines key-wide for 24h and logs critical alert", async () => {
    const env = makeMockEnv();
    const store = new MemoryCooldownStore();
    const providers: ProviderSpec[] = [
      {
        id: "google",
        baseUrl: "https://example.com",
        keys: ["banned_key"],
        models: ["gemini-3.8-flash", "gemini-3.6-flash"],
        resetTz: "PT",
        dailyScope: "model",
        adapter: "gemini",
      },
      {
        id: "groq",
        baseUrl: "https://example.com",
        keys: ["good_groq"],
        models: ["gpt-oss-20b"],
        resetTz: "UTC",
        dailyScope: "model",
        adapter: "openai",
      },
    ];

    const fixedNow = Date.parse("2026-06-15T12:00:00Z");
    const calls: string[] = [];

    const res = await routeWithMultiModelFailover(
      env,
      store,
      providers,
      { kind: "text", systemPrompt: "", userText: "", maxTokens: 100 },
      (raw) => JSON.parse(raw) as { ok: boolean },
      {
        nowMs: () => fixedNow,
        pickStartIndex: () => 0,
        dispatcher: async (_e, p, apiKey, model) => {
          calls.push(`${p.id}:${apiKey}:${model}`);
          if (p.id === "google") {
            return new Response("Account suspended", { status: 403 });
          }
          return makeOpenAiOk('{"ok":true}');
        },
      }
    );

    // gemini-3.6-flash MUST be skipped after 3.8-flash returned 403 on banned_key
    expect(calls).toEqual(["google:banned_key:gemini-3.8-flash", "groq:good_groq:gpt-oss-20b"]);
    expect(res.provider).toBe("groq");
    expect(store.cooldowns.get("google:0:*")?.untilMs).toBe(fixedNow + 86_400_000);
    expect(store.alerts).toHaveLength(1);
    expect(store.alerts[0].severity).toBe("critical");
  });

  it("fails over cleanly when upstream model emits malformed JSON or fails Zod", async () => {
    const env = makeMockEnv();
    const store = new MemoryCooldownStore();
    const providers: ProviderSpec[] = [
      {
        id: "openrouter",
        baseUrl: "https://example.com",
        keys: ["or0"],
        models: ["model-broken", "model-fenced"],
        resetTz: "UTC",
        dailyScope: "key",
        adapter: "openai",
      },
    ];

    const res = await routeWithMultiModelFailover(
      env,
      store,
      providers,
      { kind: "text", systemPrompt: "", userText: "", maxTokens: 200 },
      (raw) => parseAndValidateJson(raw, CoachLiveOutputSchema),
      {
        pickStartIndex: () => 0,
        dispatcher: async (_e, _p, _k, model) => {
          if (model === "model-broken") {
            return makeOpenAiOk("Sorry, I cannot comply with JSON right now.");
          }
          return makeOpenAiOk(
            'Here is your coaching:\n```json\n{"headline":"Switch to DB Press","explanation":"Flat barbell + machine press overlap heavily. Try cable flyes instead.","severity":"action","recommended_swap":null}\n```'
          );
        },
      }
    );

    expect(res.model).toBe("model-fenced");
    expect(res.data.headline).toBe("Switch to DB Press");
    expect(store.cooldowns.get("openrouter:0:model-broken")?.reason).toBe("PARSE_OR_ZOD_ERROR");
  });

  it("throws AllRoutesExhaustedError with trace when all providers fail", async () => {
    const env = makeMockEnv();
    const store = new MemoryCooldownStore();
    const providers: ProviderSpec[] = [
      {
        id: "groq",
        baseUrl: "https://example.com",
        keys: ["k0"],
        models: ["gpt-oss-20b"],
        resetTz: "UTC",
        dailyScope: "model",
        adapter: "openai",
      },
    ];

    await expect(
      routeWithMultiModelFailover(
        env,
        store,
        providers,
        { kind: "text", systemPrompt: "", userText: "", maxTokens: 100 },
        (raw) => JSON.parse(raw),
        {
          pickStartIndex: () => 0,
          dispatcher: async () => new Response("Boom", { status: 503 }),
        }
      )
    ).rejects.toThrow(AllRoutesExhaustedError);
  });
});

describe("Timezone Reset Math & Token Guardrails", () => {
  it("computes accurate next midnight + 5m buffer for UTC, IST, and PT (DST & PST)", () => {
    // 2026-06-15 20:00 UTC -> IST is already 2026-06-16 01:30 IST -> next IST midnight is 2026-06-16 18:30 UTC + 5m
    const summer = Date.parse("2026-06-15T20:00:00Z");
    expect(new Date(nextMidnightMs("UTC", summer)).toISOString()).toBe("2026-06-16T00:05:00.000Z");
    expect(new Date(nextMidnightMs("IST", summer)).toISOString()).toBe("2026-06-16T18:35:00.000Z");
    // In June, PT is PDT (-07:00) -> 2026-06-15 13:00 PDT -> next midnight PDT is 2026-06-16 07:00 UTC + 5m
    expect(new Date(nextMidnightMs("PT", summer)).toISOString()).toBe("2026-06-16T07:05:00.000Z");

    // In January, PT is PST (-08:00) -> 2026-01-15 12:00 PST -> next midnight PST is 2026-01-16 08:00 UTC + 5m
    const winter = Date.parse("2026-01-15T20:00:00Z");
    expect(new Date(nextMidnightMs("PT", winter)).toISOString()).toBe("2026-01-16T08:05:00.000Z");
  });

  it("caps minified /coach-live prompt strictly under ~1,000 tokens (<= 3,400 chars)", () => {
    const huge = {
      split_day: "Push A",
      deload_mode: false,
      triggered_rules: Array(8).fill("Rule trigger detail text describing muscle overlap and fatigue drop-off"),
      equipment_profile: ["barbell", "dumbbell", "cable", "machine"],
      injuries: ["left_shoulder_impingement"],
      rolling_7d_sets: { chest: 14, triceps: 10, front_delts: 8 },
      session_exercises: Array.from({ length: 16 }, (_, i) => ({
        name: `Very Long Exercise Name Number ${i} With Extra Description`,
        primary: "chest",
        pattern: "horizontal_push",
        sets: Array.from({ length: 10 }, () => ({ w: 100, r: 8, t: "N" as const, rir: 1 })),
      })),
      candidate_swaps: Array.from({ length: 16 }, (_, i) => `Alternative Movement ${i}`),
    };
    const out = buildMinifiedCoachPrompt(huge);
    expect(out.length).toBeLessThanOrEqual(3400);
  });

  it("enforces per-user daily caps via D1", async () => {
    const store = new Map<string, number>();
    const fakeDb = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            const key = `${args[0]}:${args[1]}:${args[2]}`;
            return {
              async first() {
                if (sql.includes("INSERT INTO user_daily_usage") && sql.includes("RETURNING count")) {
                  const limit = Number(args[4]);
                  const curr = store.get(key) ?? 0;
                  if (curr < limit) {
                    const next = curr + 1;
                    store.set(key, next);
                    return { count: next };
                  }
                  return null;
                }
                if (sql.includes("SELECT count")) {
                  const c = store.get(key);
                  return c !== undefined ? { count: c } : null;
                }
                return null;
              },
              async run() {
                if (sql.includes("INSERT INTO user_daily_usage")) {
                  const limit = Number(args[4]);
                  const curr = store.get(key) ?? 0;
                  if (curr < limit) {
                    store.set(key, curr + 1);
                    return { success: true, meta: { changes: 1 } };
                  }
                  return { success: true, meta: { changes: 0 } };
                }
                return { success: true, meta: { changes: 0 } };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const now = Date.parse("2026-06-15T10:00:00Z");
    const r1 = await consumeUserDailyCap(fakeDb, "u1", "visual_gen", 2, now);
    const r2 = await consumeUserDailyCap(fakeDb, "u1", "visual_gen", 2, now);
    const r3 = await consumeUserDailyCap(fakeDb, "u1", "visual_gen", 2, now);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.used).toBe(2);
    expect(r3.resetAtIso).toBe("2026-06-16T00:00:00.000Z");
  });
});
