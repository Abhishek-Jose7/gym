import { formatMuscleLabel, resolvePrimaryMuscle } from "./muscles";
import type { MuscleRecoveryStatus } from "./recovery";
import type { Exercise, MuscleGroup, WorkoutSession, WorkoutSet } from "@/types/db";

export type TrainingGoalId =
  | "aesthetic"
  | "strength"
  | "muscle_gain"
  | "fat_loss"
  | "athletic"
  | "endurance";

export interface TrainingGoalOption {
  id: TrainingGoalId;
  label: string;
  shortLabel: string;
  desc: string;
  repRange: string;
  repMin: number;
  repMax: number;
  restSec: number;
  priorityMuscles: MuscleGroup[];
  nutritionCue: string;
}

export const TRAINING_GOALS: TrainingGoalOption[] = [
  {
    id: "aesthetic",
    label: "Aesthetic / V-Taper",
    shortLabel: "Aesthetic",
    desc: "Wide shoulders, upper chest, narrow waist & balanced proportions",
    repRange: "8–12 (12–15 iso)",
    repMin: 8,
    repMax: 12,
    restSec: 90,
    priorityMuscles: ["upper_chest", "side_delts", "lats", "rear_delts", "abs", "biceps"],
    nutritionCue: "High protein (~1.8–2.2 g/kg) with a tight lean bulk or recomp.",
  },
  {
    id: "strength",
    label: "Max Strength",
    shortLabel: "Strength",
    desc: "Heavier weights, stronger main lifts & steady weekly progression",
    repRange: "4–6 heavy",
    repMin: 4,
    repMax: 6,
    restSec: 180,
    priorityMuscles: ["quads", "hamstrings", "mid_chest", "lats", "lower_back", "glutes"],
    nutritionCue: "Eat at maintenance or slight surplus with carbs around training.",
  },
  {
    id: "muscle_gain",
    label: "Overall Muscle Size",
    shortLabel: "Size",
    desc: "Balanced full-body hypertrophy with steady weekly set volume",
    repRange: "6–12",
    repMin: 6,
    repMax: 12,
    restSec: 120,
    priorityMuscles: ["mid_chest", "upper_chest", "lats", "upper_back", "quads", "triceps"],
    nutritionCue: "Small surplus (+150–250 kcal) and consistent sleep (7–9 hrs).",
  },
  {
    id: "fat_loss",
    label: "Lean Out & Keep Muscle",
    shortLabel: "Fat Loss",
    desc: "Hold strength while burning fat with focused, efficient sessions",
    repRange: "6–10 + 12–15",
    repMin: 6,
    repMax: 12,
    restSec: 90,
    priorityMuscles: ["upper_chest", "lats", "quads", "side_delts", "abs"],
    nutritionCue: "Keep protein high and add daily steps instead of crashing calories.",
  },
  {
    id: "athletic",
    label: "Athletic & Mobility",
    shortLabel: "Athletic",
    desc: "Power, balance, core stability & single-leg strength",
    repRange: "5–10 crisp",
    repMin: 5,
    repMax: 10,
    restSec: 120,
    priorityMuscles: ["glutes", "hamstrings", "quads", "abs", "rear_delts", "calves"],
    nutritionCue: "Fuel hard days with carbs; focus on hydration and recovery.",
  },
  {
    id: "endurance",
    label: "Stamina & Conditioning",
    shortLabel: "Stamina",
    desc: "Work capacity, muscular endurance & shorter active rest",
    repRange: "12–20",
    repMin: 12,
    repMax: 20,
    restSec: 60,
    priorityMuscles: ["quads", "glutes", "upper_back", "abs", "calves", "side_delts"],
    nutritionCue: "Balanced carbs and electrolytes help sustain longer higher-rep work.",
  },
];

export interface SuggestedGoalWorkout {
  id: string;
  title: string;
  subtitle: string;
  repRange: string;
  restSec: number;
  targetMuscles: MuscleGroup[];
  exercises: Exercise[];
}

export interface GoalRecommendationPlan {
  selected: TrainingGoalOption[];
  blendedRepRange: string;
  blendedRestSec: number;
  targetRepMax: number;
  weeklySplitHint: string;
  nutritionCue: string;
  priorityMuscles: MuscleGroup[];
  weakestFocusMuscles: MuscleGroup[];
  workouts: SuggestedGoalWorkout[];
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
  "lunge",
]);

function isSafeForEquipmentAndInjuries(
  ex: Exercise,
  equipmentProfile: string[],
  injuries: string[]
): boolean {
  if (ex.deleted_at || ex.category === "cardio" || ex.category === "stretching") return false;
  if (equipmentProfile.length > 0 && !equipmentProfile.includes(ex.equipment)) return false;
  const n = ex.name.toLowerCase();
  const injLower = injuries.map((i) => i.toLowerCase());
  if (injLower.some((i) => i.includes("shoulder")) && /\b(upright row|behind[- ]the[- ]neck|dips?)\b/.test(n)) {
    return false;
  }
  if (injLower.some((i) => i.includes("knee")) && /\b(sissy squat|jump squat|deep barbell squat)\b/.test(n)) {
    return false;
  }
  if (injLower.some((i) => i.includes("lower back") || i.includes("back")) && /\b(good morning|conventional deadlift)\b/.test(n)) {
    return false;
  }
  return true;
}

