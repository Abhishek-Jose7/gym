import { db } from "./db";
import { isContraindicatedByInjury } from "./fatigue-engine";
import { resolvePrimaryMuscle } from "./muscles";
import { uuidv7 } from "./uuid";
import type { Exercise, MuscleGroup, Routine, RoutineExerciseItem } from "@/types/db";

export interface CustomDayDraft {
  id: string;
  day_name: string;
  day_of_week: number | null; // 0=Sun..6=Sat
  muscles: MuscleGroup[];
}

export interface SplitPreset {
  id: string;
  name: string;
  subtitle: string;
  days: Array<{
    day_name: string;
    day_of_week: number;
    muscles: MuscleGroup[];
  }>;
}

export const SPLIT_MUSCLE_CHIPS: Array<{ id: MuscleGroup; label: string }> = [
  { id: "upper_chest", label: "Upper Chest" },
  { id: "mid_chest", label: "Mid Chest" },
  { id: "lower_chest", label: "Lower Chest" },
  { id: "front_delts", label: "Front Delts" },
  { id: "side_delts", label: "Side Delts" },
  { id: "rear_delts", label: "Rear Delts" },
  { id: "lats", label: "Lats" },
  { id: "upper_back", label: "Upper Back" },
  { id: "traps", label: "Traps" },
  { id: "biceps", label: "Biceps" },
  { id: "triceps", label: "Triceps" },
  { id: "forearms", label: "Forearms" },
  { id: "quads", label: "Quads" },
  { id: "hamstrings", label: "Hamstrings" },
  { id: "glutes", label: "Glutes" },
  { id: "calves", label: "Calves" },
  { id: "abs", label: "Abs" },
];

export const SPLIT_PRESETS: SplitPreset[] = [
  {
    id: "ppl",
    name: "PPL",
    subtitle: "Push · Pull · Legs (3 or 6d)",
    days: [
      { day_name: "Push A", day_of_week: 1, muscles: ["upper_chest", "mid_chest", "front_delts", "side_delts", "triceps"] },
      { day_name: "Pull A", day_of_week: 2, muscles: ["lats", "upper_back", "rear_delts", "biceps"] },
      { day_name: "Legs A", day_of_week: 3, muscles: ["quads", "hamstrings", "glutes", "calves", "abs"] },
    ],
  },
  {
    id: "upper_lower",
    name: "Upper / Lower",
    subtitle: "Balanced 4-day frequency",
    days: [
      { day_name: "Upper A", day_of_week: 1, muscles: ["upper_chest", "mid_chest", "lats", "upper_back", "side_delts", "biceps", "triceps"] },
      { day_name: "Lower A", day_of_week: 2, muscles: ["quads", "hamstrings", "glutes", "calves", "abs"] },
      { day_name: "Upper B", day_of_week: 4, muscles: ["upper_chest", "lats", "rear_delts", "side_delts", "biceps", "triceps"] },
      { day_name: "Lower B", day_of_week: 5, muscles: ["hamstrings", "quads", "glutes", "calves"] },
    ],
  },
  {
    id: "arnold",
    name: "Arnold",
    subtitle: "Chest/Back · Shoulders/Arms · Legs",
    days: [
      { day_name: "Chest & Back", day_of_week: 1, muscles: ["upper_chest", "mid_chest", "lats", "upper_back"] },
      { day_name: "Shoulders & Arms", day_of_week: 2, muscles: ["front_delts", "side_delts", "rear_delts", "biceps", "triceps"] },
      { day_name: "Legs", day_of_week: 3, muscles: ["quads", "hamstrings", "glutes", "calves", "abs"] },
    ],
  },
  {
    id: "hybrid_6",
    name: "6-Day Hybrid",
    subtitle: "Arms · Chest/Shldr · Back/Rear · Legs · Arms/Shldr · Chest/Back",
    days: [
      { day_name: "Arms", day_of_week: 1, muscles: ["biceps", "triceps", "forearms"] },
      { day_name: "Chest & Shoulders", day_of_week: 2, muscles: ["upper_chest", "mid_chest", "lower_chest", "front_delts", "side_delts"] },
      { day_name: "Back & Rear Delts", day_of_week: 3, muscles: ["lats", "upper_back", "rear_delts", "traps"] },
      { day_name: "Legs", day_of_week: 4, muscles: ["quads", "hamstrings", "glutes", "calves", "abs"] },
      { day_name: "Arms & Shoulders", day_of_week: 5, muscles: ["biceps", "triceps", "front_delts", "side_delts", "rear_delts"] },
      { day_name: "Chest & Back", day_of_week: 6, muscles: ["upper_chest", "mid_chest", "lats", "upper_back"] },
    ],
  },
  {
    id: "full_body",
    name: "Full Body",
    subtitle: "3×/week high efficiency",
    days: [
      { day_name: "Full Body A", day_of_week: 1, muscles: ["quads", "mid_chest", "lats", "side_delts", "abs"] },
      { day_name: "Full Body B", day_of_week: 3, muscles: ["hamstrings", "upper_chest", "upper_back", "rear_delts", "biceps"] },
      { day_name: "Full Body C", day_of_week: 5, muscles: ["glutes", "mid_chest", "lats", "triceps", "calves"] },
    ],
  },
];

