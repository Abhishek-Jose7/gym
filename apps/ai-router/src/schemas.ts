import { z } from "zod";

/**
 * Tolerant JSON extractor that handles markdown-fenced ```json ... ``` blocks
 * and stray prose preamble/epilogue emitted by smaller free-tier models.
 */
export function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("EMPTY_MODEL_RESPONSE");

  // 1. Prefer fenced code block if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    const inside = fenceMatch[1].trim();
    if (inside.startsWith("{") || inside.startsWith("[")) {
      return inside;
    }
  }

  // 2. If already looks like clean JSON
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return trimmed;
  }

  // 3. Slice outermost JSON object or array
  const firstObj = trimmed.indexOf("{");
  const lastObj = trimmed.lastIndexOf("}");
  if (firstObj !== -1 && lastObj > firstObj) {
    return trimmed.slice(firstObj, lastObj + 1);
  }

  const firstArr = trimmed.indexOf("[");
  const lastArr = trimmed.lastIndexOf("]");
  if (firstArr !== -1 && lastArr > firstArr) {
    return trimmed.slice(firstArr, lastArr + 1);
  }

  throw new Error("NO_JSON_FOUND_IN_RESPONSE");
}

export function parseAndValidateJson<T>(raw: string, schema: z.ZodType<T>): T {
  const jsonStr = extractJsonString(raw);
  const parsed: unknown = JSON.parse(jsonStr);
  const result = schema.safeParse(parsed);
  if (!result.success) {
    const issueSummary = result.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`ZOD_VALIDATION_FAILED: ${issueSummary}`);
  }
  return result.data;
}

export const ConfidenceSchema = z.enum(["high", "medium", "low"]);

export const PreparationMethodSchema = z.enum([
  "air_fried",
  "deep_fried",
  "pan_fried",
  "baked",
  "roasted",
  "boiled",
  "steamed",
  "grilled",
  "dum_cooked",
  "layered_dum",
  "slow_cooked_gravy",
  "tempered_tadka",
  "braised",
  "raw",
  "cooked",
  "unknown",
]);

export const OilTypeSchema = z.enum([
  "none",
  "tadka",
  "ghee_layered",
  "biryani_ghee_oil",
  "absorbed_frying",
  "pan_seared",
  "packaged_prefried",
  "gravy_oil",
  "marinade_brush",
  "unknown",
]);

export const SourceViewSchema = z.enum(["view_1", "view_2"]);

export const DecompositionPartSchema = z.object({
  ingredient: z.string().min(1).max(80),
  grams: z.number().min(0).max(5000),
  share_pct: z.number().min(0).max(100),
});

export const MealItemOutputSchema = z.object({
  name: z.string().min(1).max(120),
  grams: z.number().min(0).max(5000),
  weight_range_min_g: z.number().min(0).max(5000).optional(),
  weight_range_max_g: z.number().min(0).max(5000).optional(),
  unit_label: z.string().max(48).optional().default(""),
  prep_state: z.enum(["cooked", "raw", "dry", "ready"]).optional().default("cooked"),
  preparation: PreparationMethodSchema.optional().default("unknown"),
  preparation_confidence: ConfidenceSchema.optional().default("low"),
  source_origin: z.enum(["homemade", "restaurant", "packaged", "unknown"]).optional().default("unknown"),
  oil_added: z.enum(["yes", "no", "unknown"]).optional().default("unknown"),
  oil_type: OilTypeSchema.optional().default("unknown"),
  oil_estimated_grams: z.number().min(0).max(200).nullable().optional().default(null),
  embedded_oil_grams: z.number().min(0).max(200).optional(),
  extra_oil_grams: z.number().min(0).max(200).optional(),
  oil_included_in_reference: z.boolean().optional().default(false),
  oil_accounting: z
    .enum(["included_in_macros", "added_separately", "not_applicable"])
    .optional(),
  natural_fat_g: z.number().min(0).max(500).optional(),
  packaged_fat_g: z.number().min(0).max(500).optional(),
  meat_to_rice_ratio: z.number().min(0).max(0.8).optional(),
  decomposition: z.array(DecompositionPartSchema).max(6).optional(),
  source_views: z.array(SourceViewSchema).max(2).optional(),
  view_note: z.string().max(160).optional(),
  is_fallback_match: z.boolean().optional(),
  user_confirmed_weight: z.boolean().optional(),
  source_reference: z.string().max(160).optional().default(""),
  assumptions: z.array(z.string().max(180)).max(6).optional().default([]),
  kcal: z.number().min(0).max(15000),
  protein_g: z.number().min(0).max(1000),
  carbs_g: z.number().min(0).max(2000),
  fat_g: z.number().min(0).max(1000),
  fiber_g: z.number().min(0).max(500).optional().default(0),
  sugar_g: z.number().min(0).max(500).optional(),
  saturated_fat_g: z.number().min(0).max(500).optional(),
  confidence: ConfidenceSchema.optional().default("medium"),
  is_hidden_calorie: z.boolean().optional().default(false),
});