/**
 * Dynamic exercise scorer: ranks candidates by the user's real training history,
 * structured biomechanics (compound vs isolation / unilateral for athletic goals),
 * equipment preference, and readiness — never by string length.
 */
function scoreCandidateExercise(input: {
  ex: Exercise;
  userFreq: Map<string, number>;
  preferCompound: boolean;
  preferUnilateral: boolean;
  preferredEquipment: Set<string>;
  recovery?: Record<MuscleGroup, MuscleRecoveryStatus>;
}): number {
  const { ex, userFreq, preferCompound, preferUnilateral, preferredEquipment, recovery } = input;
  let score = 0;

  // 1. Strongly reward exercises the user actually knows and logs
  const freq = userFreq.get(ex.id) ?? 0;
  if (freq > 0) score += Math.min(40, 18 + freq * 4);

  // 2. Structural movement pattern match for the goal
  const isCompound = COMPOUND_PATTERNS.has(ex.movement_pattern);
  if (preferCompound && isCompound) score += 22;
  if (!preferCompound && !isCompound) score += 16;
  if (preferUnilateral && ex.is_unilateral) score += 15;

  // 3. Equipment alignment
  if (preferredEquipment.has(ex.equipment)) score += 10;

  // 4. Muscle readiness check (avoid hammering already-fatigued secondary muscles)
  if (recovery) {
    const primaryReady = recovery[resolvePrimaryMuscle(ex)]?.readinessPct ?? 100;
    score += (primaryReady - 50) * 0.2;
  }

  // 5. Reward richer secondary muscle coverage for compound/efficiency goals
  score += Math.min(6, ex.secondary_muscles.length * 2);
  return score;
}

export function getGoalTargetRepMax(goalIds: string[] = []): number {
  const selected = TRAINING_GOALS.filter((g) => goalIds.includes(g.id));
  if (selected.length === 0) return 10;
  const avg = selected.reduce((sum, g) => sum + g.repMax, 0) / selected.length;
  return Math.max(5, Math.min(18, Math.round(avg)));
}

