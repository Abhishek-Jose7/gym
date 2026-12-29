import type { Env } from "./env";
import { sendWebPushNotification, type VapidConfig } from "./web-push";

interface MealTimeSlot {
  id: string;
  label: string;
  time: string;
  enabled: boolean;
}

interface SubRow {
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

interface CandidateItem {
  sub: SubRow;
  localYmd: string;
  kind: "meal" | "water";
  slotId?: string;
  dedupKey: string;
  title: string;
  body: string;
  tag: string;
}

// Keep comfortably below Cloudflare Workers Free's 50 external subrequests/invocation cap.
const MAX_PUSHES_PER_TICK = 40;
const SUB_PAGE_SIZE = 250;
const MAX_SUB_PAGES = 20; // up to 5,000 active subscriptions
const DEDUP_BATCH_SIZE = 80; // safely below D1's 100 bound params/statement limit
const SYNC_USER_BATCH_SIZE = 40;
const WRITE_BATCH_SIZE = 50;
const SYNC_LOOKBACK_MS = 48 * 3_600_000;
const DUE_WINDOW_MIN = 25; // overlaps 15-min cron cleanly so overflow sends on next tick

export function getVapidConfig(env: Env): VapidConfig | null {
  const pub = env.VAPID_PUBLIC_KEY?.trim();
  const priv = env.VAPID_PRIVATE_KEY?.trim();
  const rawSub = env.VAPID_SUBJECT?.trim() || "mailto:admin@lockin-pwa.pages.dev";
  const sub = rawSub.replace(/^mailto:\s*<(.+)>$/i, "mailto:$1").trim();
  if (!pub || !priv) return null;
  return { publicKey: pub, privateKey: priv, subject: sub };
}

function parseHHMM(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function computeWaterCheckpoints(mealTimes: MealTimeSlot[]): number[] {
  const enabledMins = mealTimes
    .filter((m) => m.enabled)
    .map((m) => parseHHMM(m.time))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  const startMin = enabledMins.length > 0 ? Math.max(7 * 60, enabledMins[0] + 60) : 10 * 60;
  const endMin =
    enabledMins.length >= 2
      ? Math.min(21 * 60 + 30, Math.max(startMin + 6 * 60, enabledMins[enabledMins.length - 1] + 30))
      : 20 * 60;
  const span = Math.max(3 * 60, endMin - startMin);
  return [0, 1, 2, 3].map((i) => Math.round((startMin + (span * i) / 3) / 15) * 15);
}

/**
 * Pure in-memory pre-filter so we incur ZERO sync_records or push_sent_log reads
 * for subscribers whose meal/water slots aren't due right now.
 */
export function buildDueCandidates(sub: SubRow, nowMs: number): CandidateItem[] {
  const localDate = new Date(nowMs + sub.tz_offset_min * 60_000);
  const localYmd = localDate.toISOString().slice(0, 10);
  const nowMin = localDate.getUTCHours() * 60 + localDate.getUTCMinutes();

  let mealTimes: MealTimeSlot[] = [];
  try {
    const parsed = JSON.parse(sub.meal_times_json);
    if (Array.isArray(parsed)) mealTimes = parsed as MealTimeSlot[];
  } catch {
    mealTimes = [];
  }

  const out: CandidateItem[] = [];

  if (sub.meal_reminders_enabled === 1) {
    for (const slot of mealTimes) {
      if (!slot.enabled) continue;
      const targetMin = parseHHMM(slot.time);
      if (targetMin === null) continue;
      const diff = nowMin - targetMin;
      if (diff < 0 || diff > DUE_WINDOW_MIN) continue;
      out.push({
        sub,
        localYmd,
        kind: "meal",
        slotId: slot.id.toLowerCase(),
        dedupKey: `${sub.user_id}:${localYmd}:meal:${slot.id}`,
        title: `${slot.label} time`,
        body: "Tap to snap or log your meal so your day stays on track.",
        tag: `lockin-meal-${slot.id}`,
      });
    }
  }

  if (sub.water_reminders_enabled === 1) {
    const checkpoints = computeWaterCheckpoints(mealTimes);
    for (let i = 0; i < checkpoints.length; i++) {
      const diff = nowMin - checkpoints[i];
      if (diff < 0 || diff > DUE_WINDOW_MIN) continue;
      out.push({
        sub,
        localYmd,
        kind: "water",
        dedupKey: `${sub.user_id}:${localYmd}:water:${i}`,
        title: "Quick water check",
        body: "Grab a glass and log it to stay hydrated today.",
        tag: "lockin-water",
      });
      break;
    }
  }

  return out;
}

async function runMaintenancePruning(db: D1Database, nowMs: number): Promise<void> {
  // Run full maintenance once per hour (:00-:14) to keep writes tiny and storage bounded forever.
  if (new Date(nowMs).getUTCMinutes() >= 15) return;
  await db.batch([
    db.prepare("DELETE FROM push_sent_log WHERE sent_at_ms < ?1").bind(nowMs - 3 * 86_400_000),
    db.prepare("DELETE FROM auth_attempts WHERE window_end_ms < ?1").bind(nowMs),
    db.prepare("DELETE FROM ai_cooldowns WHERE until_ms < ?1").bind(nowMs - 3_600_000),
    db.prepare("DELETE FROM routing_events WHERE created_at_ms < ?1").bind(nowMs - 14 * 86_400_000),
    db.prepare("DELETE FROM ai_alerts WHERE created_at_ms < ?1").bind(nowMs - 30 * 86_400_000),
  ]);
}

async function flushBatchedWrites(db: D1Database, stmts: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < stmts.length; i += WRITE_BATCH_SIZE) {
    const slice = stmts.slice(i, i + WRITE_BATCH_SIZE);
    if (slice.length > 0) await db.batch(slice);
  }
}

export async function runScheduledPushDispatch(
  env: Env,
  nowMs: number = Date.now(),
  sender: typeof sendWebPushNotification = sendWebPushNotification
): Promise<{
  checked: number;
  sent: number;
  removed: number;
}> {
  const vapid = getVapidConfig(env);
  if (!vapid) return { checked: 0, sent: 0, removed: 0 };

  let checked = 0;
  let sent = 0;
  let removed = 0;
  let lastEndpoint = "";
  const dueCandidates: CandidateItem[] = [];

  // 1. Keyset-paginated scan over active subscribers using partial index idx_push_subs_active_ep.
  for (let page = 0; page < MAX_SUB_PAGES; page++) {
    const rows = await env.DB.prepare(
      `SELECT endpoint, user_id, p256dh, auth, tz_offset_min, meal_times_json,
              meal_reminders_enabled, water_reminders_enabled, water_goal_ml
         FROM push_subscriptions
        WHERE (meal_reminders_enabled = 1 OR water_reminders_enabled = 1)
          AND endpoint > ?1
        ORDER BY endpoint ASC
        LIMIT ?2`
    )
      .bind(lastEndpoint, SUB_PAGE_SIZE)
      .all<SubRow>();

    const subs = rows.results ?? [];
    if (subs.length === 0) break;
    checked += subs.length;

    for (const sub of subs) {
      const cands = buildDueCandidates(sub, nowMs);
      if (cands.length > 0) dueCandidates.push(...cands);
    }

    lastEndpoint = subs[subs.length - 1].endpoint;
    if (subs.length < SUB_PAGE_SIZE) break;
  }

  if (dueCandidates.length === 0) {
    await runMaintenancePruning(env.DB, nowMs);
    return { checked, sent: 0, removed: 0 };
  }

  // 2. Batch-check push_sent_log BEFORE reading sync_records (skips already-notified reminders).
  const alreadySent = new Set<string>();
  const uniqueDedupKeys = Array.from(new Set(dueCandidates.map((c) => c.dedupKey)));
  for (let i = 0; i < uniqueDedupKeys.length; i += DEDUP_BATCH_SIZE) {
    const slice = uniqueDedupKeys.slice(i, i + DEDUP_BATCH_SIZE);
    const placeholders = slice.map((_, idx) => `?${idx + 1}`).join(", ");
    const res = await env.DB.prepare(
      `SELECT dedup_key FROM push_sent_log WHERE dedup_key IN (${placeholders})`
    )
      .bind(...slice)
      .all<{ dedup_key: string }>();
    for (const r of res.results ?? []) alreadySent.add(r.dedup_key);
  }

  const pending = dueCandidates.filter((c) => !alreadySent.has(c.dedupKey));
  if (pending.length === 0) {
    await runMaintenancePruning(env.DB, nowMs);
    return { checked, sent: 0, removed: 0 };
  }

  // 3. Batch-fetch ONLY last 48h of meal_logs & body_metrics for users with unsent due alerts.
  // Uses idx_sync_records_user_table_updated — skips workout_sets entirely!
  const cutoffIso = new Date(nowMs - SYNC_LOOKBACK_MS).toISOString();
  const userIds = Array.from(new Set(pending.map((c) => c.sub.user_id)));
  const loggedSlotsByUserDay = new Map<string, Set<string>>();
  const waterByUserDay = new Map<string, number>();

  for (let i = 0; i < userIds.length; i += SYNC_USER_BATCH_SIZE) {
    const slice = userIds.slice(i, i + SYNC_USER_BATCH_SIZE);
    const placeholders = slice.map((_, idx) => `?${idx + 1}`).join(", ");
    const cutoffIdx = slice.length + 1;
    const syncRows = await env.DB.prepare(
      `SELECT user_id, table_name, payload_json
         FROM sync_records
        WHERE user_id IN (${placeholders})
          AND table_name IN ('meal_logs', 'body_metrics')
          AND updated_at >= ?${cutoffIdx}
          AND deleted_at IS NULL`
    )
      .bind(...slice, cutoffIso)
      .all<{ user_id: string; table_name: string; payload_json: string }>();

    for (const r of syncRows.results ?? []) {
      try {
        const data = JSON.parse(r.payload_json) as Record<string, unknown>;
        const ymd = typeof data.logical_date === "string" ? data.logical_date : "";
        if (!ymd) continue;
        const mapKey = `${r.user_id}:${ymd}`;
        if (r.table_name === "meal_logs" && typeof data.meal_slot === "string") {
          let set = loggedSlotsByUserDay.get(mapKey);
          if (!set) {
            set = new Set<string>();
            loggedSlotsByUserDay.set(mapKey, set);
          }
          set.add(data.meal_slot.toLowerCase());
        } else if (r.table_name === "body_metrics" && typeof data.water_ml === "number") {
          waterByUserDay.set(mapKey, Math.max(waterByUserDay.get(mapKey) ?? 0, data.water_ml));
        }
      } catch {
        // Ignore malformed payload row
      }
    }
  }

  // 4. Send up to MAX_PUSHES_PER_TICK notifications (overflow picked up safely on next tick).
  const goneEndpoints = new Set<string>();
  const sentDedupKeys = new Set<string>();
  const writeStmts: D1PreparedStatement[] = [];
  let attemptedFetches = 0;

  for (const c of pending) {
    if (attemptedFetches >= MAX_PUSHES_PER_TICK) break;
    if (goneEndpoints.has(c.sub.endpoint) || sentDedupKeys.has(c.dedupKey)) continue;

    const mapKey = `${c.sub.user_id}:${c.localYmd}`;
    if (c.kind === "meal" && c.slotId && loggedSlotsByUserDay.get(mapKey)?.has(c.slotId)) {
      continue;
    }

    let body = c.body;
    if (c.kind === "water") {
      const waterMl = waterByUserDay.get(mapKey) ?? 0;
      if (waterMl >= Math.max(1500, c.sub.water_goal_ml)) continue;
      body = `${(waterMl / 1000).toFixed(2)}L logged so far — grab a glass.`;
    }

    attemptedFetches++;
    const res = await sender(
      { endpoint: c.sub.endpoint, p256dh: c.sub.p256dh, auth: c.sub.auth },
      { title: c.title, body, tag: c.tag },
      vapid
    );

    if (res.gone) {
      goneEndpoints.add(c.sub.endpoint);
      writeStmts.push(
        env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?1").bind(c.sub.endpoint)
      );
      removed++;
    } else if (res.ok) {
      sentDedupKeys.add(c.dedupKey);
      writeStmts.push(
        env.DB.prepare("INSERT OR IGNORE INTO push_sent_log (dedup_key, sent_at_ms) VALUES (?1, ?2)").bind(
          c.dedupKey,
          nowMs
        )
      );
      sent++;
    }
  }

  await flushBatchedWrites(env.DB, writeStmts);
  await runMaintenancePruning(env.DB, nowMs);

  return { checked, sent, removed };
}
