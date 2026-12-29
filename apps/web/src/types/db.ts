export type SyncStatus = "pending" | "synced" | "error";

export type GoalType = "cut" | "lean_bulk" | "recomp" | "maintain";
export type UnitSystem = "kg" | "lb";
export type DietType = "non_veg" | "eggetarian" | "veg" | "vegan";
export type ExerciseSchema = "weight_reps" | "reps_only" | "duration_sec" | "weight_duration";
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
  goal_rate_pct?: number; // e.g. -0.75, -0.5, -0.25, 0, +0.25, +0.5 % bodyweight/wk
  effort_mode?: "rir" | "rpe"; // Reps left in reserve vs effort out of 10
  kcal_target: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  active_split_id: string | null;
  equipment_profile: string[];
  injuries: string[];
  bar_weight_kg: number;
  sound_enabled: boolean;
  track_creatine?: boolean;
  onboarding_complete: boolean;
  diet_preference: string;
  diet_type?: DietType;
  allergies?: string[];
  weekly_goal_workouts?: number;
  pause_mode?: boolean;
  hide_exact_calories?: boolean;
  adaptive_window_start?: string | null;
  last_vault_export_at?: string | null;
  exercise_notes?: Record<string, string>;
  last_tdee_check_date: string | null;
  last_reeval_date?: string | null;
  reeval_snooze_until?: string | null;
  meal_times?: Array<{ id: string; label: string; time: string; enabled: boolean }>;
  meal_reminders_enabled?: boolean;
  water_reminders_enabled?: boolean;
  water_goal_ml?: number;
  training_goals?: string[];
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
  metric_schema?: ExerciseSchema;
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
    metric_schema?: ExerciseSchema;
    is_unilateral: boolean;
    primary_muscle: MuscleGroup;
    movement_pattern: string;
    pool_group_id?: string | null;
  }>;
  // Drift-free timestamp-anchored rest timer state
  rest_end_time_ms: number | null;
  rest_duration_sec: number | null;
  started_at: string;
  last_activity_at?: string | null;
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
  duration_sec?: number | null;
  distance_m?: number | null;
  rir: number | null;
  rpe: number | null;
  set_type: SetType;
  is_spotted?: boolean;
  pool_group_id?: string | null;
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
  finished_pct?: number; // 100, 75, 50
  is_fasting_day?: boolean;
  detected_image_type?: "plate_photo" | "nutrition_label" | "order_screenshot" | null;
  client_request_id?: string | null;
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
  prep_state?: "cooked" | "raw" | "dry" | "ready";
  is_hidden_calorie: boolean;
  external_food_id: string | null;
  sync_status: SyncStatus;
  updated_at: string;
  deleted_at: string | null;
}

export type ActivityKind = "steps" | "walk" | "trek" | "run" | "cycle" | "sport" | "swim" | "yoga";

export interface ActivityEntry {
  id: string;
  kind: ActivityKind;
  label: string;
  minutes: number;
  steps?: number;
  distance_km?: number;
  elevation_m?: number;
  pace_text?: string;
  avg_hr?: number;
  est_kcal?: number;
  source?: string; // e.g. "Strava", "manual"
}

export interface BodyMetric {
  id: string;
  user_id: string;
  logical_date: string; // UNIQUE YYYY-MM-DD
  weight_kg: number | null;
  ema_weight_kg: number | null;
  water_ml: number;
  creatine_taken: boolean;
  steps?: number;
  activity_log?: ActivityEntry[];
  sleep_hrs: number | null;
  waist_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  encrypted_photo_key: string | null; // STRICTLY local-only, never leaves device
  is_outlier?: boolean;
  outlier_reason?: string | null;
  is_fasting_day?: boolean;
  is_rest_day?: boolean; // Planned rest / out-of-town day (never breaks streak or looks missed)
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
