import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { runScheduledPushDispatch } from "../src/push-scheduler";
import { consumeUserDailyCap } from "../src/rate-limit";

interface FakeSub {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
  tz_offset_min: number;
  meal_times_json: string;
  meal_reminders_enabled: number;
  water_reminders_enabled: number;
  water_goal_ml: number;
}

function makePushEnv(opts: {
  subs: FakeSub[];
  syncRows?: Array<{ user_id: string; table_name: string; updated_at: string; payload_json: string; deleted_at: string | null }>;
  sentKeys?: string[];
}) {
  const sentLog = new Set(opts.sentKeys ?? []);
  const deletedEndpoints: string[] = [];
  const syncQueries: Array<{ sql: string; args: unknown[] }> = [];
  const batchCalls: string[][] = [];

  const db = {
    async batch(stmts: Array<{ _sql: string; _exec: () => unknown }>) {
      batchCalls.push(stmts.map((s) => s._sql));
      return stmts.map((s) => s._exec());
    },
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          const execWrite = () => {
            if (sql.includes("DELETE FROM push_subscriptions")) {
              deletedEndpoints.push(String(args[0]));
            } else if (sql.includes("INSERT OR IGNORE INTO push_sent_log")) {
              sentLog.add(String(args[0]));
            }
            return { success: true };
          };
          return {
            _sql: sql,
            _exec: execWrite,
            async run() {
              return execWrite();
            },
            async all() {
              if (sql.includes("FROM push_subscriptions")) {
                const after = String(args[0]);
                const limit = Number(args[1]);
                const page = opts.subs
                  .filter((s) => (s.meal_reminders_enabled === 1 || s.water_reminders_enabled === 1) && s.endpoint > after)
                  .sort((a, b) => a.endpoint.localeCompare(b.endpoint))
                  .slice(0, limit);
                return { results: page };
              }
              if (sql.includes("FROM push_sent_log")) {
                const keys = args.map(String);
                return { results: keys.filter((k) => sentLog.has(k)).map((k) => ({ dedup_key: k })) };
              }
              if (sql.includes("FROM sync_records")) {
                syncQueries.push({ sql, args });
                const cutoff = String(args[args.length - 1]);
                const userSet = new Set(args.slice(0, -1).map(String));
                const hits = (opts.syncRows ?? []).filter(
                  (r) =>
                    userSet.has(r.user_id) &&
                    (r.table_name === "meal_logs" || r.table_name === "body_metrics") &&
                    r.updated_at >= cutoff &&
                    r.deleted_at === null
                );
                return { results: hits };
              }
              return { results: [] };
            },
          };
        },
      };
    },
  } as unknown as D1Database;

  const env: Env = {
    DB: db,
    AI: {} as Ai,
    VAPID_PUBLIC_KEY: "test-pub",
    VAPID_PRIVATE_KEY: "test-priv",
    VAPID_SUBJECT: "mailto:admin@example.com",
  };

  return { env, sentLog, deletedEndpoints, syncQueries, batchCalls };
}

