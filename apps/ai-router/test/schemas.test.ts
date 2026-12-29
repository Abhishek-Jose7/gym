import { describe, expect, it } from "vitest";
import { parseKeyPool, timingSafeEqualStr } from "../src/env";
import {
  ActivityParseOutputSchema,
  CoachLiveOutputSchema,
  extractJsonString,
  LabelOcrOutputSchema,
  MealAnalysisOutputSchema,
  parseAndValidateJson,
} from "../src/schemas";

describe("Schema parsing & tolerant markdown-fence extraction", () => {
  it("parses raw JSON, fenced JSON, and JSON wrapped in prose", () => {
    expect(extractJsonString('{"a":1}')).toBe('{"a":1}');
    expect(extractJsonString('Here you go:\n```json\n{"a":1}\n```\nEnjoy!')).toBe('{"a":1}');
    expect(extractJsonString('Result: {"a":1,"b":2} done.')).toBe('{"a":1,"b":2}');
  });

  it("validates decomposed meal output including hidden oil item", () => {
    const sample = `\`\`\`json
    {
      "is_food": true,
      "title": "Dal Roti Bowl",
      "overall_confidence": "medium",
      "items": [
        {"name":"Whole Wheat Roti","grams":80,"unit_label":"2 rotis","kcal":240,"protein_g":8,"carbs_g":46,"fat_g":2,"fiber_g":6,"confidence":"high","is_hidden_calorie":false},
        {"name":"Yellow Dal Tadka","grams":200,"unit_label":"1 bowl","kcal":210,"protein_g":11,"carbs_g":28,"fat_g":6,"fiber_g":7,"confidence":"medium","is_hidden_calorie":false},
        {"name":"Cooking Ghee / Oil","grams":8,"unit_label":"~1.5 tsp","kcal":72,"protein_g":0,"carbs_g":0,"fat_g":8,"fiber_g":0,"confidence":"low","is_hidden_calorie":true}
      ]
    }
    \`\`\``;
    const parsed = parseAndValidateJson(sample, MealAnalysisOutputSchema);
    expect(parsed.is_food).toBe(true);
    expect(parsed.items).toHaveLength(3);
    expect(parsed.items.some((i) => i.is_hidden_calorie)).toBe(true);
  });

  it("handles non-food response cleanly without hallucinating items", () => {
    const res = parseAndValidateJson(
      '{"is_food":false,"error_reason":"Photo shows a gym rack, not food","items":[]}',
      MealAnalysisOutputSchema
    );
    expect(res.is_food).toBe(false);
    expect(res.items).toHaveLength(0);
  });

  it("validates Label OCR and Coach Live schemas", () => {
    const ocr = parseAndValidateJson(
      '{"is_label":true,"product_name":"Whey Isolate","serving_size_g":30,"kcal_per_100g":370,"protein_per_100g":82,"carbs_per_100g":5,"fat_per_100g":2}',
      LabelOcrOutputSchema
    );
    expect(ocr.protein_per_100g).toBe(82);

    const coach = parseAndValidateJson(
      '{"headline":"Volume cap near","explanation":"You hit 10 chest sets already.","severity":"warn","recommended_swap":null}',
      CoachLiveOutputSchema
    );
    expect(coach.severity).toBe("warn");
  });

  it("parses JSON array and comma-separated key pools safely", () => {
    expect(parseKeyPool('["a","b",""]')).toEqual(["a", "b"]);
    expect(parseKeyPool("k1, k2, 'k3'")).toEqual(["k1", "k2", "k3"]);
    expect(parseKeyPool("")).toEqual([]);
    expect(timingSafeEqualStr("secret123", "secret123")).toBe(true);
    expect(timingSafeEqualStr("secret123", "secret124")).toBe(false);
  });

  it("tolerates LLM nulls, synonym enums, angle aliases, and long assumptions without failing", () => {
    const messy = JSON.stringify({
      is_food: true,
      image_type: "PLATE_PHOTO",
      error_reason: null,
      title: "Messy Gemini Response",
      overall_confidence: "Medium",
      clarification_question: null,
      view_reconciliation_note: null,
      items: [
        {
          name: "Shallow Fried Fish (cooked)",
          grams: "140",
          unit_label: null,
          prep_state: "COOKED",
          preparation: "shallow_fried",
          preparation_confidence: null,
          source_origin: null,
          oil_added: null,
          oil_type: "vegetable_oil",
          oil_estimated_grams: null,
          meat_to_rice_ratio: null,
          source_views: ["photo_1", "angle_2"],
          source_reference: null,
          assumptions: ["a".repeat(250)],
          kcal: 280,
          protein_g: 26,
          carbs_g: 6,
          fat_g: 16,
          fiber_g: null,
          confidence: "High",
        },
      ],
    });
    const parsed = parseAndValidateJson(messy, MealAnalysisOutputSchema);
    expect(parsed.is_food).toBe(true);
    expect(parsed.overall_confidence).toBe("medium");
    expect(parsed.items[0].grams).toBe(140);
    expect(parsed.items[0].preparation).toBe("pan_fried");
    expect(parsed.items[0].oil_type).toBe("unknown");
    expect(parsed.items[0].source_views).toEqual(["view_1", "view_2"]);
    expect(parsed.items[0].assumptions[0].length).toBe(180);
  });

  it("parses Strava/fitness activity screenshots tolerantly and normalizes synonyms", () => {
    const strava = JSON.stringify({
      is_activity: true,
      source_app: "Strava",
      kind: "Morning Hike",
      title: "Nandi Hills Sunrise",
      minutes: "105",
      distance_km: "7.8",
      elevation_m: 412,
      pace_text: null,
      avg_hr: null,
      steps: 10400,
      calories: 720,
      confidence: "High",
    });
    const out = parseAndValidateJson(strava, ActivityParseOutputSchema);
    expect(out.is_activity).toBe(true);
    expect(out.kind).toBe("trek");
    const hike = parseAndValidateJson(
      '{"is_activity":true,"source_app":"Strava","kind":"Hiking","title":"Trail","minutes":90,"distance_km":6.2,"elevation_m":350}',
      ActivityParseOutputSchema
    );
    expect(hike.kind).toBe("trek");
    expect(hike.elevation_m).toBe(350);
    expect(out.minutes).toBe(105);
    expect(out.steps).toBe(10400);
    expect(out.avg_hr).toBeUndefined();
  });
});
