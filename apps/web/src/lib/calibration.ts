import { db } from "./db";
import { displayToKg } from "./units";
import { uuidv7 } from "./uuid";
import type { Exercise, UnitSystem, WorkoutSet } from "@/types/db";

export interface CalibrationLiftInput {
  key: "bench" | "squat" | "deadlift" | "pulldown" | "ohp" | "curl";
  label: string;
  searchHint: string;
  weightDisplay: number;
  reps: number;
}

export const CALIBRATION_LIFTS: Array<Omit<CalibrationLiftInput, "weightDisplay" | "reps">> = [
  { key: "bench", label: "Barbell Bench Press", searchHint: "barbell bench press" },
  { key: "squat", label: "Barbell Back Squat", searchHint: "barbell squat" },
  { key: "deadlift", label: "Deadlift / RDL", searchHint: "romanian deadlift" },
  { key: "pulldown", label: "Lat Pulldown / Row", searchHint: "lat pulldown" },
  { key: "ohp", label: "Overhead Press", searchHint: "barbell shoulder press" },
  { key: "curl", label: "Dumbbell / Barbell Curl", searchHint: "barbell curl" },
];

/**
 * Matches a calibration lift name to the best real ExerciseDB record in Dexie.
 */
function findMatchingExercise(hint: string, library: Exercise[]): Exercise | undefined {
  const q = hint.toLowerCase();
  const exact = library.find((e) => e.name.toLowerCase() === q);
  if (exact) return exact;
  const includes = library.find((e) => e.name.toLowerCase().includes(q));
  if (includes) return includes;
  const firstWord = q.split(" ")[0];
  return library.find((e) => e.name.toLowerCase().includes(firstWord));
}

/**
 * Creates a real synthetic "Strength Calibration Baseline" workout session & sets
 * so experienced lifters immediately see their TRUE ranks (D/C/B/A/S) on Day 1
 * AND get realistic ghost placeholders on their first logged workout!
 */
export function buildCalibrationSessionAndSets(input: {
  userId: string;
  unit: UnitSystem;
  lifts: Array<{ key: CalibrationLiftInput["key"]; weightDisplay: number; reps: number }>;
  exercises: Exercise[];
}): { sets: WorkoutSet[]; sessionExercises: Array<{ exercise_id: string; exercise_name: string; superset_group_id: null; rest_sec: number; load_type: Exercise["load_type"]; is_unilateral: boolean; primary_muscle: Exercise["primary_muscle"]; movement_pattern: string }> } {
  const now = new Date().toISOString();
  const sessionId = uuidv7();
  const sets: WorkoutSet[] = [];
  const sessionExercises: Array<{
    exercise_id: string;
    exercise_name: string;
    superset_group_id: null;
    rest_sec: number;
    load_type: Exercise["load_type"];
    is_unilateral: boolean;
    primary_muscle: Exercise["primary_muscle"];
    movement_pattern: string;
  }> = [];

  for (const item of input.lifts) {
    if (item.weightDisplay <= 0 || item.reps <= 0) continue;
    const spec = CALIBRATION_LIFTS.find((c) => c.key === item.key);
    if (!spec) continue;
    const matched = findMatchingExercise(spec.searchHint, input.exercises);
    if (!matched) continue;

    sessionExercises.push({
      exercise_id: matched.id,
      exercise_name: matched.name,
      superset_group_id: null,
      rest_sec: 150,
      load_type: matched.load_type,
      is_unilateral: matched.is_unilateral,
      primary_muscle: matched.primary_muscle,
      movement_pattern: matched.movement_pattern,
    });

    sets.push({
      id: uuidv7(),
      user_id: input.userId,
      session_id: sessionId,
      exercise_id: matched.id,
      exercise_name: matched.name,
      superset_group_id: null,
      set_order: 1,
      weight_kg: displayToKg(item.weightDisplay, input.unit),
      added_weight_kg: 0,
      reps: Math.round(item.reps),
      rir: 1,
      rpe: 9,
      set_type: "N",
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

export async function saveCalibrationBaseline(input: {
  userId: string;
  unit: UnitSystem;
  lifts: Array<{ key: CalibrationLiftInput["key"]; weightDisplay: number; reps: number }>;
}): Promise<number> {
  const allEx = await db.exercises.toArray();
  const { sets, sessionExercises } = buildCalibrationSessionAndSets({
    userId: input.userId,
    unit: input.unit,
    lifts: input.lifts,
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
      split_day_name: "Calibration Baseline",
      status: "completed",
      deload_mode: false,
      target_muscles: [],
      session_exercises: sessionExercises,
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: now,
      ended_at: now,
      notes: "Baseline calibration entered during onboarding",
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    }),
    db.workout_sets.bulkPut(sets),
  ]);
  return sets.length;
}

/**
 * Lightweight CSV parser for Hevy & Strong workout exports.
 * Extracts best working set per exercise to instantly calibrate Ranks + History!
 */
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
  const sessionId = uuidv7();
  const sessionExercises = parsed.map((p) => ({
    exercise_id: p.exercise.id,
    exercise_name: p.exercise.name,
    superset_group_id: null,
    rest_sec: 120,
    load_type: p.exercise.load_type,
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
