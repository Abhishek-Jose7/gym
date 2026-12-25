import { describe, expect, it } from "vitest";
import {
  buildCalibrationSessionAndSets,
  parseHevyOrStrongCsv,
} from "../src/lib/calibration";
import { computePhysiqueRanks } from "../src/lib/ranks";
import type { Exercise } from "../src/types/db";

const LIB: Exercise[] = [
  {
    id: "barbell-bench-press",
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
    id: "barbell-squat",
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
  {
    id: "romanian-deadlift",
    name: "Romanian Deadlift",
    primary_muscle: "hamstrings",
    secondary_muscles: ["glutes", "lower_back"],
    movement_pattern: "hip_hinge",
    load_type: "barbell",
    is_unilateral: false,
    equipment: "barbell",
    cues: [],
    is_custom: false,
  },
];

describe("Strength Calibration & Hevy/Strong CSV Import", () => {
  it("calibrates experienced lifter ranks immediately on Day 1 from baseline lifts", () => {
    const { sets } = buildCalibrationSessionAndSets({
      userId: "u1",
      unit: "kg",
      lifts: [
        { key: "bench", weightDisplay: 90, reps: 5 }, // ~105kg e1RM / 75kg BW = 1.4x -> B/A
        { key: "squat", weightDisplay: 120, reps: 5 }, // ~140kg e1RM / 75kg BW = 1.87x -> B/A
      ],
      exercises: LIB,
    });
    expect(sets).toHaveLength(2);
    const ranks = computePhysiqueRanks({ sets, exercises: LIB, bodyWeightKg: 75 });
    expect(["B", "A"]).toContain(ranks.muscles.mid_chest.tier);
    expect(["C", "B"]).toContain(ranks.muscles.chest.tier);
    expect(["B", "A"]).toContain(ranks.muscles.quads.tier);
  });

  it("parses Hevy/Strong CSV exports and extracts best e1RM set per exercise", () => {
    const csv = `Date,Workout Name,Exercise Name,Set Order,Weight (kg),Reps
2026-06-01,Push,Barbell Bench Press (Barbell),1,60,10
2026-06-01,Push,Barbell Bench Press (Barbell),2,90,6
2026-06-02,Legs,Barbell Squat,1,110,5`;
    const parsed = parseHevyOrStrongCsv(csv, LIB, "kg");
    expect(parsed).toHaveLength(2);
    const bench = parsed.find((p) => p.exercise.id === "barbell-bench-press");
    expect(bench?.weightKg).toBe(90);
    expect(bench?.reps).toBe(6);
  });
});