export function buildGoalRecommendations(input: {
  goalIds: string[];
  exercises: Exercise[];
  equipmentProfile: string[];
  injuries: string[];
  sessions?: WorkoutSession[];
  sets?: WorkoutSet[];
  recovery?: Record<MuscleGroup, MuscleRecoveryStatus>;
  muscleScores?: Partial<Record<MuscleGroup, number>>;
  weeklyGoalWorkouts?: number;
}): GoalRecommendationPlan {
  const validIds = input.goalIds.filter((id): id is TrainingGoalId =>
    TRAINING_GOALS.some((g) => g.id === id)
  );
  const selected =
    validIds.length > 0
      ? TRAINING_GOALS.filter((g) => validIds.includes(g.id))
      : [TRAINING_GOALS[0]];

  const hasStrength = selected.some((g) => g.id === "strength");
  const hasAesthetic = selected.some((g) => g.id === "aesthetic");
  const hasEndurance = selected.some((g) => g.id === "endurance");
  const hasAthletic = selected.some((g) => g.id === "athletic");
  const hasFatLoss = selected.some((g) => g.id === "fat_loss");

  const blendedRestSec =
    selected.length === 1
      ? selected[0].restSec
      : Math.round(selected.reduce((s, g) => s + g.restSec, 0) / selected.length / 15) * 15;

  const targetRepMax = getGoalTargetRepMax(selected.map((s) => s.id));
  const blendedRepRange =
    selected.length === 1
      ? selected[0].repRange
      : hasStrength && (hasAesthetic || selected.some((g) => g.id === "muscle_gain"))
        ? "4–6 compounds · 10–12 isolations"
        : hasStrength && hasEndurance
          ? "5–6 main lifts · 12–15 finishers"
          : `${Math.min(...selected.map((s) => s.repMin))}–${Math.max(...selected.map((s) => s.repMax))} reps`;

  const weeklyDays = input.weeklyGoalWorkouts ?? 4;
  const weeklySplitHint =
    weeklyDays >= 5
      ? `${weeklyDays} days/wk · PPL or Upper/Lower + Delt/Arm specialization`
      : weeklyDays === 4
        ? `4 days/wk · ${hasStrength ? "Heavy Upper / Lower" : hasAthletic ? "Full-Body Power + Stability" : "Upper / Lower Hypertrophy"}`
        : `${weeklyDays} days/wk · ${hasEndurance ? "Conditioning Full-Body Circuits" : "Focused Full-Body Sessions"}`;

  // Compute user's real exercise frequency & preferred equipment from logged history
  const realSessionIds = new Set(
    (input.sessions ?? [])
      .filter((s) => !s.deleted_at && s.status === "completed" && !s.id.startsWith("calib-") && !s.id.startsWith("csv-import-"))
      .map((s) => s.id)
  );
  const userFreq = new Map<string, number>();
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));
  const eqFreq = new Map<string, number>();
  for (const s of input.sets ?? []) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
    if (realSessionIds.size > 0 && !realSessionIds.has(s.session_id)) continue;
    userFreq.set(s.exercise_id, (userFreq.get(s.exercise_id) ?? 0) + 1);
    const ex = exMap.get(s.exercise_id);
    if (ex) eqFreq.set(ex.equipment, (eqFreq.get(ex.equipment) ?? 0) + 1);
  }
  const preferredEquipment = new Set(
    eqFreq.size > 0
      ? Array.from(eqFreq.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k)
      : input.equipmentProfile
  );

  // Dynamically combine goal priority muscles with user's weakest ranked muscles!
  const goalMuscles = new Set<MuscleGroup>();
  for (const g of selected) {
    for (const m of g.priorityMuscles) goalMuscles.add(m);
  }
  const weakestFocusMuscles = input.muscleScores
    ? (Object.entries(input.muscleScores) as Array<[MuscleGroup, number]>)
        .filter(([m, sc]) => m !== "chest" && sc >= 0 && sc < 60)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 3)
        .map(([m]) => m)
    : [];
  const priorityMuscles = Array.from(new Set([...weakestFocusMuscles, ...goalMuscles])).slice(0, 6);

  const safePool = input.exercises.filter((e) =>
    isSafeForEquipmentAndInjuries(e, input.equipmentProfile, input.injuries)
  );
  const effectivePool = safePool.length >= 10 ? safePool : input.exercises.filter((e) => !e.deleted_at);

  const buildDay = (
    id: string,
    title: string,
    subtitle: string,
    muscles: MuscleGroup[],
    preferCompound: boolean
  ): SuggestedGoalWorkout => {
    const used = new Set<string>();
    const picked: Exercise[] = [];
    for (const m of muscles) {
      const candidates = effectivePool
        .filter((e) => !used.has(e.id) && resolvePrimaryMuscle(e) === m)
        .sort(
          (a, b) =>
            scoreCandidateExercise({
              ex: b,
              userFreq,
              preferCompound,
              preferUnilateral: hasAthletic,
              preferredEquipment,
              recovery: input.recovery,
            }) -
            scoreCandidateExercise({
              ex: a,
              userFreq,
              preferCompound,
              preferUnilateral: hasAthletic,
              preferredEquipment,
              recovery: input.recovery,
            })
        );
      if (candidates[0]) {
        used.add(candidates[0].id);
        picked.push(candidates[0]);
      }
    }
    return {
      id,
      title,
      subtitle,
      repRange: blendedRepRange,
      restSec: blendedRestSec,
      targetMuscles: muscles,
      exercises: picked,
    };
  };

  // Dynamically order workout days to put freshest muscle group first when recovery data exists
  const avgReady = (muscles: MuscleGroup[]) => {
    if (!input.recovery) return 100;
    return muscles.reduce((acc, m) => acc + (input.recovery![m]?.readinessPct ?? 100), 0) / muscles.length;
  };

  const pushMuscles: MuscleGroup[] = hasAesthetic
    ? ["upper_chest", "mid_chest", "side_delts", "front_delts", "triceps"]
    : ["mid_chest", "upper_chest", "front_delts", "side_delts", "triceps"];
  const pullMuscles: MuscleGroup[] = ["lats", "upper_back", "rear_delts", "traps", "biceps"];
  const legMuscles: MuscleGroup[] = ["quads", "hamstrings", "glutes", "calves", "abs"];

  const workouts = [
    buildDay(
      "goal-push",
      hasAesthetic ? "V-Taper Push & Side Delts" : hasFatLoss ? "Upper Push (Efficient)" : "Push Focus",
      hasAesthetic ? "Upper chest, lateral delts & triceps" : "Chest, shoulders & pressing power",
      pushMuscles,
      hasStrength || !hasEndurance
    ),
    buildDay(
      "goal-pull",
      hasAesthetic ? "Width, Rear Delts & Arms" : "Pull Focus",
      "Lats, upper back, rear delts, traps & biceps",
      pullMuscles,
      hasStrength || !hasEndurance
    ),
    buildDay(
      "goal-legs",
      hasAthletic ? "Athletic Legs & Core" : "Lower Body & Abs",
      "Quads, hamstrings, glutes, calves & core",
      legMuscles,
      true
    ),
  ].sort((a, b) => avgReady(b.targetMuscles) - avgReady(a.targetMuscles));

  const nutritionCue = selected
    .map((g) => g.nutritionCue)
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .slice(0, 2)
    .join(" ");

  return {
    selected,
    blendedRepRange,
    blendedRestSec,
    targetRepMax,
    weeklySplitHint,
    nutritionCue,
    priorityMuscles,
    weakestFocusMuscles,
    workouts,
  };
}

export function formatGoalMuscleChip(m: MuscleGroup): string {
  return formatMuscleLabel(m).split(" (")[0];
}
