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

const PUSH_BATCH_SIZE = 50;
export const DEFAULT_PULL_PAGE_SIZE = 500;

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

export interface SyncPullCursor {
  since: string;
  since_table: SyncTable;
  since_id: string;
}

export function stripLocalOnlyFields(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (!STRIP_LOCAL_ONLY_KEYS.has(k)) out[k] = v;
  }
  return out;
}

/**
 * Batched Idempotent Last-Write-Wins (LWW) push into Cloudflare D1 `sync_records`.
 * Uses `db.batch()` in chunks of 50 statements (cuts latency & stays under Workers query limits).
 */
export async function pushRecordsToD1(
  db: D1Database,
  userId: string,
  records: z.infer<typeof SyncPushRequestSchema>["records"]
): Promise<{ accepted: number; skipped: number }> {
  let accepted = 0;
  let skipped = 0;
  const stmts: D1PreparedStatement[] = [];

  for (const rec of records) {
    const clean = stripLocalOnlyFields(rec.data);
    clean.id = rec.id;
    clean.updated_at = rec.updated_at;
    clean.deleted_at = rec.deleted_at ?? null;
    if (rec.table !== "users_profile") {
      clean.user_id = userId;
    }

    const payloadJson = JSON.stringify(clean);
    if (payloadJson.length > 64_000) {
      skipped++;
      continue;
    }

    stmts.push(
      db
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
    );
    accepted++;
  }

  for (let i = 0; i < stmts.length; i += PUSH_BATCH_SIZE) {
    const slice = stmts.slice(i, i + PUSH_BATCH_SIZE);
    if (slice.length > 0) await db.batch(slice);
  }

  return { accepted, skipped };
}

/**
 * Zero-sort cursor-paginated pull from Cloudflare D1 `sync_records`.
 * Uses composite `(updated_at, table_name, id)` cursor backed by `idx_sync_records_user_cursor`
 * so accounts with 2,000+ rows hydrate completely with zero skipped ties or timeouts.
 */
export async function pullRecordsFromD1(
  db: D1Database,
  userId: string,
  sinceIso?: string | null,
  cursor?: { table?: string | null; id?: string | null },
  pageSize: number = DEFAULT_PULL_PAGE_SIZE
): Promise<{
  server_time: string;
  has_more: boolean;
  next_cursor: SyncPullCursor | null;
  records: Array<{ table: SyncTable; id: string; updated_at: string; deleted_at: string | null; data: Record<string, unknown> }>;
}> {
  const serverTime = new Date().toISOString();
  const since = sinceIso && sinceIso.trim().length >= 10 ? sinceIso.trim() : "1970-01-01T00:00:00.000Z";
  const sinceTable = cursor?.table?.trim() ?? "";
  const sinceId = cursor?.id?.trim() ?? "";
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(pageSize)));
  const fetchLimit = safeLimit + 1;

  const hasCompositeCursor = sinceTable.length > 0 && sinceId.length > 0;
  const result = hasCompositeCursor
    ? await db
        .prepare(
          `SELECT table_name, id, payload_json, updated_at, deleted_at
           FROM sync_records
           WHERE user_id = ?1
             AND (
               updated_at > ?2
               OR (updated_at = ?2 AND (table_name > ?3 OR (table_name = ?3 AND id > ?4)))
             )
           ORDER BY updated_at ASC, table_name ASC, id ASC
           LIMIT ?5`
        )
        .bind(userId, since, sinceTable, sinceId, fetchLimit)
        .all<{
          table_name: SyncTable;
          id: string;
          payload_json: string;
          updated_at: string;
          deleted_at: string | null;
        }>()
    : await db
        .prepare(
          `SELECT table_name, id, payload_json, updated_at, deleted_at
           FROM sync_records
           WHERE user_id = ?1 AND updated_at > ?2
           ORDER BY updated_at ASC, table_name ASC, id ASC
           LIMIT ?3`
        )
        .bind(userId, since, fetchLimit)
        .all<{
          table_name: SyncTable;
          id: string;
          payload_json: string;
          updated_at: string;
          deleted_at: string | null;
        }>();

  const rows = result.results ?? [];
  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;

  const records = pageRows.map((row) => ({
    table: row.table_name,
    id: row.id,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at,
    data: JSON.parse(row.payload_json) as Record<string, unknown>,
  }));

  const last = pageRows[pageRows.length - 1];
  const nextCursor: SyncPullCursor | null =
    hasMore && last
      ? { since: last.updated_at, since_table: last.table_name, since_id: last.id }
      : null;

  return {
    server_time: serverTime,
    has_more: hasMore,
    next_cursor: nextCursor,
    records,
  };
}
