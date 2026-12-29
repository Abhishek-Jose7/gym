import { db } from "./db";
import { resolvePrimaryMuscle } from "./muscles";
import { displayToKg } from "./units";
import { uuidv7 } from "./uuid";
import type { Exercise, MuscleGroup, UnitSystem, WorkoutSet } from "@/types/db";

export interface CalibrationLiftEntry {
  exerciseId: string;
  weightDisplay: number;
  reps: number;
}

export type SelfEstimateLevel = "beginner" | "apprentice" | "intermediate" | "advanced";
export type CalibrationGroupId =
  | "chest"
  | "back"
  | "shoulders"
  | "biceps"
  | "triceps"
  | "legs"
  | "abs_forearms";

export const CALIBRATION_GROUPS: Array<{
  id: CalibrationGroupId;
  label: string;
  muscles: MuscleGroup[];
  suggestions: string[];
}> = [
  {
    id: "chest",
    label: "Chest",
    muscles: ["upper_chest", "mid_chest", "lower_chest", "chest"],
    suggestions: [
      "Incline Dumbbell Press",
      "Flat Machine Chest Press",
      "Pec Deck Machine Fly",
      "Cable Crossover",
      "Weighted Chest Dip",
      "Decline Dumbbell Press",
      "Incline Barbell Bench Press",
      "Barbell Bench Press - Medium Grip",
      "Push-Ups",
      "Dumbbell Flyes",
    ],
  },
  {
    id: "back",
    label: "Back",
    muscles: ["lats", "upper_back", "lower_back", "traps"],
    suggestions: [
      "Chest-Supported Machine Row",
      "Wide-Grip Lat Pulldown",
      "Weighted Pull-Up",
      "Seated Cable Rows",
      "Assisted Pull-Up Machine",
      "One-Arm Dumbbell Row",
      "T-Bar Row",
      "Straight-Arm Pulldown",
      "Dumbbell Shrug",
      "Back Extension",
    ],
  },
  {
    id: "shoulders",
    label: "Shoulders",
    muscles: ["front_delts", "side_delts", "rear_delts"],
    suggestions: [
      "Dumbbell Shoulder Press",
      "Cable Lateral Raise (Single-Arm)",
      "Side Lateral Raise",
      "Face Pull",
      "Reverse Machine Flyes",
      "Machine Shoulder Press",
      "Rear Delt Dumbbell Fly",
      "Arnold Dumbbell Press",
      "Cable Front Raise",
      "Bent Over Low-Pulley Side Lateral",
    ],
  },
  {
    id: "biceps",
    label: "Biceps",
    muscles: ["biceps"],
    suggestions: [
      "Bayesian Cable Curl",
      "Dumbbell Bicep Curl",
      "Hammer Curls",
      "Preacher Curl",
      "Incline Dumbbell Curl",
      "EZ-Bar Curl",
      "Standing Cable Curl",
      "Concentration Curls",
      "Spider Curl",
      "Machine Bicep Curl",
    ],
  },
  {
    id: "triceps",
    label: "Triceps",
    muscles: ["triceps"],
    suggestions: [
      "Overhead Cable Triceps Extension",
      "Triceps Pushdown - Rope Attachment",
      "Triceps Pushdown",
      "Weighted Chest Dip",
      "Skull Crusher",
      "Seated Triceps Press",
      "Close-Grip Barbell Bench Press",
      "Tricep Dumbbell Kickback",
      "Single-Arm Cable Pushdown",
      "Cable Rope Overhead Triceps Extension",
    ],
  },
  {
    id: "legs",
    label: "Legs",
    muscles: ["quads", "hamstrings", "glutes", "adductors", "calves"],
    suggestions: [
      "Leg Press",
      "Pendulum Squat",
      "Hack Squat",
      "Bulgarian Split Squat (Dumbbell)",
      "Dumbbell Romanian Deadlift",
      "Seated Leg Curl",
      "Lying Leg Curls",
      "Leg Extensions",
      "Walking Lunges",
      "Hip Thrust",
      "Standing Calf Raises",
      "Seated Calf Raise",
      "Barbell Squat",
    ],
  },
  {
    id: "abs_forearms",
    label: "Core & Forearms",
    muscles: ["abs", "forearms"],
    suggestions: [
      "Cable Crunch",
      "Hanging Leg Raise",
      "Ab Roller",
      "Plank",
      "Wrist Curl",
      "Reverse Barbell Curl",
      "Farmer's Walk",
      "Dead Hang",
    ],
  },
];

