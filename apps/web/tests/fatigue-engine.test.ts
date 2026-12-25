import { describe, expect, it } from "vitest";
import {
  evaluateStage1FatigueRules,
  findLocalSwap,
  inferSessionTargetMuscles,
} from "../src/lib/fatigue-engine";
import type { Exercise, WorkoutSession, WorkoutSet } from "../src/types/db";

const LIB: Exercise[] = [
  {
    id: "flat-bb-bench",
    name: "Barbell Bench Press",
    primary_muscle: "chest",
    secondary_muscles: ["triceps", "front_delts"],
    movement_pattern: "horizontal_push",
    load_type: "barbell",
    is_unilateral: false,
    equipment: "barbell",
    cues: [],
    is_custom: false,
  },
  {
    id: "flat-mach-bench",
    name: "Flat Machine Chest Press",
    primary_muscle: "chest",
    secondary_muscles: ["triceps", "front_delts"],
    movement_pattern: "horizontal_push",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    cues: [],
    is_custom: false,
  },
  {
    id: "pec-deck",
    name: "Pec Deck Machine Fly",
    primary_muscle: "chest",
    secondary_muscles: ["front_delts"],
    movement_pattern: "chest_isolation",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    cues: [],
    is_custom: false,
  },
  {
    id: "ohp",
    name: "Overhead Press",
    primary_muscle: "front_delts",
    secondary_muscles: ["triceps", "side_delts"],
    movement_pattern: "vertical_push",
    load_type: "barbell",
    is_unilateral: false,
    equipment: "barbell",
    cues: [],
    is_custom: false,
  },
  {
    id: "cable-lat-raise",
    name: "Cable Lateral Raise",
    primary_muscle: "side_delts",
    secondary_muscles: ["traps"],
    movement_pattern: "shoulder_isolation",
    load_type: "cable",
    is_unilateral: true,
    equipment: "cable",
    cues: [],
    is_custom: false,
  },
  {
    id: "bb-squat",
    name: "Barbell Squat",
    primary_muscle: "quads",
    secondary_muscles: ["glutes"],
    movement_pattern: "squat",
    load_type: "barbell",
    is_unilateral: false,
    equipment: "barbell",
    cues: [],
    is_custom: false,
  },
];

function makeSession(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: "s1",
    user_id: "u1",
    routine_id: "r1",
    split_day_name: "Push A",
    status: "active",
    deload_mode: false,
    target_muscles: ["chest", "front_delts", "triceps"],
    session_exercises: [
      {
        exercise_id: "flat-bb-bench",
        exercise_name: "Barbell Bench Press",
        superset_group_id: null,
        rest_sec: 180,
        load_type: "barbell",
        is_unilateral: false,
        primary_muscle: "chest",
        movement_pattern: "horizontal_push",
      },
    ],
    rest_end_time_ms: null,
    rest_duration_sec: null,
    started_at: new Date().toISOString(),
    ended_at: null,
    notes: "",
    sync_status: "pending",
    updated_at: new Date().toISOString(),
    deleted_at: null,
    ...overrides,
  };
}

function makeSet(overrides: Partial<WorkoutSet>): WorkoutSet {
  return {
    id: "set-" + Math.random().toString(36).slice(2),
    user_id: "u1",
    session_id: "s1",
    exercise_id: "flat-bb-bench",
    exercise_name: "Barbell Bench Press",
    superset_group_id: null,
    set_order: 1,
    weight_kg: 80,
    added_weight_kg: 0,
    reps: 10,
    rir: 1,
    rpe: 9,
    set_type: "N",
    is_pr: false,
    pr_types: [],
    completed_at: new Date().toISOString(),
    sync_status: "pending",
    updated_at: new Date().toISOString(),
    deleted_at: null,
    ...overrides,
  };
}

