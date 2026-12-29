import { describe, expect, it } from "vitest";
import { CALIBRATION_GROUPS, getCalibrationExercisesForGroup } from "../src/lib/calibration";
import {
  clampMealTotals,
  findRecentDuplicateMeal,
  hasOpaqueDrinkContainer,
  scaleMealFinishedPct,
  toggleCookedRaw,
} from "../src/lib/food-utils";
import { computeConsistencySummary } from "../src/lib/habits";
import { analyzeSessionPlan } from "../src/lib/plan-analyzer";
import { checkSetSanity, recomputePrFlagsForExercise } from "../src/lib/pr";
import { computePhysiqueRanks, previewRankForLift } from "../src/lib/ranks";
import { evaluateSundayAdaptiveTdee } from "../src/lib/tdee-engine";
import type { BodyMetric, Exercise, MealLog, WorkoutSession, WorkoutSet } from "../src/types/db";

const LIB: Exercise[] = [
  {
    id: "incline-db",
    name: "Incline Dumbbell Press",
    primary_muscle: "upper_chest",
    secondary_muscles: ["front_delts", "triceps"],
    movement_pattern: "incline_push",
    load_type: "dumbbell",
    is_unilateral: false,
    equipment: "dumbbell",
    cues: [],
    is_custom: false,
  },
  {
    id: "bayesian-curl",
    name: "Bayesian Cable Curl",
    primary_muscle: "biceps",
    secondary_muscles: ["forearms"],
    movement_pattern: "elbow_flexion",
    load_type: "cable",
    is_unilateral: true,
    equipment: "cable",
    cues: [],
    is_custom: false,
  },
  {
    id: "cable-lat",
    name: "Cable Lateral Raise (Single-Arm)",
    primary_muscle: "side_delts",
    secondary_muscles: [],
    movement_pattern: "shoulder_abduction",
    load_type: "cable",
    is_unilateral: true,
    equipment: "cable",
    cues: [],
    is_custom: false,
  },
];

