import type { MealLog, WorkoutSession } from "@/types/db";
import { addDays, toLogicalDate } from "./date";

export interface HeatmapDay {
  date: string;
  workoutDone: boolean;
  proteinHit: boolean;
  level: 0 | 1 | 2 | 3; // 0 none, 1 protein OR workout, 2 workout only strong, 3 both!
}

export interface ConsistencySummary {
  workoutStreak: number;
  proteinStreak: number;
  combinedStreak: number;
  totalWorkoutsYear: number;
  proteinHitsYear: number;
  heatmap: HeatmapDay[];
}

export function computeConsistencySummary(input: {
  sessions: WorkoutSession[];
  mealLogs: MealLog[];
  proteinTargetG: number;
  todayLogicalDate?: string;
}): ConsistencySummary {
  const today = input.todayLogicalDate ?? toLogicalDate();
  const workoutDates = new Set<string>();
  for (const s of input.sessions) {
    if (s.deleted_at || s.status !== "completed") continue;
    workoutDates.add(toLogicalDate(new Date(s.ended_at ?? s.started_at)));
  }

  const dailyProtein = new Map<string, number>();
  for (const m of input.mealLogs) {
    if (m.deleted_at) continue;
    dailyProtein.set(m.logical_date, (dailyProtein.get(m.logical_date) ?? 0) + m.protein_g);
  }
  const proteinThreshold = Math.max(40, input.proteinTargetG * 0.9);
  const proteinDates = new Set<string>();
  for (const [date, g] of dailyProtein.entries()) {
    if (g >= proteinThreshold) proteinDates.add(date);
  }

  // Annual heatmap (last 364 days = 52 weeks × 7)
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

  const calcStreak = (pred: (date: string) => boolean) => {
    let streak = 0;
    // Allow today to still be in progress without breaking yesterday's streak
    let cursor = pred(today) ? today : addDays(today, -1);
    while (pred(cursor) && streak < 400) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    return streak;
  };

  return {
    workoutStreak: calcStreak((d) => workoutDates.has(d)),
    proteinStreak: calcStreak((d) => proteinDates.has(d)),
    combinedStreak: calcStreak((d) => workoutDates.has(d) || proteinDates.has(d)),
    totalWorkoutsYear,
    proteinHitsYear,
    heatmap,
  };
}
