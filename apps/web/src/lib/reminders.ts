import { toLogicalDate } from "./date";
import { DEFAULT_MEAL_TIMES } from "./defaults";
import type { MealLog, MealSlot, UserProfile } from "@/types/db";

export const ALL_MEAL_SLOTS: readonly MealSlot[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
  "pre_workout",
  "post_workout",
];

const VALID_MEAL_SLOT_SET = new Set<string>(ALL_MEAL_SLOTS);

export interface MealTimeSlot {
  id: string;
  label: string;
  time: string; // "HH:MM"
  enabled: boolean;
}

export interface DueReminder {
  key: string; // unique per day & slot so it fires once only
  tag: string; // unified OS notification tag matching Web Push sender
  kind: "meal" | "water";
  title: string;
  body: string;
}

const WATER_WINDOW_MIN = 35;
const MEAL_WINDOW_MIN = 45;
const RECENT_WATER_COOLDOWN_MS = 90 * 60_000;
const RECENT_MEAL_COOLDOWN_MS = 90 * 60_000;

export function getEffectiveMealTimes(profile: UserProfile): MealTimeSlot[] {
  return profile.meal_times && profile.meal_times.length > 0 ? profile.meal_times : DEFAULT_MEAL_TIMES;
}

/**
 * Dynamic daily hydration target derived from bodyweight (~35 ml/kg) and activity level.
 */
export function getRecommendedWaterGoalMl(
  bodyWeightKg: number,
  activityLevel: UserProfile["activity_level"] = "moderate"
): number {
  const safeBw = bodyWeightKg > 30 ? bodyWeightKg : 75;
  const bonus =
    activityLevel === "athlete" ? 600 : activityLevel === "active" ? 450 : activityLevel === "moderate" ? 250 : 0;
  return Math.max(1800, Math.min(5000, Math.round((safeBw * 35 + bonus) / 250) * 250));
}