describe("Scale Optimizations (Push Cron + Single-Query Rate Limit)", () => {
  it("skips sync_records completely when no subscriber has a due slot", async () => {
    const nowMs = Date.parse("2026-12-29T05:00:00.000Z"); // 05:00 UTC
    const { env, syncQueries, batchCalls } = makePushEnv({
      subs: [
        {
          endpoint: "https://push.test/1",
          user_id: "u1",
          p256dh: "p",
          auth: "a",
          tz_offset_min: 0,
          meal_times_json: JSON.stringify([{ id: "lunch", label: "Lunch", time: "13:00", enabled: true }]),
          meal_reminders_enabled: 1,
          water_reminders_enabled: 0,
          water_goal_ml: 3000,
        },
      ],
    });

    const sender = vi.fn().mockResolvedValue({ ok: true });
    const res = await runScheduledPushDispatch(env, nowMs, sender);
    expect(res).toEqual({ checked: 1, sent: 0, removed: 0 });
    expect(syncQueries).toHaveLength(0);
    expect(sender).not.toHaveBeenCalled();
    // 05:00 UTC has minute < 15, so hourly maintenance prune runs in one batch!
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0]).toHaveLength(5);
  });

  it("batches sync_records with 48h cutoff, skips logged meals, caps at 40 sends & cleans gone subs", async () => {
    const nowMs = Date.parse("2026-12-29T13:10:00.000Z");
    const subs: FakeSub[] = Array.from({ length: 45 }, (_, i) => ({
      endpoint: `https://push.test/${String(i).padStart(3, "0")}`,
      user_id: `u-${i}`,
      p256dh: "p",
      auth: "a",
      tz_offset_min: 0,
      meal_times_json: JSON.stringify([{ id: "lunch", label: "Lunch", time: "13:00", enabled: true }]),
      meal_reminders_enabled: 1,
      water_reminders_enabled: 0,
      water_goal_ml: 3000,
    }));

    const { env, syncQueries, sentLog, deletedEndpoints } = makePushEnv({
      subs,
      syncRows: [
        // u-0 already logged lunch recently -> must be skipped
        {
          user_id: "u-0",
          table_name: "meal_logs",
          updated_at: "2026-12-29T12:55:00.000Z",
          payload_json: JSON.stringify({ logical_date: "2026-12-29", meal_slot: "lunch" }),
          deleted_at: null,
        },
        // Old historical row (60 days ago) must be filtered out by 48h cutoff
        {
          user_id: "u-1",
          table_name: "meal_logs",
          updated_at: "2026-10-29T12:55:00.000Z",
          payload_json: JSON.stringify({ logical_date: "2026-12-29", meal_slot: "lunch" }),
          deleted_at: null,
        },
      ],
    });

    const sender = vi.fn().mockImplementation(async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith("002")) return { ok: false, gone: true, status: 410 };
      return { ok: true, status: 201 };
    });

    const res = await runScheduledPushDispatch(env, nowMs, sender);
    expect(res.checked).toBe(45);
    // 45 due -> u-0 skipped -> 44 remaining -> capped at 40 external fetches (1 gone + 39 sent)
    expect(sender).toHaveBeenCalledTimes(40);
    expect(res.sent).toBe(39);
    expect(res.removed).toBe(1);
    expect(deletedEndpoints).toEqual(["https://push.test/002"]);
    expect(sentLog.has("u-1:2026-12-29:meal:lunch")).toBe(true);
    expect(sentLog.has("u-0:2026-12-29:meal:lunch")).toBe(false);
    // Batched: 45 users fetched in just 2 queries (40 + 5), NOT 45!
    expect(syncQueries).toHaveLength(2);
    expect(String(syncQueries[0].args[syncQueries[0].args.length - 1])).toBe("2026-12-27T13:10:00.000Z");
  });

  it("uses single RETURNING query on happy-path rate limit and fallback read on rejection", async () => {
    let queries = 0;
    let count = 0;
    const limit = 6;
    const db = {
      prepare(sql: string) {
        return {
          bind() {
            return {
              async first() {
                queries++;
                if (sql.includes("RETURNING count")) {
                  if (count < limit) {
                    count++;
                    return { count };
                  }
                  return null;
                }
                return { count };
              },
            };
          },
        };
      },
    } as unknown as D1Database;

    const firstCall = await consumeUserDailyCap(db, "u1", "meal_scan", limit, Date.parse("2026-12-29T10:00:00Z"));
    expect(firstCall).toMatchObject({ allowed: true, used: 1, limit: 6 });
    expect(queries).toBe(1);

    count = 6;
    queries = 0;
    const rejected = await consumeUserDailyCap(db, "u1", "meal_scan", limit, Date.parse("2026-12-29T10:00:00Z"));
    expect(rejected).toMatchObject({ allowed: false, used: 6, limit: 6 });
    expect(queries).toBe(2);
  });
});
