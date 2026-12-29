import { reconcileItemWithFoodDb, resolveConsistentOilType } from "./food-db";
import { deduplicateOverlappingItems } from "./multi-view";
import type { LabelOcrOutput, MealAnalysisOutput } from "./schemas";

export function expectedKcalFromMacros(m: {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}): number {
  return Math.max(0, Math.round(m.protein_g * 4 + m.carbs_g * 4 + m.fat_g * 9));
}

export interface MacroCheckResult {
  mismatch: boolean;
  expectedKcal: number;
  diffKcal: number;
  pctOff: number;
}

export function checkMacroKcalMismatch(
  input: { kcal: number; protein_g: number; carbs_g: number; fat_g: number },
  thresholds: { minAbsDiff?: number; minPctOff?: number } = {}
): MacroCheckResult {
  const minAbsDiff = thresholds.minAbsDiff ?? 30;
  const minPctOff = thresholds.minPctOff ?? 0.25;
  const expectedKcal = expectedKcalFromMacros(input);
  const diffKcal = Math.abs(input.kcal - expectedKcal);
  const denom = Math.max(expectedKcal, input.kcal, 1);
  const pctOff = diffKcal / denom;
  const mismatch = expectedKcal >= 30 && diffKcal >= minAbsDiff && pctOff >= minPctOff;
  return { mismatch, expectedKcal, diffKcal, pctOff };
}

/**
 * Guards OCR nutrition label outputs against crumpled/glared digit misreads
 * (e.g. a fold making 207 kcal look like 47 kcal when 2.5P + 27.3C + 9.4F = 204 kcal).
 */
export function sanitizeLabelOcrOutput(data: LabelOcrOutput): LabelOcrOutput & { sanity_warning?: string } {
  if (!data.is_label) return data;
  const warnings: string[] = [];
  let kcal = data.kcal_per_100g;
  let confidence = data.confidence ?? "medium";

  const macroSumG = data.protein_per_100g + data.carbs_per_100g + data.fat_per_100g;
  if (macroSumG > 105) {
    confidence = "low";
    warnings.push("Macros per 100g add up over 100g — double-check the label values.");
  }

  const check = checkMacroKcalMismatch({
    kcal: data.kcal_per_100g,
    protein_g: data.protein_per_100g,
    carbs_g: data.carbs_per_100g,
    fat_g: data.fat_per_100g,
  });
  if (check.mismatch) {
    warnings.push(
      `Label calories looked misread (${Math.round(data.kcal_per_100g)} vs ~${check.expectedKcal} kcal from macros) — adjusted automatically.`
    );
    kcal = check.expectedKcal;
    confidence = "low";
  }

  return {
    ...data,
    kcal_per_100g: kcal,
    confidence,
    ...(warnings.length > 0 ? { sanity_warning: warnings.join(" ") } : {}),
  };
}

/**
 * Guards meal & label-in-photo outputs against:
 * 1. Empty or oil-only hallucinations
 * 2. Double-counted stray oil lines
 * 3. Wildly inaccurate protein/calorie values (reconciled per item against cooked-food references)
 * 4. Arbitrary total plate weights (always derived as exact sum of individual items)
 * 5. Inverted uncertainty ranges & overly optimistic confidence
 */
