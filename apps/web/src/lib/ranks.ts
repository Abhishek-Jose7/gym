import type { Exercise, MuscleGroup, WorkoutSet } from "@/types/db";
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
  { tier: "F", label: "Novice", color: "#52525B", glow: "rgba(82,82,91,0.35)", bgClass: "bg-zinc-800/70 text-zinc-300 border-zinc-600/50", minScore: 0 },
  { tier: "E", label: "Beginner", color: "#A8A29E", glow: "rgba(168,162,158,0.35)", bgClass: "bg-stone-700/40 text-stone-200 border-stone-500/50", minScore: 14 },
  { tier: "D", label: "Apprentice", color: "#38BDF8", glow: "rgba(56,189,248,0.45)", bgClass: "bg-sky-500/15 text-sky-300 border-sky-400/50", minScore: 28 },
  { tier: "C", label: "Intermediate", color: "#10B981", glow: "rgba(16,185,129,0.5)", bgClass: "bg-emerald-500/15 text-emerald-300 border-emerald-400/50", minScore: 44 },
  { tier: "B", label: "Proficient", color: "#A855F7", glow: "rgba(168,85,247,0.55)", bgClass: "bg-purple-500/15 text-purple-300 border-purple-400/50", minScore: 60 },
  { tier: "A", label: "Advanced", color: "#F59E0B", glow: "rgba(245,158,11,0.6)", bgClass: "bg-amber-500/15 text-amber-300 border-amber-400/50", minScore: 76 },
  { tier: "S", label: "Elite", color: "#F43F5E", glow: "rgba(244,63,94,0.65)", bgClass: "bg-rose-500/15 text-rose-300 border-rose-400/60", minScore: 90 },
  { tier: "S+", label: "Apex", color: "#2DD4BF", glow: "rgba(45,212,191,0.75)", bgClass: "bg-teal-400/20 text-teal-200 border-teal-300/70", minScore: 100 },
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
 * Strength-to-bodyweight ratio benchmarks per muscle group (compound/top working e1RM / BW).
 * Index represents score anchors: [E, C, A, S+]
 */
