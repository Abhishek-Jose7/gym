import { toLogicalDate } from "./date";
import { effectiveLoadKg, kgToDisplay } from "./units";
import type { BodyMetric, Exercise, MealLog, UnitSystem, WorkoutSession, WorkoutSet } from "@/types/db";

export type BadgeCategory = "training" | "strength" | "consistency" | "nutrition";
export type BadgeTier = "bronze" | "silver" | "gold" | "platinum";
export type BadgeIconKey =
  | "dumbbell"
  | "flame"
  | "trophy"
  | "target"
  | "shield"
  | "crown"
  | "droplets"
  | "utensils"
  | "check_circle"
  | "zap"
  | "trending_up"
  | "calendar";

export interface BadgeStatus {
  id: string;
  title: string;
  desc: string;
  category: BadgeCategory;
  tier: BadgeTier;
  icon: BadgeIconKey;
  unlocked: boolean;
  progressCurrent: number;
  progressTarget: number;
  progressPct: number;
  progressLabel: string;
}

export const BADGE_TIER_STYLES: Record<
  BadgeTier,
  { border: string; bg: string; color: string; label: string }
> = {
  bronze: {
    border: "rgba(217, 119, 6, 0.45)",
    bg: "rgba(217, 119, 6, 0.14)",
    color: "#F59E0B",
    label: "Bronze",
  },
  silver: {
    border: "rgba(203, 213, 225, 0.45)",
    bg: "rgba(203, 213, 225, 0.12)",
    color: "#E2E8F0",
    label: "Silver",
  },
  gold: {
    border: "rgba(16, 185, 129, 0.50)",
    bg: "rgba(16, 185, 129, 0.15)",
    color: "#10B981",
    label: "Gold",
  },
  platinum: {
    border: "rgba(34, 211, 238, 0.55)",
    bg: "rgba(34, 211, 238, 0.14)",
    color: "#22D3EE",
    label: "Platinum",
  },
};

function makeBadge(
  def: Omit<BadgeStatus, "unlocked" | "progressCurrent" | "progressTarget" | "progressPct" | "progressLabel">,
  current: number,
  target: number,
  unitLabel: string
): BadgeStatus {
  const safeTarget = Math.max(1, target);
  const clamped = Math.max(0, Math.min(safeTarget, current));
  return {
    ...def,
    unlocked: current >= safeTarget,
    progressCurrent: clamped,
    progressTarget: safeTarget,
    progressPct: Math.round((clamped / safeTarget) * 100),
    progressLabel:
      current >= safeTarget
        ? `${safeTarget.toLocaleString()} ${unitLabel} ✓`
        : `${Math.floor(current).toLocaleString()} / ${safeTarget.toLocaleString()} ${unitLabel}`,
  };
}

/**
 * Deterministic catalog of 20 pre-defined achievement badges computed solely
 * from the user's real logs (zero AI-generated badges, zero fake unlocks).
 */
