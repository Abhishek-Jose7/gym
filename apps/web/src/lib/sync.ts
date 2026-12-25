import { db } from "./db";
import { getApiBaseUrl, getStoredToken, getStoredUser } from "./cloud-auth";
import { fetchWithTimeout, sleepMs } from "./fetch-utils";
import type { BodyMetric, Exercise, MealLog } from "@/types/db";

/**
 * Strict topological FK push ordering:
 *   users_profile -> exercises (custom) -> routines -> workout_sessions
 *   -> workout_sets -> meal_logs -> meal_items -> body_metrics
 */
export const TOPOLOGICAL_SYNC_ORDER = [
  "users_profile",
  "exercises",
  "routines",
  "workout_sessions",
  "workout_sets",
  "meal_logs",
  "meal_items",
  "body_metrics",
] as const;

export type SyncTableName = (typeof TOPOLOGICAL_SYNC_ORDER)[number];

const LAST_PULL_KEY = "lockin_last_pull_iso";

/**
 * Strips strictly local-only fields before transmitting rows to Cloudflare D1
 * (encrypted_photo_key, local_thumb_blob_key, local_icon_blob_key, sync_status).
 */
export function sanitizeForCloud(
  table: SyncTableName,
  row: Record<string, unknown>,
  authUserId: string
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  delete copy.sync_status;
  delete copy.local_thumb_blob_key;
  delete copy.local_icon_blob_key;
  delete copy.pending_context_hint;
  delete copy.encrypted_photo_key;

  if (table === "users_profile") {
    copy.id = authUserId;
  } else {
    copy.user_id = authUserId;
  }
  return copy;
}

let inFlight = false;

