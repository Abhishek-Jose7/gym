import { describe, expect, it } from "vitest";
import { buildDemoPhysiqueRanks, computePhysiqueRanks, scoreToRank } from "../src/lib/ranks";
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

  it("provides a rich demo physique spanning F/E through S tiers including split chest & delt heads", () => {
    const demo = buildDemoPhysiqueRanks();
    expect(demo.muscles.mid_chest.tier).toBe("S");
    expect(demo.muscles.upper_chest.tier).toBe("A");
    expect(demo.muscles.lower_chest.tier).toBe("B");
    expect(demo.muscles.front_delts.tier).toBe("A");
    expect(demo.muscles.side_delts.tier).toBe("B");
    expect(demo.muscles.rear_delts.tier).toBe("C");
    expect(demo.muscles.calves.tier).toBe("E");
    expect(demo.badges.some((b) => b.unlocked)).toBe(true);
  });
});
