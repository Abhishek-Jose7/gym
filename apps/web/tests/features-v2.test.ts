import { describe, expect, it } from "vitest";
import { estimateActivityKcal, estimateDistanceKcal, estimateStepsKcal, getDailyStepGoal } from "@/lib/activity";
import { computeAllBadges } from "@/lib/badges";
import { createDefaultProfile } from "@/lib/defaults";
import { buildExerciseInsight } from "@/lib/progression";
import { evaluateMonthlyReeval, ANATOMY_CHECKIN_MUSCLES } from "@/lib/reevaluation";
import {
  BIRYANI_BALANCE_PRESETS,
  CURRY_BALANCE_PRESETS,
  detectBiryaniProtein,
  detectCurryDish,
  detectDalDish,
  getBiryaniShareBreakdown,
  recalculateBiryaniRatio,
  recalculateCurryRatio,
  recalculateDalThickness,
} from "@/lib/nutrition-reference";
import {
  computeDynamicWaterCheckpoints,
  evaluateDueReminder,
  getRecommendedWaterGoalMl,
  inferDefaultMealSlot,
} from "@/lib/reminders";
import { buildGoalRecommendations } from "@/lib/training-goals";
import { getExerciseLoggingHint } from "@/lib/units";
import type { Exercise, MealLog, WorkoutSession, WorkoutSet } from "@/types/db";

const makeEx = (id: string, name: string, muscle: Exercise["primary_muscle"]): Exercise => ({
  id,
  name,
  primary_muscle: muscle,
  secondary_muscles: [],
  movement_pattern: "horizontal_push",
  load_type: "machine",
  metric_schema: "weight_reps",
  is_unilateral: false,
  equipment: "machine",
  cues: [],
  is_custom: false,
});

const makeSession = (id: string, daysAgo: number, nowMs: number): WorkoutSession => {
  const iso = new Date(nowMs - daysAgo * 86_400_000).toISOString();
  return {
    id,
    user_id: "u1",
    routine_id: null,
    split_day_name: "Push",
    status: "completed",
    deload_mode: false,
    target_muscles: ["mid_chest"],
    session_exercises: [],
    rest_end_time_ms: null,
    rest_duration_sec: null,
    started_at: iso,
    ended_at: iso,
    notes: "",
    sync_status: "synced",
    updated_at: iso,
    deleted_at: null,
  };
};

