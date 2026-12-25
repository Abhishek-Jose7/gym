import type { ConfidenceLevel } from "@/types/db";

export interface AiMealItem {
  name: string;
  grams: number;
  unit_label?: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
  confidence?: ConfidenceLevel;
  is_hidden_calorie?: boolean;
}

export interface AiMealAnalysisResponse {
  is_food: boolean;
  error_reason?: string;
  title?: string;
  overall_confidence?: ConfidenceLevel;
  items: AiMealItem[];
  _meta?: {
    provider: string;
    model: string;
    quota_used?: number;
    quota_limit?: number;
  };
}

export interface AiLabelOcrResponse {
  is_label: boolean;
  error_reason?: string;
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
