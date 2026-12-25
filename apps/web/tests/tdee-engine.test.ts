import { describe, expect, it } from "vitest";
import {
  calculateInitialTargets,
  computeEmaSeries,
  evaluateSundayAdaptiveTdee,
} from "../src/lib/tdee-engine";
import { addDays } from "../src/lib/date";
import type { BodyMetric, MealLog } from "../src/types/db";

function makeMetric(date: string, weight: number): BodyMetric {
  return {
    id: "m-" + date,
    user_id: "u1",
    logical_date: date,
    weight_kg: weight,
    ema_weight_kg: null,
    water_ml: 0,
    creatine_taken: false,
    sleep_hrs: null,
    waist_cm: null,
    chest_cm: null,
    arm_cm: null,
    thigh_cm: null,
    encrypted_photo_key: null,
    notes: "",
    sync_status: "synced",
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

function makeMeal(date: string, kcal: number): MealLog {
  return {
    id: "ml-" + date,
    user_id: "u1",
    logical_date: date,
    logged_at: new Date().toISOString(),
    meal_slot: "lunch",
    source: "manual",
    title: "Meal",
    local_thumb_blob_key: null,
    total_kcal: kcal,
    protein_g: 150,
    carbs_g: 200,
    fat_g: 60,
    fiber_g: 25,
    ai_confidence: null,
    oil_mode: null,
    is_saved_staple: false,
    sync_status: "synced",
    updated_at: new Date().toISOString(),
    deleted_at: null,
  };
}

describe("EMA & Sunday Adaptive TDEE Engine", () => {
  it("computes realistic initial Mifflin-St Jeor targets for cut vs lean_bulk", () => {
    const cut = calculateInitialTargets({
      sex: "male",
      age: 26,
      height_cm: 178,
      weight_kg: 80,
      activity_level: "moderate",
      goal_type: "cut",
    });
    const bulk = calculateInitialTargets({
      sex: "male",
      age: 26,
      height_cm: 178,
      weight_kg: 80,
      activity_level: "moderate",
      goal_type: "lean_bulk",
    });
    expect(bulk.kcal_target - cut.kcal_target).toBeGreaterThanOrEqual(600);
    expect(cut.protein_g).toBe(160);
  });

  it("smooths noisy daily weights with 7-day EMA (alpha=0.25)", () => {
    const series = computeEmaSeries([
      { logical_date: "2026-06-01", weight_kg: 80 },
      { logical_date: "2026-06-02", weight_kg: 82 }, // Water spike
    ]);
    expect(series[0].ema_weight_kg).toBe(80);
    expect(series[1].ema_weight_kg).toBe(80.5);
  });

  it("holds calories steady when < 4 weigh-ins OR < 5 complete (>=60%) nutrition days", () => {
    const today = "2026-06-14"; // Sunday
    // Only 3 weigh-ins, 6 complete days
    const lowWeighIns = [
      makeMetric(addDays(today, -2), 80),
      makeMetric(addDays(today, -1), 79.9),
      makeMetric(today, 79.8),
    ];
    const goodMeals = [0, -1, -2, -3, -4, -5].map((d) => makeMeal(addDays(today, d), 2000));
    const r1 = evaluateSundayAdaptiveTdee({
      todayLogicalDate: today,
      currentKcalTarget: 2200,
      goalType: "cut",
      bodyMetrics: lowWeighIns,
      mealLogs: goodMeals,
    });
    expect(r1.canAdjust).toBe(false);
    expect(r1.adjustmentKcal).toBe(0);
    expect(r1.reason).toContain("3/4 weigh-ins");

    // 5 weigh-ins, but only 4 complete days (>=60% of 2200 = 1320)
    const goodWeighIns = [0, -1, -2, -3, -4].map((d) => makeMetric(addDays(today, d), 80));
    const incompleteMeals = [
      makeMeal(addDays(today, -4), 2000),
      makeMeal(addDays(today, -3), 2100),
      makeMeal(addDays(today, -2), 1900),
      makeMeal(addDays(today, -1), 1800),
      makeMeal(today, 500), // Too low (< 1320), excluded!
    ];
    const r2 = evaluateSundayAdaptiveTdee({
      todayLogicalDate: today,
      currentKcalTarget: 2200,
      goalType: "cut",
      bodyMetrics: goodWeighIns,
      mealLogs: incompleteMeals,
    });
    expect(r2.canAdjust).toBe(false);
    expect(r2.completeNutritionDays7d).toBe(4);
    expect(r2.reason).toContain("4/5 complete nutrition days");
  });

  it("clamps Sunday adjustment within ±50..±150 kcal when guardrails pass", () => {
    const today = "2026-06-14";
    // User wants to cut but weight went UP 0.8kg over the week -> should reduce by -150 (clamped)
    const metrics = [
      makeMetric(addDays(today, -8), 80.0),
      makeMetric(addDays(today, -6), 80.3),
      makeMetric(addDays(today, -4), 80.5),
      makeMetric(addDays(today, -2), 80.8),
      makeMetric(today, 81.0),
    ];
    const meals = [0, -1, -2, -3, -4, -5].map((d) => makeMeal(addDays(today, d), 2200));

    const res = evaluateSundayAdaptiveTdee({
      todayLogicalDate: today,
      currentKcalTarget: 2200,
      goalType: "cut",
      bodyMetrics: metrics,
      mealLogs: meals,
    });
    expect(res.canAdjust).toBe(true);
    expect(res.adjustmentKcal).toBeLessThanOrEqual(-50);
    expect(res.adjustmentKcal).toBeGreaterThanOrEqual(-150);
    expect(res.recommendedKcal).toBe(2200 + res.adjustmentKcal);
  });
});
