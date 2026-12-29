import type { ConfidenceLevel, ExerciseSchema, LoadType, MuscleGroup } from "@/types/db";

export type MealPrepState = "cooked" | "raw" | "dry" | "ready";
export type VisionImageType = "plate_photo" | "nutrition_label" | "order_screenshot";
export type PreparationMethod =
  | "air_fried"
  | "deep_fried"
  | "pan_fried"
  | "baked"
  | "roasted"
  | "boiled"
  | "steamed"
  | "grilled"
  | "dum_cooked"
  | "layered_dum"
  | "slow_cooked_gravy"
  | "tempered_tadka"
  | "braised"
  | "raw"
  | "cooked"
  | "unknown";
export type FoodOrigin = "homemade" | "restaurant" | "packaged" | "unknown";
export type OilType =
  | "none"
  | "tadka"
  | "ghee_layered"
  | "biryani_ghee_oil"
  | "absorbed_frying"
  | "pan_seared"
  | "packaged_prefried"
  | "gravy_oil"
  | "marinade_brush"
  | "unknown";

export type SourceViewTag = "view_1" | "view_2";

export interface DecompositionPart {
  ingredient: string;
  grams: number;
  share_pct: number;
}

export interface AiMealItem {
  name: string;
  grams: number;
  weight_range_min_g?: number;
  weight_range_max_g?: number;
  unit_label?: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
  sugar_g?: number;
  saturated_fat_g?: number;
  confidence?: ConfidenceLevel;
  prep_state?: MealPrepState;
  preparation?: PreparationMethod;
  preparation_confidence?: ConfidenceLevel;
  source_origin?: FoodOrigin;
  oil_added?: "yes" | "no" | "unknown";
  oil_type?: OilType;
  oil_estimated_grams?: number | null;
  embedded_oil_grams?: number;
  extra_oil_grams?: number;
  oil_included_in_reference?: boolean;
  oil_accounting?: "included_in_macros" | "added_separately" | "not_applicable";
  natural_fat_g?: number;
  packaged_fat_g?: number;
  meat_to_rice_ratio?: number;
  decomposition?: DecompositionPart[];
  source_views?: SourceViewTag[];
  view_note?: string;
  is_fallback_match?: boolean;
  user_confirmed_weight?: boolean;
  source_reference?: string;
  assumptions?: string[];
  is_hidden_calorie?: boolean;
}

export interface AiMealAnalysisResponse {
  is_food: boolean;
  error_reason?: string;
  sanity_warning?: string;
  title?: string;
  image_type?: VisionImageType;
  detected_drink_container?: boolean;
  overall_confidence?: ConfidenceLevel;
  views_received?: number;
  is_same_plate?: boolean;
  same_plate_confidence?: ConfidenceLevel;
  view_reconciliation_note?: string;
  total_weight_g?: number;
  total_weight_range_min_g?: number;
  total_weight_range_max_g?: number;
  requires_clarification?: boolean;
  clarification_question?: string;
  items: AiMealItem[];
  _meta?: {
    provider: string;
    model: string;
    quota_used?: number;
    quota_limit?: number;
  };
}

export interface AiMachineIdentifyResponse {
  is_machine: boolean;
  error_reason?: string;
  machine_name?: string;
  suggested_exercise_name?: string;
  primary_muscle?: MuscleGroup;
  movement_pattern?: string;
  load_type?: LoadType;
  metric_schema?: ExerciseSchema;
  confidence?: ConfidenceLevel;
  notes?: string;
  _meta?: { provider: string; model: string };
}

export interface AiLabelOcrResponse {
  is_label: boolean;
  error_reason?: string;
  sanity_warning?: string;
  product_name?: string;
  serving_size_g?: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g?: number;
  confidence?: ConfidenceLevel;
}

export interface AiCoachLiveResponse {
  headline: string;
  explanation: string;
  severity: "info" | "warn" | "action";
  recommended_swap: {
    replace_exercise_name: string;
    suggested_exercise_name: string;
    suggested_movement_pattern?: string;
    target_muscle?: string;
    estimated_load_ratio?: number;
    reason?: string;
  } | null;
  _meta?: {
    provider: string;
    model: string;
    quota_used?: number;
    quota_limit?: number;
  };
}

export interface AiMacroSuggestion {
  title: string;
  description: string;
  prep_minutes?: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  items: Array<{
    name: string;
    grams: number;
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  }>;
}

export interface AiFillMacrosResponse {
  suggestions: AiMacroSuggestion[];
  _meta?: { provider: string; model: string };
}

export interface AiActivityParseResponse {
  is_activity: boolean;
  error_reason?: string;
  source_app?: string;
  kind: "walk" | "trek" | "run" | "cycle" | "sport" | "swim" | "yoga";
  title?: string;
  minutes: number;
  distance_km?: number;
  elevation_m?: number;
  pace_text?: string;
  avg_hr?: number;
  steps?: number;
  calories?: number;
  confidence?: ConfidenceLevel;
  _meta?: { provider: string; model: string; quota_used?: number; quota_limit?: number };
}
