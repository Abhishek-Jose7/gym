import type { MealLog, WorkoutSession } from "@/types/db";
import { addDays, parseLogicalDate, toLogicalDate } from "./date";

export interface HeatmapDay {
  date: string;
  workoutDone: boolean;
  proteinHit: boolean;
  level: 0 | 1 | 2 | 3;
}

export interface ConsistencySummary {
  workoutStreak: number; // Kept for backwards compatibility (now weekly goal streak!)
  weeklyGoalStreak: number;
  workoutsThisWeek: number;
  weeklyGoalTarget: number;
  paused: boolean;
  proteinStreak: number;
  combinedStreak: number;
  totalWorkoutsYear: number;
  proteinHitsYear: number;
  heatmap: HeatmapDay[];
}

function startOfWeekLogical(logicalDate: string): string {
  const d = parseLogicalDate(logicalDate);
  // Monday-start week
  const dow = d.getDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDays(logicalDate, diff);
}

/**
 * Replaces fragile daily streaks with Weekly Goal Streaks (e.g. hit 4 workouts/week)
 * paired with Pause / Sick Mode so illness, travel, or exams freeze streaks fairly.
 */
export function computeConsistencySummary(input: {
  sessions: WorkoutSession[];
  mealLogs: MealLog[];
  proteinTargetG: number;
  weeklyGoalTarget?: number;
  pauseMode?: boolean;
  todayLogicalDate?: string;
}): ConsistencySummary {
  const today = input.todayLogicalDate ?? toLogicalDate();
  const weeklyGoalTarget = Math.max(1, Math.min(7, input.weeklyGoalTarget ?? 4));
  const pauseMode = Boolean(input.pauseMode);

  const workoutDates = new Set<string>();
  const workoutCountByWeek = new Map<string, number>();

  for (const s of input.sessions) {
    if (s.deleted_at || s.status !== "completed") continue;
    const dStr = toLogicalDate(new Date(s.ended_at ?? s.started_at));
    workoutDates.add(dStr);
    const weekKey = startOfWeekLogical(dStr);
    workoutCountByWeek.set(weekKey, (workoutCountByWeek.get(weekKey) ?? 0) + 1);
  }

  const dailyProtein = new Map<string, number>();
  for (const m of input.mealLogs) {
    if (m.deleted_at || m.source === "pending_ai") continue;
    dailyProtein.set(m.logical_date, (dailyProtein.get(m.logical_date) ?? 0) + m.protein_g);
  }
  const proteinThreshold = Math.max(40, input.proteinTargetG * 0.9);
  const proteinDates = new Set<string>();
  for (const [date, g] of dailyProtein.entries()) {
    if (g >= proteinThreshold) proteinDates.add(date);
  }

  const heatmap: HeatmapDay[] = [];
  let totalWorkoutsYear = 0;
  let proteinHitsYear = 0;
  for (let i = 363; i >= 0; i--) {
    const date = addDays(today, -i);
    const w = workoutDates.has(date);
    const p = proteinDates.has(date);
    if (w) totalWorkoutsYear++;
    if (p) proteinHitsYear++;
    const level: 0 | 1 | 2 | 3 = w && p ? 3 : w ? 2 : p ? 1 : 0;
    heatmap.push({ date, workoutDone: w, proteinHit: p, level });
  }

  // Weekly goal streak (counts consecutive weeks meeting target; current week counts once met without breaking if in progress)
  const thisWeek = startOfWeekLogical(today);
  const workoutsThisWeek = workoutCountByWeek.get(thisWeek) ?? 0;
  let weeklyGoalStreak = workoutsThisWeek >= weeklyGoalTarget ? 1 : 0;
  let cursorWeek = addDays(thisWeek, -7);
  for (let w = 0; w < 52; w++) {
    const count = workoutCountByWeek.get(cursorWeek) ?? 0;
    if (count >= weeklyGoalTarget) {
      weeklyGoalStreak++;
      cursorWeek = addDays(cursorWeek, -7);
    } else if (pauseMode && w < 4) {
      // Pause mode freezes streaks across illness/travel/exam weeks without resetting
      cursorWeek = addDays(cursorWeek, -7);
    } else {
      break;
    }
  }

  const calcProteinStreak = () => {
    let streak = 0;
    let cursor = proteinDates.has(today) ? today : addDays(today, -1);
    let skippedForPause = 0;
    while (streak < 400) {
      if (proteinDates.has(cursor)) {
        streak++;
        cursor = addDays(cursor, -1);
      } else if (pauseMode && skippedForPause < 28) {
        skippedForPause++;
        cursor = addDays(cursor, -1);
      } else {
        break;
      }
    }
    return streak;
  };

  const proteinStreak = calcProteinStreak();

  return {
    workoutStreak: weeklyGoalStreak,
    weeklyGoalStreak,
    workoutsThisWeek,
    weeklyGoalTarget,
    paused: pauseMode,
    proteinStreak,
    combinedStreak: Math.max(weeklyGoalStreak, proteinStreak),
    totalWorkoutsYear,
    proteinHitsYear,
    heatmap,
  };
}
