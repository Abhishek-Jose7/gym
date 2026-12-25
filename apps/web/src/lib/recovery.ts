import type { Exercise, MuscleGroup, WorkoutSet } from "@/types/db";
import { resolvePrimaryMuscle, resolveSecondaryMuscles } from "./muscles";

export const ALL_MUSCLES: MuscleGroup[] = [
  "upper_chest",
  "mid_chest",
  "lower_chest",
  "lats",
  "upper_back",
  "lower_back",
  "traps",
  "front_delts",
  "side_delts",
  "rear_delts",
  "biceps",
  "triceps",
  "forearms",
  "quads",
  "hamstrings",
  "glutes",
  "adductors",
  "calves",
  "abs",
];

// Baseline full recovery window (hours) after a moderate/hard session
const BASE_RECOVERY_HOURS: Record<MuscleGroup, number> = {
  quads: 72,
  hamstrings: 72,
  glutes: 72,
  lower_back: 72,
  chest: 60,
  upper_chest: 60,
  mid_chest: 60,
  lower_chest: 56,
  lats: 60,
  upper_back: 60,
  adductors: 56,
  traps: 48,
  front_delts: 48,
  biceps: 48,
  triceps: 48,
  side_delts: 36,
  rear_delts: 36,
  forearms: 36,
  calves: 36,
  abs: 36,
};

export interface MuscleRecoveryStatus {
  muscle: MuscleGroup;
  weeklyEffectiveSets: number; // Rolling 7-day effective sets (primary=1.0, secondary=0.5)
  readinessPct: number; // 0..100
  hoursSinceLastTrained: number | null;
  status: "ready" | "recovering" | "fatigued";
  band: "under" | "optimal" | "over"; // Target hypertrophy band: 10–20 sets/wk
}

/**
 * Computes rolling 7-day effective sets and per-muscle recovery readiness (0–100%).
 * Warm-up sets (`W`) are strictly excluded.
 */
export function computeMuscleRecovery(
  sets: WorkoutSet[],
  exerciseLibrary: Exercise[],
  nowMs: number = Date.now()
): Record<MuscleGroup, MuscleRecoveryStatus> {
  const exMap = new Map(exerciseLibrary.map((e) => [e.id, e]));
  const sevenDaysMs = 7 * 86_400_000;
  const cutoff = nowMs - sevenDaysMs;

  const weeklySets: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const lastTrainedMs: Partial<Record<MuscleGroup, number>> = {};
  const fatigueAccum: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;

  for (const m of ALL_MUSCLES) {
    weeklySets[m] = 0;
    fatigueAccum[m] = 0;
  }

  for (const s of sets) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
    const completedMs = Date.parse(s.completed_at);
    if (!Number.isFinite(completedMs) || completedMs < cutoff) continue;

    const ex = exMap.get(s.exercise_id);
    if (!ex) continue;

    const hoursAgo = Math.max(0, (nowMs - completedMs) / 3_600_000);
    const apply = (muscle: MuscleGroup, weight: number) => {
      weeklySets[muscle] = (weeklySets[muscle] ?? 0) + weight;
      if (!lastTrainedMs[muscle] || completedMs > lastTrainedMs[muscle]!) {
        lastTrainedMs[muscle] = completedMs;
      }
      // Fatigue decays linearly from 1.0 down to 0 over BASE_RECOVERY_HOURS
      const windowH = BASE_RECOVERY_HOURS[muscle];
      const residual = Math.max(0, 1 - hoursAgo / windowH);
      // Each hard working set contributes ~14% fatigue before time decay
      const intensityMult = s.set_type === "F" ? 1.2 : s.set_type === "D" || s.set_type === "M" ? 1.1 : 1.0;
      fatigueAccum[muscle] = (fatigueAccum[muscle] ?? 0) + weight * 14 * intensityMult * residual;
    };

    apply(resolvePrimaryMuscle(ex), 1.0);
    for (const sec of resolveSecondaryMuscles(ex)) {
      apply(sec, 0.5);
    }
  }

  const out = {} as Record<MuscleGroup, MuscleRecoveryStatus>;
  for (const m of ALL_MUSCLES) {
    const roundedSets = Math.round(weeklySets[m] * 10) / 10;
    const readiness = Math.max(0, Math.min(100, Math.round(100 - fatigueAccum[m])));
    const hoursSince = lastTrainedMs[m]
      ? Math.round(((nowMs - lastTrainedMs[m]!) / 3_600_000) * 10) / 10
      : null;

    out[m] = {
      muscle: m,
      weeklyEffectiveSets: roundedSets,
      readinessPct: readiness,
      hoursSinceLastTrained: hoursSince,
      status: readiness >= 80 ? "ready" : readiness >= 45 ? "recovering" : "fatigued",
      band: roundedSets < 10 ? "under" : roundedSets <= 20 ? "optimal" : "over",
    };
  }
  // Aggregate coarse `chest` key as fallback for callers inspecting `recovery.chest`
  const chestHeads = [out.upper_chest, out.mid_chest, out.lower_chest];
  const chestAvgReadiness = Math.round(chestHeads.reduce((a, b) => a + b.readinessPct, 0) / 3);
  const chestMaxSets = Math.max(...chestHeads.map((c) => c.weeklyEffectiveSets));
  out.chest = {
    muscle: "chest",
    weeklyEffectiveSets: chestMaxSets,
    readinessPct: chestAvgReadiness,
    hoursSinceLastTrained: chestHeads.map((c) => c.hoursSinceLastTrained).filter((v): v is number => v !== null).sort((a, b) => a - b)[0] ?? null,
    status: chestAvgReadiness >= 80 ? "ready" : chestAvgReadiness >= 45 ? "recovering" : "fatigued",
    band: chestMaxSets < 10 ? "under" : chestMaxSets <= 20 ? "optimal" : "over",
  };
  return out;
}