export async function countPendingSyncRows(): Promise<number> {
  const counts = await Promise.all([
    db.users_profile.where("sync_status").equals("pending").count(),
    db.exercises.where("sync_status").equals("pending").filter((e) => e.is_custom).count(),
    db.routines.where("sync_status").equals("pending").count(),
    db.workout_sessions.where("sync_status").equals("pending").count(),
    db.workout_sets.where("sync_status").equals("pending").count(),
    db.meal_logs.where("sync_status").equals("pending").count(),
    db.meal_items.where("sync_status").equals("pending").count(),
    db.body_metrics.where("sync_status").equals("pending").count(),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

/**
 * Zero-pause Cloudflare D1 Sync Engine (replaces Supabase entirely!):
 *   1. Pushes pending local Dexie rows in strict topological FK order via POST /api/sync/push
 *   2. Pulls remote LWW deltas via GET /api/sync/pull?since=<ISO>
 *      (if local Dexie was evicted on iOS, full history hydrates automatically!)
 */
export async function flushSyncQueue(): Promise<{
  pushed: number;
  pulled: number;
  skippedReason?: string;
  error?: string;
}> {
  if (typeof window === "undefined") return { pushed: 0, pulled: 0, skippedReason: "SSR" };
  if (!navigator.onLine) return { pushed: 0, pulled: 0, skippedReason: "OFFLINE" };

  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  const user = getStoredUser();
  if (!baseUrl) return { pushed: 0, pulled: 0, skippedReason: "API_NOT_CONFIGURED" };
  if (!token || !user) return { pushed: 0, pulled: 0, skippedReason: "NOT_SIGNED_IN" };

  if (inFlight) return { pushed: 0, pulled: 0, skippedReason: "IN_FLIGHT" };
  inFlight = true;
  let pushed = 0;
  let pulled = 0;

  try {
    const authHeaders = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };

    // 1. Collect pending rows in topological order & chunk <= 200 per POST
    const batch: Array<{
      table: SyncTableName;
      id: string;
      updated_at: string;
      deleted_at: string | null;
      data: Record<string, unknown>;
    }> = [];

    const collect = async (table: SyncTableName, rows: Array<Record<string, unknown>>) => {
      for (const r of rows) {
        const cleaned = sanitizeForCloud(table, r, user.id);
        batch.push({
          table,
          id: String(cleaned.id),
          updated_at: String(cleaned.updated_at || new Date().toISOString()),
          deleted_at: (cleaned.deleted_at as string | null) ?? null,
          data: cleaned,
        });
      }
    };

    await collect(
      "users_profile",
      (await db.users_profile.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "exercises",
      (await db.exercises.where("sync_status").equals("pending").toArray()).filter(
        (e) => e.is_custom
      ) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "routines",
      (await db.routines.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "workout_sessions",
      (await db.workout_sessions.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "workout_sets",
      (await db.workout_sets.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "meal_logs",
      (await db.meal_logs.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "meal_items",
      (await db.meal_items.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );
    await collect(
      "body_metrics",
      (await db.body_metrics.where("sync_status").equals("pending").toArray()) as unknown as Array<Record<string, unknown>>
    );

    for (let i = 0; i < batch.length; i += 200) {
      const slice = batch.slice(i, i + 200);
      let res: Response | null = null;
      const maxAttempts = 2;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        res = await fetchWithTimeout(
          `${baseUrl}/api/sync/push`,
          {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ records: slice }),
          },
          12_000
        );
        if (res.ok || (res.status !== 429 && res.status < 500) || attempt === maxAttempts - 1) {
          break;
        }
        const retryAfterSec = Number(res.headers.get("retry-after"));
        const jitterMs = Math.floor(Math.random() * 250);
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(5_000, retryAfterSec * 1000)
            : 400 * Math.pow(2, attempt) + jitterMs;
        await sleepMs(delayMs);
      }
      if (!res || !res.ok) {
        const err = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
        throw new Error(err.error || `SYNC_PUSH_HTTP_${res?.status ?? 0}`);
      }
      // Group by table so we execute <= 8 bulk IndexedDB writes instead of 200 individual updates
      const idsByTable = new Map<SyncTableName, string[]>();
      for (const item of slice) {
        const list = idsByTable.get(item.table) ?? [];
        list.push(item.id);
        idsByTable.set(item.table, list);
      }
      for (const [table, ids] of idsByTable.entries()) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (db as any)[table].where("id").anyOf(ids).modify({ sync_status: "synced" });
      }
      pushed += slice.length;
    }

    // 2. Pull incremental deltas from D1 (full hydrate when LAST_PULL_KEY is unset)
    const lastPull = window.localStorage.getItem(LAST_PULL_KEY);
    const pullUrl = `${baseUrl}/api/sync/pull${lastPull ? `?since=${encodeURIComponent(lastPull)}` : ""}`;
    const pullRes = await fetchWithTimeout(
      pullUrl,
      { method: "GET", headers: authHeaders },
      12_000
    );
    if (!pullRes.ok) {
      throw new Error(`SYNC_PULL_HTTP_${pullRes.status}`);
    }
    const pullData = (await pullRes.json()) as {
      server_time: string;
      records: Array<{
        table: SyncTableName;
        id: string;
        updated_at: string;
        deleted_at: string | null;
        data: Record<string, unknown>;
      }>;
    };

    for (const remote of pullData.records) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const local = (await (db as any)[remote.table].get(remote.id)) as Record<string, unknown> | undefined;
      const remoteTs = Date.parse(remote.updated_at || "0");
      const localTs = local ? Date.parse(String(local.updated_at ?? "0")) : -1;

      if (!local || remoteTs > localTs) {
        const merged: Record<string, unknown> = {
          ...(local ?? {}),
          ...remote.data,
          id: remote.id,
          updated_at: remote.updated_at,
          deleted_at: remote.deleted_at,
          sync_status: "synced",
        };
        // Strictly preserve local-only keys on merge
        if (remote.table === "body_metrics" && local) {
          (merged as unknown as BodyMetric).encrypted_photo_key = (local as unknown as BodyMetric).encrypted_photo_key ?? null;
        }
        if (remote.table === "meal_logs" && local) {
          (merged as unknown as MealLog).local_thumb_blob_key = (local as unknown as MealLog).local_thumb_blob_key ?? null;
        }
        if (remote.table === "exercises" && local) {
          (merged as unknown as Exercise).local_icon_blob_key = (local as unknown as Exercise).local_icon_blob_key ?? null;
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (db as any)[remote.table].put(merged);
        pulled++;
      }
    }

    if (pullData.server_time) {
      window.localStorage.setItem(LAST_PULL_KEY, pullData.server_time);
    }

    return { pushed, pulled };
  } catch (err) {
    return {
      pushed,
      pulled,
      error: err instanceof Error ? err.message : "SYNC_ERROR",
    };
  } finally {
    inFlight = false;
  }
}

/**
 * Triggers D1 sync on boot, online reconnect, and visibilitychange (iOS Safari compatible).
 */
export function attachSyncListeners(
  onSyncComplete?: (res: { pushed: number; pulled: number; error?: string }) => void
): () => void {
  if (typeof window === "undefined") return () => {};

  const trigger = () => {
    void flushSyncQueue().then((res) => onSyncComplete?.(res));
  };
  const handleVisibility = () => {
    if (document.visibilityState === "visible") trigger();
  };

  window.addEventListener("online", trigger);
  document.addEventListener("visibilitychange", handleVisibility);
  const bootTimer = window.setTimeout(trigger, 1200);

  return () => {
    window.clearTimeout(bootTimer);
    window.removeEventListener("online", trigger);
    document.removeEventListener("visibilitychange", handleVisibility);
  };
}
