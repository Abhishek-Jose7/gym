import { describe, expect, it } from "vitest";
import {
  buildFlexibleCalibrationSets,
  parseHevyOrStrongCsv,
} from "../src/lib/calibration";
import { computePhysiqueRanks, normalizeE1rmForRank } from "../src/lib/ranks";
import type { Exercise } from "../src/types/db";

const LIB: Exercise[] = [
  {
    id: "incline-db-press",
    name: "Incline Dumbbell Press",
    primary_muscle: "chest",
    secondary_muscles: ["triceps", "front_delts"],
    movement_pattern: "incline_push",
    load_type: "dumbbell",
    is_unilateral: false,
    equipment: "dumbbell",
    cues: [],
    is_custom: false,
  },
  {
    id: "machine-chest-press",
    name: "Flat Machine Chest Press",
    primary_muscle: "chest",
    secondary_muscles: ["triceps"],
    movement_pattern: "horizontal_push",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    cues: [],
    is_custom: false,
  },
  {
    id: "leg-press",
    name: "Leg Press",
    primary_muscle: "quads",
    secondary_muscles: ["glutes"],
    movement_pattern: "squat",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    cues: [],
    is_custom: false,
  },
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
];

describe("Flexible Strength Calibration & Equipment Normalization", () => {
  it("ranks lifters fairly using DB presses, Machine presses & Leg Press without barbell bench or deadlifts", () => {
    const { sets } = buildFlexibleCalibrationSets({
      userId: "u1",
      unit: "kg",
      entries: [
        { exerciseId: "incline-db-press", weightDisplay: 32, reps: 8 }, // ~40.5kg/hand -> ~83kg BB eq -> ~1.1x BW upper_chest
        { exerciseId: "leg-press", weightDisplay: 180, reps: 10 }, // 240kg * 0.48 = ~115kg squat eq -> ~1.54x BW quads
      ],
      exercises: LIB,
    });
    expect(sets).toHaveLength(2);
    const ranks = computePhysiqueRanks({ sets, exercises: LIB, bodyWeightKg: 75 });
    expect(["B", "A"]).toContain(ranks.muscles.upper_chest.tier);
    expect(["C", "B"]).toContain(ranks.muscles.quads.tier);
    // Sled mechanical advantage prevents inflated S+ ranks
    expect(normalizeE1rmForRank(LIB[2], 240)).toBeLessThan(150);
  });

  it("parses Hevy/Strong CSV exports and extracts best e1RM set per exercise", () => {
    const csv = `Date,Workout Name,Exercise Name,Set Order,Weight (kg),Reps
2026-06-01,Push,Barbell Bench Press (Barbell),1,60,10
2026-06-01,Push,Barbell Bench Press (Barbell),2,90,6
2026-06-02,Push,Flat Machine Chest Press,1,85,10`;
    const parsed = parseHevyOrStrongCsv(csv, LIB, "kg");
    expect(parsed).toHaveLength(2);
    const bench = parsed.find((p) => p.exercise.id === "barbell-bench-press");
    expect(bench?.weightKg).toBe(90);
    expect(bench?.reps).toBe(6);
  });
});
