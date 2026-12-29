import type { Exercise, MuscleGroup, WorkoutSession, WorkoutSet } from "@/types/db";
import { resolvePrimaryMuscle, resolveSecondaryMuscles } from "./muscles";
import { ALL_MUSCLES, type MuscleRecoveryStatus } from "./recovery";
import { effectiveLoadKg, estimate1RM } from "./units";

export type RankTier = "F" | "E" | "D" | "C" | "B" | "A" | "S" | "S+";

export interface RankTierMeta {
  tier: RankTier;
  label: string;
  color: string;
  glow: string;
  bgClass: string;
  minScore: number; // 0..100+
}

export const RANK_TIERS: RankTierMeta[] = [
  { tier: "F", label: "Novice", color: "#64748B", glow: "rgba(100,116,139,0.4)", bgClass: "bg-slate-700/40 text-slate-200 border-slate-500/50", minScore: 0 },
  { tier: "E", label: "Beginner", color: "#CBD5E1", glow: "rgba(203,213,225,0.35)", bgClass: "bg-zinc-600/35 text-zinc-100 border-zinc-400/50", minScore: 14 },
  { tier: "D", label: "Apprentice", color: "#38BDF8", glow: "rgba(56,189,248,0.45)", bgClass: "bg-sky-500/20 text-sky-200 border-sky-400/55", minScore: 28 },
  { tier: "C", label: "Intermediate", color: "#10B981", glow: "rgba(16,185,129,0.45)", bgClass: "bg-emerald-500/20 text-emerald-200 border-emerald-400/55", minScore: 44 },
  { tier: "B", label: "Proficient", color: "#A78BFA", glow: "rgba(167,139,250,0.5)", bgClass: "bg-violet-500/20 text-violet-200 border-violet-400/55", minScore: 60 },
  { tier: "A", label: "Advanced", color: "#F59E0B", glow: "rgba(245,158,11,0.5)", bgClass: "bg-amber-500/20 text-amber-200 border-amber-400/55", minScore: 76 },
  { tier: "S", label: "Elite", color: "#F43F5E", glow: "rgba(244,63,94,0.55)", bgClass: "bg-rose-500/20 text-rose-200 border-rose-400/60", minScore: 90 },
  { tier: "S+", label: "Apex", color: "#22D3EE", glow: "rgba(34,211,238,0.65)", bgClass: "bg-cyan-500/20 text-cyan-100 border-cyan-300/65", minScore: 100 },
];

export function getRankMeta(tier: RankTier): RankTierMeta {
  return RANK_TIERS.find((r) => r.tier === tier) ?? RANK_TIERS[0];
}

export function scoreToRank(score: number): {
  meta: RankTierMeta;
  nextMeta: RankTierMeta | null;
  progressPct: number;
} {
  const clamped = Math.max(0, Math.min(110, score));
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i++) {
    if (clamped >= RANK_TIERS[i].minScore) idx = i;
  }
  const meta = RANK_TIERS[idx];
  const nextMeta = idx < RANK_TIERS.length - 1 ? RANK_TIERS[idx + 1] : null;
  if (!nextMeta) {
    return { meta, nextMeta: null, progressPct: 100 };
  }
  const span = Math.max(1, nextMeta.minScore - meta.minScore);
  const progressPct = Math.max(0, Math.min(100, Math.round(((clamped - meta.minScore) / span) * 100)));
  return { meta, nextMeta, progressPct };
}

/**
 * Calibrated realistic strength-to-bodyweight ratio benchmarks (normalized e1RM / BW).
 * Fixed isolation & arm ratios so real gym-goers aren't artificially stuck at E/F on curls/delts/calves.
 * Anchors: [E (18), C (46), A (78), S+ (100)]
 */
const MUSCLE_BW_BENCHMARKS: Record<
  MuscleGroup,
  { eRatio: number; cRatio: number; aRatio: number; sPlusRatio: number }