export function findMatchingExercise(hint: string, library: Exercise[]): Exercise | undefined {
  const q = hint.toLowerCase().trim();
  const exact = library.find((e) => e.name.toLowerCase() === q);
  if (exact) return exact;
  const includes = library.find((e) => e.name.toLowerCase().includes(q));
  if (includes) return includes;
  const firstWord = q.split(" ")[0];
  return library.find((e) => e.name.toLowerCase().includes(firstWord));
}

/**
 * Returns up to `limit` real exercises from the 910-exercise Dexie library for a muscle group,
 * placing curated modern staples first so users don't have to memorize lift names.
 */
export function getCalibrationExercisesForGroup(
  groupId: CalibrationGroupId,
  library: Exercise[],
  options?: { equipmentFilter?: string; search?: string; limit?: number }
): Exercise[] {
  const group = CALIBRATION_GROUPS.find((g) => g.id === groupId);
  if (!group) return [];
  const targetSet = new Set<MuscleGroup>(group.muscles);
  const limit = options?.limit ?? 40;
  const eq = options?.equipmentFilter?.toLowerCase();
  const q = options?.search?.trim().toLowerCase() ?? "";

  const curatedMatches: Exercise[] = [];
  const seen = new Set<string>();
  for (const hint of group.suggestions) {
    const m = findMatchingExercise(hint, library);
    if (m && !m.deleted_at && !seen.has(m.id)) {
      if (!eq || eq === "all" || m.equipment.toLowerCase() === eq) {
        if (!q || m.name.toLowerCase().includes(q)) {
          seen.add(m.id);
          curatedMatches.push(m);
        }
      }
    }
  }

  const rest = library
    .filter((ex) => {
      if (ex.deleted_at || seen.has(ex.id)) return false;
      if (ex.category === "stretching" || ex.category === "cardio") return false;
      const primary = resolvePrimaryMuscle(ex);
      if (!targetSet.has(primary) && !targetSet.has(ex.primary_muscle)) return false;
      if (eq && eq !== "all" && ex.equipment.toLowerCase() !== eq) return false;
      if (q && !ex.name.toLowerCase().includes(q) && !ex.equipment.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const rank = (e: Exercise) => {
        if (e.id.startsWith("lockin-")) return 0;
        if (e.equipment === "cable" || e.equipment === "machine") return 1;
        if (e.equipment === "dumbbell") return 2;
        if (e.equipment === "barbell") return 3;
        return 4;
      };
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });

  return [...curatedMatches, ...rest].slice(0, limit);
}

export function buildFlexibleCalibrationSets(input: {
  userId: string;
  unit: UnitSystem;
  entries: CalibrationLiftEntry[];
  exercises: Exercise[];
}): {
  sets: WorkoutSet[];
  sessionExercises: Array<{
    exercise_id: string;
    exercise_name: string;
    superset_group_id: null;
    rest_sec: number;
    load_type: Exercise["load_type"];
    metric_schema: Exercise["metric_schema"];
    is_unilateral: boolean;
    primary_muscle: Exercise["primary_muscle"];
    movement_pattern: string;
  }>;
} {
  const now = new Date().toISOString();
  const sessionId = `calib-${uuidv7()}`;
  const exMap = new Map(input.exercises.map((e) => [e.id, e]));
  const sets: WorkoutSet[] = [];
  const sessionExercises: Array<{
    exercise_id: string;
    exercise_name: string;
    superset_group_id: null;
    rest_sec: number;
    load_type: Exercise["load_type"];
    metric_schema: Exercise["metric_schema"];
    is_unilateral: boolean;
    primary_muscle: Exercise["primary_muscle"];
    movement_pattern: string;
  }> = [];

  for (let i = 0; i < input.entries.length; i++) {
    const entry = input.entries[i];
    if (entry.reps <= 0) continue;
    const ex = exMap.get(entry.exerciseId);
    if (!ex) continue;
    if (ex.load_type !== "bodyweight" && entry.weightDisplay <= 0) continue;

    const loadKg = ex.load_type === "bodyweight" ? 0 : displayToKg(entry.weightDisplay, input.unit);
    sessionExercises.push({
      exercise_id: ex.id,
      exercise_name: ex.name,
      superset_group_id: null,
      rest_sec: 120,
      load_type: ex.load_type,
      metric_schema: ex.metric_schema ?? (ex.load_type === "bodyweight" ? "reps_only" : "weight_reps"),
      is_unilateral: ex.is_unilateral,
      primary_muscle: ex.primary_muscle,
      movement_pattern: ex.movement_pattern,
    });

    sets.push({
      id: uuidv7(),
      user_id: input.userId,
      session_id: sessionId,
      exercise_id: ex.id,
      exercise_name: ex.name,
      superset_group_id: null,
      set_order: i + 1,
      weight_kg: ex.load_type === "weighted_bw" ? 0 : loadKg,
      added_weight_kg: ex.load_type === "weighted_bw" ? loadKg : 0,
      reps: Math.round(entry.reps),
      rir: 1,
      rpe: 9,
      set_type: "N",
      is_spotted: false,
      is_pr: false,
      pr_types: [],
      completed_at: now,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });
  }

  return { sets, sessionExercises };
}

export async function saveFlexibleCalibration(input: {
  userId: string;
  unit: UnitSystem;
  entries: CalibrationLiftEntry[];
}): Promise<number> {
  const allEx = await db.exercises.toArray();
  const { sets, sessionExercises } = buildFlexibleCalibrationSets({
    userId: input.userId,
    unit: input.unit,
    entries: input.entries,
    exercises: allEx,
  });
  if (sets.length === 0) return 0;

  const now = new Date().toISOString();
  const sessionId = sets[0].session_id;
  await Promise.all([
    db.workout_sessions.put({
      id: sessionId,
      user_id: input.userId,
      routine_id: null,
      split_day_name: "Strength Calibration Baseline",
      status: "completed",
      deload_mode: false,
      target_muscles: [],
      session_exercises: sessionExercises,
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: now,
      last_activity_at: now,
      ended_at: now,
      notes: "Custom lift baseline selected during onboarding",
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    }),
    db.workout_sets.bulkPut(sets),
  ]);
  return sets.length;
}

export async function saveQuickSelfEstimate(input: {
  userId: string;
  bodyWeightKg: number;
  levels: Record<"chest" | "back" | "legs" | "shoulders" | "biceps" | "triceps", SelfEstimateLevel>;
}): Promise<number> {
  const allEx = await db.exercises.toArray();
  const bw = input.bodyWeightKg > 25 ? input.bodyWeightKg : 75;
  const mult: Record<SelfEstimateLevel, number> = {
    beginner: 0.55,
    apprentice: 0.78,
    intermediate: 1.0,
    advanced: 1.38,
  };

  const templates: Array<{
    zone: "chest" | "back" | "legs" | "shoulders" | "biceps" | "triceps";
    hint: string;
    baseRatio: number;
    reps: number;
  }> = [
    { zone: "chest", hint: "Flat Machine Chest Press", baseRatio: 0.85, reps: 8 },
    { zone: "chest", hint: "Incline Dumbbell Press", baseRatio: 0.35, reps: 8 },
    { zone: "back", hint: "Wide-Grip Lat Pulldown", baseRatio: 0.85, reps: 8 },
    { zone: "back", hint: "Chest-Supported Machine Row", baseRatio: 0.8, reps: 8 },
    { zone: "legs", hint: "Leg Press", baseRatio: 2.1, reps: 10 },
    { zone: "legs", hint: "Seated Leg Curl", baseRatio: 0.8, reps: 10 },
    { zone: "shoulders", hint: "Dumbbell Shoulder Press", baseRatio: 0.25, reps: 8 },
    { zone: "shoulders", hint: "Cable Lateral Raise (Single-Arm)", baseRatio: 0.14, reps: 12 },
    { zone: "biceps", hint: "Bayesian Cable Curl", baseRatio: 0.21, reps: 10 },
    { zone: "triceps", hint: "Overhead Cable Triceps Extension", baseRatio: 0.33, reps: 10 },
  ];

  const entries: CalibrationLiftEntry[] = [];
  for (const t of templates) {
    const ex = findMatchingExercise(t.hint, allEx);
    if (!ex) continue;
    const estKg = Math.max(4, Math.round(bw * t.baseRatio * mult[input.levels[t.zone]]));
    entries.push({ exerciseId: ex.id, weightDisplay: estKg, reps: t.reps });
  }

  return saveFlexibleCalibration({
    userId: input.userId,
    unit: "kg",
    entries,
  });
}

export function parseHevyOrStrongCsv(
  csvText: string,
  library: Exercise[],
  defaultUnit: UnitSystem = "kg"
): Array<{ exercise: Exercise; weightKg: number; reps: number }> {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };

  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const exIdx = header.findIndex((h) => h.includes("exercise"));
  const weightIdx = header.findIndex((h) => h.includes("weight"));
  const repsIdx = header.findIndex((h) => h === "reps" || h.includes("rep"));
  if (exIdx === -1 || weightIdx === -1 || repsIdx === -1) return [];

  const isLbHeader = header[weightIdx].includes("lb");
  const unit: UnitSystem = isLbHeader ? "lb" : header[weightIdx].includes("kg") ? "kg" : defaultUnit;

  const bestByExId = new Map<string, { exercise: Exercise; weightKg: number; reps: number; score: number }>();

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const rawName = (cols[exIdx] ?? "").replace(/\(.*?\)/g, "").trim();
    const wRaw = Number(cols[weightIdx]);
    const rRaw = Number(cols[repsIdx]);
    if (!rawName || !Number.isFinite(wRaw) || wRaw <= 0 || !Number.isFinite(rRaw) || rRaw <= 0) continue;

    const matched = findMatchingExercise(rawName, library);
    if (!matched) continue;

    const weightKg = displayToKg(wRaw, unit);
    const score = weightKg * (1 + rRaw / 30);
    const prev = bestByExId.get(matched.id);
    if (!prev || score > prev.score) {
      bestByExId.set(matched.id, { exercise: matched, weightKg, reps: Math.round(rRaw), score });
    }
  }

  return Array.from(bestByExId.values()).map(({ exercise, weightKg, reps }) => ({
    exercise,
    weightKg,
    reps,
  }));
}