export function computeAllBadges(input: {
  sessions: WorkoutSession[];
  sets: WorkoutSet[];
  exercises: Exercise[];
  mealLogs: MealLog[];
  bodyMetrics: BodyMetric[];
  proteinTargetG: number;
  waterGoalMl?: number;
  weeklyGoalStreak: number;
  overallScore?: number;
  symmetryScore?: number;
  musclesAtCPlus?: number;
  musclesAtAPlus?: number;
  unit?: UnitSystem;
  bodyWeightKg?: number;
}): BadgeStatus[] {
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));
  const bwKg = input.bodyWeightKg ?? 75;
  const unit = input.unit ?? "kg";
  const waterGoal = Math.max(1500, input.waterGoalMl ?? 2500);

  // Exclude calibration / csv-import / rank-edit utility records from workout counts
  const realSessions = input.sessions.filter(
    (s) =>
      !s.deleted_at &&
      s.status === "completed" &&
      !s.id.startsWith("calib-") &&
      !s.id.startsWith("csv-import-") &&
      !s.id.startsWith("rank-edit-")
  );
  const reevalSessions = realSessions.filter((s) => s.id.startsWith("reeval-"));

  const setsBySession = new Map<string, WorkoutSet[]>();
  let totalPrs = 0;
  let totalVolumeKg = 0;
  for (const s of input.sets) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
    const arr = setsBySession.get(s.session_id) ?? [];
    arr.push(s);
    setsBySession.set(s.session_id, arr);
    if (s.is_pr && !s.is_spotted) totalPrs++;
    const ex = exMap.get(s.exercise_id);
    if (s.reps > 0) {
      totalVolumeKg += effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, bwKg) * s.reps;
    }
  }

  let bestSessionVolumeKg = 0;
  for (const sess of realSessions) {
    const sessSets = setsBySession.get(sess.id) ?? [];
    let vol = 0;
    for (const s of sessSets) {
      const ex = exMap.get(s.exercise_id);
      if (s.reps > 0) {
        vol += effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, bwKg) * s.reps;
      }
    }
    if (vol > bestSessionVolumeKg) bestSessionVolumeKg = vol;
  }

  // Nutrition & hydration days
  const realMeals = input.mealLogs.filter((m) => !m.deleted_at && m.source !== "pending_ai");
  const mealDates = new Set(realMeals.map((m) => m.logical_date));
  const proteinByDay = new Map<string, number>();
  for (const m of realMeals) {
    proteinByDay.set(m.logical_date, (proteinByDay.get(m.logical_date) ?? 0) + m.protein_g);
  }
  const proteinGoalDays = Array.from(proteinByDay.values()).filter(
    (p) => p >= Math.max(40, input.proteinTargetG * 0.9)
  ).length;
  const waterGoalDays = input.bodyMetrics.filter(
    (bm) => !bm.deleted_at && (bm.water_ml ?? 0) >= waterGoal
  ).length;
  const weighInDays = input.bodyMetrics.filter(
    (bm) => !bm.deleted_at && bm.weight_kg !== null && bm.weight_kg > 20
  ).length;

  const heavyTargetDisp = unit === "lb" ? 11000 : 5000;
  const tenTonTargetDisp = unit === "lb" ? 22000 : 10000;
  const lifetimeTargetDisp = unit === "lb" ? 220000 : 100000;
  const bestSessDisp = Math.round(kgToDisplay(bestSessionVolumeKg, unit));
  const totalVolDisp = Math.round(kgToDisplay(totalVolumeKg, unit));

  return [
    // TRAINING (6)
    makeBadge(
      { id: "first_workout", title: "Day One", desc: "Complete your first workout", category: "training", tier: "bronze", icon: "dumbbell" },
      realSessions.length,
      1,
      "workout"
    ),
    makeBadge(
      { id: "five_workouts", title: "Building Momentum", desc: "Finish 5 real workouts", category: "training", tier: "bronze", icon: "flame" },
      realSessions.length,
      5,
      "workouts"
    ),
    makeBadge(
      { id: "twentyfive_workouts", title: "Locked In", desc: "Finish 25 workouts", category: "training", tier: "silver", icon: "shield" },
      realSessions.length,
      25,
      "workouts"
    ),
    makeBadge(
      { id: "fifty_workouts", title: "Iron Regular", desc: "Finish 50 workouts", category: "training", tier: "gold", icon: "crown" },
      realSessions.length,
      50,
      "workouts"
    ),
    makeBadge(
      { id: "century_workouts", title: "Century Club", desc: "Finish 100 workouts", category: "training", tier: "platinum", icon: "crown" },
      realSessions.length,
      100,
      "workouts"
    ),
    makeBadge(
      {
        id: "heavy_session",
        title: "Heavy Day",
        desc: `Lift ${heavyTargetDisp.toLocaleString()} ${unit} total in one session`,
        category: "training",
        tier: "silver",
        icon: "zap",
      },
      bestSessDisp,
      heavyTargetDisp,
      unit
    ),
    makeBadge(
      {
        id: "ten_ton_session",
        title: "Iron Storm",
        desc: `Lift ${tenTonTargetDisp.toLocaleString()} ${unit} total in one session`,
        category: "training",
        tier: "gold",
        icon: "zap",
      },
      bestSessDisp,
      tenTonTargetDisp,
      unit
    ),
    makeBadge(
      {
        id: "lifetime_volume",
        title: "100-Ton Club",
        desc: `Lift ${lifetimeTargetDisp.toLocaleString()} ${unit} total across all logs`,
        category: "training",
        tier: "platinum",
        icon: "trending_up",
      },
      totalVolDisp,
      lifetimeTargetDisp,
      unit
    ),

    // STRENGTH & RANKS (5)
    makeBadge(
      { id: "first_pr", title: "First PR", desc: "Set your first unassisted personal record", category: "strength", tier: "bronze", icon: "trophy" },
      totalPrs,
      1,
      "PR"
    ),
    makeBadge(
      { id: "ten_prs", title: "PR Hunter", desc: "Log 10 personal records", category: "strength", tier: "silver", icon: "trophy" },
      totalPrs,
      10,
      "PRs"
    ),
    makeBadge(
      { id: "c_rank_club", title: "C-Rank Club", desc: "Bring 3+ muscle groups to Rank C", category: "strength", tier: "silver", icon: "target" },
      input.musclesAtCPlus ?? 0,
      3,
      "muscles"
    ),
    makeBadge(
      { id: "balanced_build", title: "Balanced Build", desc: "Reach Balance 75+ with Overall Rank D+", category: "strength", tier: "gold", icon: "shield" },
      (input.overallScore ?? 0) >= 28 ? (input.symmetryScore ?? 0) : 0,
      75,
      "balance"
    ),
    makeBadge(
      { id: "a_rank_peak", title: "Rank A Peak", desc: "Push any muscle group to Rank A or higher", category: "strength", tier: "platinum", icon: "crown" },
      input.musclesAtAPlus ?? 0,
      1,
      "muscle"
    ),
    makeBadge(
      { id: "first_reeval", title: "Check-In Complete", desc: "Finish a Monthly Strength Check-In", category: "strength", tier: "gold", icon: "check_circle" },
      reevalSessions.length,
      1,
      "check-in"
    ),

    // CONSISTENCY (3)
    makeBadge(
      { id: "streak_2w", title: "2-Week Rhythm", desc: "Hit your weekly workout goal 2 weeks in a row", category: "consistency", tier: "bronze", icon: "calendar" },
      input.weeklyGoalStreak,
      2,
      "weeks"
    ),
    makeBadge(
      { id: "streak_4w", title: "Consistent Month", desc: "Hit your weekly workout goal 4 weeks in a row", category: "consistency", tier: "gold", icon: "calendar" },
      input.weeklyGoalStreak,
      4,
      "weeks"
    ),
    makeBadge(
      { id: "streak_12w", title: "Unshakeable", desc: "Hit your weekly workout goal 12 weeks straight", category: "consistency", tier: "platinum", icon: "flame" },
      input.weeklyGoalStreak,
      12,
      "weeks"
    ),

    // NUTRITION & HYDRATION (3)
    makeBadge(
      { id: "first_meal", title: "First Log", desc: "Log your first meal", category: "nutrition", tier: "bronze", icon: "utensils" },
      realMeals.length,
      1,
      "meal"
    ),
    makeBadge(
      { id: "meal_7d", title: "Weekly Tracker", desc: "Log meals on 7 different days", category: "nutrition", tier: "silver", icon: "utensils" },
      mealDates.size,
      7,
      "days"
    ),
    makeBadge(
      { id: "protein_pro", title: "Protein Pro", desc: "Hit 90%+ of your protein goal on 5 days", category: "nutrition", tier: "gold", icon: "check_circle" },
      proteinGoalDays,
      5,
      "days"
    ),
    makeBadge(
      { id: "hydration_7d", title: "Hydration Habit", desc: `Hit ${(waterGoal / 1000).toFixed(1)}L water on 7 days`, category: "nutrition", tier: "silver", icon: "droplets" },
      waterGoalDays,
      7,
      "days"
    ),
    makeBadge(
      { id: "weighin_7d", title: "Trend Watcher", desc: "Log your bodyweight on 7 days", category: "consistency", tier: "bronze", icon: "trending_up" },
      weighInDays,
      7,
      "days"
    ),
  ];
}

export function getUnlockedBadgeIds(badges: BadgeStatus[]): Set<string> {
  return new Set(badges.filter((b) => b.unlocked).map((b) => b.id));
}

export function todayStamp(): string {
  return toLogicalDate();
}