> = {
  chest: { eRatio: 0.55, cRatio: 1.00, aRatio: 1.45, sPlusRatio: 1.85 },
  upper_chest: { eRatio: 0.45, cRatio: 0.85, aRatio: 1.25, sPlusRatio: 1.60 },
  mid_chest: { eRatio: 0.55, cRatio: 1.00, aRatio: 1.45, sPlusRatio: 1.85 },
  lower_chest: { eRatio: 0.50, cRatio: 0.92, aRatio: 1.35, sPlusRatio: 1.72 },
  lats: { eRatio: 0.60, cRatio: 1.02, aRatio: 1.42, sPlusRatio: 1.80 },
  upper_back: { eRatio: 0.55, cRatio: 0.92, aRatio: 1.32, sPlusRatio: 1.68 },
  lower_back: { eRatio: 0.85, cRatio: 1.48, aRatio: 2.08, sPlusRatio: 2.65 },
  traps: { eRatio: 0.55, cRatio: 1.05, aRatio: 1.55, sPlusRatio: 2.00 },
  front_delts: { eRatio: 0.35, cRatio: 0.62, aRatio: 0.92, sPlusRatio: 1.20 },
  side_delts: { eRatio: 0.10, cRatio: 0.19, aRatio: 0.29, sPlusRatio: 0.40 },
  rear_delts: { eRatio: 0.10, cRatio: 0.19, aRatio: 0.29, sPlusRatio: 0.40 },
  biceps: { eRatio: 0.16, cRatio: 0.28, aRatio: 0.42, sPlusRatio: 0.56 },
  triceps: { eRatio: 0.24, cRatio: 0.44, aRatio: 0.66, sPlusRatio: 0.88 },
  forearms: { eRatio: 0.15, cRatio: 0.28, aRatio: 0.42, sPlusRatio: 0.56 },
  quads: { eRatio: 0.78, cRatio: 1.32, aRatio: 1.85, sPlusRatio: 2.35 },
  hamstrings: { eRatio: 0.65, cRatio: 1.15, aRatio: 1.68, sPlusRatio: 2.20 },
  glutes: { eRatio: 0.85, cRatio: 1.50, aRatio: 2.15, sPlusRatio: 2.75 },
  adductors: { eRatio: 0.38, cRatio: 0.75, aRatio: 1.12, sPlusRatio: 1.48 },
  calves: { eRatio: 0.55, cRatio: 1.05, aRatio: 1.55, sPlusRatio: 2.05 },
  abs: { eRatio: 0.22, cRatio: 0.48, aRatio: 0.76, sPlusRatio: 1.05 },
};

export interface MuscleRankDetail {
  muscle: MuscleGroup;
  score: number; // 0..110
  xp: number;
  tier: RankTier;
  label: string;
  color: string;
  glow: string;
  bgClass: string;
  nextTier: RankTierMeta | null;
  progressPct: number;
  bestExerciseName: string | null;
  bestE1rmKg: number;
  bwRatio: number;
  targetKgForNextRank: number | null;
  totalEffectiveSets: number;
  weeklyEffectiveSets: number;
  readinessPct: number;
  dataSource: "measured" | "estimated" | "unlogged";
}

export interface AchievementBadge {
  id: string;
  title: string;
  desc: string;
  unlocked: boolean;
  color: string;
}

export interface PhysiqueRankSummary {
  overallScore: number;
  overallTier: RankTierMeta;
  nextTier: RankTierMeta | null;
  progressPct: number;
  totalXp: number;
  symmetryScore: number;
  measuredMuscles: number;
  estimatedMuscles: number;
  unloggedMuscles: number;
  totalMajorMuscles: number;
  pushPullRatio: number | null;
  upperLowerRatio: number | null;
  strongestMuscle: MuscleRankDetail;
  weakestMuscle: MuscleRankDetail;
  muscles: Record<MuscleGroup, MuscleRankDetail>;
  badges: AchievementBadge[];
}

function interpolateRatioScore(
  ratio: number,
  bench: { eRatio: number; cRatio: number; aRatio: number; sPlusRatio: number }
): number {
  if (ratio <= 0) return 0;
  if (ratio < bench.eRatio) {
    return (ratio / bench.eRatio) * 18;
  }
  if (ratio < bench.cRatio) {
    return 18 + ((ratio - bench.eRatio) / (bench.cRatio - bench.eRatio)) * 28;
  }
  if (ratio < bench.aRatio) {
    return 46 + ((ratio - bench.cRatio) / (bench.aRatio - bench.cRatio)) * 32;
  }
  if (ratio < bench.sPlusRatio) {
    return 78 + ((ratio - bench.aRatio) / (bench.sPlusRatio - bench.aRatio)) * 22;
  }
  return Math.min(110, 100 + (ratio - bench.sPlusRatio) * 15);
}

