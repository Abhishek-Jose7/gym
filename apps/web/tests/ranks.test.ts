import { describe, expect, it } from "vitest";
import { computePhysiqueRanks, scoreToRank } from "../src/lib/ranks";
import type { Exercise, WorkoutSet } from "../src/types/db";

const LIB: Exercise[] = [
  {
    id: "bench",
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
    id: "squat",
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

describe("Gamified Muscle Ranks Engine", () => {
  it("maps scores cleanly across F, E, D, C, B, A, S, S+", () => {
    expect(scoreToRank(0).meta.tier).toBe("F");
    expect(scoreToRank(16).meta.tier).toBe("E");
    expect(scoreToRank(32).meta.tier).toBe("D");
    expect(scoreToRank(48).meta.tier).toBe("C");
    expect(scoreToRank(64).meta.tier).toBe("B");
    expect(scoreToRank(80).meta.tier).toBe("A");
    expect(scoreToRank(93).meta.tier).toBe("S");
    expect(scoreToRank(104).meta.tier).toBe("S+");
  });

  it("ranks stronger lifts higher and excludes warm-ups", () => {
    const sets: WorkoutSet[] = [
      {
        id: "w1",
        user_id: "u1",
        session_id: "s1",
        exercise_id: "bench",
        exercise_name: "Barbell Bench Press",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 160,
        added_weight_kg: 0,
        reps: 10,
        rir: null,
        rpe: null,
        set_type: "W", // Warm-up MUST be ignored!
        is_pr: false,
        pr_types: [],
        completed_at: new Date().toISOString(),
        sync_status: "synced",
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
      {
        id: "n1",
        user_id: "u1",
        session_id: "s1",
        exercise_id: "bench",
        exercise_name: "Barbell Bench Press",
        superset_group_id: null,
        set_order: 2,
        weight_kg: 100, // 100kg x 5 ~= 116.7kg e1RM on 75kg BW = 1.56x BW -> Rank A/S!
        added_weight_kg: 0,
        reps: 5,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: true,
        pr_types: ["e1rm"],
        completed_at: new Date().toISOString(),
        sync_status: "synced",
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
    ];

    const summary = computePhysiqueRanks({ sets, exercises: LIB, bodyWeightKg: 75 });
    expect(["A", "S"]).toContain(summary.muscles.mid_chest.tier);
    expect(summary.muscles.mid_chest.bestE1rmKg).toBeCloseTo(116.7, 0);
    // Flat bench also gives realistic fiber carryover to upper/lower chest
    expect(summary.muscles.upper_chest.bestE1rmKg).toBeGreaterThan(0);
    expect(summary.muscles.lower_chest.bestE1rmKg).toBeGreaterThan(0);
    expect(summary.muscles.quads.tier).toBe("F");
    expect(summary.strongestMuscle.muscle).toBe("mid_chest");
    expect(summary.badges.find((b) => b.id === "first_blood")?.unlocked).toBe(true);
  });

  it("computes real ranks across sex benchmarks with zero demo data", () => {
    const sets: WorkoutSet[] = [
      {
        id: "r1",
        user_id: "u1",
        session_id: "s1",
        exercise_id: "bench",
        exercise_name: "Barbell Bench Press",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 60,
        added_weight_kg: 0,
        reps: 5,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: new Date().toISOString(),
        sync_status: "synced",
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
    ];
    const male = computePhysiqueRanks({ sets, exercises: LIB, bodyWeightKg: 70, sex: "male" });
    const female = computePhysiqueRanks({ sets, exercises: LIB, bodyWeightKg: 70, sex: "female" });
    expect(female.muscles.mid_chest.score).toBeGreaterThan(male.muscles.mid_chest.score);
    expect(male.muscles.quads.score).toBe(0);
    expect(male.muscles.quads.bestExerciseName).toBeNull();
    expect(male.muscles.mid_chest.dataSource).toBe("measured");
    expect(male.muscles.triceps.dataSource).toBe("estimated"); // indirect carryover
    expect(male.muscles.quads.dataSource).toBe("unlogged");
  });

  it("marks calibration and imported baseline sessions as estimated even with legacy UUIDs", () => {
    const sets: WorkoutSet[] = [
      {
        id: "c1",
        user_id: "u1",
        session_id: "legacy-uuid-calib",
        exercise_id: "bench",
        exercise_name: "Barbell Bench Press",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 80,
        added_weight_kg: 0,
        reps: 5,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: new Date().toISOString(),
        sync_status: "synced",
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
    ];
    const summary = computePhysiqueRanks({
      sets,
      exercises: LIB,
      bodyWeightKg: 75,
      sessions: [
        {
          id: "legacy-uuid-calib",
          user_id: "u1",
          routine_id: null,
          split_day_name: "Strength Calibration Baseline",
          status: "completed",
          deload_mode: false,
          target_muscles: [],
          session_exercises: [],
          rest_end_time_ms: null,
          rest_duration_sec: null,
          started_at: new Date().toISOString(),
          ended_at: new Date().toISOString(),
          notes: "",
          sync_status: "synced",
          updated_at: new Date().toISOString(),
          deleted_at: null,
        },
      ],
    });
    expect(summary.muscles.mid_chest.dataSource).toBe("estimated");
    expect(summary.measuredMuscles).toBe(0);
    expect(summary.estimatedMuscles).toBeGreaterThan(0);
  });
});
