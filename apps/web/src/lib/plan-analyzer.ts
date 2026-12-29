import { isContraindicatedByInjury } from "./fatigue-engine";
import { formatMuscleLabel, resolvePrimaryMuscle, resolveSecondaryMuscles } from "./muscles";
import type { Exercise, MuscleGroup } from "@/types/db";

export interface PlanGapSuggestion {
  muscle: MuscleGroup;
  reason: string;
  suggestedExercises: Exercise[];
}

export interface SessionPlanAnalysis {
  coveredMuscles: MuscleGroup[];
  missingMuscles: MuscleGroup[];
  undertrainedMuscles: MuscleGroup[];
  redundancies: string[];
  balanceNote: string;
  gaps: PlanGapSuggestion[];
  score: number; // 0..100
}

const SMALL_MUSCLES = new Set<MuscleGroup>(["forearms", "calves", "abs", "rear_delts", "traps", "adductors"]);

/**
 * Honest offline workout plan analyzer.
 * Fixes inflated 100/100 scores when a user only adds 1 bicep + 1 tricep exercise:
 *   - Only DIRECT exercises count as full coverage (indirect secondary work counts as 0.25 partial credit).
 *   - Focused days expect multiple angles/exercises per major muscle (e.g. 2 bicep + 2 tricep on an Arms day).
 *   - Plain everyday English copy with zero technical jargon.
 */