function ratioForScore(
  targetScore: number,
  bench: { eRatio: number; cRatio: number; aRatio: number; sPlusRatio: number }
): number {
  if (targetScore <= 18) return (targetScore / 18) * bench.eRatio;
  if (targetScore <= 46) return bench.eRatio + ((targetScore - 18) / 28) * (bench.cRatio - bench.eRatio);
  if (targetScore <= 78) return bench.cRatio + ((targetScore - 46) / 32) * (bench.aRatio - bench.cRatio);
  return bench.aRatio + ((Math.min(100, targetScore) - 78) / 22) * (bench.sPlusRatio - bench.aRatio);
}

/**
 * Single unified rank score formula shared by BOTH previewRankForLift and computePhysiqueRanks
 * so onboarding previews match the Ranks tab exactly (zero unfair penalty for Day 1 calibration!).
 */
function combineStrengthAndVolume(strengthScore: number, totalEffSets: number, hasLift: boolean): number {
  if (!hasLift && totalEffSets <= 0) return 0;
  const volBonus = Math.min(8, totalEffSets * 0.5);
  return Math.round(Math.min(110, Math.max(hasLift ? 5 : 0, strengthScore * 0.92 + volBonus)));
}

/**
 * Normalizes estimated 1RM across equipment types so lifters who do NOT do
 * barbell bench, back squat, or deadlifts still get fair, realistic Ranks.
 */
export function normalizeE1rmForRank(
  ex: Pick<Exercise, "name" | "load_type" | "movement_pattern" | "is_unilateral">,
  rawE1rmKg: number
): number {
  const n = ex.name.toLowerCase();
  const p = ex.movement_pattern || "";

  if (/leg press/.test(n)) return rawE1rmKg * 0.48;
  if (/hack squat|pendulum squat/.test(n)) return rawE1rmKg * 0.72;

  const isCompound = [
    "horizontal_push",
    "incline_push",
    "decline_push",
    "vertical_push",
    "horizontal_pull",
    "hip_hinge",
    "squat",
  ].includes(p);

  if (ex.load_type === "dumbbell" && isCompound && !ex.is_unilateral && !/single|one[- ]arm|one[- ]leg/.test(n)) {
    return rawE1rmKg * 2.05;
  }

  // Bilateral dumbbell curl / lateral raise vs EZ/barbell: user logs per-hand weight
  if (ex.load_type === "dumbbell" && /shrug/.test(n) && !ex.is_unilateral) {
    return rawE1rmKg * 2.0;
  }

  // Barbell / EZ-bar curls count total load across both arms -> normalize to per-arm benchmark
  if ((ex.load_type === "barbell" || /ez.?bar|cable curl|straight bar/.test(n)) && /curl/.test(n) && !/single|one[- ]arm|bayesian/.test(n)) {
    return rawE1rmKg * 0.5;
  }

  if (ex.load_type === "machine" && isCompound && /press|row|chest/.test(n)) {
    return rawE1rmKg * 0.9;
  }

  return rawE1rmKg;
}

export interface MuscleBench {
  eRatio: number;
  cRatio: number;
  aRatio: number;
  sPlusRatio: number;
}

const UPPER_MUSCLES = new Set<MuscleGroup>([
  "chest", "upper_chest", "mid_chest", "lower_chest",
  "lats", "upper_back", "traps", "front_delts",
  "side_delts", "rear_delts", "biceps", "triceps", "forearms",
]);

function getSexAdjustedBench(muscle: MuscleGroup, sex: "male" | "female" | "other" = "male"): MuscleBench {
  const base = MUSCLE_BW_BENCHMARKS[muscle];
  if (sex !== "female") return base;
  // Realistic strength-to-BW scaling for female lifters (upper ~0.64x, lower/core ~0.78x)
  const factor = UPPER_MUSCLES.has(muscle) ? 0.64 : 0.78;
  return {
    eRatio: Math.round(base.eRatio * factor * 100) / 100,
    cRatio: Math.round(base.cRatio * factor * 100) / 100,
    aRatio: Math.round(base.aRatio * factor * 100) / 100,
    sPlusRatio: Math.round(base.sPlusRatio * factor * 100) / 100,
  };
}