export async function importBestSetsFromCsv(
  userId: string,
  csvText: string,
  defaultUnit: UnitSystem
): Promise<number> {
  const allEx = await db.exercises.toArray();
  const parsed = parseHevyOrStrongCsv(csvText, allEx, defaultUnit);
  if (parsed.length === 0) return 0;

  const now = new Date().toISOString();
  const sessionId = `csv-import-${uuidv7()}`;
  const sessionExercises = parsed.map((p) => ({
    exercise_id: p.exercise.id,
    exercise_name: p.exercise.name,
    superset_group_id: null,
    rest_sec: 120,
    load_type: p.exercise.load_type,
    metric_schema: p.exercise.metric_schema ?? "weight_reps",
    is_unilateral: p.exercise.is_unilateral,
    primary_muscle: p.exercise.primary_muscle,
    movement_pattern: p.exercise.movement_pattern,
  }));

  const setRows = parsed.map((p, idx) => ({
    id: uuidv7(),
    user_id: userId,
    session_id: sessionId,
    exercise_id: p.exercise.id,
    exercise_name: p.exercise.name,
    superset_group_id: null,
    set_order: idx + 1,
    weight_kg: p.weightKg,
    added_weight_kg: 0,
    reps: p.reps,
    rir: 1,
    rpe: null,
    set_type: "N" as const,
    is_spotted: false,
    is_pr: false,
    pr_types: [],
    completed_at: now,
    sync_status: "pending" as const,
    updated_at: now,
    deleted_at: null,
  }));

  await Promise.all([
    db.workout_sessions.put({
      id: sessionId,
      user_id: userId,
      routine_id: null,
      split_day_name: "Imported History Baseline",
      status: "completed",
      deload_mode: false,
      target_muscles: [],
      session_exercises: sessionExercises,
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: now,
      last_activity_at: now,
      ended_at: now,
      notes: "Imported best sets from Hevy/Strong CSV",
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    }),
    db.workout_sets.bulkPut(setRows),
  ]);
  return parsed.length;
}

export type { MuscleGroup };