function parseHHMM(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Dynamically spaces up to 4 hydration checkpoints across the user's OWN waking meal window
 * (derived from their enabled meal times instead of hardcoded clock hours).
 */
export function computeDynamicWaterCheckpoints(mealTimes: MealTimeSlot[]): number[] {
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

function wrapMinutesDiff(a: number, b: number): number {
  const diff = Math.abs(a - b);
  return Math.min(diff, 1440 - diff);
}

/**
 * Dynamically picks the most likely meal slot using the user's OWN configured meal schedule
 * and which slots have already been logged today (no hardcoded 3 PM -> snack cutoffs).
 */
export function inferDefaultMealSlot(input: {
  profile: UserProfile;
  todayMeals: MealLog[];
  nowDate?: Date;
}): MealSlot {
  const now = input.nowDate ?? new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const scheduled = getEffectiveMealTimes(input.profile)
    .filter((m) => m.enabled && VALID_MEAL_SLOT_SET.has(m.id.toLowerCase()))
    .map((m) => {
      const min = parseHHMM(m.time);
      return min === null ? null : { slot: m.id.toLowerCase() as MealSlot, min };
    })
    .filter((v): v is { slot: MealSlot; min: number } => v !== null)
    .sort((a, b) => a.min - b.min);

  const loggedSlots = new Set<MealSlot>();
  for (const m of input.todayMeals) {
    if (!m.deleted_at) loggedSlots.add(m.meal_slot);
  }

  if (scheduled.length === 0) {
    if (nowMin < 11 * 60 && !loggedSlots.has("breakfast")) return "breakfast";
    if (nowMin < 17 * 60 && !loggedSlots.has("lunch")) return "lunch";
    if (!loggedSlots.has("dinner")) return "dinner";
    return "snack";
  }

  const withDist = scheduled
    .map((entry) => ({ ...entry, dist: wrapMinutesDiff(nowMin, entry.min) }))
    .sort((a, b) => a.dist - b.dist);
  const nearest = withDist[0];

  // Closest scheduled meal isn't logged yet -> pick it (e.g., 3:50 PM with no lunch logged -> lunch)
  if (!loggedSlots.has(nearest.slot)) {
    return nearest.slot;
  }

  // Otherwise, if another scheduled meal is coming up soon (within 2h) and unlogged, pick it
  const nearbyUnlogged = withDist.find((entry) => !loggedSlots.has(entry.slot) && entry.dist <= 120);
  if (nearbyUnlogged) return nearbyUnlogged.slot;

  // Within an hour of the nearest scheduled slot (e.g., logging a second plate), keep that slot
  if (nearest.slot === "snack" || nearest.dist <= 60) {
    return nearest.slot;
  }

  // Clearly between already-logged main meals -> snack
  return "snack";
}

function sentStorageKey(dateStr: string): string {
  return `lockin_reminders_sent_${dateStr}`;
}

export function getSentReminderKeys(dateStr: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(sentStorageKey(dateStr));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function markReminderSent(dateStr: string, key: string): void {
  if (typeof window === "undefined") return;
  try {
    const s = getSentReminderKeys(dateStr);
    s.add(key);
    window.localStorage.setItem(sentStorageKey(dateStr), JSON.stringify(Array.from(s)));
  } catch {
    // ignore storage errors
  }
}

export function recordWaterLoggedNow(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem("lockin_last_water_ms", String(Date.now()));
  } catch {
    // ignore
  }
}

function getLastWaterMs(): number {
  if (typeof window === "undefined") return 0;
  try {
    return Number(window.localStorage.getItem("lockin_last_water_ms") || 0) || 0;
  } catch {
    return 0;
  }
}

/**
 * Pure dynamic reminder evaluator returning at most ONE due gentle reminder right now.
 * Hydration window & goal adapt dynamically to the user's meal schedule and bodyweight.
 */
export function evaluateDueReminder(input: {
  profile: UserProfile;
  todayMeals: MealLog[];
  todayWaterMl: number;
  sentKeys: Set<string>;
  bodyWeightKg?: number;
  nowDate?: Date;
  lastWaterMs?: number;
}): DueReminder | null {
  const now = input.nowDate ?? new Date();
  const dateStr = toLogicalDate(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowMs = now.getTime();
  const mealTimes = getEffectiveMealTimes(input.profile);

  // 1. Meal time reminders (once per enabled meal slot per day)
  if (input.profile.meal_reminders_enabled) {
    const latestMealMs = input.todayMeals
      .filter((m) => !m.deleted_at)
      .reduce((mx, m) => Math.max(mx, Date.parse(m.logged_at) || 0), 0);

    for (const slot of mealTimes) {
      if (!slot.enabled) continue;
      const targetMin = parseHHMM(slot.time);
      if (targetMin === null) continue;
      if (nowMin < targetMin || nowMin > targetMin + MEAL_WINDOW_MIN) continue;

      const key = `${dateStr}:meal:${slot.id}`;
      if (input.sentKeys.has(key)) continue;

      const slotMatch = input.todayMeals.some(
        (m) => !m.deleted_at && m.meal_slot.toLowerCase() === slot.id.toLowerCase()
      );
      if (slotMatch || (latestMealMs > 0 && nowMs - latestMealMs < RECENT_MEAL_COOLDOWN_MS)) {
        continue;
      }

      return {
        key,
        tag: `lockin-meal-${slot.id}`,
        kind: "meal",
        title: `${slot.label} time`,
        body: "Tap to snap or log your meal so your day stays on track.",
      };
    }
  }

  // 2. Dynamic gentle water reminders (max 4/day spaced across user's meal window)
  if (input.profile.water_reminders_enabled) {
    const waterGoal = Math.max(
      1500,
      input.profile.water_goal_ml ?? getRecommendedWaterGoalMl(input.bodyWeightKg ?? 75, input.profile.activity_level)
    );
    if (input.todayWaterMl < waterGoal) {
      const lastWater = input.lastWaterMs ?? getLastWaterMs();
      const waterCountSent = Array.from(input.sentKeys).filter((k) =>
        k.startsWith(`${dateStr}:water:`)
      ).length;

      if (waterCountSent < 4 && (lastWater === 0 || nowMs - lastWater >= RECENT_WATER_COOLDOWN_MS)) {
        const checkpoints = computeDynamicWaterCheckpoints(mealTimes);
        for (const cp of checkpoints) {
          if (nowMin < cp || nowMin > cp + WATER_WINDOW_MIN) continue;
          const key = `${dateStr}:water:${cp}`;
          if (input.sentKeys.has(key)) continue;
          const leftL = Math.max(0.25, (waterGoal - input.todayWaterMl) / 1000).toFixed(1);
          return {
            key,
            tag: "lockin-water",
            kind: "water",
            title: "Hydration check",
            body: `Grab a glass of water (~${leftL} L left today).`,
          };
        }
      }
    }
  }

  return null;
}

export async function dispatchLocalNotification(
  title: string,
  body: string,
  tag: string
): Promise<"os" | "fallback"> {
  if (typeof window === "undefined" || !("Notification" in window)) return "fallback";
  if (Notification.permission !== "granted") return "fallback";
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.showNotification) {
        await reg.showNotification(title, {
          body,
          tag,
          icon: "/icons/icon-192.png?v=2",
          badge: "/icons/icon-192.png?v=2",
        });
        return "os";
      }
    }
    new Notification(title, { body, tag, icon: "/icons/icon-192.png?v=2" });
    return "os";
  } catch {
    return "fallback";
  }
}
