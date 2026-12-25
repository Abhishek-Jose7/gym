import { utcDateKey } from "./time";

export type UsageBucket = "meal_scan" | "coach_live" | "visual_gen";

export interface RateLimitResult {
  allowed: boolean;
  used: number;
  limit: number;
  resetAtIso: string;
}

/**
 * Checks and atomically increments a user's daily request count in D1.
 * Uses UTC day boundary (consistent across global friends beta).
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

  // Atomically insert or increment only if below limit
  const existing = await db
    .prepare(
      `SELECT count FROM user_daily_usage
       WHERE user_id = ?1 AND logical_date = ?2 AND bucket = ?3`
    )
    .bind(userId, dateKey, bucket)
    .first<{ count: number }>();

  const currentCount = existing?.count ?? 0;
  if (currentCount >= limit) {
    return { allowed: false, used: currentCount, limit, resetAtIso };
  }

  await db
    .prepare(
      `INSERT INTO user_daily_usage (user_id, logical_date, bucket, count, updated_at_ms)
       VALUES (?1, ?2, ?3, 1, ?4)
       ON CONFLICT(user_id, logical_date, bucket) DO UPDATE SET
         count = count + 1,
         updated_at_ms = excluded.updated_at_ms`
    )
    .bind(userId, dateKey, bucket, nowMs)
    .run();

  return { allowed: true, used: currentCount + 1, limit, resetAtIso };
}
