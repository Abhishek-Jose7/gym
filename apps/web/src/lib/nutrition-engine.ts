import type { AiMealItem, PreparationMethod } from "@/types/ai";
import type { CachedFoodRecord } from "@/types/db";

export interface PrepOptionSpec {
  id: PreparationMethod;
  label: string;
  /** Default absorbed oil in grams per 100g edible food when not already included in reference. */
  defaultOilPer100g: number;
  note: string;
}

export const PREPARATION_OPTIONS: PrepOptionSpec[] = [
  { id: "boiled", label: "Boiled", defaultOilPer100g: 0.0, note: "No added cooking fat" },
  { id: "steamed", label: "Steamed", defaultOilPer100g: 0.0, note: "No added cooking fat" },
  { id: "air_fried", label: "Air-fried", defaultOilPer100g: 2.0, note: "Light spray / coating; frozen items retain pre-fried oil" },
  { id: "deep_fried", label: "Deep-fried", defaultOilPer100g: 9.0, note: "Absorbed frying oil per 100g (not total vat oil)" },
  { id: "pan_fried", label: "Pan-fried", defaultOilPer100g: 6.0, note: "Absorbed cooking fat per 100g" },
  { id: "grilled", label: "Grilled", defaultOilPer100g: 2.0, note: "Light marinade or brush oil" },
  { id: "roasted", label: "Roasted", defaultOilPer100g: 3.0, note: "Light roasting oil" },
  { id: "baked", label: "Baked", defaultOilPer100g: 3.0, note: "Light brushed oil unless un-oiled" },
  { id: "dum_cooked", label: "Dum-cooked", defaultOilPer100g: 5.0, note: "Sealed layered rice/meat with ghee" },
  { id: "layered_dum", label: "Layered dum", defaultOilPer100g: 5.0, note: "Layered biryani style with ghee" },
  { id: "slow_cooked_gravy", label: "Slow-cooked gravy", defaultOilPer100g: 4.5, note: "Oil/ghee cooked into masala gravy" },
  { id: "tempered_tadka", label: "Tempered (tadka)", defaultOilPer100g: 2.5, note: "Boiled base finished with spiced ghee/oil" },
  { id: "braised", label: "Braised", defaultOilPer100g: 3.5, note: "Simmered in covered liquid/fat" },
];

export function formatPreparationLabel(prep?: PreparationMethod): string {
  switch (prep) {
    case "air_fried":
      return "Air-fried";
    case "deep_fried":
      return "Deep-fried";
    case "pan_fried":
      return "Pan-fried";
    case "baked":
      return "Baked";
    case "roasted":
      return "Roasted";
    case "boiled":
      return "Boiled";
    case "steamed":
      return "Steamed";
    case "grilled":
      return "Grilled";
    case "dum_cooked":
      return "Dum-cooked";
    case "layered_dum":
      return "Layered dum";
    case "slow_cooked_gravy":
      return "Slow-cooked gravy";
    case "tempered_tadka":
      return "Tempered (tadka)";
    case "braised":
      return "Braised";
    case "raw":
      return "Raw";
    case "cooked":
      return "Cooked";
    default:
      return "Unknown prep";
  }
}

export function estimatePrepOilGrams(prep: PreparationMethod, edibleWeightG: number): number {
  const spec = PREPARATION_OPTIONS.find((p) => p.id === prep);
  const per100 = spec ? spec.defaultOilPer100g : prep === "roasted" ? 3.0 : 0;
  return Math.round(((Math.max(0, edibleWeightG) * per100) / 100) * 10) / 10;
}

/**
 * Switches preparation method on a food item and adjusts absorbed oil cleanly
 * by subtracting any previously applied prep oil first (mathematically zero double-counting!).
 */
export function applyPreparationOilAdjustment(input: {
  prep: PreparationMethod;
  totalEdibleGrams: number;
  prevOilGrams: number;
  oilAlreadyInReference: boolean;
  /** Optional explicit user override for oil grams (e.g. 0, 5, 15). */
  explicitOilGrams?: number | null;
}): {
  oilGrams: number;
  oilDeltaKcal: number;
  oilDeltaFatG: number;
  note: string;
} {
  if (input.oilAlreadyInReference && input.explicitOilGrams == null) {
    return {
      oilGrams: 0,
      oilDeltaKcal: -Math.round(input.prevOilGrams * 9),
      oilDeltaFatG: -Math.round(input.prevOilGrams * 10) / 10,
      note: "Oil already included in food reference",
    };
  }
  const targetOilG =
    input.explicitOilGrams != null
      ? Math.max(0, Math.round(input.explicitOilGrams * 10) / 10)
      : estimatePrepOilGrams(input.prep, input.totalEdibleGrams);
  const diffG = targetOilG - Math.max(0, input.prevOilGrams);
  return {
    oilGrams: targetOilG,
    oilDeltaKcal: Math.round(diffG * 9),
    oilDeltaFatG: Math.round(diffG * 10) / 10,
    note: targetOilG > 0 ? `~${targetOilG}g absorbed/added oil (${Math.round(targetOilG * 9)} kcal)` : "No added oil",
  };
}

