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

export const ConfidenceSchema = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() : v),
  z.enum(["high", "medium", "low"])
);

function optString(maxLen: number, fallback = "") {
  return z.preprocess((v) => {
    if (v === null || v === undefined) return fallback;
    const s = typeof v === "string" ? v : String(v);
    return s.trim().slice(0, maxLen);
  }, z.string().max(maxLen));
}

function optNumber(min: number, max: number) {
  return z.preprocess((v) => {
    if (v === null || v === undefined || v === "") return undefined;
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return undefined;
    return Math.min(max, Math.max(min, n));
  }, z.number().min(min).max(max).optional());
}

function clampedNumber(min: number, max: number, fallback = 0) {
  return z.preprocess((v) => {
    if (v === null || v === undefined || v === "") return fallback;
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }, z.number().min(min).max(max));
}

const PREP_ALIASES: Record<string, string> = {
  fried: "pan_fried",
  shallow_fried: "pan_fried",
  shallow_fry: "pan_fried",
  pan_fry: "pan_fried",
  stir_fried: "pan_fried",
  sauteed: "pan_fried",
  sautéed: "pan_fried",
  deep_fry: "deep_fried",
  air_fry: "air_fried",
  dum: "dum_cooked",
  tadka: "tempered_tadka",
  tempered: "tempered_tadka",
  gravy: "slow_cooked_gravy",
  simmered: "slow_cooked_gravy",
  curry: "slow_cooked_gravy",
  pressure_cooked: "boiled",
  pan_seared: "pan_fried",
  toasted: "baked",
};

export const PreparationMethodSchema = z.preprocess((v) => {
  if (typeof v !== "string") return "unknown";
  const key = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return PREP_ALIASES[key] ?? key;
}, z.enum([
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
]).catch("unknown"));

const OIL_ALIASES: Record<string, string> = {
  ghee: "ghee_layered",
  butter: "pan_seared",
  frying_oil: "absorbed_frying",
  deep_fry_oil: "absorbed_frying",
  curry_oil: "gravy_oil",
  olive_oil: "pan_seared",
  cooking_oil: "unknown",
  vegetable_oil: "unknown",
  seed_oil: "unknown",
  mustard_oil: "tadka",
  coconut_oil: "unknown",
  zero: "none",
  no_oil: "none",
};

export const OilTypeSchema = z.preprocess((v) => {
  if (typeof v !== "string") return "unknown";
  const key = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return OIL_ALIASES[key] ?? key;
}, z.enum([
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
]).catch("unknown"));

export const SourceViewSchema = z.enum(["view_1", "view_2"]);

export const DecompositionPartSchema = z.object({
  ingredient: optString(80, "Ingredient"),
  grams: clampedNumber(0, 5000, 0),
  share_pct: clampedNumber(0, 100, 0),
});

export const MealItemOutputSchema = z.object({
  name: z.preprocess(
    (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : "Food item"),
    z.string().min(1).max(120)
  ),
  grams: clampedNumber(0, 5000, 0),
  weight_range_min_g: optNumber(0, 5000),
  weight_range_max_g: optNumber(0, 5000),
  unit_label: optString(48, ""),
  prep_state: z
    .preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : "cooked"), z.enum(["cooked", "raw", "dry", "ready"]).catch("cooked"))
    .optional()
    .default("cooked"),
  preparation: PreparationMethodSchema.optional().default("unknown"),
  preparation_confidence: ConfidenceSchema.catch("low").optional().default("low"),
  source_origin: z
    .preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : "unknown"), z.enum(["homemade", "restaurant", "packaged", "unknown"]).catch("unknown"))
    .optional()
    .default("unknown"),
  oil_added: z
    .preprocess((v) => (typeof v === "string" ? v.trim().toLowerCase() : "unknown"), z.enum(["yes", "no", "unknown"]).catch("unknown"))
    .optional()
    .default("unknown"),
  oil_type: OilTypeSchema.optional().default("unknown"),
  oil_estimated_grams: z.preprocess((v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return null;
    return Math.min(200, Math.max(0, n));
  }, z.number().min(0).max(200).nullable().optional().default(null)),
  embedded_oil_grams: optNumber(0, 200),
  extra_oil_grams: optNumber(0, 200),
  oil_included_in_reference: z.preprocess((v) => (typeof v === "boolean" ? v : false), z.boolean()).optional().default(false),
  oil_accounting: z
    .preprocess(
      (v) => (typeof v === "string" ? v.trim().toLowerCase() : undefined),
      z.enum(["included_in_macros", "added_separately", "not_applicable"]).catch("included_in_macros").optional()
    ),
  natural_fat_g: optNumber(0, 500),
  packaged_fat_g: optNumber(0, 500),
  meat_to_rice_ratio: optNumber(0, 0.8),
  decomposition: z.preprocess(
    (v) => (Array.isArray(v) ? v.slice(0, 6) : undefined),
    z.array(DecompositionPartSchema).max(6).optional()
  ),
  source_views: z.preprocess((v) => {
    if (!Array.isArray(v)) return undefined;
    const norm = v
      .map((item) => {
        if (typeof item !== "string") return null;
        const k = item.trim().toLowerCase();
        if (k === "view_1" || k === "photo_1" || k === "angle_1" || k === "image_1") return "view_1";
        if (k === "view_2" || k === "photo_2" || k === "angle_2" || k === "image_2") return "view_2";
        return null;
      })
      .filter((x): x is "view_1" | "view_2" => x !== null);
    return norm.length > 0 ? Array.from(new Set(norm)).slice(0, 2) : undefined;
  }, z.array(SourceViewSchema).max(2).optional()),
  view_note: z.preprocess((v) => (typeof v === "string" ? v.trim().slice(0, 160) : undefined), z.string().max(160).optional()),
  is_fallback_match: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()),
  user_confirmed_weight: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()),
  source_reference: optString(160, ""),
  assumptions: z.preprocess(
    (v) => (Array.isArray(v) ? v.map((x) => String(x).trim().slice(0, 180)).filter(Boolean).slice(0, 6) : []),
    z.array(z.string().max(180)).max(6).optional().default([])
  ),
  kcal: clampedNumber(0, 15000, 0),
  protein_g: clampedNumber(0, 1000, 0),
  carbs_g: clampedNumber(0, 2000, 0),
  fat_g: clampedNumber(0, 1000, 0),
  fiber_g: clampedNumber(0, 500, 0).optional().default(0),
  sugar_g: optNumber(0, 500),
  saturated_fat_g: optNumber(0, 500),
  confidence: ConfidenceSchema.catch("medium").optional().default("medium"),
  is_hidden_calorie: z.preprocess((v) => (typeof v === "boolean" ? v : false), z.boolean()).optional().default(false),
});

