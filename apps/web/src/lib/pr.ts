import type { LoadType, WorkoutSet } from "@/types/db";
import { effectiveLoadKg, estimate1RM } from "./units";

export type PrType = "weight" | "reps" | "volume" | "e1rm";

/**
 * Checks whether a newly completed set beats historical completed working sets
 * for the same exercise. Warm-up (`W`), spotted sets, 0-rep failures, and deload sessions are excluded.
 */
export function detectSetPr(input: {
  currentSet: Pick<WorkoutSet, "exercise_id" | "weight_kg" | "added_weight_kg" | "reps" | "set_type" | "is_spotted">;
  historicalSets: WorkoutSet[];
  loadType: LoadType;
  bodyWeightKg: number;
  deloadMode: boolean;
}): { isPr: boolean; prTypes: PrType[] } {
  const { currentSet, historicalSets, loadType, bodyWeightKg, deloadMode } = input;
  if (deloadMode || currentSet.set_type === "W" || currentSet.is_spotted || currentSet.reps <= 0) {
    return { isPr: false, prTypes: [] };
  }

  const prior = historicalSets.filter(
    (s) =>
      !s.deleted_at &&
      s.completed_at !== null &&
      s.set_type !== "W" &&
      !s.is_spotted &&
      s.reps > 0 &&
      s.exercise_id === currentSet.exercise_id
  );

  // Cold start: first-ever working set establishes baseline without false PRs
  if (prior.length === 0) {
    return { isPr: false, prTypes: [] };
  }

  const effLoad = effectiveLoadKg(loadType, currentSet.weight_kg, currentSet.added_weight_kg, bodyWeightKg);
  const currVol = effLoad * currentSet.reps;
  const currE1rm = estimate1RM(effLoad, currentSet.reps);

  let maxWeight = 0;
  let maxVol = 0;
  let maxE1rm = 0;
  let maxRepsAtSameOrHigherLoad = 0;

  for (const s of prior) {
    const pEff = effectiveLoadKg(loadType, s.weight_kg, s.added_weight_kg, bodyWeightKg);
    if (pEff > maxWeight) maxWeight = pEff;
    const pVol = pEff * s.reps;
    if (pVol > maxVol) maxVol = pVol;
    const pE1rm = estimate1RM(pEff, s.reps);
    if (pE1rm > maxE1rm) maxE1rm = pE1rm;
    if (pEff >= effLoad - 0.1 && s.reps > maxRepsAtSameOrHigherLoad) {
      maxRepsAtSameOrHigherLoad = s.reps;
    }
  }

  const prTypes: PrType[] = [];
  if (effLoad > maxWeight + 0.1) prTypes.push("weight");
  if (maxRepsAtSameOrHigherLoad > 0 && currentSet.reps > maxRepsAtSameOrHigherLoad) {
    prTypes.push("reps");
  }
  if (currVol > maxVol + 0.5) prTypes.push("volume");
  if (currE1rm > maxE1rm + 0.25) prTypes.push("e1rm");

  return { isPr: prTypes.length > 0, prTypes };
}

/**
 * Dynamically recomputes PR flags chronologically across ALL completed sets of an exercise.
 * Run after any set edit, deletion, or undo so sweaty-hand typos never corrupt PR history!
 */
export function recomputePrFlagsForExercise(input: {
  allSetsForExercise: WorkoutSet[];
  loadType: LoadType;
  bodyWeightKg: number;
  deloadSessionIds: Set<string>;
}): Array<{ id: string; is_pr: boolean; pr_types: PrType[] }> {
  const ordered = [...input.allSetsForExercise]
    .filter((s) => !s.deleted_at && s.completed_at !== null)
    .sort((a, b) => (a.completed_at ?? "").localeCompare(b.completed_at ?? "") || a.set_order - b.set_order);

  const seen: WorkoutSet[] = [];
  const updates: Array<{ id: string; is_pr: boolean; pr_types: PrType[] }> = [];

  for (const s of ordered) {
    const res = detectSetPr({
      currentSet: s,
      historicalSets: seen,
      loadType: input.loadType,
      bodyWeightKg: input.bodyWeightKg,
      deloadMode: input.deloadSessionIds.has(s.session_id),
    });
    if (res.isPr !== s.is_pr || JSON.stringify(res.prTypes) !== JSON.stringify(s.pr_types ?? [])) {
      updates.push({ id: s.id, is_pr: res.isPr, pr_types: res.prTypes });
    }
    seen.push(s);
  }
  return updates;
}

/**
 * Sanity guardrail preventing sweaty-hand typos (>500kg, >100 reps, >2.5x previous best e1RM).
 */
export function checkSetSanity(input: {
  weightKg: number;
  addedWeightKg: number;
  reps: number;
  loadType: LoadType;
  bodyWeightKg: number;
  historicalSets: WorkoutSet[];
  exerciseId: string;
}): { ok: true } | { ok: false; warnings: string[] } {
  const warnings: string[] = [];
  const rawKg = Math.max(input.weightKg, input.addedWeightKg);
  if (rawKg > 500) warnings.push(`Weight ${Math.round(rawKg)} kg is over 500 kg.`);
  if (input.reps > 100) warnings.push(`${input.reps} reps is over 100 reps.`);

  const effCurr = effectiveLoadKg(input.loadType, input.weightKg, input.addedWeightKg, input.bodyWeightKg);
  const currE1rm = estimate1RM(effCurr, Math.max(1, input.reps));

  const prior = input.historicalSets.filter(
    (s) =>
      !s.deleted_at &&
      s.completed_at !== null &&
      s.set_type !== "W" &&
      !s.is_spotted &&
      s.reps > 0 &&
      s.exercise_id === input.exerciseId
  );
  if (prior.length > 0 && input.reps > 0) {
    let best = 0;
    for (const p of prior) {
      const e = estimate1RM(
        effectiveLoadKg(input.loadType, p.weight_kg, p.added_weight_kg, input.bodyWeightKg),
        p.reps
      );
      if (e > best) best = e;
    }
    if (best > 5 && currE1rm > best * 2.5) {
      warnings.push(
        `Estimated 1RM (${Math.round(currE1rm)} kg) is over 2.5× your previous best (${Math.round(best)} kg).`
      );
    }
  }

  return warnings.length === 0 ? { ok: true } : { ok: false, warnings };
}