export const MealAnalysisOutputSchema = z.object({
  is_food: z.boolean().default(true),
  image_type: z.enum(["plate_photo", "nutrition_label", "order_screenshot"]).optional().default("plate_photo"),
  detected_drink_container: z.boolean().optional().default(false),
  error_reason: z.string().max(240).optional().default(""),
  title: z.string().max(120).optional().default("Scanned Meal"),
  overall_confidence: ConfidenceSchema.optional().default("medium"),
  views_received: z.number().int().min(1).max(2).optional(),
  is_same_plate: z.boolean().optional(),
  same_plate_confidence: ConfidenceSchema.optional(),
  view_reconciliation_note: z.string().max(240).optional(),
  total_weight_g: z.number().min(0).max(10000).optional(),
  total_weight_range_min_g: z.number().min(0).max(10000).optional(),
  total_weight_range_max_g: z.number().min(0).max(10000).optional(),
  requires_clarification: z.boolean().optional().default(false),
  clarification_question: z.string().max(180).optional().default(""),
  items: z.array(MealItemOutputSchema).max(40).default([]),
});

export const MachineIdentifyOutputSchema = z.object({
  is_machine: z.boolean().default(true),
  error_reason: z.string().max(240).optional().default(""),
  machine_name: z.string().max(120).optional().default(""),
  suggested_exercise_name: z.string().max(120).optional().default(""),
  primary_muscle: z.string().max(40).optional().default("mid_chest"),
  movement_pattern: z.string().max(50).optional().default("horizontal_push"),
  load_type: z
    .enum(["barbell", "dumbbell", "cable", "machine", "bodyweight", "weighted_bw", "assisted"])
    .optional()
    .default("machine"),
  metric_schema: z
    .enum(["weight_reps", "reps_only", "duration_sec", "weight_duration"])
    .optional()
    .default("weight_reps"),
  confidence: ConfidenceSchema.optional().default("medium"),
  notes: z.string().max(200).optional().default(""),
});

export const IdentifyMachineRequestSchema = z.object({
  image_base64: z.string().min(20).max(280_000),
  mime_type: z.enum(["image/webp", "image/jpeg", "image/png"]).default("image/webp"),
});

export type MealAnalysisOutput = z.infer<typeof MealAnalysisOutputSchema>;

export const LabelOcrOutputSchema = z.object({
  is_label: z.boolean().default(true),
  error_reason: z.string().max(240).optional().default(""),
  product_name: z.string().max(120).optional().default("Packaged Food"),
  serving_size_g: z.number().min(1).max(2000).optional().default(100),
  kcal_per_100g: z.number().min(0).max(1000),
  protein_per_100g: z.number().min(0).max(100),
  carbs_per_100g: z.number().min(0).max(100),
  fat_per_100g: z.number().min(0).max(100),
  fiber_per_100g: z.number().min(0).max(100).optional().default(0),
  confidence: ConfidenceSchema.optional().default("medium"),
});

export type LabelOcrOutput = z.infer<typeof LabelOcrOutputSchema>;

