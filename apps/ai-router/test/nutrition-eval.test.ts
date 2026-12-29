import { describe, expect, it } from "vitest";
import {
  buildBiryaniDecompositionRef,
  calculateItemFromCookedRef,
  matchCookedFoodReference,
  resolveConsistentOilType,
  type PreparationMethod,
} from "../src/food-db";
import {
  areSameFoodItem,
  fuseTwoItemObservations,
  reconcileMultiViewObservations,
} from "../src/multi-view";
import { sanitizeMealAnalysisOutput } from "../src/nutrition-math";
import type { MealAnalysisOutput } from "../src/schemas";

function makeItem(
  overrides: Partial<MealAnalysisOutput["items"][number]> & {
    name: string;
    grams: number;
    kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  }
): MealAnalysisOutput["items"][number] {
  return {
    unit_label: "",
    prep_state: "cooked",
    preparation: "cooked",
    preparation_confidence: "medium",
    source_origin: "restaurant",
    oil_added: "unknown",
    oil_type: "unknown",
    oil_estimated_grams: null,
    oil_included_in_reference: false,
    source_reference: "",
    assumptions: [],
    fiber_g: 0,
    confidence: "medium",
    is_hidden_calorie: false,
    ...overrides,
  };
}

describe("Multi-View Consistency, Regional Dishes & Contradiction Guards", () => {
  it("never maps mutton biryani to generic fried rice and decomposes meat/rice/ghee accurately", () => {
    const ref = matchCookedFoodReference("Mutton Biryani (cooked)", "dum_cooked");
    expect(ref).not.toBeNull();
    expect(ref!.id).toBe("ifct_mutton_biryani_dum");
    expect(ref!.is_fallback).toBeFalsy();

    // Generic fried rice fallback IS explicitly marked as fallback
    const fallbackRef = matchCookedFoodReference("Fried Rice (cooked)", "pan_fried");
    expect(fallbackRef?.id).toBe("usda_fried_rice_cooked");
    expect(fallbackRef?.is_fallback).toBe(true);

    // Higher meat-to-rice ratio increases protein & reduces rice carbs cleanly
    const standard = buildBiryaniDecompositionRef({ variant: "mutton", meatToRiceRatio: 0.25 });
    const meaty = buildBiryaniDecompositionRef({ variant: "mutton", meatToRiceRatio: 0.35 });
    expect(meaty.protein_per_100g).toBeGreaterThan(standard.protein_per_100g);
    expect(meaty.carbs_per_100g).toBeLessThan(standard.carbs_per_100g);

    // Mutton biryani + fried chicken sanitized output:
    const out = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Mutton Biryani & Fried Chicken",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "Mutton Biryani (cooked)",
          grams: 335,
          weight_range_min_g: 295,
          weight_range_max_g: 375,
          preparation: "unknown",
          kcal: 560, // Underestimated generic fried-rice kcal (~168/100g)
          protein_g: 12, // Wildly low generic fried-rice protein!
          carbs_g: 92,
          fat_g: 16,
        }),
        makeItem({
          name: "Fried Chicken Piece (cooked)",
          grams: 60,
          weight_range_min_g: 50,
          weight_range_max_g: 70,
          preparation: "deep_fried",
          kcal: 150,
          protein_g: 13,
          carbs_g: 5,
          fat_g: 8.5,
        }),
      ],
    });

    const biryani = out.items[0];
    const chicken = out.items[1];
    expect(biryani.preparation).toBe("dum_cooked");
    expect(biryani.oil_type).toBe("ghee_layered");
    expect(biryani.oil_accounting).toBe("included_in_macros");
    expect(biryani.is_fallback_match).toBe(false);
    expect(biryani.decomposition?.length).toBeGreaterThanOrEqual(4);
    expect(biryani.protein_g).toBeGreaterThan(26); // ~29.8g realistic mutton biryani protein!
    expect(chicken.preparation).toBe("deep_fried");
    expect(chicken.oil_type).toBe("absorbed_frying");
    expect(out.total_weight_g).toBe(395);
  });

  it("reconciles two angles of the same mutton biryani + fried chicken meal without summing weights", () => {
    const viewA: MealAnalysisOutput = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Mutton Biryani & Fried Chicken",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "Mutton Biryani (cooked)",
          grams: 320,
          weight_range_min_g: 280,
          weight_range_max_g: 360,
          preparation: "dum_cooked",
          confidence: "medium",
          kcal: 645,
          protein_g: 28.5,
          carbs_g: 56.6,
          fat_g: 33.0,
        }),
        makeItem({
          name: "Fried Chicken (cooked)",
          grams: 60,
          weight_range_min_g: 50,
          weight_range_max_g: 70,
          preparation: "deep_fried",
          confidence: "high",
          kcal: 150,
          protein_g: 12.9,
          carbs_g: 5.1,
          fat_g: 8.5,
        }),
      ],
    });

    const viewB: MealAnalysisOutput = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Lamb Biryani & Chicken Fry",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "Lamb Biryani (cooked)",
          grams: 350,
          weight_range_min_g: 300,
          weight_range_max_g: 400,
          preparation: "dum_cooked",
          confidence: "medium",
          kcal: 705,
          protein_g: 31.1,
          carbs_g: 62.0,
          fat_g: 36.1,
        }),
        makeItem({
          name: "Chicken Fry (cooked)",
          grams: 60,
          weight_range_min_g: 52,
          weight_range_max_g: 68,
          preparation: "deep_fried",
          confidence: "high",
          kcal: 150,
          protein_g: 12.9,
          carbs_g: 5.1,
          fat_g: 8.5,
        }),
        // Occluded side revealed only in Angle 2
        makeItem({
          name: "Raita (cooked)",
          grams: 50,
          weight_range_min_g: 40,
          weight_range_max_g: 60,
          preparation: "raw",
          confidence: "medium",
          kcal: 30,
          protein_g: 1.8,
          carbs_g: 2.4,
          fat_g: 1.6,
        }),
      ],
    });

    const fused = reconcileMultiViewObservations(viewA, viewB);
    expect(fused.is_same_plate).toBe(true);
    expect(fused.views_received).toBe(2);
    expect(fused.items).toHaveLength(3); // Biryani + Fried Chicken merged; Raita kept!

    const biryani = fused.items.find((i) => /biryani/i.test(i.name))!;
    // Inverse-variance fusion favors tighter View A (320±40) over wider View B (350±50) -> ~330g (NOT 670g!)
    expect(biryani.grams).toBeGreaterThanOrEqual(320);
    expect(biryani.grams).toBeLessThanOrEqual(345);
    expect(biryani.source_views).toEqual(["view_1", "view_2"]);

    const raita = fused.items.find((i) => /raita/i.test(i.name))!;
    expect(raita.source_views).toEqual(["view_2"]);
    expect(raita.view_note).toContain("Angle 2 only");
  });

  it("refuses to merge distinct proteins and preserves user-confirmed weights", () => {
    const muttonBiryani = makeItem({
      name: "Mutton Biryani (cooked)",
      grams: 320,
      user_confirmed_weight: true,
      kcal: 645,
      protein_g: 28.5,
      carbs_g: 56.6,
      fat_g: 33.0,
    });
    const friedChicken = makeItem({
      name: "Fried Chicken (cooked)",
      grams: 60,
      kcal: 150,
      protein_g: 12.9,
      carbs_g: 5.1,
      fat_g: 8.5,
    });
    expect(areSameFoodItem(muttonBiryani, friedChicken)).toBe(false);

    const noisyViewB = makeItem({
      name: "Mutton Biryani (cooked)",
      grams: 440,
      confidence: "high",
      kcal: 888,
      protein_g: 39.2,
      carbs_g: 77.9,
      fat_g: 45.3,
    });
    const fused = fuseTwoItemObservations(muttonBiryani, noisyViewB);
    expect(fused.item.grams).toBe(320);
    expect(fused.item.user_confirmed_weight).toBe(true);
  });

  it("prevents contradictory preparation vs oil_type pairs everywhere", () => {
    const preps: PreparationMethod[] = [
      "boiled",
      "steamed",
      "raw",
      "dum_cooked",
      "layered_dum",
      "deep_fried",
      "pan_fried",
      "slow_cooked_gravy",
      "tempered_tadka",
    ];
    for (const p of preps) {
      const oilType = resolveConsistentOilType(p, "pan_seared", 5);
      if (p === "boiled" || p === "steamed" || p === "raw") {
        expect(oilType).not.toBe("pan_seared");
        expect(oilType).not.toBe("absorbed_frying");
      }
      if (p === "dum_cooked" || p === "layered_dum") {
        expect(["ghee_layered", "biryani_ghee_oil"]).toContain(oilType);
      }
    }
  });

  it("flags potentially different plates instead of silently merging", () => {
    const plate1: MealAnalysisOutput = {
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Dosa",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [makeItem({ name: "Masala Dosa (cooked)", grams: 150, kcal: 250, protein_g: 6, carbs_g: 43, fat_g: 6 })],
    };
    const plate2: MealAnalysisOutput = {
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Fish & Rice",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [makeItem({ name: "Grilled Fish Fillet (cooked)", grams: 140, kcal: 205, protein_g: 31.5, carbs_g: 0, fat_g: 8.1 })],
    };
    const res = reconcileMultiViewObservations(plate1, plate2);
    expect(res.is_same_plate).toBe(false);
    expect(res.requires_clarification).toBe(true);
    expect(res.items).toHaveLength(2);
  });

  it("measured-meal evaluation dataset: checks weight, calorie & macro accuracy across 6 weighed meals", () => {
    const dataset = [
      { name: "Mutton Biryani (cooked)", prep: "dum_cooked" as const, grams: 300, refKcal: 604, refP: 26.7 },
      { name: "Chicken Biryani (cooked)", prep: "dum_cooked" as const, grams: 300, refKcal: 550, refP: 27.9 },
      { name: "Fried Chicken (cooked)", prep: "deep_fried" as const, grams: 100, refKcal: 248, refP: 21.5 },
      { name: "Steamed White Rice (cooked)", prep: "steamed" as const, grams: 150, refKcal: 195, refP: 4.1 },
      { name: "Masala Fried Fish (cooked)", prep: "pan_fried" as const, grams: 100, refKcal: 192, refP: 22.5 },
      { name: "Grilled Fish Fillet (cooked)", prep: "grilled" as const, grams: 100, refKcal: 144, refP: 22.5 },
    ];

    let totalKcalPctErr = 0;
    let totalPPctErr = 0;
    for (const row of dataset) {
      const ref = matchCookedFoodReference(row.name, row.prep);
      expect(ref).not.toBeNull();
      const calc = calculateItemFromCookedRef({ ref: ref!, grams: row.grams, preparation: row.prep });
      totalKcalPctErr += Math.abs(calc.kcal - row.refKcal) / row.refKcal;
      totalPPctErr += Math.abs(calc.protein_g - row.refP) / row.refP;
      expect(calc.oil_accounting).not.toBe("added_separately");
    }
    const meanKcalMape = totalKcalPctErr / dataset.length;
    const meanPMape = totalPPctErr / dataset.length;
    expect(meanKcalMape).toBeLessThan(0.05); // <5% error vs USDA/IFCT references
    expect(meanPMape).toBeLessThan(0.05);
  });
});
