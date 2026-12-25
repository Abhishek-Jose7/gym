import type { LoadType, WorkoutSet } from "@/types/db";
import { effectiveLoadKg, estimate1RM } from "./units";

export type PrType = "weight" | "reps" | "volume" | "e1rm";

/**
 * Checks whether a newly completed set beats historical completed working sets
 * for the same exercise. Warm-up (`W`) sets and deload sessions are excluded.
 */
export function detectSetPr(input: {
  currentSet: Pick<WorkoutSet, "exercise_id" | "weight_kg" | "added_weight_kg" | "reps" | "set_type">;
  historicalSets: WorkoutSet[];
  loadType: LoadType;
  bodyWeightKg: number;
  deloadMode: boolean;
}): { isPr: boolean; prTypes: PrType[] } {
  const { currentSet, historicalSets, loadType, bodyWeightKg, deloadMode } = input;
  if (deloadMode || currentSet.set_type === "W" || currentSet.reps <= 0) {
    return { isPr: false, prTypes: [] };
  }

  const prior = historicalSets.filter(
    (s) =>
      !s.deleted_at &&
      s.completed_at !== null &&
      s.set_type !== "W" &&
      s.exercise_id === currentSet.exercise_id
  );

  // Cold start: first-ever working set establishes baseline without celebrating every set as a false PR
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
