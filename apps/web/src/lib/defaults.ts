import type { GoalType, UserProfile } from "@/types/db";

export const DEFAULT_LOCAL_USER_ID = "01940000-0000-7000-8000-000000000001";

export const DEFAULT_MEAL_TIMES = [
  { id: "breakfast", label: "Breakfast", time: "08:30", enabled: true },
  { id: "lunch", label: "Lunch", time: "13:00", enabled: true },
  { id: "dinner", label: "Dinner", time: "20:00", enabled: true },
];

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
    track_creatine: false,
    onboarding_complete: false,
    diet_preference: "high-protein balanced",
    diet_type: "non_veg",
    allergies: [],
    weekly_goal_workouts: 4,
    pause_mode: false,
    hide_exact_calories: false,
    adaptive_window_start: null,
    last_vault_export_at: null,
    exercise_notes: {},
    last_tdee_check_date: null,
    last_reeval_date: null,
    reeval_snooze_until: null,
    meal_times: DEFAULT_MEAL_TIMES,
    meal_reminders_enabled: false,
    water_reminders_enabled: false,
    water_goal_ml: 3000,
    training_goals: [],
    sync_status: "pending",
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}
