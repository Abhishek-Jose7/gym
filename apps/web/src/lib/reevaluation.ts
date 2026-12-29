import { toLogicalDate } from "./date";
import { resolvePrimaryMuscle } from "./muscles";
import { estimate1RM, kgToDisplay } from "./units";
import type { Exercise, MuscleGroup, UnitSystem, WorkoutSession, WorkoutSet } from "@/types/db";

export type ReevalGroupKey = "push_core" | "pull_arms" | "legs_back";

export const ANATOMY_CHECKIN_MUSCLES: Array<{
  muscle: MuscleGroup;
  label: string;
  group: ReevalGroupKey;
}> = [
  { muscle: "upper_chest", label: "Upper Chest", group: "push_core" },
  { muscle: "mid_chest", label: "Mid Chest", group: "push_core" },
  { muscle: "lower_chest", label: "Lower Chest", group: "push_core" },
  { muscle: "front_delts", label: "Front Delt", group: "push_core" },
  { muscle: "side_delts", label: "Side Delt", group: "push_core" },
  { muscle: "triceps", label: "Triceps", group: "push_core" },
  { muscle: "abs", label: "Abs / Obliques", group: "push_core" },
  { muscle: "lats", label: "Lats", group: "pull_arms" },
  { muscle: "upper_back", label: "Upper Back", group: "pull_arms" },
  { muscle: "rear_delts", label: "Rear Delt", group: "pull_arms" },
  { muscle: "traps", label: "Traps", group: "pull_arms" },
  { muscle: "biceps", label: "Biceps", group: "pull_arms" },
  { muscle: "forearms", label: "Forearms", group: "pull_arms" },
  { muscle: "quads", label: "Quads", group: "legs_back" },
  { muscle: "hamstrings", label: "Hamstrings", group: "legs_back" },
  { muscle: "glutes", label: "Glutes", group: "legs_back" },
  { muscle: "adductors", label: "Adductors", group: "legs_back" },
  { muscle: "calves", label: "Calves", group: "legs_back" },
  { muscle: "lower_back", label: "Lower Back", group: "legs_back" },
];

export const REEVAL_GROUPS: Array<{ key: ReevalGroupKey; title: string; subtitle: string }> = [
  { key: "push_core", title: "Day A · Chest, Delts & Abs", subtitle: "7 muscles" },
  { key: "pull_arms", title: "Day B · Back, Traps & Arms", subtitle: "6 muscles" },
  { key: "legs_back", title: "Day C · Legs, Glutes & Lower Back", subtitle: "6 muscles" },
];

export interface ReevalLiftSuggestion {
  exercise: Exercise;
  muscle: MuscleGroup;
  muscleLabel: string;
  group: ReevalGroupKey;
  fromUserHistory: boolean;
  evaluatedThisCycle: boolean;
  sessionsLogged: number;
  suggestedWeightKg: number;
  suggestedWeightDisplay: number;
  previousBestE1rmDisplay: number;
  guidance: string;
}

export interface ReevalStatus {
  due: boolean;
  snoozed: boolean;
  sessionsLast30Days: number;
  targetSessions: number;
  daysSinceLastReeval: number | null;
  progressPct: number;
  evaluatedCount: number;
  totalAnatomyMuscles: number;
  suggestedLifts: ReevalLiftSuggestion[];
  reason: string;
}

const COMPOUND_PATTERNS = new Set([
  "squat",
  "hip_hinge",
  "horizontal_push",
  "incline_push",
  "decline_push",
  "vertical_push",
  "horizontal_pull",
  "vertical_pull",
]);

const MIN_DAYS_BETWEEN_REEVAL = 28;
const RECENT_PERF_WINDOW_MS = 60 * 86_400_000;

function isRealTrainingSession(s: WorkoutSession): boolean {
  return (
    !s.deleted_at &&
    s.status === "completed" &&
    !s.id.startsWith("calib-") &&
    !s.id.startsWith("csv-import-") &&
    !s.id.startsWith("rank-edit-")
  );
}

/**
 * Dynamic monthly Strength Check-In evaluator covering ALL 19 anatomy muscle groups.
 * - Target cadence scales dynamically with the user's own `weeklyGoalWorkouts * 4` (clamped 8–24).
 * - Prefers each muscle's most-logged recent exercise (last 60 days weighted higher).
 * - Fallback selection scores by equipment fit, compound biomechanics, and secondary-history overlap
 *   (never by string length).
 */
