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

export const MealItemOutputSchema = z.object({
  name: z.string().min(1).max(120),
  grams: z.number().min(0).max(5000),
  unit_label: z.string().max(48).optional().default(""),
  kcal: z.number().min(0).max(10000),
  protein_g: z.number().min(0).max(500),
  carbs_g: z.number().min(0).max(1000),
  fat_g: z.number().min(0).max(500),
  fiber_g: z.number().min(0).max(200).optional().default(0),
  confidence: ConfidenceSchema.optional().default("medium"),
  is_hidden_calorie: z.boolean().optional().default(false),
});

export const MealAnalysisOutputSchema = z.object({
  is_food: z.boolean().default(true),
  error_reason: z.string().max(240).optional().default(""),
  title: z.string().max(120).optional().default("Scanned Meal"),
  overall_confidence: ConfidenceSchema.optional().default("medium"),
  items: z.array(MealItemOutputSchema).max(40).default([]),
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