describe("Edge Cases & Safeguards", () => {
  it("exposes explicit Biceps and Triceps calibration groups with searchable exercises", () => {
    const ids = CALIBRATION_GROUPS.map((g) => g.id);
    expect(ids).toContain("biceps");
    expect(ids).toContain("triceps");
    expect(ids).toContain("shoulders");
    const bList = getCalibrationExercisesForGroup("biceps", LIB);
    expect(bList.some((e) => e.id === "bayesian-curl")).toBe(true);
  });

  it("matches previewRankForLift score cleanly with computePhysiqueRanks (no Day 1 penalty)", () => {
    const prev = previewRankForLift({
      exercise: LIB[1],
      weightKg: 18,
      reps: 10,
      bodyWeightKg: 75,
    });
    const set: WorkoutSet = {
      id: "s1",
      user_id: "u1",
      session_id: "sess1",
      exercise_id: "bayesian-curl",
      exercise_name: "Bayesian Cable Curl",
      superset_group_id: null,
      set_order: 1,
      weight_kg: 18,
      added_weight_kg: 0,
      reps: 10,
      rir: 1,
      rpe: 9,
      set_type: "N",
      is_spotted: false,
      is_pr: false,
      pr_types: [],
      completed_at: "2026-12-20T10:00:00.000Z",
      sync_status: "synced",
      updated_at: "2026-12-20T10:00:00.000Z",
      deleted_at: null,
    };
    const full = computePhysiqueRanks({ sets: [set], exercises: LIB, bodyWeightKg: 75 });
    expect(full.muscles.biceps.tier).toBe(prev.meta.tier);
    expect(full.muscles.biceps.score).toBe(prev.score);
  });

  it("catches sweaty-hand typos, excludes spotted sets, and recomputes PR flags dynamically", () => {
    const baseSet: WorkoutSet = {
      id: "a1",
      user_id: "u1",
      session_id: "sess1",
      exercise_id: "incline-db",
      exercise_name: "Incline Dumbbell Press",
      superset_group_id: null,
      set_order: 1,
      weight_kg: 30,
      added_weight_kg: 0,
      reps: 10,
      rir: 1,
      rpe: null,
      set_type: "N",
      is_spotted: false,
      is_pr: false,
      pr_types: [],
      completed_at: "2026-12-20T10:00:00.000Z",
      sync_status: "synced",
      updated_at: "2026-12-20T10:00:00.000Z",
      deleted_at: null,
    };
    const spottedPr = { ...baseSet, id: "a2", weight_kg: 60, is_spotted: true, completed_at: "2026-12-21T10:00:00.000Z" };
    const updates = recomputePrFlagsForExercise({
      allSetsForExercise: [baseSet, spottedPr],
      loadType: "dumbbell",
      bodyWeightKg: 75,
      deloadSessionIds: new Set(),
    });
    expect(updates.find((u) => u.id === "a2")?.is_pr).toBeFalsy();

    const typoCheck = checkSetSanity({
      weightKg: 600,
      addedWeightKg: 0,
      reps: 120,
      loadType: "barbell",
      bodyWeightKg: 75,
      historicalSets: [baseSet],
      exerciseId: "incline-db",
    });
    expect(typoCheck.ok).toBe(false);
    if (!typoCheck.ok) {
      expect(typoCheck.warnings.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("analyzes planned session honestly: 1 bicep + 1 tricep does NOT score 100/100 on an Arms day", () => {
    const armDay = analyzeSessionPlan({
      targetMuscles: ["biceps", "triceps", "forearms"],
      plannedExercises: [
        LIB[1], // 1 bicep curl (secondary: forearms)
        {
          id: "tricep-ext",
          name: "Overhead Triceps Extension",
          primary_muscle: "triceps",
          secondary_muscles: [],
          movement_pattern: "elbow_extension",
          load_type: "cable",
          is_unilateral: false,
          equipment: "cable",
          cues: [],
          is_custom: false,
        },
      ],
      library: LIB,
      equipmentProfile: ["dumbbell", "cable"],
      injuries: [],
    });
    expect(armDay.score).toBeLessThan(70);
    expect(armDay.missingMuscles).toContain("forearms");
    expect(armDay.undertrainedMuscles).toContain("biceps");
    expect(armDay.undertrainedMuscles).toContain("triceps");

    const singleGap = analyzeSessionPlan({
      targetMuscles: ["upper_chest", "side_delts"],
      plannedExercises: [LIB[0]],
      library: LIB,
      equipmentProfile: ["dumbbell", "cable"],
      injuries: [],
    });
    expect(singleGap.missingMuscles).toContain("side_delts");
    expect(singleGap.gaps.find((g) => g.muscle === "side_delts")?.suggestedExercises.some((e) => e.id === "cable-lat")).toBe(true);
  });

  it("handles cooked/raw conversion, drink detection, finished % scaling, clamping, and duplicate detection", () => {
    const toggled = toggleCookedRaw({
      name: "White Rice (cooked)",
      grams: 280,
      kcal: 364,
      protein_g: 7,
      carbs_g: 79,
      fat_g: 0.7,
      prep_state: "cooked",
    });
    expect(toggled.name).toContain("(raw/dry)");
    expect(toggled.grams).toBe(100);
    expect(toggled.kcal).toBe(364);

    expect(hasOpaqueDrinkContainer("Protein shaker bottle")).toBe(true);
    expect(clampMealTotals({ kcal: 99999, protein_g: -5, carbs_g: 20, fat_g: 10 }).total_kcal).toBe(15000);
    expect(clampMealTotals({ kcal: -20, protein_g: -5, carbs_g: 20, fat_g: 10 }).protein_g).toBe(0);

    const scaled = scaleMealFinishedPct(
      { total_kcal: 600, protein_g: 40, carbs_g: 60, fat_g: 20, fiber_g: 6, finished_pct: 100 },
      50
    );
    expect(scaled.total_kcal).toBe(300);
    const back75 = scaleMealFinishedPct(scaled, 75);
    expect(back75.total_kcal).toBe(450);

    const dup = findRecentDuplicateMeal(
      [
        {
          id: "m1",
          user_id: "u1",
          logical_date: "2026-12-26",
          logged_at: new Date(Date.now() - 60_000).toISOString(),
          meal_slot: "lunch",
          source: "manual",
          title: "Rice Bowl",
          local_thumb_blob_key: null,
          total_kcal: 500,
          protein_g: 30,
          carbs_g: 60,
          fat_g: 14,
          fiber_g: 4,
          ai_confidence: null,
          oil_mode: null,
          is_saved_staple: false,
          sync_status: "pending",
          updated_at: new Date().toISOString(),
          deleted_at: null,
        },
      ],
      { total_kcal: 500, protein_g: 30, title: "Rice Bowl" }
    );
    expect(dup).toBeDefined();
  });

  it("freezes TDEE in pause_mode and excludes outlier weigh-ins", () => {
    const metrics: BodyMetric[] = Array.from({ length: 5 }, (_, i) => ({
      id: `b${i}`,
      user_id: "u1",
      logical_date: `2026-12-2${i + 1}`,
      weight_kg: i === 4 ? 82 : 75,
      ema_weight_kg: 75,
      water_ml: 0,
      creatine_taken: true,
      sleep_hrs: null,
      waist_cm: null,
      chest_cm: null,
      arm_cm: null,
      thigh_cm: null,
      encrypted_photo_key: null,
      is_outlier: i === 4,
      notes: "",
      sync_status: "pending",
      updated_at: "",
      deleted_at: null,
    }));
    const meals: MealLog[] = [];
    const paused = evaluateSundayAdaptiveTdee({
      todayLogicalDate: "2026-12-26",
      currentKcalTarget: 2200,
      goalType: "cut",
      bodyMetrics: metrics,
      mealLogs: meals,
      pauseMode: true,
    });
    expect(paused.canAdjust).toBe(false);
    expect(paused.reason).toContain("Pause");

    const notPaused = evaluateSundayAdaptiveTdee({
      todayLogicalDate: "2026-12-26",
      currentKcalTarget: 2200,
      goalType: "cut",
      bodyMetrics: metrics,
      mealLogs: meals,
    });
    expect(notPaused.weighInCount7d).toBe(4); // Outlier excluded from count!
  });

  it("computes Weekly Goal Streaks cleanly", () => {
    const makeSess = (id: string, date: string): WorkoutSession => ({
      id,
      user_id: "u1",
      routine_id: null,
      split_day_name: "Arms",
      status: "completed",
      deload_mode: false,
      target_muscles: [],
      session_exercises: [],
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: `${date}T10:00:00.000Z`,
      ended_at: `${date}T11:00:00.000Z`,
      notes: "",
      sync_status: "pending",
      updated_at: `${date}T11:00:00.000Z`,
      deleted_at: null,
    });
    const summary = computeConsistencySummary({
      sessions: [
        makeSess("1", "2026-12-21"),
        makeSess("2", "2026-12-22"),
        makeSess("3", "2026-12-24"),
        makeSess("4", "2026-12-26"),
      ],
      mealLogs: [],
      proteinTargetG: 160,
      weeklyGoalTarget: 4,
      todayLogicalDate: "2026-12-26",
    });
    expect(summary.workoutsThisWeek).toBe(4);
    expect(summary.weeklyGoalStreak).toBe(1);
  });
});