export function previewRankForLift(input: {
  exercise: Exercise;
  weightKg: number;
  reps: number;
  bodyWeightKg: number;
  sex?: "male" | "female" | "other";
}): { meta: RankTierMeta; normalizedE1rmKg: number; bwRatio: number; score: number } {
  const bw = input.bodyWeightKg > 25 ? input.bodyWeightKg : 75;
  const primary = resolvePrimaryMuscle(input.exercise);
  const bench = getSexAdjustedBench(primary, input.sex);
  const effKg = effectiveLoadKg(input.exercise.load_type, input.weightKg, input.weightKg, bw);
  const rawE1rm = estimate1RM(effKg, input.reps);
  const normE1rm = normalizeE1rmForRank(input.exercise, rawE1rm);
  const ratio = normE1rm / bw;
  const strengthScore = interpolateRatioScore(ratio, bench);
  const score = combineStrengthAndVolume(strengthScore, 1, normE1rm > 0);
  return {
    meta: scoreToRank(score).meta,
    normalizedE1rmKg: Math.round(normE1rm * 10) / 10,
    bwRatio: Math.round(ratio * 100) / 100,
    score,
  };
}

/** Synergist carryover multipliers so pressing/rowing/hinging populates indirect muscles reasonably without outranking the primary mover */
const SYNERGIST_CARRYOVER: Partial<Record<MuscleGroup, number>> = {
  upper_chest: 0.72,
  mid_chest: 0.72,
  lower_chest: 0.72,
  front_delts: 0.42,
  triceps: 0.36,
  biceps: 0.22,
  rear_delts: 0.14,
  upper_back: 0.68,
  lats: 0.68,
  glutes: 0.78,
  lower_back: 0.68,
};

