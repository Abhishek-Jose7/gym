import { db } from "./db";
import { getApiBaseUrl, getStoredToken, getStoredUser } from "./cloud-auth";
import { DEFAULT_LOCAL_USER_ID } from "./defaults";
import { broadcastDataChange } from "./device-guards";
import { fetchWithTimeout, sleepMs } from "./fetch-utils";
import type { BodyMetric, Exercise, MealLog } from "@/types/db";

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
 * Zero-pause Cloudflare D1 Sync Engine with:
 *  - Pull-before-push delta ordering on visibilitychange / resume to avoid stale multi-tab overwrites
 *  - Offline / expired JWT tolerance: NEVER kicks user out mid-workout; flags `authExpired: true`
 *  - BroadcastChannel notification for same-device tabs
 */
export async function flushSyncQueue(): Promise<{
  pushed: number;
  pulled: number;
  skippedReason?: string;
  authExpired?: boolean;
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

    // 1. PULL FIRST (paginated zero-gap delta sync; prevents multi-tab/multi-device stale overwrites)
    const lastPull = window.localStorage.getItem(LAST_PULL_KEY);
    let cursorSince = lastPull;
    let cursorTable: string | null = null;
    let cursorId: string | null = null;
    let firstServerTime: string | null = null;
    let finishedPull = false;
    let sawProfileForUser = false;

    for (let page = 0; page < 20; page++) {
      const qs = new URLSearchParams();
      if (cursorSince) qs.set("since", cursorSince);
      if (cursorTable && cursorId) {
        qs.set("since_table", cursorTable);
        qs.set("since_id", cursorId);
      }
      const pullUrl = `${baseUrl}/api/sync/pull${qs.toString() ? `?${qs.toString()}` : ""}`;
      const pullRes = await fetchWithTimeout(
        pullUrl,
        { method: "GET", headers: authHeaders },
        12_000
      );

      if (pullRes.status === 401) {
        // Never wipe local Dexie or redirect mid-workout — caller displays gentle reconnect notice
        return { pushed: 0, pulled: 0, authExpired: true, error: "SESSION_EXPIRED" };
      }
      if (!pullRes.ok) {
        throw new Error(`SYNC_PULL_HTTP_${pullRes.status}`);
      }

      const pullData = (await pullRes.json()) as {
        server_time: string;
        has_more?: boolean;
        next_cursor?: { since: string; since_table: string; since_id: string } | null;
        records: Array<{
          table: SyncTableName;
          id: string;
          updated_at: string;
          deleted_at: string | null;
          data: Record<string, unknown>;
        }>;
      };

      if (!firstServerTime && pullData.server_time) {
        firstServerTime = pullData.server_time;
      }

      for (const remote of pullData.records) {
        if (remote.table === "users_profile" && remote.id === user.id) sawProfileForUser = true;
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

      if (pullData.has_more && pullData.next_cursor) {
        cursorSince = pullData.next_cursor.since;
        cursorTable = pullData.next_cursor.since_table;
        cursorId = pullData.next_cursor.since_id;
      } else {
        finishedPull = true;
        break;
      }
    }

    if (finishedPull && firstServerTime) {
      window.localStorage.setItem(LAST_PULL_KEY, firstServerTime);
    }

    // If cloud profile arrived for the signed-in account, drop any blank local placeholder profile
    if (sawProfileForUser && user.id !== DEFAULT_LOCAL_USER_ID) {
      await db.users_profile.delete(DEFAULT_LOCAL_USER_ID).catch(() => {});
    }

    // 2. PUSH pending local changes in topological FK order
    const batch: Array<{
      table: SyncTableName;
      id: string;
      updated_at: string;
      deleted_at: string | null;
      data: Record<string, unknown>;
    }> = [];

    const collect = (table: SyncTableName, rows: Array<Record<string, unknown>>) => {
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

    const [profiles, customEx, routines, sessions, sets, meals, mealItems, metrics] =
      await Promise.all([
        db.users_profile.where("sync_status").equals("pending").toArray(),
        db.exercises.where("sync_status").equals("pending").filter((e) => e.is_custom).toArray(),
        db.routines.where("sync_status").equals("pending").toArray(),
        db.workout_sessions.where("sync_status").equals("pending").toArray(),
        db.workout_sets.where("sync_status").equals("pending").toArray(),
        db.meal_logs.where("sync_status").equals("pending").toArray(),
        db.meal_items.where("sync_status").equals("pending").toArray(),
        db.body_metrics.where("sync_status").equals("pending").toArray(),
      ]);

    collect("users_profile", profiles as unknown as Array<Record<string, unknown>>);
    collect("exercises", customEx as unknown as Array<Record<string, unknown>>);
    collect("routines", routines as unknown as Array<Record<string, unknown>>);
    collect("workout_sessions", sessions as unknown as Array<Record<string, unknown>>);
    collect("workout_sets", sets as unknown as Array<Record<string, unknown>>);
    collect("meal_logs", meals as unknown as Array<Record<string, unknown>>);
    collect("meal_items", mealItems as unknown as Array<Record<string, unknown>>);
    collect("body_metrics", metrics as unknown as Array<Record<string, unknown>>);

    for (let i = 0; i < batch.length; i += 200) {
      const slice = batch.slice(i, i + 200);
      let res: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        res = await fetchWithTimeout(
          `${baseUrl}/api/sync/push`,
          {
            method: "POST",
            headers: authHeaders,
            body: JSON.stringify({ records: slice }),
          },
          12_000
        );
        if (res.ok || (res.status !== 429 && res.status < 500) || attempt === 1) break;
        const retryAfterSec = Number(res.headers.get("retry-after"));
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(5_000, retryAfterSec * 1000)
            : 400 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
        await sleepMs(delayMs);
      }

      if (res?.status === 401) {
        return { pushed, pulled, authExpired: true, error: "SESSION_EXPIRED" };
      }
      if (!res || !res.ok) {
        const err = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {};
        throw new Error(err.error || `SYNC_PUSH_HTTP_${res?.status ?? 0}`);
      }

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

    if (pulled > 0) broadcastDataChange("sync_pull");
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

export async function pullCloudAccountOnly(): Promise<{
  pulled: number;
  hasCompletedProfile: boolean;
  error?: string;
}> {
  if (typeof window === "undefined") return { pulled: 0, hasCompletedProfile: false };
  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  const user = getStoredUser();
  if (!baseUrl || !token || !user) return { pulled: 0, hasCompletedProfile: false, error: "NOT_SIGNED_IN" };

  try {
    let pulled = 0;
    let hasCompletedProfile = false;
    let sawProfileForUser = false;
    let firstServerTime: string | null = null;
    let finishedPull = false;
    let cursorSince: string | null = null;
    let cursorTable: string | null = null;
    let cursorId: string | null = null;

    for (let page = 0; page < 20; page++) {
      const qs = new URLSearchParams();
      if (cursorSince) qs.set("since", cursorSince);
      if (cursorTable && cursorId) {
        qs.set("since_table", cursorTable);
        qs.set("since_id", cursorId);
      }
      const res = await fetchWithTimeout(
        `${baseUrl}/api/sync/pull${qs.toString() ? `?${qs.toString()}` : ""}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
        },
        12_000
      );
      if (!res.ok) return { pulled, hasCompletedProfile, error: `HTTP_${res.status}` };

      const pullData = (await res.json()) as {
        server_time: string;
        has_more?: boolean;
        next_cursor?: { since: string; since_table: string; since_id: string } | null;
        records: Array<{
          table: SyncTableName;
          id: string;
          updated_at: string;
          deleted_at: string | null;
          data: Record<string, unknown>;
        }>;
      };

      if (!firstServerTime && pullData.server_time) firstServerTime = pullData.server_time;

      for (const remote of pullData.records) {
        if (remote.table === "users_profile" && remote.id === user.id) sawProfileForUser = true;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const local = (await (db as any)[remote.table].get(remote.id)) as Record<string, unknown> | undefined;
        const merged: Record<string, unknown> = {
          ...(local ?? {}),
          ...remote.data,
          id: remote.id,
          updated_at: remote.updated_at,
          deleted_at: remote.deleted_at,
          sync_status: "synced",
        };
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
        if (remote.table === "users_profile" && remote.id === user.id && Boolean(merged.onboarding_complete)) {
          hasCompletedProfile = true;
        }
      }

      if (pullData.has_more && pullData.next_cursor) {
        cursorSince = pullData.next_cursor.since;
        cursorTable = pullData.next_cursor.since_table;
        cursorId = pullData.next_cursor.since_id;
      } else {
        finishedPull = true;
        break;
      }
    }

    if (sawProfileForUser && user.id !== DEFAULT_LOCAL_USER_ID) {
      await db.users_profile.delete(DEFAULT_LOCAL_USER_ID).catch(() => {});
    }
    if (finishedPull && firstServerTime) {
      window.localStorage.setItem(LAST_PULL_KEY, firstServerTime);
    }
    if (pulled > 0) broadcastDataChange("sync_pull");
    return { pulled, hasCompletedProfile };
  } catch (err) {
    return { pulled: 0, hasCompletedProfile: false, error: err instanceof Error ? err.message : "PULL_ERROR" };
  }
}

export function attachSyncListeners(
  onSyncComplete?: (res: { pushed: number; pulled: number; authExpired?: boolean; error?: string }) => void
): () => void {
  if (typeof window === "undefined") return () => { };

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