/**
 * Generates a readable human day name straight from selected muscle chips
 * (e.g. ["lats", "upper_back", "rear_delts"] -> "Back & Rear Delts").
 */
export function autoNameDayFromMuscles(muscles: MuscleGroup[]): string {
  if (muscles.length === 0) return "Custom Day";
  const labels = new Set<string>();
  const has = (m: MuscleGroup) => muscles.includes(m);

  if (has("upper_chest") || has("mid_chest") || has("lower_chest") || has("chest")) labels.add("Chest");
  if (has("lats") || has("upper_back") || has("traps") || has("lower_back")) labels.add("Back");
  if (has("biceps") && has("triceps")) labels.add("Arms");
  else {
    if (has("biceps")) labels.add("Biceps");
    if (has("triceps")) labels.add("Triceps");
  }
  if (has("front_delts") || has("side_delts")) labels.add("Shoulders");
  else if (has("rear_delts")) labels.add("Rear Delts");
  if (has("quads") || has("hamstrings") || has("glutes") || has("adductors") || has("calves")) labels.add("Legs");
  if (has("abs") && labels.size === 0) labels.add("Core");

  const list = Array.from(labels);
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} & ${list[1]}`;
  return `${list[0]}, ${list[1]} & ${list[2]}`;
}

/**
 * Picks equipment-aware, injury-safe, non-redundant hypertrophy exercises
 * from the 910-exercise library for ANY combination of target muscles.
 */
export function generateExercisesForMuscles(input: {
  muscles: MuscleGroup[];
  library: Exercise[];
  equipmentProfile: string[];
  injuries: string[];
  maxExercises?: number;
}): RoutineExerciseItem[] {
  const maxEx = input.maxExercises ?? 6;
  const eqSet = new Set(
    (input.equipmentProfile.length
      ? input.equipmentProfile
      : ["barbell", "dumbbell", "cable", "machine", "bodyweight"]
    ).map((e) => e.toLowerCase())
  );

  // Curated hypertrophy priority names (machine/DB/cable-friendly, no forced deadlift/BB bench)
  const PREFERRED_RANK = (e: Exercise) => {
    const n = e.name.toLowerCase();
    if (/lockin-/.test(e.id)) return 0; // Curated modern hypertrophy staples
    if (/leg press|incline dumbbell|chest-supported|lat pulldown|bayesian|cable lateral|face pull|seated leg curl|pec deck/.test(n)) return 1;
    if (e.equipment === "cable" || e.equipment === "machine") return 2;
    if (e.equipment === "dumbbell") return 3;
    if (e.equipment === "bodyweight") return 4;
    return 5;
  };

  const chosen: RoutineExerciseItem[] = [];
  const usedIds = new Set<string>();
  const usedPatterns = new Set<string>();

  // Give each requested muscle at least 1 exercise first, avoiding redundant movement planes
  const targetCount = Math.min(maxEx, Math.max(input.muscles.length, 4));
  const queue: MuscleGroup[] = [...input.muscles];
  let idx = 0;
  while (chosen.length < targetCount && idx < queue.length * 2 && queue.length > 0) {
    const target = queue[idx % queue.length];
    idx++;

    const candidates = input.library
      .filter((ex) => {
        if (ex.deleted_at || usedIds.has(ex.id)) return false;
        if (ex.category === "cardio" || ex.category === "stretching") return false;
        if (resolvePrimaryMuscle(ex) !== target) return false;
        if (!eqSet.has(ex.equipment.toLowerCase()) && ex.equipment !== "bodyweight") return false;
        if (isContraindicatedByInjury(ex, input.injuries)) return false;
        return true;
      })
      .sort((a, b) => PREFERRED_RANK(a) - PREFERRED_RANK(b));

    const pick =
      candidates.find((c) => !usedPatterns.has(`${target}:${c.movement_pattern}`)) ?? candidates[0];
    if (!pick) continue;

    usedIds.add(pick.id);
    usedPatterns.add(`${target}:${pick.movement_pattern}`);
    const isCompound = [
      "horizontal_push",
      "incline_push",
      "decline_push",
      "vertical_push",
      "horizontal_pull",
      "vertical_pull",
      "squat",
      "hip_hinge",
      "lunge",
    ].includes(pick.movement_pattern);

    chosen.push({
      exercise_id: pick.id,
      exercise_name: pick.name,
      target_sets: isCompound ? 3 : 3,
      target_reps: isCompound ? "8-12" : "10-15",
      default_rest_sec: isCompound ? 150 : 90,
      superset_group_id: null,
    });
  }

  return chosen;
}

export async function applyDynamicSplit(input: {
  userId: string;
  splitName: string;
  days: CustomDayDraft[];
  equipmentProfile: string[];
  injuries: string[];
  replaceExisting?: boolean;
  autoPopulate?: boolean; // Defaults to FALSE so users start blank and choose their own lifts!
}): Promise<Routine[]> {
  const library = input.autoPopulate ? await db.exercises.toArray() : [];
  const now = new Date().toISOString();

  if (input.replaceExisting) {
    const existing = await db.routines.filter((r) => !r.deleted_at).toArray();
    if (existing.length > 0) {
      await Promise.all(
        existing.map((r) =>
          db.routines.update(r.id, { deleted_at: now, sync_status: "pending", updated_at: now })
        )
      );
    }
  }

  const created: Routine[] = input.days.map((d) => {
    const exercises = input.autoPopulate
      ? generateExercisesForMuscles({
          muscles: d.muscles,
          library,
          equipmentProfile: input.equipmentProfile,
          injuries: input.injuries,
          maxExercises: d.muscles.length >= 5 ? 6 : 5,
        })
      : [];
    return {
      id: uuidv7(),
      user_id: input.userId,
      split_name: input.splitName.trim() || "Custom",
      day_name: d.day_name.trim() || autoNameDayFromMuscles(d.muscles),
      day_of_week: d.day_of_week,
      target_muscles: d.muscles,
      exercise_order: exercises,
      mesocycle_week: 1,
      mesocycle_length: 6,
      deload_mode: false,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    };
  });

  if (created.length > 0) {
    await Promise.all([
      db.routines.bulkPut(created),
      db.users_profile.update(input.userId, {
        active_split_id: created[0].id,
        sync_status: "pending",
        updated_at: now,
      }),
    ]);
  }
  return created;
}
