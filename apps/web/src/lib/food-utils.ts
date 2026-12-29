import type { AiMealItem, MealPrepState } from "@/types/ai";
import type { MealLog } from "@/types/db";

/**
 * Staple raw <-> cooked weight conversion ratios (`cookedGrams / rawGrams`).
 * Calorie/macro totals stay conserved for the same portion of food!
 */
const STAPLE_RATIOS: Array<{ pattern: RegExp; cookedPerRaw: number; rawLabel: "raw" | "dry" }> = [
  { pattern: /\brice\b|basmati|pulao|biryani/i, cookedPerRaw: 2.8, rawLabel: "dry" },
  { pattern: /\boats\b|oatmeal|porridge/i, cookedPerRaw: 2.6, rawLabel: "dry" },
  { pattern: /\bdal\b|lentil|rajma|chole|chickpea|moong/i, cookedPerRaw: 2.5, rawLabel: "dry" },
  { pattern: /\bpasta\b|noodle|macaroni|spaghetti/i, cookedPerRaw: 2.3, rawLabel: "dry" },
  { pattern: /\bquinoa\b|couscous|poha|dalia/i, cookedPerRaw: 2.5, rawLabel: "dry" },
  { pattern: /\bchicken\b|breast|thigh|turkey/i, cookedPerRaw: 0.74, rawLabel: "raw" },
  { pattern: /\bbeef\b|mutton|steak|pork|fish|salmon/i, cookedPerRaw: 0.75, rawLabel: "raw" },
  { pattern: /\bpaneer\b|tofu/i, cookedPerRaw: 0.88, rawLabel: "raw" },
];

export function inferPrepState(name: string, current?: MealPrepState): MealPrepState {
  if (current) return current;
  if (/\(raw\)|raw\b|uncooked/i.test(name)) return "raw";
  if (/\(dry\)|dry\b/i.test(name)) return "dry";
  if (/\(cooked\)|cooked\b|boiled|steamed|grilled|fried|roasted|baked/i.test(name)) return "cooked";
  return "cooked";
}

export function isConvertibleStaple(name: string): boolean {
  return STAPLE_RATIOS.some((s) => s.pattern.test(name));
}

export function ensurePrepStateLabel(name: string, state: MealPrepState): string {
  const cleaned = name.replace(/\s*\((cooked|raw\/dry|raw|dry|ready)\)\s*/gi, "").trim();
  const suffix = state === "raw" || state === "dry" ? "(raw/dry)" : state === "cooked" ? "(cooked)" : "(ready)";
  return `${cleaned} ${suffix}`;
}

/**
 * Toggles a staple food between (cooked) and (raw/dry) grams while keeping
 * total kcal & macros identical (e.g. 100g raw rice <-> 280g cooked rice).
 */
export function toggleCookedRaw(item: AiMealItem): AiMealItem {
  const rule = STAPLE_RATIOS.find((s) => s.pattern.test(item.name));
  if (!rule) return item;
  const currState = inferPrepState(item.name, item.prep_state);
  const goingToRaw = currState === "cooked";
  const newGrams = goingToRaw
    ? Math.max(1, Math.round(item.grams / rule.cookedPerRaw))
    : Math.max(1, Math.round(item.grams * rule.cookedPerRaw));
  const nextState: MealPrepState = goingToRaw ? rule.rawLabel : "cooked";

  return {
    ...item,
    name: ensurePrepStateLabel(item.name, nextState),
    grams: newGrams,
    prep_state: nextState,
  };
}

export interface DrinkChipOption {
  id: "water_black" | "milk_sugar" | "protein_shake";
  label: string;
  item: AiMealItem;
}

export const DRINK_DISAMBIGUATION_CHIPS: DrinkChipOption[] = [
  {
    id: "water_black",
    label: "Water / Black (0 kcal)",
    item: {
      name: "Black Coffee / Water (ready)",
      grams: 250,
      unit_label: "1 cup",
      kcal: 2,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      confidence: "high",
      prep_state: "ready",
      is_hidden_calorie: false,
    },
  },
  {
    id: "milk_sugar",
    label: "With Milk & Sugar (~110 kcal)",
    item: {
      name: "Chai / Coffee w/ Milk & Sugar (ready)",
      grams: 250,
      unit_label: "1 mug",
      kcal: 110,
      protein_g: 4,
      carbs_g: 14,
      fat_g: 4,
      confidence: "medium",
      prep_state: "ready",
      is_hidden_calorie: true,
    },
  },
  {
    id: "protein_shake",
    label: "Protein Shake (~130 kcal, 24g P)",
    item: {
      name: "Whey Protein Shake (ready)",
      grams: 330,
      unit_label: "1 shaker",
      kcal: 130,
      protein_g: 24,
      carbs_g: 3,
      fat_g: 2,
      confidence: "high",
      prep_state: "ready",
      is_hidden_calorie: false,
    },
  },
];