export function evaluateMonthlyReeval(input: {
  sessions: WorkoutSession[];
  sets: WorkoutSet[];
  exercises: Exercise[];
  equipmentProfile?: string[];
  weeklyGoalWorkouts?: number;
  lastReevalDate?: string | null;
  snoozeUntil?: string | null;
  unit?: UnitSystem;
  nowMs?: number;
}): ReevalStatus {
  const nowMs = input.nowMs ?? Date.now();
  const today = toLogicalDate(new Date(nowMs));
  const unit = input.unit ?? "kg";
  const thirtyDaysAgoMs = nowMs - 32 * 86_400_000;
  const recentPerfCutoffMs = nowMs - RECENT_PERF_WINDOW_MS;
  const targetSessions = Math.max(8, Math.min(24, Math.round((input.weeklyGoalWorkouts ?? 3) * 4)));
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));
  const equipment = input.equipmentProfile ?? [];

  const realSessions = input.sessions.filter(isRealTrainingSession);
  const recentSessions = realSessions.filter((s) => {
    const ms = Date.parse(s.ended_at ?? s.started_at);
    return Number.isFinite(ms) && ms >= thirtyDaysAgoMs;
  });

  const lastReevalMs = input.lastReevalDate ? Date.parse(input.lastReevalDate) : NaN;
  const daysSinceLastReeval = Number.isFinite(lastReevalMs)
    ? Math.max(0, Math.floor((nowMs - lastReevalMs) / 86_400_000))
    : null;

  const snoozed = Boolean(input.snoozeUntil && input.snoozeUntil > today);

  // Track muscles already evaluated in this 28-day cycle
  const recentReevalCutoffMs = nowMs - MIN_DAYS_BETWEEN_REEVAL * 86_400_000;
  const evaluatedMuscles = new Set<MuscleGroup>();
  const userEquipmentFreq = new Map<string, number>();

  const byMuscleHistory = new Map<
    MuscleGroup,
    Map<
      string,
      {
        ex: Exercise;
        sessionIds: Set<string>;
        recentSessions: number;
        bestRecentSet: WorkoutSet | null;
        bestRecentE1rmKg: number;
        bestAnySet: WorkoutSet | null;
        bestAnyE1rmKg: number;
      }
    >
  >();
  const realSessionIds = new Set(realSessions.map((s) => s.id));

  for (const s of input.sets) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
    const ms = Date.parse(s.completed_at);
    const ex = exMap.get(s.exercise_id);
    if (!ex || ex.deleted_at) continue;

    if (s.session_id.startsWith("reeval-") && Number.isFinite(ms) && ms >= recentReevalCutoffMs) {
      evaluatedMuscles.add(resolvePrimaryMuscle(ex));
    }

    if (s.is_spotted || !realSessionIds.has(s.session_id)) continue;
    userEquipmentFreq.set(ex.equipment, (userEquipmentFreq.get(ex.equipment) ?? 0) + 1);

    const muscle = resolvePrimaryMuscle(ex);
    let exBucket = byMuscleHistory.get(muscle);
    if (!exBucket) {
      exBucket = new Map();
      byMuscleHistory.set(muscle, exBucket);
    }
    const existing = exBucket.get(ex.id) ?? {
      ex,
      sessionIds: new Set<string>(),
      recentSessions: 0,
      bestRecentSet: null,
      bestRecentE1rmKg: 0,
      bestAnySet: null,
      bestAnyE1rmKg: 0,
    };
    const isNewSess = !existing.sessionIds.has(s.session_id);
    existing.sessionIds.add(s.session_id);
    const isRecent = Number.isFinite(ms) && ms >= recentPerfCutoffMs;
    if (isNewSess && isRecent) existing.recentSessions++;

    if (s.reps > 0) {
      const load = ex.load_type === "weighted_bw" ? s.added_weight_kg : s.weight_kg;
      const e1 = estimate1RM(load, s.reps);
      if (!existing.bestAnySet || e1 > existing.bestAnyE1rmKg) {
        existing.bestAnySet = s;
        existing.bestAnyE1rmKg = e1;
      }
      if (isRecent && (!existing.bestRecentSet || e1 > existing.bestRecentE1rmKg)) {
        existing.bestRecentSet = s;
        existing.bestRecentE1rmKg = e1;
      }
    }
    exBucket.set(ex.id, existing);
  }

  const pickFallbackForMuscle = (muscle: MuscleGroup): Exercise | null => {
    const matching = input.exercises.filter(
      (e) =>
        !e.deleted_at &&
        e.category !== "cardio" &&
        e.category !== "stretching" &&
        resolvePrimaryMuscle(e) === muscle
    );
    if (matching.length === 0) return null;
    const score = (e: Exercise) => {
      let s = 0;
      if (equipment.includes(e.equipment)) s += 20;
      s += Math.min(15, (userEquipmentFreq.get(e.equipment) ?? 0) * 2);
      if (COMPOUND_PATTERNS.has(e.movement_pattern)) s += 12;
      if (!e.is_unilateral) s += 4;
      if (e.level === "beginner" || e.level === "intermediate") s += 5;
      return s;
    };
    return [...matching].sort((a, b) => score(b) - score(a))[0];
  };

  const suggestedLifts: ReevalLiftSuggestion[] = [];
  for (const entry of ANATOMY_CHECKIN_MUSCLES) {
    const bucket = byMuscleHistory.get(entry.muscle);
    const topUserPick = bucket
      ? Array.from(bucket.values()).sort(
          (a, b) =>
            b.recentSessions * 2 + b.sessionIds.size - (a.recentSessions * 2 + a.sessionIds.size) ||
            b.bestRecentE1rmKg - a.bestRecentE1rmKg
        )[0]
      : undefined;

    if (topUserPick) {
      // Anchor target dynamically to recent (60-day) performance when available
      const refSet = topUserPick.bestRecentSet ?? topUserPick.bestAnySet;
      const refE1rm = topUserPick.bestRecentE1rmKg > 0 ? topUserPick.bestRecentE1rmKg : topUserPick.bestAnyE1rmKg;
      const rawBestKg =
        refSet && topUserPick.ex.load_type === "weighted_bw"
          ? refSet.added_weight_kg
          : refSet?.weight_kg ?? 0;
      const suggestedKg = Math.max(0, Math.round(rawBestKg * 2) / 2);
      const suggestedDisp = kgToDisplay(suggestedKg, unit);
      const prevE1rmDisp = Math.round(kgToDisplay(refE1rm, unit) * 10) / 10;

      suggestedLifts.push({
        exercise: topUserPick.ex,
        muscle: entry.muscle,
        muscleLabel: entry.label,
        group: entry.group,
        fromUserHistory: true,
        evaluatedThisCycle: evaluatedMuscles.has(entry.muscle),
        sessionsLogged: topUserPick.sessionIds.size,
        suggestedWeightKg: suggestedKg,
        suggestedWeightDisplay: suggestedDisp,
        previousBestE1rmDisplay: prevE1rmDisp,
        guidance:
          topUserPick.ex.load_type === "bodyweight"
            ? "After 2 warm-ups, do 1 controlled max-rep set."
            : suggestedDisp > 0
              ? `Top set at ${suggestedDisp} ${unit} for max clean reps (stop if form breaks).`
              : "Work up to 1 challenging 6–10 rep top set.",
      });
    } else {
      const fallback = pickFallbackForMuscle(entry.muscle);
      if (!fallback) continue;
      suggestedLifts.push({
        exercise: fallback,
        muscle: entry.muscle,
        muscleLabel: entry.label,
        group: entry.group,
        fromUserHistory: false,
        evaluatedThisCycle: evaluatedMuscles.has(entry.muscle),
        sessionsLogged: 0,
        suggestedWeightKg: 0,
        suggestedWeightDisplay: 0,
        previousBestE1rmDisplay: 0,
        guidance: "Baseline check — pick a controlled weight for 1 clean 8–12 rep top set.",
      });
    }
  }

  const sessionsLast30Days = recentSessions.length;
  const progressPct = Math.min(100, Math.round((sessionsLast30Days / targetSessions) * 100));
  const enoughTimeElapsed = daysSinceLastReeval === null || daysSinceLastReeval >= MIN_DAYS_BETWEEN_REEVAL;
  const evaluatedCount = ANATOMY_CHECKIN_MUSCLES.filter((m) => evaluatedMuscles.has(m.muscle)).length;
  const allCompleteThisCycle = evaluatedCount >= ANATOMY_CHECKIN_MUSCLES.length;
  const due = !snoozed && enoughTimeElapsed && !allCompleteThisCycle && sessionsLast30Days >= targetSessions;

  let reason: string;
  if (allCompleteThisCycle) {
    reason = `All ${ANATOMY_CHECKIN_MUSCLES.length} muscle groups checked in this cycle — ranks refreshed!`;
  } else if (due) {
    reason = `You logged ${sessionsLast30Days} workouts this month — test all ${ANATOMY_CHECKIN_MUSCLES.length} muscles across 3 quick days.`;
  } else if (!enoughTimeElapsed && daysSinceLastReeval !== null) {
    reason = `Next full-body check-in unlocks in ${MIN_DAYS_BETWEEN_REEVAL - daysSinceLastReeval} days.`;
  } else if (sessionsLast30Days < targetSessions) {
    reason = `Log ${targetSessions - sessionsLast30Days} more workouts this month (based on your weekly goal) to unlock your check-in.`;
  } else {
    reason = `Snoozed until ${input.snoozeUntil}.`;
  }

  return {
    due,
    snoozed,
    sessionsLast30Days,
    targetSessions,
    daysSinceLastReeval,
    progressPct,
    evaluatedCount,
    totalAnatomyMuscles: ANATOMY_CHECKIN_MUSCLES.length,
    suggestedLifts,
    reason,
  };
}