describe("Badges, Monthly Re-evaluation & Gentle Reminders", () => {
  it("computes predefined badges strictly from real workout and meal logs", () => {
    const nowMs = Date.parse("2026-12-28T10:00:00Z");
    const ex = makeEx("ex-1", "Chest Press", "mid_chest");
    const sessions = [makeSession("calib-1", 10, nowMs), makeSession("real-1", 1, nowMs)];
    const sets: WorkoutSet[] = [
      {
        id: "s1",
        user_id: "u1",
        session_id: "real-1",
        exercise_id: "ex-1",
        exercise_name: "Chest Press",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 100,
        added_weight_kg: 0,
        reps: 10,
        rir: null,
        rpe: null,
        set_type: "N",
        is_pr: true,
        pr_types: ["e1rm"],
        completed_at: new Date(nowMs).toISOString(),
        sync_status: "synced",
        updated_at: new Date(nowMs).toISOString(),
        deleted_at: null,
      },
    ];
    const badges = computeAllBadges({
      sessions,
      sets,
      exercises: [ex],
      mealLogs: [],
      bodyMetrics: [],
      proteinTargetG: 150,
      weeklyGoalStreak: 2,
    });
    expect(badges.find((b) => b.id === "first_workout")?.unlocked).toBe(true);
    expect(badges.find((b) => b.id === "five_workouts")?.unlocked).toBe(false);
    expect(badges.find((b) => b.id === "five_workouts")?.progressCurrent).toBe(1); // excludes calib-1
    expect(badges.find((b) => b.id === "first_pr")?.unlocked).toBe(true);
    expect(badges.find((b) => b.id === "streak_2w")?.unlocked).toBe(true);
    expect(badges.find((b) => b.id === "first_meal")?.unlocked).toBe(false);
  });

  it("triggers monthly re-evaluation with at least 1 exercise for ALL 19 anatomy muscles", () => {
    const nowMs = Date.parse("2026-12-28T10:00:00Z");
    const library: Exercise[] = ANATOMY_CHECKIN_MUSCLES.map((m, idx) =>
      makeEx(`ex-${idx}`, `${m.label} Move`, m.muscle)
    );
    const chestEx = library.find((e) => e.primary_muscle === "upper_chest")!;
    const backEx = library.find((e) => e.primary_muscle === "lats")!;
    const sessions = Array.from({ length: 12 }, (_, i) => makeSession(`w-${i}`, i * 2, nowMs));
    const sets: WorkoutSet[] = sessions.flatMap((sess, idx) => [
      {
        id: `sc-${idx}`,
        user_id: "u1",
        session_id: sess.id,
        exercise_id: chestEx.id,
        exercise_name: chestEx.name,
        superset_group_id: null,
        set_order: 1,
        weight_kg: 60,
        added_weight_kg: 0,
        reps: 10,
        rir: null,
        rpe: null,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: sess.ended_at,
        sync_status: "synced",
        updated_at: sess.ended_at!,
        deleted_at: null,
      },
      {
        id: `sb-${idx}`,
        user_id: "u1",
        session_id: sess.id,
        exercise_id: backEx.id,
        exercise_name: backEx.name,
        superset_group_id: null,
        set_order: 1,
        weight_kg: 55,
        added_weight_kg: 0,
        reps: 10,
        rir: null,
        rpe: null,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: sess.ended_at,
        sync_status: "synced",
        updated_at: sess.ended_at!,
        deleted_at: null,
      },
    ]);

    const status = evaluateMonthlyReeval({
      sessions,
      sets,
      exercises: library,
      nowMs,
      unit: "kg",
    });
    expect(status.due).toBe(true);
    expect(status.totalAnatomyMuscles).toBe(19);
    expect(status.suggestedLifts).toHaveLength(19);
    expect(new Set(status.suggestedLifts.map((l) => l.muscle)).size).toBe(19);
    // Still flags the user's real history lifts vs library baseline fallbacks
    expect(status.suggestedLifts.find((l) => l.muscle === "upper_chest")?.fromUserHistory).toBe(true);
    expect(status.suggestedLifts.find((l) => l.muscle === "adductors")?.fromUserHistory).toBe(false);
  });

  it("builds tailored workouts for single or multi-select training goals", () => {
    const library: Exercise[] = ANATOMY_CHECKIN_MUSCLES.map((m, idx) =>
      makeEx(`g-${idx}`, `${m.label} Press`, m.muscle)
    );
    const plan = buildGoalRecommendations({
      goalIds: ["aesthetic", "strength"],
      exercises: library,
      equipmentProfile: ["machine"],
      injuries: [],
    });
    expect(plan.selected.map((s) => s.id)).toEqual(["aesthetic", "strength"]);
    expect(plan.blendedRepRange).toContain("4–6");
    expect(plan.workouts).toHaveLength(3);
    expect(plan.workouts[0].exercises.length).toBeGreaterThanOrEqual(4);
  });

  it("clarifies per-hand weight and per-arm/leg reps for unilateral & dumbbell lifts", () => {
    const altCurl = getExerciseLoggingHint(
      { name: "Alternate Dumbbell Curl", load_type: "dumbbell", is_unilateral: false, primary_muscle: "biceps" },
      "kg"
    );
    expect(altCurl.weightHeader).toBe("kg/hand");
    expect(altCurl.repsHeader).toBe("Reps/arm");
    expect(altCurl.helperText).toContain("1 dumbbell");
    expect(altCurl.helperText).toContain("per arm");

    const dbBench = getExerciseLoggingHint(
      { name: "Dumbbell Bench Press", load_type: "dumbbell", is_unilateral: false, primary_muscle: "mid_chest" },
      "kg"
    );
    expect(dbBench.weightHeader).toBe("kg/hand");
    expect(dbBench.repsHeader).toBe("Reps");

    const splitSquat = getExerciseLoggingHint(
      { name: "Bulgarian Split Squat", load_type: "dumbbell", is_unilateral: true, primary_muscle: "quads" },
      "lb"
    );
    expect(splitSquat.weightHeader).toBe("lb/hand");
    expect(splitSquat.repsHeader).toBe("Reps/leg");
  });

  it("adapts check-in cadence, water checkpoints, goal focus, progression & biryani ratio dynamically", () => {
    const nowMs = Date.parse("2026-12-28T10:00:00Z");
    const lib = ANATOMY_CHECKIN_MUSCLES.map((m, i) => makeEx(`d-${i}`, `${m.label} Move`, m.muscle));

    // Re-eval target scales with weeklyGoalWorkouts (5/wk -> 20, 3/wk -> 12)
    expect(evaluateMonthlyReeval({ sessions: [], sets: [], exercises: lib, weeklyGoalWorkouts: 5, nowMs }).targetSessions).toBe(20);
    expect(evaluateMonthlyReeval({ sessions: [], sets: [], exercises: lib, weeklyGoalWorkouts: 3, nowMs }).targetSessions).toBe(12);

    // Water checkpoints adapt dynamically to user's meal window (late shift vs early shift)
    const early = computeDynamicWaterCheckpoints([
      { id: "breakfast", label: "Breakfast", time: "07:00", enabled: true },
      { id: "dinner", label: "Dinner", time: "18:30", enabled: true },
    ]);
    const late = computeDynamicWaterCheckpoints([
      { id: "breakfast", label: "Breakfast", time: "11:00", enabled: true },
      { id: "dinner", label: "Dinner", time: "22:00", enabled: true },
    ]);
    expect(late[0]).toBeGreaterThan(early[0]);
    expect(getRecommendedWaterGoalMl(90, "active")).toBeGreaterThan(getRecommendedWaterGoalMl(60, "sedentary"));

    // Goal recommendations surface lowest-ranked muscles dynamically
    const goalPlan = buildGoalRecommendations({
      goalIds: ["aesthetic"],
      exercises: lib,
      equipmentProfile: ["machine"],
      injuries: [],
      muscleScores: { rear_delts: 12, calves: 15, mid_chest: 80 },
    });
    expect(goalPlan.weakestFocusMuscles).toContain("rear_delts");
    expect(goalPlan.priorityMuscles).toContain("rear_delts");

    // Progression rep target & step size adapt to strength vs isolation
    const histSets: WorkoutSet[] = [
      {
        id: "p1",
        user_id: "u1",
        session_id: "s1",
        exercise_id: "ex-p",
        exercise_name: "Bench",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 80,
        added_weight_kg: 0,
        reps: 6,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: new Date(nowMs).toISOString(),
        sync_status: "synced",
        updated_at: new Date(nowMs).toISOString(),
        deleted_at: null,
      },
      {
        id: "p2",
        user_id: "u1",
        session_id: "s1",
        exercise_id: "ex-p",
        exercise_name: "Bench",
        superset_group_id: null,
        set_order: 2,
        weight_kg: 80,
        added_weight_kg: 0,
        reps: 6,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: new Date(nowMs).toISOString(),
        sync_status: "synced",
        updated_at: new Date(nowMs).toISOString(),
        deleted_at: null,
      },
    ];
    const strInsight = buildExerciseInsight({
      exerciseId: "ex-p",
      loadType: "barbell",
      unit: "kg",
      bodyWeightKg: 75,
      historicalSets: histSets,
      targetRepMax: 6,
      movementPattern: "horizontal_push",
    });
    expect(strInsight.recommendation.kind).toBe("bump_weight");
    expect(strInsight.recommendation.headline).toContain("+2.5");

    // Dynamic biryani balance presets update protein & carbs while summing to 100% of dish weight
    const muttonVariant = detectBiryaniProtein("Mutton Biryani (cooked)");
    expect(muttonVariant?.shortLabel).toBe("mutton");
    expect(detectBiryaniProtein("Veg Biryani (cooked)")).toBeNull();
    expect(detectBiryaniProtein("Prawn Biryani")?.shortLabel).toBe("prawns");
    expect(detectBiryaniProtein("Chicken Curry")).toBeNull();

    const balancedSplit = getBiryaniShareBreakdown(muttonVariant!, BIRYANI_BALANCE_PRESETS[1].share);
    expect(
      balancedSplit.riceShare + balancedSplit.proteinShare + balancedSplit.masalaShare + balancedSplit.gheeShare
    ).toBeCloseTo(1, 5);

    const baseBiryani = recalculateBiryaniRatio(
      { name: "Mutton Biryani (cooked)", grams: 300, kcal: 604, protein_g: 26.7, carbs_g: 53.1, fat_g: 30.9 },
      BIRYANI_BALANCE_PRESETS[0].share
    );
    const meatyBiryani = recalculateBiryaniRatio(baseBiryani, BIRYANI_BALANCE_PRESETS[2].share);
    expect(meatyBiryani.protein_g).toBeGreaterThan(baseBiryani.protein_g);
    expect(meatyBiryani.carbs_g).toBeLessThan(baseBiryani.carbs_g);
    expect(meatyBiryani.source_reference).toContain("rice");
    expect(meatyBiryani.source_reference).toContain("mutton");

    // Dal thickness & curry gravy/pieces eyeball presets
    expect(detectDalDish("Yellow Dal Tadka")).toEqual({ isMakhani: false });
    expect(detectDalDish("Dal Makhani")).toEqual({ isMakhani: true });
    expect(detectDalDish("Dal Khichdi")).toBeNull();
    const thinDal = recalculateDalThickness(
      { name: "Yellow Dal (cooked)", grams: 200, kcal: 200, protein_g: 10, carbs_g: 28, fat_g: 5 },
      "watery"
    );
    const thickDal = recalculateDalThickness(thinDal, "thick");
    expect(thickDal.kcal).toBeGreaterThan(thinDal.kcal);
    expect(thickDal.protein_g).toBeGreaterThan(thinDal.protein_g);

    expect(detectCurryDish("Chicken Curry")?.shortLabel).toBe("chicken");
    expect(detectCurryDish("Chicken Biryani")).toBeNull();
    const gravyHeavy = recalculateCurryRatio(
      { name: "Chicken Curry", grams: 250, kcal: 320, protein_g: 25, carbs_g: 12, fat_g: 18 },
      CURRY_BALANCE_PRESETS[0].share
    );
    const pieceHeavy = recalculateCurryRatio(gravyHeavy, CURRY_BALANCE_PRESETS[2].share);
    expect(pieceHeavy.protein_g).toBeGreaterThan(gravyHeavy.protein_g);
    expect(pieceHeavy.carbs_g).toBeLessThan(gravyHeavy.carbs_g);
  });

  it("sends meal reminder only when slot unlogged and caps water nudges politely", () => {
    const profile = {
      ...createDefaultProfile("u1"),
      meal_reminders_enabled: true,
      water_reminders_enabled: true,
      water_goal_ml: 3000,
      meal_times: [{ id: "lunch", label: "Lunch", time: "13:00", enabled: true }],
    };
    const lunchNow = new Date("2026-12-28T13:15:00");
    const mealDue = evaluateDueReminder({
      profile,
      todayMeals: [],
      todayWaterMl: 500,
      sentKeys: new Set(),
      nowDate: lunchNow,
      lastWaterMs: 0,
    });
    expect(mealDue?.kind).toBe("meal");
    expect(mealDue?.title).toBe("Lunch time");
    expect(mealDue?.tag).toBe("lockin-meal-lunch");

    // Skips if user already logged lunch
    const loggedLunch: MealLog = {
      id: "m1",
      user_id: "u1",
      logical_date: "2026-12-28",
      logged_at: new Date("2026-12-28T13:05:00").toISOString(),
      meal_slot: "lunch",
      source: "manual",
      title: "Dal Rice",
      local_thumb_blob_key: null,
      total_kcal: 500,
      protein_g: 20,
      carbs_g: 70,
      fat_g: 12,
      fiber_g: 5,
      ai_confidence: "high",
      oil_mode: "home",
      is_saved_staple: false,
      sync_status: "synced",
      updated_at: new Date("2026-12-28T13:05:00").toISOString(),
      deleted_at: null,
    };
    expect(
      evaluateDueReminder({
        profile,
        todayMeals: [loggedLunch],
        todayWaterMl: 500,
        sentKeys: new Set(),
        nowDate: lunchNow,
        lastWaterMs: 0,
      })
    ).toBeNull();

    // Respects water cap (max 4/day), dynamic checkpoint window, and goal met
    const dynamicCps = computeDynamicWaterCheckpoints(profile.meal_times);
    const cpHour = Math.floor(dynamicCps[1] / 60);
    const cpMin = dynamicCps[1] % 60;
    const waterNow = new Date(`2026-12-28T${String(cpHour).padStart(2, "0")}:${String(cpMin + 5).padStart(2, "0")}:00`);
    expect(
      evaluateDueReminder({
        profile,
        todayMeals: [],
        todayWaterMl: 3000,
        sentKeys: new Set(),
        nowDate: waterNow,
        lastWaterMs: 0,
      })
    ).toBeNull();

    expect(
      evaluateDueReminder({
        profile,
        todayMeals: [],
        todayWaterMl: 1000,
        sentKeys: new Set(),
        nowDate: waterNow,
        lastWaterMs: 0,
      })?.kind
    ).toBe("water");
  });

  it("infers meal slot dynamically from schedule and logged meals instead of hardcoded 3 PM snack", () => {
    const profile = createDefaultProfile("u1"); // 08:30 breakfast, 13:00 lunch, 20:00 dinner
    const makeMeal = (slot: MealLog["meal_slot"]): MealLog => ({
      id: `m-${slot}`,
      user_id: "u1",
      logical_date: "2026-12-29",
      logged_at: new Date("2026-12-29T13:00:00").toISOString(),
      meal_slot: slot,
      source: "manual",
      title: slot,
      local_thumb_blob_key: null,
      total_kcal: 500,
      protein_g: 30,
      carbs_g: 50,
      fat_g: 15,
      fiber_g: 5,
      ai_confidence: null,
      oil_mode: null,
      is_saved_staple: false,
      sync_status: "synced",
      updated_at: new Date().toISOString(),
      deleted_at: null,
    });

    // 3:50 PM with no lunch logged yet -> lunch (not snack!)
    expect(
      inferDefaultMealSlot({
        profile,
        todayMeals: [makeMeal("breakfast")],
        nowDate: new Date("2026-12-29T15:50:00"),
      })
    ).toBe("lunch");

    // 3:50 PM when lunch is ALREADY logged -> snack (between lunch and 20:00 dinner)
    expect(
      inferDefaultMealSlot({
        profile,
        todayMeals: [makeMeal("breakfast"), makeMeal("lunch")],
        nowDate: new Date("2026-12-29T15:50:00"),
      })
    ).toBe("snack");

    // Custom 15:30 lunch schedule -> lunch even if logging a second dish at 15:50
    const lateSchedule = {
      ...profile,
      meal_times: [
        { id: "breakfast", label: "Breakfast", time: "09:30", enabled: true },
        { id: "lunch", label: "Lunch", time: "15:30", enabled: true },
        { id: "dinner", label: "Dinner", time: "21:00", enabled: true },
      ],
    };
    expect(
      inferDefaultMealSlot({
        profile: lateSchedule,
        todayMeals: [makeMeal("lunch")],
        nowDate: new Date("2026-12-29T15:50:00"),
      })
    ).toBe("lunch");

    // Custom 16:00 snack slot enabled -> snack
    const withSnackSlot = {
      ...profile,
      meal_times: [
        ...(profile.meal_times ?? []),
        { id: "snack", label: "Evening Snack", time: "16:00", enabled: true },
      ],
    };
    expect(
      inferDefaultMealSlot({
        profile: withSnackSlot,
        todayMeals: [],
        nowDate: new Date("2026-12-29T15:50:00"),
      })
    ).toBe("snack");

    // 19:00 before dinner -> dinner; 22:30 after dinner logged -> snack
    expect(
      inferDefaultMealSlot({
        profile,
        todayMeals: [makeMeal("lunch")],
        nowDate: new Date("2026-12-29T19:00:00"),
      })
    ).toBe("dinner");
    expect(
      inferDefaultMealSlot({
        profile,
        todayMeals: [makeMeal("breakfast"), makeMeal("lunch"), makeMeal("dinner")],
        nowDate: new Date("2026-12-29T22:30:00"),
      })
    ).toBe("snack");
  });

  it("estimates non-gym activity and steps burn dynamically from bodyweight", () => {
    expect(getDailyStepGoal("cut")).toBe(10_000);
    expect(getDailyStepGoal("recomp")).toBe(8_000);
    expect(estimateStepsKcal(10_000, 75)).toBe(413);
    expect(estimateDistanceKcal("steps", 5, 75)).toBe(270);
    expect(estimateDistanceKcal("walk", 5, 75)).toBe(270);
    expect(estimateDistanceKcal("run", 5, 75)).toBe(386);
    expect(estimateActivityKcal("trek", 90, 75)).toBe(675);
    expect(estimateActivityKcal("trek", 90, 90)).toBeGreaterThan(estimateActivityKcal("trek", 90, 75));
  });
});
