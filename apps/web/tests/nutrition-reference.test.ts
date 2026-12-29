import { describe, expect, it } from "vitest";
import { recalculateItemForPreparation } from "../src/lib/nutrition-reference";
import type { AiMealItem } from "../src/types/ai";

describe("per-item preparation & oil recalculation", () => {
  it("switches masala fish between pan-fried, deep-fried, and grilled without double-counting oil", () => {
    const baseFish: AiMealItem = {
      name: "Masala Fish Fillet (cooked)",
      grams: 100,
      kcal: 194,
      protein_g: 22.5,
      carbs_g: 3,
      fat_g: 9.8,
      preparation: "pan_fried",
      oil_estimated_grams: 6,
      oil_included_in_reference: true,
    };

    const grilled = recalculateItemForPreparation(baseFish, "grilled");
    expect(grilled.protein_g).toBe(22.5);
    expect(grilled.carbs_g).toBe(0);
    expect(grilled.fat_g).toBeCloseTo(5.8, 1); // 3.8 natural + 2.0 brush oil
    expect(grilled.kcal).toBeLessThan(baseFish.kcal);

    const deep = recalculateItemForPreparation(grilled, "deep_fried");
    const deepAgain = recalculateItemForPreparation(deep, "deep_fried");
    expect(deep.kcal).toBe(deepAgain.kcal); // Switching repeatedly never double-counts!
    expect(deep.fat_g).toBeCloseTo(12.8, 1); // 3.8 natural + 9.0 absorbed oil
    expect(deep.natural_fat_g).toBeCloseTo(3.8, 1);
    expect(deep.oil_estimated_grams).toBeCloseTo(9.0, 1);
  });

  it("distinguishes deep-fried vs air-fried French fries and frozen pre-fried fat", () => {
    const fries: AiMealItem = {
      name: "French Fries (cooked)",
      grams: 150,
      kcal: 468,
      protein_g: 5.1,
      carbs_g: 62.1,
      fat_g: 22.1,
      preparation: "deep_fried",
    };

    const air = recalculateItemForPreparation(fries, "air_fried");
    expect(air.kcal).toBeLessThan(260);
    expect(air.oil_estimated_grams).toBeCloseTo(3, 1);

    const deepBack = recalculateItemForPreparation(air, "deep_fried");
    expect(deepBack.kcal).toBe(468);
    expect(deepBack.oil_included_in_reference).toBe(true);

    const frozenAir = recalculateItemForPreparation(
      { ...fries, name: "Frozen Pre-fried French Fries (cooked)" },
      "air_fried"
    );
    expect(frozenAir.packaged_fat_g).toBeCloseTo(7.5, 1);
    expect(frozenAir.kcal).toBe(252);
  });

  it("separates dal base fat from tadka oil and removes tadka oil when switched to boiled", () => {
    const dal: AiMealItem = {
      name: "Yellow Dal (cooked)",
      grams: 150,
      kcal: 192,
      protein_g: 10.2,
      carbs_g: 27,
      fat_g: 4.7,
      preparation: "cooked",
    };

    const boiled = recalculateItemForPreparation(dal, "boiled");
    expect(boiled.oil_estimated_grams).toBe(0);
    expect(boiled.fat_g).toBeCloseTo(0.9, 1);
    expect(boiled.protein_g).toBeCloseTo(10.2, 1);

    const tadka = recalculateItemForPreparation(boiled, "cooked");
    expect(tadka.oil_type).toBe("tadka");
    expect(tadka.oil_estimated_grams).toBeCloseTo(3.8, 1);
    expect(tadka.kcal).toBeGreaterThan(boiled.kcal);
  });
});
