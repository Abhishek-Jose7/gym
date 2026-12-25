import type { GoalType, Routine, UserProfile } from "@/types/db";
import { uuidv7 } from "./uuid";

export const DEFAULT_LOCAL_USER_ID = "01940000-0000-7000-8000-000000000001";

export function createDefaultProfile(userId: string = DEFAULT_LOCAL_USER_ID): UserProfile {
  return {
    id: userId,
    goal_type: "recomp" as GoalType,
    unit_system: "kg",
    sex: "male",
    age: 26,
    height_cm: 176,
    activity_level: "moderate",
    kcal_target: 2300,
    protein_g: 160,
    carbs_g: 255,
    fat_g: 68,
    active_split_id: null,
    equipment_profile: ["barbell", "dumbbell", "cable", "machine", "bodyweight"],
    injuries: [],
    bar_weight_kg: 20,
    sound_enabled: true,
    onboarding_complete: false,
    diet_preference: "high-protein balanced",
    last_tdee_check_date: null,
    sync_status: "pending",
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

export function createStarterRoutines(userId: string): Routine[] {
  const now = new Date().toISOString();
  const base = {
    user_id: userId,
    mesocycle_week: 1,
    mesocycle_length: 6,
    deload_mode: false,
    sync_status: "pending" as const,
    updated_at: now,
    deleted_at: null,
  };

  return [
    {
      ...base,
      id: uuidv7(),
      split_name: "PPL",
      day_name: "Push A — Chest & Delts",
      day_of_week: 1,
      target_muscles: ["chest", "front_delts", "side_delts", "triceps"],
      exercise_order: [
        { exercise_id: "barbell-bench-press---medium-grip", exercise_name: "Barbell Bench Press - Medium Grip", target_sets: 3, target_reps: "6-8", default_rest_sec: 180 },
        { exercise_id: "incline-dumbbell-press", exercise_name: "Incline Dumbbell Press", target_sets: 3, target_reps: "8-12", default_rest_sec: 150 },
        { exercise_id: "lockin-cable-lateral-raise", exercise_name: "Cable Lateral Raise (Single-Arm)", target_sets: 3, target_reps: "12-15", default_rest_sec: 90 },
        { exercise_id: "lockin-pec-deck-fly", exercise_name: "Pec Deck Machine Fly", target_sets: 2, target_reps: "10-15", default_rest_sec: 90 },
        { exercise_id: "lockin-overhead-cable-tricep-ext", exercise_name: "Overhead Cable Triceps Extension", target_sets: 3, target_reps: "10-12", default_rest_sec: 90 },
      ],
    },
    {
      ...base,
      id: uuidv7(),
      split_name: "PPL",
      day_name: "Pull A — Back & Biceps",
      day_of_week: 2,
      target_muscles: ["lats", "upper_back", "rear_delts", "biceps"],
      exercise_order: [
        { exercise_id: "lockin-weighted-pull-up", exercise_name: "Weighted Pull-Up", target_sets: 3, target_reps: "6-10", default_rest_sec: 180 },
        { exercise_id: "lockin-chest-supported-row", exercise_name: "Chest-Supported Machine Row", target_sets: 3, target_reps: "8-12", default_rest_sec: 150 },
        { exercise_id: "face-pull", exercise_name: "Face Pull", target_sets: 3, target_reps: "12-15", default_rest_sec: 90 },
        { exercise_id: "lockin-bayesian-cable-curl", exercise_name: "Bayesian Cable Curl", target_sets: 3, target_reps: "10-12", default_rest_sec: 90 },
      ],
    },
    {
      ...base,
      id: uuidv7(),
      split_name: "PPL",
      day_name: "Legs A — Quads & Posterior",
      day_of_week: 3,
      target_muscles: ["quads", "hamstrings", "glutes", "calves", "abs"],
      exercise_order: [
        { exercise_id: "barbell-squat", exercise_name: "Barbell Squat", target_sets: 3, target_reps: "6-8", default_rest_sec: 180 },
        { exercise_id: "lockin-romanian-deadlift-db", exercise_name: "Dumbbell Romanian Deadlift", target_sets: 3, target_reps: "8-12", default_rest_sec: 150 },
        { exercise_id: "lockin-bulgarian-split-squat", exercise_name: "Bulgarian Split Squat (Dumbbell)", target_sets: 2, target_reps: "10-12", default_rest_sec: 120 },
        { exercise_id: "seated-leg-curl", exercise_name: "Seated Leg Curl", target_sets: 3, target_reps: "10-15", default_rest_sec: 90 },
        { exercise_id: "standing-calf-raises", exercise_name: "Standing Calf Raises", target_sets: 3, target_reps: "12-15", default_rest_sec: 75 },
      ],
    },
    {
      ...base,
      id: uuidv7(),
      split_name: "Upper/Lower",
      day_name: "Upper Hypertrophy",
      day_of_week: 5,
      target_muscles: ["chest", "lats", "upper_back", "side_delts", "biceps", "triceps"],
      exercise_order: [
        { exercise_id: "incline-dumbbell-press", exercise_name: "Incline Dumbbell Press", target_sets: 3, target_reps: "8-10", default_rest_sec: 150 },
        { exercise_id: "lockin-chest-supported-row", exercise_name: "Chest-Supported Machine Row", target_sets: 3, target_reps: "8-12", default_rest_sec: 150 },
        { exercise_id: "lockin-assisted-pull-up", exercise_name: "Assisted Pull-Up Machine", target_sets: 3, target_reps: "8-12", default_rest_sec: 120 },
        { exercise_id: "lockin-cable-lateral-raise", exercise_name: "Cable Lateral Raise (Single-Arm)", target_sets: 3, target_reps: "12-15", default_rest_sec: 90 },
        { exercise_id: "lockin-bayesian-cable-curl", exercise_name: "Bayesian Cable Curl", target_sets: 2, target_reps: "10-12", default_rest_sec: 75 },
        { exercise_id: "lockin-overhead-cable-tricep-ext", exercise_name: "Overhead Cable Triceps Extension", target_sets: 2, target_reps: "10-12", default_rest_sec: 75 },
      ],
    },
    {
      ...base,
      id: uuidv7(),
      split_name: "Upper/Lower",
      day_name: "Lower Hypertrophy",
      day_of_week: 6,
      target_muscles: ["quads", "hamstrings", "glutes", "calves"],
      exercise_order: [
        { exercise_id: "lockin-pendulum-squat", exercise_name: "Pendulum Squat", target_sets: 3, target_reps: "8-12", default_rest_sec: 180 },
        { exercise_id: "lockin-romanian-deadlift-db", exercise_name: "Dumbbell Romanian Deadlift", target_sets: 3, target_reps: "8-12", default_rest_sec: 150 },
        { exercise_id: "leg-extensions", exercise_name: "Leg Extensions", target_sets: 3, target_reps: "12-15", default_rest_sec: 90 },
        { exercise_id: "seated-leg-curl", exercise_name: "Seated Leg Curl", target_sets: 3, target_reps: "10-15", default_rest_sec: 90 },
      ],
    },
    {
      ...base,
      id: uuidv7(),
      split_name: "Full Body",
      day_name: "Full Body Express",
      day_of_week: 0,
      target_muscles: ["quads", "chest", "lats", "hamstrings", "side_delts"],
      exercise_order: [
        { exercise_id: "barbell-squat", exercise_name: "Barbell Squat", target_sets: 3, target_reps: "6-8", default_rest_sec: 180 },
        { exercise_id: "lockin-flat-machine-chest-press", exercise_name: "Flat Machine Chest Press", target_sets: 3, target_reps: "8-12", default_rest_sec: 120 },
        { exercise_id: "lockin-chest-supported-row", exercise_name: "Chest-Supported Machine Row", target_sets: 3, target_reps: "8-12", default_rest_sec: 120 },
        { exercise_id: "lockin-cable-lateral-raise", exercise_name: "Cable Lateral Raise (Single-Arm)", target_sets: 3, target_reps: "12-15", default_rest_sec: 75 },
      ],
    },
  ];
}
