export type SyncStatus = "pending" | "synced" | "error";

export type GoalType = "cut" | "lean_bulk" | "recomp" | "maintain";
export type UnitSystem = "kg" | "lb";
export type LoadType =
  | "barbell"
  | "dumbbell"
  | "cable"
  | "machine"
  | "bodyweight"
  | "weighted_bw"
  | "assisted";

export type SetType = "W" | "N" | "D" | "F" | "M";

export type MuscleGroup =
  | "chest"
  | "upper_chest"
  | "mid_chest"
  | "lower_chest"
  | "lats"
  | "upper_back"
  | "lower_back"
  | "traps"
  | "front_delts"
  | "side_delts"
  | "rear_delts"
  | "biceps"
  | "triceps"
  | "forearms"
  | "quads"
  | "hamstrings"
  | "glutes"
  | "adductors"
  | "calves"
  | "abs";

export type MealSlot =
  | "breakfast"
  | "lunch"
  | "dinner"
  | "snack"
  | "pre_workout"
  | "post_workout";

export type MealSource =
  | "photo"
  | "barcode"
  | "text"
  | "manual"
  | "staple"
  | "copy"
  | "label_ocr"
  | "pending_ai";

export type ConfidenceLevel = "high" | "medium" | "low";
export type OilMode = "none" | "home" | "restaurant";

export interface UserProfile {
  id: string;
  goal_type: GoalType;
  unit_system: UnitSystem;
  sex: "male" | "female" | "other";
  age: number;
  height_cm: number;
  activity_level: "sedentary" | "light" | "moderate" | "active" | "athlete";
  kcal_target: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  active_split_id: string | null;
  equipment_profile: string[];
  injuries: string[];
  bar_weight_kg: number;
  sound_enabled: boolean;
  onboarding_complete: boolean;
  diet_preference: string;
  last_tdee_check_date: string | null;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface Exercise {
  id: string;
  user_id?: string | null;
  name: string;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  movement_pattern: string;
  load_type: LoadType;
  is_unilateral: boolean;
  equipment: string;
  category?: string;
  level?: string;
  cues: string[];
  local_icon_blob_key?: string | null;
  is_custom: boolean;
  sync_status?: SyncStatus;
  updated_at?: string;
  deleted_at?: string | null;
}

export interface RoutineExerciseItem {
  exercise_id: string;
  exercise_name: string;
  target_sets: number;
  target_reps: string; // e.g. "8-10"
  default_rest_sec: number; // 180 compound, 90 isolation
  superset_group_id?: string | null;
}

export interface Routine {
  id: string;
  user_id: string;
  split_name: string; // e.g. "PPL", "Upper/Lower", "Arnold", "Full Body", "Custom"
  day_name: string;
  day_of_week: number | null; // 0=Sun..6=Sat
  target_muscles: MuscleGroup[];
  exercise_order: RoutineExerciseItem[];
  mesocycle_week: number;
  mesocycle_length: number;
  deload_mode: boolean;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface WorkoutSession {
  id: string;
  user_id: string;
  routine_id: string | null;
  split_day_name: string;
  status: "active" | "completed" | "abandoned";
  deload_mode: boolean;
  target_muscles: MuscleGroup[];
  // Ordered list of exercise slots currently in this session (supports empty added exercises)
  session_exercises: Array<{
    exercise_id: string;
    exercise_name: string;
    superset_group_id: string | null;
    rest_sec: number;
    load_type: LoadType;
    is_unilateral: boolean;
    primary_muscle: MuscleGroup;
    movement_pattern: string;
  }>;
  // Drift-free timestamp-anchored rest timer state
  rest_end_time_ms: number | null;
  rest_duration_sec: number | null;
  started_at: string;
  ended_at: string | null;
  notes: string;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface WorkoutSet {
  id: string;
  user_id: string;
  session_id: string;
  exercise_id: string;
  exercise_name: string;
  superset_group_id: string | null;
  set_order: number;
  weight_kg: number; // Canonical kg (for assisted = counterweight stack kg)
  added_weight_kg: number; // For weighted_bw
  reps: number;
  rir: number | null;
  rpe: number | null;
  set_type: SetType;
  is_pr: boolean;
  pr_types: Array<"weight" | "reps" | "volume" | "e1rm">;
  completed_at: string | null;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface MealLog {
  id: string;
  user_id: string;
  logical_date: string; // YYYY-MM-DD
  logged_at: string;
  meal_slot: MealSlot;
  source: MealSource;
  title: string;
  local_thumb_blob_key: string | null; // NEVER synced to Supabase
  pending_context_hint?: string | null;
  total_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  ai_confidence: ConfidenceLevel | null;
  oil_mode: OilMode | null;
  is_saved_staple: boolean;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface MealItem {
  id: string;
  user_id: string;
  meal_log_id: string;
  name: string;
  grams: number;
  unit_label: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  confidence: ConfidenceLevel | null;
  is_hidden_calorie: boolean;
  external_food_id: string | null;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface BodyMetric {
  id: string;
  user_id: string;
  logical_date: string; // UNIQUE YYYY-MM-DD
  weight_kg: number | null;
  ema_weight_kg: number | null;
  water_ml: number;
  creatine_taken: boolean;
  sleep_hrs: number | null;
  waist_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  encrypted_photo_key: string | null; // STRICTLY local-only, never leaves device
  notes: string;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export interface CachedFoodRecord {
  id: string; // barcode or "usda:123" or "ocr:<hash>"
  source: "open_food_facts" | "usda" | "label_ocr" | "manual";
  barcode: string | null;
  name: string;
  brand: string;
  serving_size_g: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  cached_at: string;
}

export interface LocalBlobRecord {
  key: string;
  mime_type: string;
  data_url: string;
  created_at: string;
}

export interface EncryptedPhotoRecord {
  key: string;
  logical_date: string;
  weight_kg: number | null;
  iv_b64: string;
  ciphertext_b64: string;
  mime_type: string;
  created_at: string;
}

export interface VaultKeyRecord {
  id: "primary";
  // Stored as non-extractable Web Crypto CryptoKey or wrapped JWK if unavailable
  key: CryptoKey;
  created_at: string;
}
