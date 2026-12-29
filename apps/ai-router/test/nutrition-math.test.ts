import { describe, expect, it } from "vitest";
import {
  checkMacroKcalMismatch,
  sanitizeLabelOcrOutput,
  sanitizeMealAnalysisOutput,
} from "../src/nutrition-math";

describe("nutrition-math crumpled/partial label guardrails", () => {
  it("catches the folded 207->47 kcal yellow wrapper error and adjusts from 4/4/9 math", () => {
    const res = sanitizeLabelOcrOutput({
      is_label: true,
      error_reason: "",
      product_name: "Cream Biscuit",
      serving_size_g: 42,
      kcal_per_100g: 47, // crumpled read error!
      protein_per_100g: 2.5,
      carbs_per_100g: 27.3,
      fat_per_100g: 9.4,
      fiber_per_100g: 0,
      confidence: "high",
    });

    expect(res.kcal_per_100g).toBe(204);
    expect(res.confidence).toBe("low");
    expect(res.sanity_warning).toContain("47");
    expect(res.sanity_warning).toContain("204");
  });

  it("leaves accurate per-100g wrapper labels untouched", () => {
    const res = sanitizeLabelOcrOutput({
      is_label: true,
      error_reason: "",
      product_name: "Cream Biscuit",
      serving_size_g: 42,
      kcal_per_100g: 492,
      protein_per_100g: 6.0,
      carbs_per_100g: 64.9,
      fat_per_100g: 22.4,
      fiber_per_100g: 0,
      confidence: "high",
    });
    expect(res.kcal_per_100g).toBe(492);
    expect(res.confidence).toBe("high");
    expect(res.sanity_warning).toBeUndefined();
  });

  it("flags impossible per-100g macro sums over 105g", () => {
    const res = sanitizeLabelOcrOutput({
      is_label: true,
      error_reason: "",
      product_name: "Bad Column",
      serving_size_g: 100,
      kcal_per_100g: 500,
      protein_per_100g: 20,
      carbs_per_100g: 70,
      fat_per_100g: 30,
      fiber_per_100g: 0,
      confidence: "medium",
    });
    expect(res.confidence).toBe("low");
    expect(res.sanity_warning).toContain("over 100g");
  });

  it("rejects empty or oil-only meal hallucinations and corrects misread label items", () => {
    const deskHallucination = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Scanned Meal",
      overall_confidence: "high",
      requires_clarification: false,
      clarification_question: "",
      items: [
        {
          name: "Cooking Oil / Ghee / Sauce",
          grams: 5,
          unit_label: "1 tsp",
          prep_state: "ready",
          preparation: "unknown",
          preparation_confidence: "low",
          source_origin: "unknown",
          oil_added: "yes",
          oil_type: "unknown",
          oil_estimated_grams: 5,
          oil_included_in_reference: false,
          source_reference: "",
          assumptions: [],
          kcal: 45,
          protein_g: 0,
          carbs_g: 0,
          fat_g: 5,
          fiber_g: 0,
          confidence: "low",
          is_hidden_calorie: true,
        },
      ],
    });
    expect(deskHallucination.is_food).toBe(false);
    expect(deskHallucination.items).toHaveLength(0);

    const foldedLabelItem = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "nutrition_label",
      detected_drink_container: false,
      error_reason: "",
      title: "Packaged Snack (label)",
      overall_confidence: "high",
      requires_clarification: false,
      clarification_question: "",
      items: [
        {
          name: "Cream Biscuit",
          grams: 42,
          unit_label: "1 serving",
          prep_state: "ready",
          preparation: "unknown",
          preparation_confidence: "low",
          source_origin: "packaged",
          oil_added: "unknown",
          oil_type: "unknown",
          oil_estimated_grams: null,
          oil_included_in_reference: true,
          source_reference: "",
          assumptions: [],
          kcal: 47,
          protein_g: 2.5,
          carbs_g: 27.3,
          fat_g: 9.4,
          fiber_g: 0,
          confidence: "high",
          is_hidden_calorie: false,
        },
      ],
    });
    expect(foldedLabelItem.is_food).toBe(true);
    expect(foldedLabelItem.items[0].kcal).toBe(204);
    expect(foldedLabelItem.overall_confidence).toBe("low");
    expect(checkMacroKcalMismatch({ kcal: 204, protein_g: 2.5, carbs_g: 27.3, fat_g: 9.4 }).mismatch).toBe(false);
  });

  it("rounds estimated plate calories to nearest 5, caps confidence by weakest link, and drops duplicate oil", () => {
    const plate = sanitizeMealAnalysisOutput({
      is_food: true,
      image_type: "plate_photo",
      detected_drink_container: false,
      error_reason: "",
      title: "Seasoned French Fries",
      overall_confidence: "high",
      requires_clarification: true,
      clarification_question: "Were these air-fried or deep-fried?",
      items: [
        {
          name: "Seasoned French Fries (cooked)",
          grams: 150,
          weight_range_min_g: 180, // intentionally inverted to verify clamping
          weight_range_max_g: 120,
          unit_label: "1 plate",
          prep_state: "cooked",
          preparation: "unknown",
          preparation_confidence: "low",
          source_origin: "unknown",
          oil_added: "unknown",
          oil_type: "unknown",
          oil_estimated_grams: null,
          oil_included_in_reference: true,
          source_reference: "",
          assumptions: [],
          kcal: 263.74,
          protein_g: 4,
          carbs_g: 40,
          fat_g: 9,
          fiber_g: 4,
          confidence: "high",
          is_hidden_calorie: false,
        },
        {
          name: "Cooking Oil",
          grams: 5,
          unit_label: "1 tsp",
          prep_state: "ready",
          preparation: "unknown",
          preparation_confidence: "low",
          source_origin: "unknown",
          oil_added: "yes",
          oil_type: "unknown",
          oil_estimated_grams: 5,
          oil_included_in_reference: false,
          source_reference: "",
          assumptions: [],
          kcal: 45,
          protein_g: 0,
          carbs_g: 0,
          fat_g: 5,
          fiber_g: 0,
          confidence: "low",
          is_hidden_calorie: true,
        },
      ],
    });
    // Duplicate oil line stripped; kcal grounded to nearest 5 kcal; weakest-link downgrades high -> medium!
    expect(plate.items).toHaveLength(1);
    expect(plate.items[0].kcal % 5).toBe(0);
    expect(plate.items[0].weight_range_min_g).toBeLessThanOrEqual(plate.items[0].grams);
    expect(plate.items[0].weight_range_max_g).toBeGreaterThanOrEqual(plate.items[0].grams);
    expect(plate.overall_confidence).toBe("medium");
  });
});
