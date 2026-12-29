import { describe, expect, it } from "vitest";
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
    source_origin: "homemade",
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

function sumMacros(items: MealAnalysisOutput["items"]) {
  return items.reduce(
    (acc, it) => ({
      kcal: acc.kcal + it.kcal,
      protein_g: Math.round((acc.protein_g + it.protein_g) * 10) / 10,
      carbs_g: Math.round((acc.carbs_g + it.carbs_g) * 10) / 10,
      fat_g: Math.round((acc.fat_g + it.fat_g) * 10) / 10,
    }),
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  );
}

describe("6-meal nutrition engine validation (USDA/IFCT references)", () => {
  it("1. Rice + Dal Tadka + Fried Fish: corrects veg-like protein, separates prep/oil, sums weights, drops duplicate oil", () => {
    const out = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Rice, Dal Tadka & Masala Fried Fish",
      overall_confidence: "high",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "Steamed White Rice (cooked)",
          grams: 150,
          weight_range_min_g: 130,
          weight_range_max_g: 175,
          preparation: "steamed",
          preparation_confidence: "high",
          confidence: "high",
          kcal: 195,
          protein_g: 4,
          carbs_g: 42,
          fat_g: 0.5,
        }),
        makeItem({
          name: "Yellow Dal Tadka (cooked)",
          grams: 150,
          weight_range_min_g: 120,
          weight_range_max_g: 180,
          preparation: "cooked",
          preparation_confidence: "medium",
          confidence: "medium",
          kcal: 190,
          protein_g: 10,
          carbs_g: 27,
          fat_g: 4.5,
        }),
        makeItem({
          // Simulate model hallucinating low veg-like protein on fried fish!
          name: "Masala Fried Fish Fillet (cooked)",
          grams: 100,
          weight_range_min_g: 80,
          weight_range_max_g: 125,
          preparation: "pan_fried",
          preparation_confidence: "medium",
          confidence: "low",
          kcal: 90,
          protein_g: 2,
          carbs_g: 20,
          fat_g: 0.5,
        }),
        makeItem({
          // Stray generic oil row should be stripped because every item includes oil accounting
          name: "Cooking Oil / Ghee",
          grams: 10,
          kcal: 90,
          protein_g: 0,
          carbs_g: 0,
          fat_g: 10,
          is_hidden_calorie: true,
        }),
      ],
    });

    // No duplicate oil row
    expect(out.items).toHaveLength(3);
    // Exact sum of individual item weights (150 + 150 + 100)
    expect(out.total_weight_g).toBe(400);
    expect(out.total_weight_range_min_g).toBe(330);
    expect(out.total_weight_range_max_g).toBe(480);
    // Distinct per-item confidence & weakest-link overall confidence
    expect(out.items.map((i) => i.confidence)).toEqual(["high", "medium", "low"]);
    expect(out.overall_confidence).toBe("low");
    // Distinct preparations preserved
    expect(out.items[0].preparation).toBe("steamed");
    expect(out.items[1].preparation).toBe("cooked");
    expect(out.items[2].preparation).toBe("pan_fried");
    // Tadka oil on dal & absorbed frying oil on fish accounted independently
    expect(out.items[1].oil_type).toBe("tadka");
    expect(out.items[1].oil_estimated_grams).toBeGreaterThan(2);
    expect(out.items[2].oil_type).toBe("pan_seared");
    expect(out.items[2].oil_estimated_grams).toBeCloseTo(6, 1);
    expect(out.items[2].natural_fat_g).toBeCloseTo(3.8, 1);

    const totals = sumMacros(out.items);
    // Realistic USDA/IFCT range: ~570–600 kcal, ~36–38g protein (NOT 9g!)
    expect(totals.protein_g).toBeGreaterThanOrEqual(35);
    expect(totals.protein_g).toBeLessThanOrEqual(40);
    expect(totals.kcal).toBeGreaterThanOrEqual(540);
    expect(totals.kcal).toBeLessThanOrEqual(615);
    expect(out.sanity_warning).toContain("protein");
  });

  it("2. Rice + Dal + Grilled Fish: lower oil & kcal than fried fish while preserving fish protein", () => {
    const out = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Rice, Dal & Grilled Fish",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({ name: "White Rice (cooked)", grams: 150, preparation: "steamed", kcal: 195, protein_g: 4, carbs_g: 42, fat_g: 0.5 }),
        makeItem({ name: "Yellow Dal (cooked)", grams: 150, preparation: "boiled", kcal: 155, protein_g: 10, carbs_g: 27, fat_g: 1 }),
        makeItem({ name: "Grilled Fish Fillet (cooked)", grams: 100, preparation: "grilled", kcal: 145, protein_g: 22, carbs_g: 0, fat_g: 5.8 }),
      ],
    });

    const totals = sumMacros(out.items);
    expect(out.total_weight_g).toBe(400);
    expect(out.items[1].oil_estimated_grams).toBe(0); // Boiled dal -> zero added oil
    expect(out.items[2].oil_estimated_grams).toBeCloseTo(2, 1); // Grilled fish brush oil
    expect(totals.protein_g).toBeGreaterThanOrEqual(35);
    expect(totals.kcal).toBeGreaterThanOrEqual(470);
    expect(totals.kcal).toBeLessThanOrEqual(520);
  });

  it("3. Rice + Paneer Curry: accounts for gravy oil in reference without double-counting", () => {
    const out = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Rice & Paneer Curry",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({ name: "White Rice (cooked)", grams: 150, preparation: "steamed", kcal: 195, protein_g: 4, carbs_g: 42, fat_g: 0.5 }),
        makeItem({ name: "Paneer Butter Masala Curry (cooked)", grams: 180, preparation: "cooked", kcal: 210, protein_g: 5, carbs_g: 20, fat_g: 10 }),
      ],
    });

    const totals = sumMacros(out.items);
    expect(out.total_weight_g).toBe(330);
    // Paneer curry protein corrected to ~18.9g (10.5g/100g)
    expect(out.items[1].protein_g).toBeCloseTo(18.9, 1);
    expect(out.items[1].oil_included_in_reference).toBe(true);
    expect(out.items[1].natural_fat_g).toBeCloseTo(18.9, 1);
    expect(totals.kcal).toBeGreaterThanOrEqual(555);
    expect(totals.kcal).toBeLessThanOrEqual(615);
  });

  it("4. Rice + Chicken Curry: uses curry-plus-gravy density instead of dry chicken breast", () => {
    const out = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Rice & Chicken Curry",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({ name: "White Rice (cooked)", grams: 150, preparation: "steamed", kcal: 195, protein_g: 4, carbs_g: 42, fat_g: 0.5 }),
        makeItem({ name: "Chicken Curry (cooked)", grams: 180, preparation: "cooked", kcal: 295, protein_g: 29, carbs_g: 9, fat_g: 16 }),
      ],
    });

    const totals = sumMacros(out.items);
    expect(out.total_weight_g).toBe(330);
    expect(out.items[1].protein_g).toBeCloseTo(28.8, 1); // 16g/100g * 1.8
    expect(out.items[1].oil_included_in_reference).toBe(true);
    expect(totals.kcal).toBeGreaterThanOrEqual(470);
    expect(totals.kcal).toBeLessThanOrEqual(520);
  });

  it("5. Air-fried French Fries (fresh vs frozen pre-fried): separates packaged fat and stays well below deep-fried", () => {
    const freshAir = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Air-fried Fries",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "French Fries (cooked)",
          grams: 150,
          preparation: "air_fried",
          source_origin: "homemade",
          kcal: 220,
          protein_g: 4,
          carbs_g: 43,
          fat_g: 3.3,
        }),
      ],
    });
    expect(freshAir.items[0].kcal).toBeGreaterThanOrEqual(210);
    expect(freshAir.items[0].kcal).toBeLessThanOrEqual(235);
    expect(freshAir.items[0].oil_estimated_grams).toBeCloseTo(3, 1);

    const frozenAir = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Frozen Air-fried Fries",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "Frozen Pre-fried French Fries (cooked)",
          grams: 150,
          preparation: "air_fried",
          source_origin: "packaged",
          kcal: 250,
          protein_g: 3.9,
          carbs_g: 41.7,
          fat_g: 7.7,
        }),
      ],
    });
    expect(frozenAir.items[0].packaged_fat_g).toBeCloseTo(7.5, 1);
    expect(frozenAir.items[0].kcal).toBeLessThan(300);
  });

  it("6. Deep-fried French Fries: matches USDA FDC 312 kcal/100g without double-counting oil", () => {
    const out = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Deep-fried French Fries",
      overall_confidence: "medium",
      requires_clarification: false,
      clarification_question: "",
      items: [
        makeItem({
          name: "French Fries (cooked)",
          grams: 150,
          preparation: "deep_fried",
          source_origin: "restaurant",
          kcal: 468,
          protein_g: 5.1,
          carbs_g: 62.1,
          fat_g: 22.1,
        }),
        makeItem({
          name: "Frying Oil",
          grams: 15,
          kcal: 135,
          protein_g: 0,
          carbs_g: 0,
          fat_g: 15,
          is_hidden_calorie: true,
        }),
      ],
    });

    expect(out.items).toHaveLength(1); // Duplicate oil stripped
    expect(out.items[0].kcal).toBe(470); // 468 rounded to nearest 5
    expect(out.items[0].fat_g).toBeCloseTo(22.05, 0); // 14.7 * 1.5 = 22.05 (IEEE-754 rounds 22.0)
    expect(out.items[0].oil_included_in_reference).toBe(true);
  });
});
