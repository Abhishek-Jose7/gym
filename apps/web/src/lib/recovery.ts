import type { Exercise, MuscleGroup, WorkoutSession, WorkoutSet } from "@/types/db";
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
  weeklyEffectiveSets: number;
  readinessPct: number;
  hoursSinceLastTrained: number | null;
  status: "ready" | "recovering" | "fatigued";
  band: "under" | "optimal" | "over";
}

/**
 * Computes rolling 7-day effective sets and per-muscle recovery readiness (0–100%).
 * Anchors recovery to session `ended_at` when available so backlogged sessions after
 * a dead battery compute accurate recovery timing instead of using `created_at`.
 */
export function computeMuscleRecovery(
  sets: WorkoutSet[],
  exerciseLibrary: Exercise[],
  nowMs: number = Date.now(),
  sessions?: WorkoutSession[]
): Record<MuscleGroup, MuscleRecoveryStatus> {
  const exMap = new Map(exerciseLibrary.map((e) => [e.id, e]));
  const sessionEndMap = new Map<string, number>();
  if (sessions) {
    for (const sess of sessions) {
      if (sess.ended_at) {
        const ms = Date.parse(sess.ended_at);
        if (Number.isFinite(ms)) sessionEndMap.set(sess.id, ms);
      }
    }
  }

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
    const anchorMs = sessionEndMap.get(s.session_id) ?? Date.parse(s.completed_at);
    if (!Number.isFinite(anchorMs) || anchorMs < cutoff) continue;

    const ex = exMap.get(s.exercise_id);
    if (!ex) continue;

    const hoursAgo = Math.max(0, (nowMs - anchorMs) / 3_600_000);
    const apply = (muscle: MuscleGroup, weight: number) => {
      weeklySets[muscle] = (weeklySets[muscle] ?? 0) + weight;
      if (!lastTrainedMs[muscle] || anchorMs > lastTrainedMs[muscle]!) {
        lastTrainedMs[muscle] = anchorMs;
      }
      const windowH = BASE_RECOVERY_HOURS[muscle];
      const residual = Math.max(0, 1 - hoursAgo / windowH);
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
  const chestHeads = [out.upper_chest, out.mid_chest, out.lower_chest];
  const chestAvgReadiness = Math.round(chestHeads.reduce((a, b) => a + b.readinessPct, 0) / 3);
  const chestMaxSets = Math.max(...chestHeads.map((c) => c.weeklyEffectiveSets));
  out.chest = {
    muscle: "chest",
    weeklyEffectiveSets: chestMaxSets,
    readinessPct: chestAvgReadiness,
    hoursSinceLastTrained:
      chestHeads
        .map((c) => c.hoursSinceLastTrained)
        .filter((v): v is number => v !== null)
        .sort((a, b) => a - b)[0] ?? null,
    status: chestAvgReadiness >= 80 ? "ready" : chestAvgReadiness >= 45 ? "recovering" : "fatigued",
    band: chestMaxSets < 10 ? "under" : chestMaxSets <= 20 ? "optimal" : "over",
  };
  return out;
}
