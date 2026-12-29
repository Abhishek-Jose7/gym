import { describe, expect, it } from "vitest";
import {
  applyPreparationOilAdjustment,
  buildProvenanceSummary,
  calculateFromFoodReference,
  estimatePrepOilGrams,
} from "../src/lib/nutrition-engine";

describe("nutrition-engine multi-stage calculation", () => {
  it("never double-counts oil when switching between cooking methods", () => {
    const deep = applyPreparationOilAdjustment({
      prep: "deep_fried",
      totalEdibleGrams: 150,
      prevOilGrams: 0,
      oilAlreadyInReference: false,
    });
    expect(deep.oilGrams).toBe(13.5);
    expect(deep.oilDeltaKcal).toBe(122);

    // Switching straight from deep-fried to air-fried subtracts previous oil first!
    const air = applyPreparationOilAdjustment({
      prep: "air_fried",
      totalEdibleGrams: 150,
      prevOilGrams: deep.oilGrams,
      oilAlreadyInReference: false,
    });
    expect(air.oilGrams).toBe(3);
    expect(air.oilDeltaKcal).toBeLessThan(0);

    // Switching to boiled removes remaining oil cleanly
    const boiled = applyPreparationOilAdjustment({
      prep: "boiled",
      totalEdibleGrams: 150,
      prevOilGrams: air.oilGrams,
      oilAlreadyInReference: false,
    });
    expect(boiled.oilGrams).toBe(0);
    expect(boiled.oilDeltaKcal).toBe(-27);
  });

  it("skips extra oil when the reference already includes cooking oil", () => {
    const res = applyPreparationOilAdjustment({
      prep: "deep_fried",
      totalEdibleGrams: 150,
      prevOilGrams: 5,
      oilAlreadyInReference: true,
    });
    expect(res.oilGrams).toBe(0);
    expect(res.oilDeltaKcal).toBe(-45);
    expect(res.note).toContain("already included");
  });

  it("computes per-100g database macros accurately from edible weight", () => {
    const out = calculateFromFoodReference(
      {
        id: "usda:1",
        source: "usda",
        barcode: null,
        name: "Potatoes, french fried",
        brand: "",
        serving_size_g: 100,
        kcal_per_100g: 312,
        protein_per_100g: 3.4,
        carbs_per_100g: 41.4,
        fat_per_100g: 14.7,
        fiber_per_100g: 3.8,
        cached_at: new Date().toISOString(),
      },
      150
    );
    expect(out.kcal).toBe(468);
    expect(out.protein_g).toBe(5.1);
    expect(out.oil_included_in_reference).toBe(true);
    expect(out.confidence).toBe("high");
  });

  it("builds transparent provenance separating confirmed prep, range, and assumed oil", () => {
    const prov = buildProvenanceSummary({
      items: [
        {
          name: "Seasoned French Fries (cooked)",
          grams: 150,
          weight_range_min_g: 120,
          weight_range_max_g: 180,
          kcal: 260,
          protein_g: 4,
          carbs_g: 40,
          fat_g: 9,
          confidence: "medium",
          preparation: "unknown",
        },
      ],
      confirmedPrep: "air_fried",
      totalKcal: 260,
      multiplier: 1,
      oilGrams: estimatePrepOilGrams("air_fried", 150),
      anyOilIncludedInRef: false,
      isLabel: false,
    });
    expect(prov.prepText).toBe("Confirmed: Air-fried");
    expect(prov.portionText).toBe("150g (120–180g)");
    expect(prov.oilText).toBe("Assumed: 3g");
    expect(prov.calculatedText).toBe("260 kcal");
  });
});