export function analyzeSessionPlan(input: {
  targetMuscles: MuscleGroup[];
  plannedExercises: Exercise[];
  library: Exercise[];
  equipmentProfile: string[];
  injuries: string[];
}): SessionPlanAnalysis {
  const { targetMuscles, plannedExercises, library, equipmentProfile, injuries } = input;
  const directCounts = new Map<MuscleGroup, number>();
  const indirectCounts = new Map<MuscleGroup, number>();
  const patternBuckets = new Map<string, string[]>();

  let pushCount = 0;
  let pullCount = 0;

  for (const ex of plannedExercises) {
    const primary = resolvePrimaryMuscle(ex);
    directCounts.set(primary, (directCounts.get(primary) ?? 0) + 1);
    for (const sec of resolveSecondaryMuscles(ex)) {
      indirectCounts.set(sec, (indirectCounts.get(sec) ?? 0) + 1);
    }

    const pKey = `${primary}:${ex.movement_pattern}`;
    const list = patternBuckets.get(pKey) ?? [];
    list.push(ex.name);
    patternBuckets.set(pKey, list);

    if (/push/.test(ex.movement_pattern)) pushCount++;
    if (/pull/.test(ex.movement_pattern)) pullCount++;
  }

  const allMentioned = new Set<MuscleGroup>([
    ...Array.from(directCounts.keys()),
    ...Array.from(indirectCounts.keys()),
  ]);
  const effectiveTargets = targetMuscles.length > 0 ? targetMuscles : Array.from(directCounts.keys());

  // Determine how many direct exercises are ideal per muscle for today's focus
  const isFocusedDay = effectiveTargets.length > 0 && effectiveTargets.length <= 3;
  const targetDirectNeeded = (m: MuscleGroup) => {
    if (SMALL_MUSCLES.has(m)) return 1;
    return isFocusedDay ? 2 : 1;
  };

  const missingMuscles: MuscleGroup[] = [];
  const undertrainedMuscles: MuscleGroup[] = [];
  const coveredMuscles: MuscleGroup[] = [];

  let totalRequiredUnits = 0;
  let earnedUnits = 0;

  for (const m of effectiveTargets) {
    const req = targetDirectNeeded(m);
    const dir = directCounts.get(m) ?? 0;
    const ind = indirectCounts.get(m) ?? 0;
    totalRequiredUnits += req;

    if (dir >= req) {
      coveredMuscles.push(m);
      earnedUnits += req;
    } else if (dir === 0) {
      missingMuscles.push(m);
      // Indirect secondary work only earns a tiny 0.25 partial credit (never marks forearm/tricep fully done!)
      if (ind > 0) earnedUnits += 0.25;
    } else {
      undertrainedMuscles.push(m);
      earnedUnits += dir;
    }
  }

  const redundancies: string[] = [];
  for (const [key, names] of patternBuckets.entries()) {
    if (names.length >= 2 && !/core|cardio|mobility/.test(key)) {
      const [m] = key.split(":");
      redundancies.push(
        `${names.join(" and ")} work ${formatMuscleLabel(m as MuscleGroup)} in the same way — swapping one hits a second angle.`
      );
    }
  }

  const eqSet = new Set(
    (equipmentProfile.length ? equipmentProfile : ["barbell", "dumbbell", "cable", "machine", "bodyweight"]).map(
      (e) => e.toLowerCase()
    )
  );
  const alreadyIds = new Set(plannedExercises.map((e) => e.id));

  const pickSuggestions = (muscle: MuscleGroup) =>
    library
      .filter((ex) => {
        if (ex.deleted_at || alreadyIds.has(ex.id)) return false;
        if (ex.category === "cardio" || ex.category === "stretching") return false;
        if (resolvePrimaryMuscle(ex) !== muscle) return false;
        if (!eqSet.has(ex.equipment.toLowerCase()) && ex.equipment !== "bodyweight") return false;
        if (isContraindicatedByInjury(ex, injuries)) return false;
        return true;
      })
      .sort((a, b) => {
        const rank = (e: Exercise) =>
          e.id.startsWith("lockin-") ? 0 : e.equipment === "cable" || e.equipment === "machine" ? 1 : 2;
        return rank(a) - rank(b);
      })
      .slice(0, 3);

  const gaps: PlanGapSuggestion[] = [
    ...missingMuscles.map((muscle) => ({
      muscle,
      reason:
        (indirectCounts.get(muscle) ?? 0) > 0
          ? `Only lightly hit indirectly — add a direct ${formatMuscleLabel(muscle)} exercise.`
          : `Nothing planned for ${formatMuscleLabel(muscle)} yet.`,
      suggestedExercises: pickSuggestions(muscle),
    })),
    ...undertrainedMuscles.map((muscle) => ({
      muscle,
      reason: `Only ${directCounts.get(muscle)} exercise planned — add a second angle for fuller ${formatMuscleLabel(muscle)} work.`,
      suggestedExercises: pickSuggestions(muscle),
    })),
  ];

  // Overall honest score: penalize tiny 1-2 exercise plans so 2 lifts NEVER score 100/100!
  let score = 0;
  if (plannedExercises.length > 0 && totalRequiredUnits > 0) {
    const rawPct = (earnedUnits / totalRequiredUnits) * 100;
    const minSessionExercises = Math.max(3, effectiveTargets.length);
    const volumeFactor = Math.min(1, plannedExercises.length / minSessionExercises);
    const overlapPenalty = Math.min(16, redundancies.length * 6);
    score = Math.max(10, Math.min(100, Math.round(rawPct * (0.65 + 0.35 * volumeFactor) - overlapPenalty)));
  } else if (plannedExercises.length > 0 && allMentioned.size > 0) {
    score = Math.min(60, plannedExercises.length * 20);
  }

  let balanceNote = "Add your exercises or snap a photo of a machine to get a quick check.";
  if (plannedExercises.length === 0) {
    balanceNote = "Add your exercises or snap a photo of a machine to get a quick check.";
  } else if (pushCount >= 3 && pullCount === 0 && targetMuscles.some((m) => m === "lats" || m === "upper_back")) {
    balanceNote = "Lots of pushing planned with no pulling yet — add a row or pulldown.";
  } else if (missingMuscles.length > 0) {
    balanceNote = `Still missing direct work for ${missingMuscles.map(formatMuscleLabel).slice(0, 3).join(", ")}.`;
  } else if (undertrainedMuscles.length > 0) {
    balanceNote = `Good start — add another angle for ${undertrainedMuscles.map(formatMuscleLabel).slice(0, 2).join(" & ")} to round out today.`;
  } else if (redundancies.length > 0) {
    balanceNote = "Every muscle is covered — swapping one similar exercise will give you better variety.";
  } else {
    balanceNote = "Well-rounded plan for today.";
  }

  return {
    coveredMuscles,
    missingMuscles,
    undertrainedMuscles,
    redundancies,
    balanceNote,
    gaps,
    score,
  };
}