export function sanitizeMealAnalysisOutput(
  data: MealAnalysisOutput,
  emptyReason = "No food, nutrition label, or receipt detected in this photo."
): MealAnalysisOutput & { sanity_warning?: string } {
  const rawItems = data.items ?? [];
  const hasRealFoodItem = rawItems.some((it) => !it.is_hidden_calorie);
  if (!data.is_food || rawItems.length === 0 || !hasRealFoodItem) {
    return {
      ...data,
      is_food: false,
      overall_confidence: "low",
      error_reason: data.error_reason?.trim() || emptyReason,
      total_weight_g: 0,
      items: [],
    };
  }

  const isLabel = data.image_type === "nutrition_label";
  const roundEstimated = (n: number) => (isLabel ? Math.round(n) : Math.max(0, Math.round(n / 5) * 5));
  const warnings: string[] = [];
  let confidence = data.overall_confidence ?? "medium";

  // 1. Prevent accidental duplicate overlapping items from multi-angle VLM outputs (never sum same dish twice!)
  const dedupPass = deduplicateOverlappingItems(rawItems);
  if (dedupPass.dedupedCount > 0) {
    warnings.push(
      `Merged ${dedupPass.dedupedCount} duplicate item${dedupPass.dedupedCount === 1 ? "" : "s"} spotted across views to prevent double-counting.`
    );
  }

  // 2. Reconcile each individual non-hidden food item against cooked-food DB references
  const reconciledRaw = dedupPass.items.map((it) => {
    const res = reconcileItemWithFoodDb(it, isLabel);
    if (res.note) warnings.push(res.note);
    return res.item;
  });

  // 3. Drop duplicate stray generic oil rows when every main food already includes oil accounting
  const mainAfterDb = reconciledRaw.filter((it) => !it.is_hidden_calorie);
  const allMainIncludeOil =
    mainAfterDb.length > 0 && mainAfterDb.every((it) => Boolean(it.oil_included_in_reference));
  const dedupedItems = allMainIncludeOil
    ? reconciledRaw.filter((it) => !it.is_hidden_calorie)
    : reconciledRaw;

  // 4. Normalize individual uncertainty ranges, oil/prep consistency, weakest-link confidence, and 4/4/9 consistency
  const items = dedupedItems.map((it) => {
    const safeMin =
      it.weight_range_min_g !== undefined ? Math.min(it.weight_range_min_g, it.grams) : Math.round(it.grams * 0.82);
    const safeMax =
      it.weight_range_max_g !== undefined ? Math.max(it.weight_range_max_g, it.grams) : Math.round(it.grams * 1.18);
    const normalizedRange = isLabel
      ? {}
      : {
          weight_range_min_g: Math.max(0, Math.round(safeMin)),
          weight_range_max_g: Math.max(Math.round(it.grams), Math.round(safeMax)),
        };

    // Never allow contradictory prep vs oil_type (e.g. boiled + pan_seared)
    const consistentOilType = it.is_hidden_calorie
      ? it.oil_type
      : resolveConsistentOilType(
          it.preparation,
          it.oil_type,
          it.oil_estimated_grams ?? 0,
          (it.packaged_fat_g ?? 0) > 0
        );
    const oilAccounting =
      it.is_hidden_calorie
        ? ("added_separately" as const)
        : (it.oil_estimated_grams ?? 0) > 0
          ? ("included_in_macros" as const)
          : ("not_applicable" as const);

    // Weakest-link confidence: unknown preparation lowers item confidence from "high" -> "medium"
    const prepWeak =
      !it.is_hidden_calorie && !isLabel && (it.preparation === "unknown" || it.preparation_confidence === "low");
    let itemConfidence = it.confidence ?? "medium";
    if (prepWeak && itemConfidence === "high") itemConfidence = "medium";

    if (it.is_hidden_calorie) {
      return { ...it, ...normalizedRange, oil_accounting: oilAccounting, kcal: roundEstimated(it.kcal) };
    }

    const check = checkMacroKcalMismatch(
      it,
      isLabel ? { minAbsDiff: 30, minPctOff: 0.25 } : { minAbsDiff: 50, minPctOff: 0.3 }
    );
    if (!check.mismatch) {
      return {
        ...it,
        ...normalizedRange,
        oil_type: consistentOilType,
        oil_accounting: oilAccounting,
        kcal: roundEstimated(it.kcal),
        confidence: itemConfidence,
      };
    }

    confidence = "low";
    if (isLabel) {
      warnings.push(
        `Label calories on "${it.name}" looked misread (${Math.round(it.kcal)} vs ~${check.expectedKcal} kcal from macros) — adjusted.`
      );
      return {
        ...it,
        ...normalizedRange,
        oil_type: consistentOilType,
        oil_accounting: oilAccounting,
        kcal: check.expectedKcal,
        confidence: "low" as const,
      };
    }
    warnings.push(
      `Double-check calories for "${it.name}" (${Math.round(it.kcal)} vs ~${check.expectedKcal} kcal from macros).`
    );
    return {
      ...it,
      ...normalizedRange,
      oil_type: consistentOilType,
      oil_accounting: oilAccounting,
      kcal: roundEstimated(it.kcal),
      confidence: "low" as const,
    };
  });

  // 4. Derive total weight strictly as the sum of individual non-hidden item weights
  const mainItems = items.filter((it) => !it.is_hidden_calorie);
  const totalWeightG = Math.round(mainItems.reduce((sum, it) => sum + it.grams, 0));
  const totalMinG = Math.round(
    mainItems.reduce((sum, it) => sum + (it.weight_range_min_g ?? it.grams), 0)
  );
  const totalMaxG = Math.round(
    mainItems.reduce((sum, it) => sum + (it.weight_range_max_g ?? it.grams), 0)
  );

  // 5. Overall confidence reflects the weakest main item (never artificially inflated)
  if (mainItems.some((it) => it.confidence === "low")) {
    confidence = "low";
  } else if (confidence === "high" && mainItems.some((it) => it.confidence === "medium")) {
    confidence = "medium";
  }

  return {
    ...data,
    overall_confidence: confidence,
    total_weight_g: totalWeightG,
    ...(isLabel ? {} : { total_weight_range_min_g: totalMinG, total_weight_range_max_g: totalMaxG }),
    items,
    ...(warnings.length > 0 ? { sanity_warning: warnings[0] } : {}),
  };
}
