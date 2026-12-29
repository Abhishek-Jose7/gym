import { utcDateKey } from "./time";

export type UsageBucket = "meal_scan" | "meal_text" | "coach_live" | "visual_gen";

export interface RateLimitResult {
  allowed: boolean;
  used: number;
  limit: number;
  resetAtIso: string;
}

/**
 * Atomically checks and increments a user's daily request count in D1.
 * Uses a single conditional UPSERT so parallel bursts cannot slip past `limit`
 * (eliminates the SELECT-then-UPDATE TOCTOU race condition).
 */
export async function consumeUserDailyCap(
  db: D1Database,
  userId: string,
  bucket: UsageBucket,
  limit: number,
  nowMs: number = Date.now()
): Promise<RateLimitResult> {
  const dateKey = utcDateKey(nowMs);
  const resetDate = new Date(`${dateKey}T00:00:00.000Z`);
  resetDate.setUTCDate(resetDate.getUTCDate() + 1);
  const resetAtIso = resetDate.toISOString();

  const row = await db
    .prepare(
      `INSERT INTO user_daily_usage (user_id, logical_date, bucket, count, updated_at_ms)
       VALUES (?1, ?2, ?3, 1, ?4)
       ON CONFLICT(user_id, logical_date, bucket) DO UPDATE SET
         count = count + 1,
         updated_at_ms = excluded.updated_at_ms
       WHERE user_daily_usage.count < ?5
       RETURNING count`
    )
    .bind(userId, dateKey, bucket, nowMs, limit)
    .first<{ count: number }>();

  if (row) {
    return {
      allowed: true,
      used: row.count,
      limit,
      resetAtIso,
    };
  }

  // Only read on rejection (keeps happy-path AI calls at 1 D1 query instead of 2)
  const existing = await db
    .prepare(
      `SELECT count FROM user_daily_usage
       WHERE user_id = ?1 AND logical_date = ?2 AND bucket = ?3`
    )
    .bind(userId, dateKey, bucket)
    .first<{ count: number }>();

  return {
    allowed: false,
    used: existing?.count ?? limit,
    limit,
    resetAtIso,
  };
}

/**
 * Lightweight D1 sliding-window throttle for public auth endpoints
 * (`/api/auth/login` and `/api/auth/register`) to block brute-force & spam signups.
 */
export async function consumeAuthThrottle(
  db: D1Database,
  key: string,
  maxAttempts: number,
  windowMs: number,
  nowMs: number = Date.now()
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const nextWindowEnd = nowMs + windowMs;
  const res = await db
    .prepare(
      `INSERT INTO auth_attempts (key, count, window_end_ms)
       VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN auth_attempts.window_end_ms <= ?3 THEN 1 ELSE auth_attempts.count + 1 END,
         window_end_ms = CASE WHEN auth_attempts.window_end_ms <= ?3 THEN ?2 ELSE auth_attempts.window_end_ms END
       WHERE auth_attempts.window_end_ms <= ?3 OR auth_attempts.count < ?4`
    )
    .bind(key, nextWindowEnd, nowMs, maxAttempts)
    .run();

  if ((res.meta?.changes ?? 0) > 0) {
    return { allowed: true, retryAfterSec: 0 };
  }

  const row = await db
    .prepare("SELECT window_end_ms FROM auth_attempts WHERE key = ?1")
    .bind(key)
    .first<{ window_end_ms: number }>();
  const retryAfterSec = Math.max(1, Math.ceil(((row?.window_end_ms ?? nextWindowEnd) - nowMs) / 1000));
  return { allowed: false, retryAfterSec };
}