export function computePhysiqueRanks(input: {
  sets: WorkoutSet[];
  exercises: Exercise[];
  bodyWeightKg: number;
  sex?: "male" | "female" | "other";
  recovery?: Record<MuscleGroup, MuscleRecoveryStatus>;
  sessions?: WorkoutSession[];
}): PhysiqueRankSummary {
  const bw = input.bodyWeightKg > 25 ? input.bodyWeightKg : 75;
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));
  const nonMeasuredSessionIds = new Set<string>();
  for (const sess of input.sessions ?? []) {
    if (
      /^(calib-|csv-import-|rank-edit-)/.test(sess.id) ||
      /calibration baseline|imported history baseline|strength update/i.test(sess.split_day_name)
    ) {
      nonMeasuredSessionIds.add(sess.id);
    }
  }

  const bestDirectE1rm: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const bestDirectExName: Record<MuscleGroup, string | null> = {} as Record<MuscleGroup, string | null>;
  const bestDirectIsMeasured: Record<MuscleGroup, boolean> = {} as Record<MuscleGroup, boolean>;
  const bestIndirectE1rm: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const bestIndirectExName: Record<MuscleGroup, string | null> = {} as Record<MuscleGroup, string | null>;
  const totalEffSets: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const muscleXp: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;

  for (const m of ALL_MUSCLES) {
    bestDirectE1rm[m] = 0;
    bestDirectExName[m] = null;
    bestDirectIsMeasured[m] = false;
    bestIndirectE1rm[m] = 0;
    bestIndirectExName[m] = null;
    totalEffSets[m] = 0;
    muscleXp[m] = 0;
  }

  for (const s of input.sets) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
    const ex = exMap.get(s.exercise_id);
    if (!ex) continue;

    const primary = resolvePrimaryMuscle(ex);
    const secondaries = resolveSecondaryMuscles(ex);
    const effKg = effectiveLoadKg(ex.load_type, s.weight_kg, s.added_weight_kg, bw);
    const xpGain = Math.round(15 + Math.min(25, effKg * 0.12) + (s.is_pr && !s.is_spotted ? 40 : 0));

    // Volume & XP always count even for 0-rep failure / spotted sets
    totalEffSets[primary] += 1.0;
    muscleXp[primary] += xpGain;
    for (const sec of secondaries) {
      totalEffSets[sec] += 0.5;
      muscleXp[sec] += Math.round(xpGain * 0.4);
    }

    // Strength ranking excludes spotted sets and 0-rep failures
    if (s.is_spotted || s.reps <= 0) continue;

    const rawE1rm = estimate1RM(effKg, s.reps);
    const e1rm = normalizeE1rmForRank(ex, rawE1rm);

    const isCalibOrManual =
      /^(calib-|csv-import-|rank-edit-)/.test(s.session_id) ||
      nonMeasuredSessionIds.has(s.session_id);
    if (e1rm > bestDirectE1rm[primary]) {
      bestDirectE1rm[primary] = e1rm;
      bestDirectExName[primary] = ex.name;
      bestDirectIsMeasured[primary] = !isCalibOrManual;
    } else if (e1rm === bestDirectE1rm[primary] && !isCalibOrManual) {
      bestDirectIsMeasured[primary] = true;
    }

    for (const sec of secondaries) {
      const mult = SYNERGIST_CARRYOVER[sec];
      if (!mult) continue;
      const carried = Math.round(e1rm * mult * 10) / 10;
      const maxRatioForPrimary = (e1rm / bw) / Math.max(0.1, getSexAdjustedBench(primary, input.sex).sPlusRatio);
      const secBench = getSexAdjustedBench(sec, input.sex);
      // Ensure an indirect synergist never outranks the primary muscle of the same lift
      const cappedCarried = Math.min(carried, Math.round(maxRatioForPrimary * 0.82 * secBench.sPlusRatio * bw * 10) / 10);
      if (cappedCarried > bestIndirectE1rm[sec]) {
        bestIndirectE1rm[sec] = cappedCarried;
        bestIndirectExName[sec] = `${ex.name} (indirect)`;
      }
    }
  }

  const muscles = {} as Record<MuscleGroup, MuscleRankDetail>;
  let totalXp = 0;

  for (const m of ALL_MUSCLES) {
    const bench = getSexAdjustedBench(m, input.sex);
    const directRatio = bestDirectE1rm[m] / bw;
    const indirectRatio = bestIndirectE1rm[m] / bw;
    const useDirect = directRatio >= indirectRatio && bestDirectE1rm[m] > 0;
    const chosenE1rm = useDirect ? bestDirectE1rm[m] : bestIndirectE1rm[m];
    const chosenName = useDirect ? bestDirectExName[m] : bestIndirectExName[m];
    const ratio = chosenE1rm / bw;
    const strengthScore = interpolateRatioScore(ratio, bench);
    const combinedScore = combineStrengthAndVolume(strengthScore, totalEffSets[m], chosenE1rm > 0);

    const { meta, nextMeta, progressPct } = scoreToRank(combinedScore);
    const nextRatio = nextMeta ? ratioForScore(nextMeta.minScore, bench) : null;
    const targetKg = nextRatio !== null ? Math.round(nextRatio * bw * 2) / 2 : null;

    const dataSource: MuscleRankDetail["dataSource"] =
      combinedScore === 0
        ? "unlogged"
        : useDirect && bestDirectIsMeasured[m]
          ? "measured"
          : "estimated";

    totalXp += muscleXp[m];
    muscles[m] = {
      muscle: m,
      score: combinedScore,
      xp: muscleXp[m],
      tier: meta.tier,
      label: meta.label,
      color: meta.color,
      glow: meta.glow,
      bgClass: meta.bgClass,
      nextTier: nextMeta,
      progressPct,
      bestExerciseName: chosenName,
      bestE1rmKg: Math.round(chosenE1rm * 10) / 10,
      bwRatio: Math.round(ratio * 100) / 100,
      targetKgForNextRank: targetKg,
      totalEffectiveSets: Math.round(totalEffSets[m] * 10) / 10,
      weeklyEffectiveSets: input.recovery?.[m]?.weeklyEffectiveSets ?? 0,
      readinessPct: input.recovery?.[m]?.readinessPct ?? 100,
      dataSource,
    };
  }

  // Coarse `chest` aggregate: average score, strongest head metadata (fixed bug!)
  const chestHeads = [muscles.upper_chest, muscles.mid_chest, muscles.lower_chest];
  const strongestChestHead = [...chestHeads].sort((a, b) => b.score - a.score)[0];
  const chestAvgScore = Math.round(chestHeads.reduce((acc, h) => acc + h.score, 0) / 3);
  const chestMeta = scoreToRank(chestAvgScore);
  muscles.chest = {
    ...strongestChestHead,
    muscle: "chest",
    score: chestAvgScore,
    xp: chestHeads.reduce((acc, h) => acc + h.xp, 0),
    tier: chestMeta.meta.tier,
    label: chestMeta.meta.label,
    color: chestMeta.meta.color,
    glow: chestMeta.meta.glow,
    bgClass: chestMeta.meta.bgClass,
    nextTier: chestMeta.nextMeta,
    progressPct: chestMeta.progressPct,
  };

  const allDetails = ALL_MUSCLES.map((m) => muscles[m]);
  const majorList: MuscleGroup[] = [
    "upper_chest",
    "mid_chest",
    "lower_chest",
    "lats",
    "upper_back",
    "front_delts",
    "side_delts",
    "rear_delts",
    "biceps",
    "triceps",
    "quads",
    "hamstrings",
    "glutes",
    "calves",
    "abs",
  ];
  const majorDetails = majorList.map((m) => muscles[m]);
  const trainedMajors = majorDetails.filter((d) => d.score > 0);
  // Compute overall score across trained muscles (only penalizing untrained once >= 3 muscles exist)
  const poolForOverall = trainedMajors.length >= 1 && trainedMajors.length < 4 ? trainedMajors : majorDetails;
  const avgMajorScore =
    poolForOverall.reduce((acc, d) => acc + d.score, 0) / Math.max(1, poolForOverall.length);

  const variance =
    majorDetails.reduce((acc, d) => acc + Math.pow(d.score - avgMajorScore, 2), 0) /
    Math.max(1, majorDetails.length);
  const stdDev = Math.sqrt(variance);
  const symmetryScore = avgMajorScore < 3 ? 0 : Math.max(0, Math.min(100, Math.round(100 - stdDev * 1.85)));

  const sortedByScore = [...majorDetails].sort((a, b) => b.score - a.score);
  const strongestMuscle = sortedByScore[0];
  const weakestMuscle = sortedByScore[sortedByScore.length - 1];

  const pushScore = (muscles.chest.score + muscles.front_delts.score + muscles.triceps.score) / 3;
  const pullScore = (muscles.lats.score + muscles.upper_back.score + muscles.biceps.score) / 3;
  const upperScore = (pushScore + pullScore) / 2;
  const lowerScore = (muscles.quads.score + muscles.hamstrings.score + muscles.glutes.score) / 3;

  const overallScore = Math.round(avgMajorScore);
  const overall = scoreToRank(overallScore);

  const countAtOrAbove = (minRank: RankTier) => {
    const min = getRankMeta(minRank).minScore;
    return allDetails.filter((d) => d.score >= min).length;
  };

  const badges: AchievementBadge[] = [
    { id: "first_blood", title: "First Blood", desc: "Log your first ranked working set", unlocked: totalXp > 0, color: "#38BDF8" },
    { id: "intermediate_club", title: "C-Rank Club", desc: "Bring 3+ muscles to Rank C (Intermediate)", unlocked: countAtOrAbove("C") >= 3, color: "#10B981" },
    { id: "no_weak_links", title: "No Weak Links", desc: "Every major muscle at Rank D+ (Apprentice)", unlocked: majorDetails.every((d) => d.score >= 28), color: "#A78BFA" },
    { id: "balanced_physique", title: "Golden Ratio", desc: "Achieve ≥80 Symmetry Score", unlocked: symmetryScore >= 80 && avgMajorScore >= 28, color: "#F59E0B" },
    { id: "elite_aura", title: "S-Rank Aura", desc: "Push any muscle group to Rank S (Elite)", unlocked: countAtOrAbove("S") >= 1, color: "#F43F5E" },
    { id: "apex_hunter", title: "Apex Physique", desc: "Reach Overall Rank A+ (Advanced)", unlocked: overallScore >= 76, color: "#22D3EE" },
  ];

  const measuredMuscles = majorDetails.filter((d) => d.dataSource === "measured").length;
  const estimatedMuscles = majorDetails.filter((d) => d.dataSource === "estimated").length;
  const unloggedMuscles = majorDetails.filter((d) => d.dataSource === "unlogged").length;

  return {
    overallScore,
    overallTier: overall.meta,
    nextTier: overall.nextMeta,
    progressPct: overall.progressPct,
    totalXp,
    symmetryScore,
    measuredMuscles,
    estimatedMuscles,
    unloggedMuscles,
    totalMajorMuscles: majorDetails.length,
    pushPullRatio: pullScore > 0 ? Math.round((pushScore / pullScore) * 100) / 100 : null,
    upperLowerRatio: lowerScore > 0 ? Math.round((upperScore / lowerScore) * 100) / 100 : null,
    strongestMuscle,
    weakestMuscle,
    muscles,
    badges,
  };
}