export const MealAnalysisOutputSchema = z.object({
  is_food: z.preprocess((v) => (typeof v === "boolean" ? v : true), z.boolean()).default(true),
  image_type: z
    .preprocess(
      (v) => (typeof v === "string" ? v.trim().toLowerCase() : "plate_photo"),
      z.enum(["plate_photo", "nutrition_label", "order_screenshot"]).catch("plate_photo")
    )
    .optional()
    .default("plate_photo"),
  detected_drink_container: z.preprocess((v) => (typeof v === "boolean" ? v : false), z.boolean()).optional().default(false),
  error_reason: optString(240, ""),
  title: optString(120, "Scanned Meal"),
  overall_confidence: ConfidenceSchema.catch("medium").optional().default("medium"),
  views_received: z.preprocess((v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(2, Math.max(1, Math.round(n))) : undefined;
  }, z.number().int().min(1).max(2).optional()),
  is_same_plate: z.preprocess((v) => (typeof v === "boolean" ? v : undefined), z.boolean().optional()),
  same_plate_confidence: ConfidenceSchema.catch("medium").optional(),
  view_reconciliation_note: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().slice(0, 240) : undefined),
    z.string().max(240).optional()
  ),
  total_weight_g: optNumber(0, 10000),
  total_weight_range_min_g: optNumber(0, 10000),
  total_weight_range_max_g: optNumber(0, 10000),
  requires_clarification: z.preprocess((v) => (typeof v === "boolean" ? v : false), z.boolean()).optional().default(false),
  clarification_question: optString(180, ""),
  items: z.preprocess((v) => (Array.isArray(v) ? v.slice(0, 40) : []), z.array(MealItemOutputSchema).max(40).default([])),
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

const ACTIVITY_KIND_ALIASES: Record<string, string> = {
  walk: "walk",
  walking: "walk",
  stroll: "walk",
  trek: "trek",
  trekking: "trek",
  hike: "trek",
  hiking: "trek",
  trail: "trek",
  trail_run: "run",
  run: "run",
  running: "run",
  jog: "run",
  jogging: "run",
  sprint: "run",
  cycle: "cycle",
  cycling: "cycle",
  bike: "cycle",
  biking: "cycle",
  ride: "cycle",
  mountain_bike: "cycle",
  sport: "sport",
  sports: "sport",
  football: "sport",
  soccer: "sport",
  cricket: "sport",
  badminton: "sport",
  basketball: "sport",
  tennis: "sport",
  pickleball: "sport",
  swim: "swim",
  swimming: "swim",
  yoga: "yoga",
  pilates: "yoga",
  mobility: "yoga",
  stretch: "yoga",
};

export const ActivityParseRequestSchema = z.object({
  image_base64: z.string().min(20).max(280_000),
  mime_type: z.enum(["image/webp", "image/jpeg", "image/png"]).default("image/webp"),
});

export const ActivityParseOutputSchema = z.object({
  is_activity: z.preprocess((v) => (typeof v === "boolean" ? v : true), z.boolean()).default(true),
  error_reason: optString(240, ""),
  source_app: optString(60, ""),
  kind: z.preprocess((v) => {
    if (typeof v !== "string") return "walk";
    const key = v.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (ACTIVITY_KIND_ALIASES[key]) return ACTIVITY_KIND_ALIASES[key];
    if (/hike|trek|trail/.test(key)) return "trek";
    if (/run|jog|sprint/.test(key)) return "run";
    if (/cycl|bike|ride|mtb/.test(key)) return "cycle";
    if (/swim/.test(key)) return "swim";
    if (/walk|stroll/.test(key)) return "walk";
    if (/yoga|pilat|mobil|stretch/.test(key)) return "yoga";
    return "sport";
  }, z.enum(["walk", "trek", "run", "cycle", "sport", "swim", "yoga"]).catch("walk")),
  title: optString(80, "Outdoor Activity"),
  minutes: clampedNumber(0, 1440, 0),
  distance_km: optNumber(0, 500),
  elevation_m: optNumber(0, 15_000),
  pace_text: optString(32, ""),
  avg_hr: optNumber(30, 240),
  steps: optNumber(0, 150_000),
  calories: optNumber(0, 10_000),
  confidence: ConfidenceSchema.catch("medium").optional().default("medium"),
});

export type ActivityParseOutput = z.infer<typeof ActivityParseOutputSchema>;
