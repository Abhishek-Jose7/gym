import { z } from "zod";

export const SYNC_TABLES = [
  "users_profile",
  "exercises",
  "routines",
  "workout_sessions",
  "workout_sets",
  "meal_logs",
  "meal_items",
  "body_metrics",
] as const;

export type SyncTable = (typeof SYNC_TABLES)[number];

const STRIP_LOCAL_ONLY_KEYS = new Set([
  "encrypted_photo_key",
  "local_thumb_blob_key",
  "local_icon_blob_key",
  "pending_context_hint",
  "sync_status",
]);

export const SyncPushRequestSchema = z.object({
  records: z
    .array(
      z.object({
        table: z.enum(SYNC_TABLES),
        id: z.string().min(1).max(128),
        updated_at: z.string().min(10).max(40),
        deleted_at: z.string().nullable().optional(),
        data: z.record(z.string(), z.unknown()),
      })
    )
    .max(250),
});

export function stripLocalOnlyFields(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (!STRIP_LOCAL_ONLY_KEYS.has(k)) out[k] = v;
  }
  return out;
}

/**
 * Idempotent Last-Write-Wins (LWW) push into Cloudflare D1 `sync_records`.
 * Uses `WHERE excluded.updated_at >= sync_records.updated_at` so stale offline retries
 * never overwrite newer edits from another device.
 */
export async function pushRecordsToD1(
  db: D1Database,
  userId: string,
  records: z.infer<typeof SyncPushRequestSchema>["records"]
): Promise<{ accepted: number; skipped: number }> {
  let accepted = 0;
  let skipped = 0;

  for (const rec of records) {
    const clean = stripLocalOnlyFields(rec.data);
    clean.id = rec.id;
    clean.updated_at = rec.updated_at;
    clean.deleted_at = rec.deleted_at ?? null;
    if (rec.table !== "users_profile") {
      clean.user_id = userId;
    } else {
      clean.id = rec.id;
    }

    const payloadJson = JSON.stringify(clean);
    if (payloadJson.length > 64_000) {
      skipped++;
      continue;
    }

    await db
      .prepare(
        `INSERT INTO sync_records (user_id, table_name, id, payload_json, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(user_id, table_name, id) DO UPDATE SET
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at
         WHERE excluded.updated_at >= sync_records.updated_at`
      )
      .bind(userId, rec.table, rec.id, payloadJson, rec.updated_at, rec.deleted_at ?? null)
      .run();
    accepted++;
  }

  return { accepted, skipped };
}

/**
 * Pulls all records modified at or after `sinceIso` for `userId` (handles full cold-start
 * hydration on iOS Safari after IndexedDB eviction when `sinceIso` is omitted).
 */
export async function pullRecordsFromD1(
  db: D1Database,
  userId: string,
  sinceIso?: string | null
): Promise<{
  server_time: string;
  records: Array<{ table: SyncTable; id: string; updated_at: string; deleted_at: string | null; data: Record<string, unknown> }>;
}> {
  const since = sinceIso && sinceIso.trim().length >= 10 ? sinceIso.trim() : "1970-01-01T00:00:00.000Z";
  const result = await db
    .prepare(
      `SELECT table_name, id, payload_json, updated_at, deleted_at
       FROM sync_records
       WHERE user_id = ?1 AND updated_at > ?2
       ORDER BY updated_at ASC
       LIMIT 2000`
    )
    .bind(userId, since)
    .all<{
      table_name: SyncTable;
      id: string;
      payload_json: string;
      updated_at: string;
      deleted_at: string | null;
    }>();

  const records = (result.results ?? []).map((row) => ({
    table: row.table_name,
    id: row.id,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    data: JSON.parse(row.payload_json) as Record<string, unknown>,
  }));

  return {
    server_time: new Date().toISOString(),
    records,
  };
}