const MUSCLE_BW_BENCHMARKS: Record<MuscleGroup, { eRatio: number; cRatio: number; aRatio: number; sPlusRatio: number; volumeBias: boolean }> = {
  chest:       { eRatio: 0.55, cRatio: 1.00, aRatio: 1.45, sPlusRatio: 1.85, volumeBias: false },
  upper_chest: { eRatio: 0.45, cRatio: 0.85, aRatio: 1.25, sPlusRatio: 1.60, volumeBias: false },
  mid_chest:   { eRatio: 0.55, cRatio: 1.00, aRatio: 1.45, sPlusRatio: 1.85, volumeBias: false },
  lower_chest: { eRatio: 0.50, cRatio: 0.95, aRatio: 1.38, sPlusRatio: 1.75, volumeBias: false },
  lats:        { eRatio: 0.65, cRatio: 1.05, aRatio: 1.45, sPlusRatio: 1.80, volumeBias: false },
  upper_back:  { eRatio: 0.55, cRatio: 0.95, aRatio: 1.35, sPlusRatio: 1.70, volumeBias: false },
  lower_back:  { eRatio: 0.90, cRatio: 1.55, aRatio: 2.15, sPlusRatio: 2.70, volumeBias: false },
  traps:       { eRatio: 0.60, cRatio: 1.10, aRatio: 1.65, sPlusRatio: 2.10, volumeBias: false },
  front_delts: { eRatio: 0.35, cRatio: 0.65, aRatio: 0.95, sPlusRatio: 1.25, volumeBias: false },
  side_delts:  { eRatio: 0.12, cRatio: 0.24, aRatio: 0.36, sPlusRatio: 0.50, volumeBias: true },
  rear_delts:  { eRatio: 0.12, cRatio: 0.24, aRatio: 0.36, sPlusRatio: 0.50, volumeBias: true },
  biceps:      { eRatio: 0.22, cRatio: 0.42, aRatio: 0.62, sPlusRatio: 0.80, volumeBias: true },
  triceps:     { eRatio: 0.28, cRatio: 0.52, aRatio: 0.78, sPlusRatio: 1.02, volumeBias: true },
  forearms:    { eRatio: 0.18, cRatio: 0.35, aRatio: 0.52, sPlusRatio: 0.70, volumeBias: true },
  quads:       { eRatio: 0.80, cRatio: 1.35, aRatio: 1.90, sPlusRatio: 2.40, volumeBias: false },
  hamstrings:  { eRatio: 0.85, cRatio: 1.45, aRatio: 2.05, sPlusRatio: 2.55, volumeBias: false },
  glutes:      { eRatio: 0.95, cRatio: 1.65, aRatio: 2.35, sPlusRatio: 2.95, volumeBias: false },
  adductors:   { eRatio: 0.40, cRatio: 0.80, aRatio: 1.20, sPlusRatio: 1.55, volumeBias: true },
  calves:      { eRatio: 0.60, cRatio: 1.15, aRatio: 1.70, sPlusRatio: 2.25, volumeBias: true },
  abs:         { eRatio: 0.25, cRatio: 0.55, aRatio: 0.85, sPlusRatio: 1.15, volumeBias: true },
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
  bwRatio: number; // e1RM / bodyWeightKg
  targetKgForNextRank: number | null;
  totalEffectiveSets: number;
  weeklyEffectiveSets: number;
  readinessPct: number;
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
  symmetryScore: number; // 0..100 (100 = perfectly balanced across major muscles)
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
    return 18 + ((ratio - bench.eRatio) / (bench.cRatio - bench.eRatio)) * 28; // 18 -> 46
  }
  if (ratio < bench.aRatio) {
    return 46 + ((ratio - bench.cRatio) / (bench.aRatio - bench.cRatio)) * 32; // 46 -> 78
  }
  if (ratio < bench.sPlusRatio) {
    return 78 + ((ratio - bench.aRatio) / (bench.sPlusRatio - bench.aRatio)) * 22; // 78 -> 100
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

export function computePhysiqueRanks(input: {
  sets: WorkoutSet[];
  exercises: Exercise[];
  bodyWeightKg: number;
  recovery?: Record<MuscleGroup, MuscleRecoveryStatus>;
}): PhysiqueRankSummary {
  const bw = input.bodyWeightKg > 25 ? input.bodyWeightKg : 75;
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));

  const bestE1rm: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const bestExName: Record<MuscleGroup, string | null> = {} as Record<MuscleGroup, string | null>;
  const totalEffSets: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;
  const muscleXp: Record<MuscleGroup, number> = {} as Record<MuscleGroup, number>;

  for (const m of ALL_MUSCLES) {
    bestE1rm[m] = 0;
    bestExName[m] = null;
    totalEffSets[m] = 0;
    muscleXp[m] = 0;
  }

  for (const s of input.sets) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W" || s.reps <= 0) continue;
    const ex = exMap.get(s.exercise_id);
    if (!ex) continue;

    const primary = resolvePrimaryMuscle(ex);
    const secondaries = resolveSecondaryMuscles(ex);
    const effKg = effectiveLoadKg(ex.load_type, s.weight_kg, s.added_weight_kg, bw);
    const e1rm = estimate1RM(effKg, s.reps);
    const xpGain = Math.round(15 + Math.min(25, effKg * 0.12) + (s.is_pr ? 40 : 0));

    // Primary muscle (full credit)
    totalEffSets[primary] += 1.0;
    muscleXp[primary] += xpGain;
    if (e1rm > bestE1rm[primary]) {
      bestE1rm[primary] = e1rm;
      bestExName[primary] = ex.name;
    }

    // Secondary muscles (0.5 set credit + 40% XP + mild fiber carryover on chest heads when no direct lift logged)
    for (const sec of secondaries) {
      totalEffSets[sec] += 0.5;
      muscleXp[sec] += Math.round(xpGain * 0.4);
      if (
        (sec === "upper_chest" || sec === "lower_chest" || sec === "mid_chest") &&
        (primary === "upper_chest" || primary === "lower_chest" || primary === "mid_chest")
      ) {
        const carried = Math.round(e1rm * 0.78 * 10) / 10;
        if (carried > bestE1rm[sec]) {
          bestE1rm[sec] = carried;
          bestExName[sec] = `${ex.name} (carryover)`;
        }
      }
    }
  }

  const muscles = {} as Record<MuscleGroup, MuscleRankDetail>;
  let totalXp = 0;

  for (const m of ALL_MUSCLES) {
    const bench = MUSCLE_BW_BENCHMARKS[m];
    const ratio = bestE1rm[m] / bw;
    const strengthScore = interpolateRatioScore(ratio, bench);
    // Cumulative volume consistency bonus (up to +25 pts for volume-biased muscles, +12 for compounds)
    const volCap = bench.volumeBias ? 25 : 12;
    const volBonus = Math.min(volCap, totalEffSets[m] * (bench.volumeBias ? 1.1 : 0.45));
    const combinedScore = Math.round(
      Math.min(110, Math.max(bestE1rm[m] > 0 ? 5 : 0, strengthScore * (bench.volumeBias ? 0.78 : 0.9) + volBonus))
    );

    const { meta, nextMeta, progressPct } = scoreToRank(combinedScore);
    const nextRatio = nextMeta ? ratioForScore(nextMeta.minScore, bench) : null;
    const targetKg = nextRatio !== null ? Math.round(nextRatio * bw * 2) / 2 : null;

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
      bestExerciseName: bestExName[m],
      bestE1rmKg: Math.round(bestE1rm[m] * 10) / 10,
      bwRatio: Math.round(ratio * 100) / 100,
      targetKgForNextRank: targetKg,
      totalEffectiveSets: Math.round(totalEffSets[m] * 10) / 10,
      weeklyEffectiveSets: input.recovery?.[m]?.weeklyEffectiveSets ?? 0,
      readinessPct: input.recovery?.[m]?.readinessPct ?? 100,
    };
  }

  // Coarse `chest` aggregate (average across Upper / Mid / Lower heads)
  const chestAvgScore = Math.round(
    (muscles.upper_chest.score + muscles.mid_chest.score + muscles.lower_chest.score) / 3
  );
  const chestMeta = scoreToRank(chestAvgScore);
  muscles.chest = {
    ...muscles.mid_chest,
    muscle: "chest",
    score: chestAvgScore,
    xp: muscles.upper_chest.xp + muscles.mid_chest.xp + muscles.lower_chest.xp,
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
  const avgMajorScore =
    majorDetails.reduce((acc, d) => acc + d.score, 0) / Math.max(1, majorDetails.length);

  // Symmetry score (lower std-dev across trained majors = higher symmetry)
  const variance =
    majorDetails.reduce((acc, d) => acc + Math.pow(d.score - avgMajorScore, 2), 0) /
    Math.max(1, majorDetails.length);
  const stdDev = Math.sqrt(variance);
  const symmetryScore = avgMajorScore < 3 ? 0 : Math.max(0, Math.min(100, Math.round(100 - stdDev * 1.9)));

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
    {
      id: "first_blood",
      title: "First Blood",
      desc: "Log your first ranked working set",
      unlocked: totalXp > 0,
      color: "#38BDF8",
    },
    {
      id: "intermediate_club",
      title: "C-Rank Club",
      desc: "Bring 3+ muscles to Rank C (Intermediate)",
      unlocked: countAtOrAbove("C") >= 3,
      color: "#10B981",
    },
    {
      id: "no_weak_links",
      title: "No Weak Links",
      desc: "Every major muscle at Rank D+ (Apprentice)",
      unlocked: majorDetails.every((d) => d.score >= 28),
      color: "#A855F7",
    },
    {
      id: "balanced_physique",
      title: "Golden Ratio",
      desc: "Achieve ≥80 Symmetry Score",
      unlocked: symmetryScore >= 80 && avgMajorScore >= 28,
      color: "#F59E0B",
    },
    {
      id: "elite_aura",
      title: "S-Rank Aura",
      desc: "Push any muscle group to Rank S (Elite)",
      unlocked: countAtOrAbove("S") >= 1,
      color: "#F43F5E",
    },
    {
      id: "apex_hunter",
      title: "Apex Physique",
      desc: "Reach Overall Rank A+ (Advanced)",
      unlocked: overallScore >= 76,
      color: "#2DD4BF",
    },
  ];

  return {
    overallScore,
    overallTier: overall.meta,
    nextTier: overall.nextMeta,
    progressPct: overall.progressPct,
    totalXp,
    symmetryScore,
    pushPullRatio: pullScore > 0 ? Math.round((pushScore / pullScore) * 100) / 100 : null,
    upperLowerRatio: lowerScore > 0 ? Math.round((upperScore / lowerScore) * 100) / 100 : null,
    strongestMuscle,
    weakestMuscle,
    muscles,
    badges,
  };
}