export function hasOpaqueDrinkContainer(text: string, detectedFlag?: boolean): boolean {
  if (detectedFlag) return true;
  return /\b(mug|shaker|tumbler|cup of|glass|coffee|chai|tea|latte|shake|smoothie)\b/i.test(text);
}

export function expectedKcalFromMacros(m: {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}): number {
  return Math.max(0, Math.round(m.protein_g * 4 + m.carbs_g * 4 + m.fat_g * 9));
}

export function checkMealMacroMismatch(
  input: { kcal: number; protein_g: number; carbs_g: number; fat_g: number },
  minAbsDiff = 35,
  minPctOff = 0.25
): { mismatch: boolean; expectedKcal: number } {
  const expectedKcal = expectedKcalFromMacros(input);
  const diff = Math.abs(input.kcal - expectedKcal);
  const pct = diff / Math.max(expectedKcal, input.kcal, 1);
  return {
    mismatch: expectedKcal >= 30 && diff >= minAbsDiff && pct >= minPctOff,
    expectedKcal,
  };
}

/**
 * Clamps client-side numeric nutrition values safely (0..15,000 kcal per meal).
 */
export function clampMealTotals(input: {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g?: number;
}) {
  return {
    total_kcal: Math.min(15_000, Math.max(0, Math.round(input.kcal || 0))),
    protein_g: Math.min(1_000, Math.max(0, Math.round((input.protein_g || 0) * 10) / 10)),
    carbs_g: Math.min(2_000, Math.max(0, Math.round((input.carbs_g || 0) * 10) / 10)),
    fat_g: Math.min(1_000, Math.max(0, Math.round((input.fat_g || 0) * 10) / 10)),
    fiber_g: Math.min(500, Math.max(0, Math.round((input.fiber_g || 0) * 10) / 10)),
  };
}

/**
 * Scales a saved meal cleanly when user selects "Finished: 100% / 75% / 50%".
 * Uses `basePct` (previous finished_pct, default 100) so switching 100 -> 50 -> 75 stays exact!
 */
export function scaleMealFinishedPct(
  meal: Pick<MealLog, "total_kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g" | "finished_pct">,
  nextPct: 50 | 75 | 100
) {
  const prevRatio = (meal.finished_pct ?? 100) / 100;
  const baseFactor = prevRatio > 0 ? 1 / prevRatio : 1;
  const targetRatio = nextPct / 100;
  const factor = baseFactor * targetRatio;
  return {
    finished_pct: nextPct,
    total_kcal: Math.round(meal.total_kcal * factor),
    protein_g: Math.round(meal.protein_g * factor * 10) / 10,
    carbs_g: Math.round(meal.carbs_g * factor * 10) / 10,
    fat_g: Math.round(meal.fat_g * factor * 10) / 10,
    fiber_g: Math.round((meal.fiber_g ?? 0) * factor * 10) / 10,
  };
}

/**
 * Detects duplicate identical-macro meals logged within the past 5 minutes
 * (slow Wi-Fi double-tap protection).
 */
export function findRecentDuplicateMeal(
  existingMeals: MealLog[],
  candidate: { total_kcal: number; protein_g: number; title: string },
  nowMs: number = Date.now()
): MealLog | undefined {
  const fiveMinMs = 5 * 60_000;
  return existingMeals.find((m) => {
    if (m.deleted_at) return false;
    const ts = Date.parse(m.logged_at);
    if (!Number.isFinite(ts) || nowMs - ts > fiveMinMs || nowMs - ts < 0) return false;
    const sameKcal = Math.abs(m.total_kcal - candidate.total_kcal) <= 5;
    const sameP = Math.abs(m.protein_g - candidate.protein_g) <= 1;
    return sameKcal && sameP;
  });
}
