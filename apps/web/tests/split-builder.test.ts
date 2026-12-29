import { describe, expect, it } from "vitest";
import {
  autoNameDayFromMuscles,
  generateExercisesForMuscles,
  SPLIT_PRESETS,
} from "../src/lib/split-builder";
import type { Exercise } from "../src/types/db";

const LIB: Exercise[] = [
  {
    id: "lockin-bayesian-cable-curl",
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
    id: "lockin-overhead-cable-tricep-ext",
    name: "Overhead Cable Triceps Extension",
    primary_muscle: "triceps",
    secondary_muscles: [],
    movement_pattern: "elbow_extension",
    load_type: "cable",
    is_unilateral: false,
    equipment: "cable",
    cues: [],
    is_custom: false,
  },
  {
    id: "lockin-chest-supported-row",
    name: "Chest-Supported Machine Row",
    primary_muscle: "upper_back",
    secondary_muscles: ["lats", "rear_delts"],
    movement_pattern: "horizontal_pull",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    cues: [],
    is_custom: false,
  },
  {
    id: "face-pull",
    name: "Face Pull",
    primary_muscle: "rear_delts",
    secondary_muscles: ["upper_back"],
    movement_pattern: "rear_delt",
    load_type: "cable",
    is_unilateral: false,
    equipment: "cable",
    cues: [],
    is_custom: false,
  },
  {
    id: "ohp",
    name: "Barbell Overhead Press",
    primary_muscle: "front_delts",
    secondary_muscles: ["triceps"],
    movement_pattern: "vertical_push",
    load_type: "barbell",
    is_unilateral: false,
    equipment: "barbell",
    cues: [],
    is_custom: false,
  },
];

describe("Dynamic Split Builder", () => {
  it("includes the user's 6-day hybrid split preset (Arms, Chest/Shoulders, Back/Rear Delts, Legs, Arms/Shoulders, Chest/Back)", () => {
    const hybrid = SPLIT_PRESETS.find((p) => p.id === "hybrid_6");
    expect(hybrid).toBeDefined();
    expect(hybrid!.days.map((d) => d.day_name)).toEqual([
      "Arms",
      "Chest & Shoulders",
      "Back & Rear Delts",
      "Legs",
      "Arms & Shoulders",
      "Chest & Back",
    ]);
  });

  it("auto-names days cleanly from selected muscle chips", () => {
    expect(autoNameDayFromMuscles(["biceps", "triceps", "forearms"])).toBe("Arms");
    expect(autoNameDayFromMuscles(["lats", "upper_back", "rear_delts"])).toBe("Back & Rear Delts");
    expect(autoNameDayFromMuscles(["upper_chest", "mid_chest", "lats"])).toBe("Chest & Back");
  });

  it("generates equipment-aware, injury-safe exercises for custom days", () => {
    const list = generateExercisesForMuscles({
      muscles: ["biceps", "triceps", "front_delts"],
      library: LIB,
      equipmentProfile: ["cable", "machine", "barbell"],
      injuries: ["Left Shoulder Impingement"],
    });
    expect(list.some((e) => e.exercise_id === "lockin-bayesian-cable-curl")).toBe(true);
    expect(list.some((e) => e.exercise_id === "lockin-overhead-cable-tricep-ext")).toBe(true);
    // Overhead press must be filtered out due to shoulder impingement!
    expect(list.some((e) => e.exercise_id === "ohp")).toBe(false);
  });
});