/**
 * Generates an optional non-persisted preview profile so first-time users can see
 * how S/A/B/C/D/E/F muscle rankings light up the anatomical body map.
 */
export function buildDemoPhysiqueRanks(): PhysiqueRankSummary {
  const demoScores: Record<MuscleGroup, { score: number; ex: string; e1rm: number; sets: number }> = {
    chest:       { score: 86, ex: "Barbell Bench Press", e1rm: 120, sets: 14 },
    upper_chest: { score: 80, ex: "Incline Dumbbell Press", e1rm: 92, sets: 8 },
    mid_chest:   { score: 93, ex: "Barbell Bench Press", e1rm: 120, sets: 9 },
    lower_chest: { score: 68, ex: "Weighted Chest Dip", e1rm: 102, sets: 5 },
    lats:        { score: 80, ex: "Weighted Pull-Up", e1rm: 112, sets: 12 },
    upper_back:  { score: 78, ex: "Chest-Supported Machine Row", e1rm: 100, sets: 11 },
    lower_back:  { score: 66, ex: "Romanian Deadlift", e1rm: 135, sets: 6 },
    traps:       { score: 62, ex: "Barbell Shrug", e1rm: 125, sets: 6 },
    front_delts: { score: 82, ex: "Overhead Press", e1rm: 72, sets: 9 },
    side_delts:  { score: 64, ex: "Cable Lateral Raise", e1rm: 18, sets: 14 },
    rear_delts:  { score: 48, ex: "Face Pull", e1rm: 16, sets: 10 },
    biceps:      { score: 68, ex: "Bayesian Cable Curl", e1rm: 26, sets: 11 },
    triceps:     { score: 79, ex: "Overhead Cable Triceps Ext", e1rm: 44, sets: 11 },
    forearms:    { score: 42, ex: "Wrist Curl", e1rm: 22, sets: 5 },
    quads:       { score: 74, ex: "Barbell Squat", e1rm: 132, sets: 12 },
    hamstrings:  { score: 50, ex: "Seated Leg Curl", e1rm: 72, sets: 9 },
    glutes:      { score: 64, ex: "Bulgarian Split Squat", e1rm: 110, sets: 8 },
    adductors:   { score: 34, ex: "Hip Adduction", e1rm: 55, sets: 4 },
    calves:      { score: 22, ex: "Standing Calf Raise", e1rm: 62, sets: 6 },
    abs:         { score: 48, ex: "Cable Crunch", e1rm: 38, sets: 9 },
  };

  const bw = 75;
  const muscles = {} as Record<MuscleGroup, MuscleRankDetail>;
  let totalXp = 0;

  for (const m of ALL_MUSCLES) {
    const d = demoScores[m];
    const { meta, nextMeta, progressPct } = scoreToRank(d.score);
    const bench = MUSCLE_BW_BENCHMARKS[m];
    const nextRatio = nextMeta ? ratioForScore(nextMeta.minScore, bench) : null;
    const xp = d.score * 48;
    totalXp += xp;
    muscles[m] = {
      muscle: m,
      score: d.score,
      xp,
      tier: meta.tier,
      label: meta.label,
      color: meta.color,
      glow: meta.glow,
      bgClass: meta.bgClass,
      nextTier: nextMeta,
      progressPct,
      bestExerciseName: d.ex,
      bestE1rmKg: d.e1rm,
      bwRatio: Math.round((d.e1rm / bw) * 100) / 100,
      targetKgForNextRank: nextRatio !== null ? Math.round(nextRatio * bw * 2) / 2 : null,
      totalEffectiveSets: d.sets * 8,
      weeklyEffectiveSets: d.sets,
      readinessPct: m === "mid_chest" || m === "upper_chest" || m === "triceps" ? 42 : m === "quads" ? 68 : 92,
    };
  }
  muscles.chest = { ...muscles.mid_chest, muscle: "chest" };

  const majors: MuscleGroup[] = [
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
  const majorDetails = majors.map((m) => muscles[m]);
  const avg = majorDetails.reduce((a, b) => a + b.score, 0) / majorDetails.length;
  const sorted = [...majorDetails].sort((a, b) => b.score - a.score);
  const overall = scoreToRank(Math.round(avg));

  return {
    overallScore: Math.round(avg),
    overallTier: overall.meta,
    nextTier: overall.nextMeta,
    progressPct: overall.progressPct,
    totalXp,
    symmetryScore: 69,
    pushPullRatio: 1.15,
    upperLowerRatio: 1.24,
    strongestMuscle: sorted[0],
    weakestMuscle: sorted[sorted.length - 1],
    muscles,
    badges: [
      { id: "first_blood", title: "First Blood", desc: "Log your first ranked working set", unlocked: true, color: "#38BDF8" },
      { id: "intermediate_club", title: "C-Rank Club", desc: "Bring 3+ muscles to Rank C (Intermediate)", unlocked: true, color: "#10B981" },
      { id: "no_weak_links", title: "No Weak Links", desc: "Every major muscle at Rank D+ (Apprentice)", unlocked: false, color: "#A855F7" },
      { id: "balanced_physique", title: "Golden Ratio", desc: "Achieve ≥80 Symmetry Score", unlocked: false, color: "#F59E0B" },
      { id: "elite_aura", title: "S-Rank Aura", desc: "Push any muscle group to Rank S (Elite)", unlocked: true, color: "#F43F5E" },
      { id: "apex_hunter", title: "Apex Physique", desc: "Reach Overall Rank A+ (Advanced)", unlocked: false, color: "#2DD4BF" },
    ],
  };
}