export const CoachLiveOutputSchema = z.object({
  headline: z.string().min(1).max(100),
  explanation: z.string().min(1).max(420),
  severity: z.enum(["info", "warn", "action"]).default("warn"),
  recommended_swap: z
    .object({
      replace_exercise_name: z.string().min(1).max(100),
      suggested_exercise_name: z.string().min(1).max(100),
      suggested_movement_pattern: z.string().max(60).optional().default(""),
      target_muscle: z.string().max(40).optional().default(""),
      estimated_load_ratio: z.number().min(0.2).max(2.0).optional().default(0.8),
      reason: z.string().max(200).optional().default(""),
    })
    .nullable()
    .optional()
    .default(null),
});

export type CoachLiveOutput = z.infer<typeof CoachLiveOutputSchema>;

export const FillMacrosOutputSchema = z.object({
  suggestions: z
    .array(
      z.object({
        title: z.string().min(1).max(100),
        description: z.string().min(1).max(260),
        prep_minutes: z.number().min(0).max(120).optional().default(10),
        kcal: z.number().min(0).max(2500),
        protein_g: z.number().min(0).max(250),
        carbs_g: z.number().min(0).max(350),
        fat_g: z.number().min(0).max(150),
        items: z
          .array(
            z.object({
              name: z.string().min(1).max(100),
              grams: z.number().min(0).max(2000),
              kcal: z.number().min(0).max(2000),
              protein_g: z.number().min(0).max(200),
              carbs_g: z.number().min(0).max(300),
              fat_g: z.number().min(0).max(150),
            })
          )
          .min(1)
          .max(12),
      })
    )
    .min(1)
    .max(3),
});

export type FillMacrosOutput = z.infer<typeof FillMacrosOutputSchema>;

// Request Schemas
export const AnalyzeMealRequestSchema = z.object({
  image_base64: z.string().min(20).max(280_000), // ~200 KB base64 WebP cap
  mime_type: z.enum(["image/webp", "image/jpeg", "image/png"]).default("image/webp"),
  secondary_image_base64: z.string().min(20).max(280_000).optional(),
  secondary_mime_type: z.enum(["image/webp", "image/jpeg", "image/png"]).optional(),
  context_hint: z.string().max(200).optional().default(""),
});

export const OcrLabelRequestSchema = z.object({
  image_base64: z.string().min(20).max(280_000),
  mime_type: z.enum(["image/webp", "image/jpeg", "image/png"]).default("image/webp"),
});

export const ParseMealTextRequestSchema = z.object({
  text: z.string().min(2).max(500),
});

export const CorrectMealRequestSchema = z.object({
  current_items: z.array(MealItemOutputSchema).min(1).max(40),
  correction: z.string().min(2).max(300),
});

export const FillMacrosRequestSchema = z.object({
  remaining_kcal: z.number().min(-500).max(6000),
  remaining_protein_g: z.number().min(-100).max(400),
  remaining_carbs_g: z.number().min(-200).max(800),
  remaining_fat_g: z.number().min(-100).max(300),
  recent_foods: z.array(z.string().max(60)).max(20).optional().default([]),
  diet_preference: z.string().max(80).optional().default("balanced"),
});

export const CoachLiveRequestSchema = z.object({
  split_day: z.string().max(80),
  deload_mode: z.boolean().optional().default(false),
  triggered_rules: z.array(z.string().max(120)).max(8).optional().default([]),
  equipment_profile: z.array(z.string().max(40)).max(16).optional().default([]),
  injuries: z.array(z.string().max(60)).max(12).optional().default([]),
  rolling_7d_sets: z.record(z.string(), z.number().min(0).max(100)),
  session_exercises: z
    .array(
      z.object({
        name: z.string().max(80),
        primary: z.string().max(30),
        pattern: z.string().max(40),
        sets: z
          .array(
            z.object({
              w: z.number(),
              r: z.number(),
              t: z.enum(["W", "N", "D", "F", "M"]),
              rir: z.number().nullable().optional(),
            })
          )
          .max(12),
      })
    )
    .max(16),
  candidate_swaps: z.array(z.string().max(80)).max(16).optional().default([]),
});

export const GenerateVisualRequestSchema = z.object({
  kind: z.enum(["exercise_icon", "pr_card"]),
  prompt: z.string().min(4).max(320),
  cache_hash: z.string().min(8).max(128).optional(),
});