describe("Stage 1 Local Fatigue & Redundancy Rule Engine", () => {
  it("flags movement pattern redundancy for consecutive same muscle + plane with local swap", () => {
    const session = makeSession({
      session_exercises: [
        {
          exercise_id: "flat-bb-bench",
          exercise_name: "Barbell Bench Press",
          superset_group_id: null,
          rest_sec: 180,
          load_type: "barbell",
          is_unilateral: false,
          primary_muscle: "chest",
          movement_pattern: "horizontal_push",
        },
        {
          exercise_id: "flat-mach-bench",
          exercise_name: "Flat Machine Chest Press",
          superset_group_id: null,
          rest_sec: 120,
          load_type: "machine",
          is_unilateral: false,
          primary_muscle: "chest",
          movement_pattern: "horizontal_push",
        },
      ],
    });
    const alerts = evaluateStage1FatigueRules({
      session,
      sets: [],
      exerciseLibrary: LIB,
      equipmentProfile: ["barbell", "machine", "cable", "dumbbell"],
      injuries: [],
    });
    const redundancy = alerts.find((a) => a.ruleId === "pattern_redundancy");
    expect(redundancy).toBeDefined();
    expect(redundancy?.deterministicSwap?.suggestedExercise.id).toBe("pec-deck");
  });

  it("flags junk volume >= 10 effective session sets and ignores warm-ups", () => {
    const sets: WorkoutSet[] = [
      ...Array.from({ length: 5 }, (_, i) => makeSet({ set_order: i + 1, set_type: "W" })),
      ...Array.from({ length: 9 }, (_, i) => makeSet({ set_order: i + 6, set_type: "N" })),
    ];
    expect(
      evaluateStage1FatigueRules({
        session: makeSession(),
        sets,
        exerciseLibrary: LIB,
        equipmentProfile: ["barbell", "machine"],
        injuries: [],
      }).some((a) => a.ruleId === "junk_volume")
    ).toBe(false);

    sets.push(makeSet({ set_order: 15, set_type: "N" }));
    expect(
      evaluateStage1FatigueRules({
        session: makeSession(),
        sets,
        exerciseLibrary: LIB,
        equipmentProfile: ["barbell", "machine"],
        injuries: [],
      }).some((a) => a.ruleId === "junk_volume")
    ).toBe(true);
  });

  it("flags >= 30% acute fatigue drop-off at identical load, suppressed in deload_mode", () => {
    const sets = [
      makeSet({ set_order: 1, weight_kg: 100, reps: 10 }),
      makeSet({ set_order: 2, weight_kg: 100, reps: 6 }), // 40% drop!
    ];
    const normalAlerts = evaluateStage1FatigueRules({
      session: makeSession({ deload_mode: false }),
      sets,
      exerciseLibrary: LIB,
      equipmentProfile: ["barbell", "machine"],
      injuries: [],
    });
    expect(normalAlerts.some((a) => a.ruleId === "acute_fatigue_dropoff")).toBe(true);

    const deloadAlerts = evaluateStage1FatigueRules({
      session: makeSession({ deload_mode: true }),
      sets,
      exerciseLibrary: LIB,
      equipmentProfile: ["barbell", "machine"],
      injuries: [],
    });
    expect(deloadAlerts.some((a) => a.ruleId === "acute_fatigue_dropoff")).toBe(false);
    expect(deloadAlerts.some((a) => a.ruleId === "junk_volume")).toBe(false);
  });

  it("flags injury contraindications even during deload mode", () => {
    const session = makeSession({
      deload_mode: true,
      session_exercises: [
        {
          exercise_id: "ohp",
          exercise_name: "Overhead Press",
          superset_group_id: null,
          rest_sec: 150,
          load_type: "barbell",
          is_unilateral: false,
          primary_muscle: "front_delts",
          movement_pattern: "vertical_push",
        },
      ],
    });
    const alerts = evaluateStage1FatigueRules({
      session,
      sets: [],
      exerciseLibrary: LIB,
      equipmentProfile: ["barbell", "cable", "machine"],
      injuries: ["Left Shoulder Impingement"],
    });
    expect(alerts.some((a) => a.ruleId === "injury_caution")).toBe(true);
  });

  it("infers targets on freestyle workouts and suppresses false split_drift warnings", () => {
    const freestyle = makeSession({
      routine_id: null,
      split_day_name: "Freestyle Workout",
      target_muscles: [],
      session_exercises: [
        {
          exercise_id: "bb-squat",
          exercise_name: "Barbell Squat",
          superset_group_id: null,
          rest_sec: 180,
          load_type: "barbell",
          is_unilateral: false,
          primary_muscle: "quads",
          movement_pattern: "squat",
        },
      ],
    });
    const inferred = inferSessionTargetMuscles(freestyle, new Map(LIB.map((e) => [e.id, e])));
    expect(inferred).toContain("quads");
    const alerts = evaluateStage1FatigueRules({
      session: freestyle,
      sets: [],
      exerciseLibrary: LIB,
      equipmentProfile: ["barbell"],
      injuries: [],
    });
    expect(alerts.some((a) => a.ruleId === "split_drift")).toBe(false);
  });

  it("respects equipment profile in deterministic swaps", () => {
    const swap = findLocalSwap(LIB[0], LIB, {
      equipmentProfile: ["machine"],
      injuries: [],
      avoidSamePattern: true,
    });
    expect(swap?.exercise.id).toBe("pec-deck");
  });
});