/**
 * Computes exact macros from a real per-100g food database record using:
 *   nutrient = (nutrientPer100g * edibleWeightG) / 100
 */
export function calculateFromFoodReference(
  ref: CachedFoodRecord,
  edibleWeightG: number
): AiMealItem {
  const safeG = Math.max(0, Math.round(edibleWeightG * 10) / 10);
  const ratio = safeG / 100;
  return {
    name: ref.brand ? `${ref.brand} ${ref.name}` : ref.name,
    grams: safeG,
    unit_label: `${safeG}g`,
    kcal: Math.round(ref.kcal_per_100g * ratio),
    protein_g: Math.round(ref.protein_per_100g * ratio * 10) / 10,
    carbs_g: Math.round(ref.carbs_per_100g * ratio * 10) / 10,
    fat_g: Math.round(ref.fat_per_100g * ratio * 10) / 10,
    fiber_g: Math.round(ref.fiber_per_100g * ratio * 10) / 10,
    confidence: "high",
    source_origin: ref.source === "open_food_facts" || ref.source === "label_ocr" ? "packaged" : "unknown",
    oil_included_in_reference: true,
    is_hidden_calorie: false,
    assumptions: [`Matched ${ref.source.replace(/_/g, " ")} per-100g values`],
  };
}

export interface ProvenanceSummary {
  identified: string;
  prepText: string;
  prepConfirmed: boolean;
  portionText: string;
  oilText: string;
  calculatedText: string;
}

export function buildProvenanceSummary(input: {
  items: AiMealItem[];
  confirmedPrep: PreparationMethod | null;
  totalKcal: number;
  multiplier: number;
  oilGrams: number;
  anyOilIncludedInRef: boolean;
  isLabel: boolean;
}): ProvenanceSummary {
  const mainItems = input.items.filter((i) => !i.is_hidden_calorie);
  const names = mainItems.slice(0, 2).map((i) => i.name.replace(/\s*\((cooked|raw\/dry|ready)\)/gi, "").trim());
  const identified =
    names.length > 0
      ? names.join(", ") + (mainItems.length > 2 ? ` +${mainItems.length - 2}` : "")
      : "Meal";

  const modelPrep = mainItems.find((i) => i.preparation && i.preparation !== "unknown")?.preparation;
  const activePrep = input.confirmedPrep ?? modelPrep ?? "unknown";
  const prepConfirmed = input.confirmedPrep !== null;
  const prepText = input.isLabel
    ? "Packaged label"
    : prepConfirmed
      ? `Confirmed: ${formatPreparationLabel(activePrep)}`
      : `Estimated: ${formatPreparationLabel(activePrep)}`;

  const totalG = Math.round(mainItems.reduce((a, b) => a + b.grams * input.multiplier, 0));
  const minG = Math.round(
    mainItems.reduce((a, b) => a + (b.weight_range_min_g ?? b.grams * 0.85) * input.multiplier, 0)
  );
  const maxG = Math.round(
    mainItems.reduce((a, b) => a + (b.weight_range_max_g ?? b.grams * 1.15) * input.multiplier, 0)
  );
  const portionText = input.isLabel
    ? `${totalG}g (label)`
    : totalG > 0
      ? `${totalG}g (${minG}–${maxG}g)`
      : "Unmeasured";

  const oilText =
    input.oilGrams > 0
      ? `Assumed: ${Math.round(input.oilGrams)}g`
      : input.anyOilIncludedInRef
        ? "Included in ref"
        : input.isLabel
          ? "On label"
          : "None added";

  return {
    identified,
    prepText,
    prepConfirmed,
    portionText,
    oilText,
    calculatedText: `${Math.round(input.totalKcal)} kcal`,
  };
}

// Smart portion correction memory (learns user's own portion edits without enforcing universal defaults!)
const PORTION_HINTS_KEY = "lockin_portion_hints_v1";

function normalizeFoodKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s*\((cooked|raw\/dry|raw|dry|ready)\)\s*/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function getSavedPortionHint(foodName: string): number | null {
  if (typeof window === "undefined") return null;
  const key = normalizeFoodKey(foodName);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(PORTION_HINTS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, number>;
    const v = map[key];
    return typeof v === "number" && v > 0 ? Math.round(v) : null;
  } catch {
    return null;
  }
}

export function recordPortionCorrection(foodName: string, correctedGrams: number): void {
  if (typeof window === "undefined") return;
  const key = normalizeFoodKey(foodName);
  const grams = Math.round(correctedGrams);
  if (!key || grams <= 0 || grams > 5000) return;
  try {
    const raw = window.localStorage.getItem(PORTION_HINTS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    map[key] = grams;
    const entries = Object.entries(map).slice(-60);
    window.localStorage.setItem(PORTION_HINTS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Non-fatal
  }
}
