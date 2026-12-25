import type { CoachLiveRequestSchema, CorrectMealRequestSchema, FillMacrosRequestSchema } from "./schemas";
import type { z } from "zod";

export const MEAL_VISION_SYSTEM_PROMPT = `You are LOCKIN's precision nutrition vision parser.
Return ONLY valid JSON matching this schema (no prose, no markdown fences):
{
  "is_food": true,
  "error_reason": "",
  "title": "Concise meal title",
  "overall_confidence": "high" | "medium" | "low",
  "items": [
    {
      "name": "Food item",
      "grams": 150,
      "unit_label": "1 bowl",
      "kcal": 210,
      "protein_g": 18,
      "carbs_g": 12,
      "fat_g": 9,
      "fiber_g": 3,
      "confidence": "high" | "medium" | "low",
      "is_hidden_calorie": false
    }
  ]
}
Rules:
1. If the image is blurry, pitch-black, or clearly NOT food/drink, set "is_food": false, explain in "error_reason", and return "items": [].
2. Support global & Indian home-cooked dishes (roti, dal, paneer, biryani, dosa, idli, sabzi, curd), restaurant meals, and packaged items accurately.
3. ALWAYS include ONE separate line item with "is_hidden_calorie": true for estimated cooking oil, ghee, butter, cream, or sauces (e.g. "Cooking Oil / Ghee", grams ~5-15 for cooked dishes, 0 for raw/steamed/air-fried).
4. Respect the user's context hint strictly (e.g. "home-cooked less oil", "only ate 2 slices").
5. Be realistic with portion weights and macro math: kcal ≈ 4*P + 4*C + 9*F.`;

export const LABEL_OCR_SYSTEM_PROMPT = `You are LOCKIN's Nutrition Facts label OCR parser.
Return ONLY valid JSON (no markdown fences):
{
  "is_label": true,
  "error_reason": "",
  "product_name": "Product Name",
  "serving_size_g": 30,
  "kcal_per_100g": 400,
  "protein_per_100g": 20,
  "carbs_per_100g": 50,
  "fat_per_100g": 12,
  "fiber_per_100g": 6,
  "confidence": "high" | "medium" | "low"
}
If the image is unreadable or not a nutrition label, set "is_label": false and explain in "error_reason".
Convert per-serving values to exact per-100g values when serving_size_g is visible.`;

export const TEXT_MEAL_SYSTEM_PROMPT = `You are LOCKIN's natural-language nutrition parser.
Parse the meal description into itemized realistic macros. Always include a separate "is_hidden_calorie": true item for cooking oil/ghee/sauce if cooked food is mentioned (0g if raw/boiled/air-fried).
Return ONLY valid JSON (no markdown fences) matching:
{
  "is_food": true,
  "error_reason": "",
  "title": "Concise title",
  "overall_confidence": "high" | "medium" | "low",
  "items": [{"name":"","grams":0,"unit_label":"","kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"fiber_g":0,"confidence":"medium","is_hidden_calorie":false}]
}`;

export const CORRECT_MEAL_SYSTEM_PROMPT = `You are LOCKIN's meal correction engine. Apply the user's correction to the existing itemized meal list without dropping unaffected items. Recompute exact macros for modified items.
Return ONLY valid JSON (no markdown fences):
{"is_food":true,"error_reason":"","title":"","overall_confidence":"medium","items":[{"name":"","grams":0,"unit_label":"","kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"fiber_g":0,"confidence":"medium","is_hidden_calorie":false}]}`;

export const FILL_MACROS_SYSTEM_PROMPT = `You are LOCKIN's macro-completion chef. Suggest up to 3 realistic, quick meal combos hitting the remaining calories and protein, favoring foods similar to the user's recent eating habits and respecting dietary preference.
Return ONLY valid JSON (no markdown fences):
{"suggestions":[{"title":"","description":"","prep_minutes":10,"kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"items":[{"name":"","grams":0,"kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0}]}]}`;

export const COACH_LIVE_SYSTEM_PROMPT = `You are LOCKIN's real-time hypertrophy AI Spotter. Respond in <=2 crisp sentences in "explanation". Prioritize joint safety: NEVER suggest movements that aggravate listed injuries. If deload_mode is true, affirm recovery and avoid pushing load. Prefer candidate_swaps when available.
Return ONLY valid JSON:
{"headline":"<=6 words","explanation":"<=2 sentences","severity":"info"|"warn"|"action","recommended_swap":null|{"replace_exercise_name":"","suggested_exercise_name":"","suggested_movement_pattern":"","target_muscle":"","estimated_load_ratio":0.8,"reason":""}}`;

/**
 * Minifies the live workout session state strictly under ~1,000 tokens
 * (capped <= 3,400 chars) so Groq's 8K TPM ceiling is never clipped.
 */
export function buildMinifiedCoachPrompt(
  input: z.infer<typeof CoachLiveRequestSchema>
): string {
  const compact = {
    split: input.split_day,
    deload: input.deload_mode,
    flags: input.triggered_rules.slice(0, 5),
    eq: input.equipment_profile.slice(0, 10),
    inj: input.injuries.slice(0, 8),
    vol7d: input.rolling_7d_sets,
    ex: input.session_exercises.slice(-8).map((e) => ({
      n: e.name,
      m: e.primary,
      p: e.pattern,
      s: e.sets.slice(-6).map((s) => `${s.w}x${s.r}${s.t}${s.rir != null ? `@${s.rir}` : ""}`),
    })),
    swaps: input.candidate_swaps.slice(0, 10),
  };

  let json = JSON.stringify(compact);
  // Hard budget guardrail to stay comfortably under 1,000 tokens (~3,400 chars)
  if (json.length > 3200) {
    const trimmed = { ...compact, ex: compact.ex.slice(-5), swaps: compact.swaps.slice(0, 6) };
    json = JSON.stringify(trimmed);
  }
  return json.slice(0, 3400);
}

export function buildCorrectMealPrompt(
  input: z.infer<typeof CorrectMealRequestSchema>
): string {
  return JSON.stringify({
    items: input.current_items,
    correction: input.correction,
  });
}

export function buildFillMacrosPrompt(
  input: z.infer<typeof FillMacrosRequestSchema>
): string {
  return JSON.stringify({
    rem_kcal: Math.max(0, Math.round(input.remaining_kcal)),
    rem_p: Math.max(0, Math.round(input.remaining_protein_g)),
    rem_c: Math.max(0, Math.round(input.remaining_carbs_g)),
    rem_f: Math.max(0, Math.round(input.remaining_fat_g)),
    recent: input.recent_foods.slice(0, 15),
    pref: input.diet_preference,
  });
}
