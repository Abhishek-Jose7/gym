import { describe, expect, it } from "vitest";
import { buildExerciseInsight, computeWorkoutVolumeSummary } from "../src/lib/progression";
import type { Exercise, WorkoutSet } from "../src/types/db";

function makeSet(overrides: Partial<WorkoutSet>): WorkoutSet {
  return {
    id: "s1",
    user_id: "u1",
    session_id: "sess1",
    exercise_id: "bench",
    exercise_name: "Bench Press",
    superset_group_id: null,
    set_order: 1,
    weight_kg: 60,
    added_weight_kg: 0,
    reps: 10,
    rir: 1,
    rpe: 9,
    set_type: "N",
    is_pr: false,
    pr_types: [],
    completed_at: "2026-12-24T10:00:00.000Z",
    sync_status: "synced",
    updated_at: "2026-12-24T10:00:00.000Z",
    deleted_at: null,
    ...overrides,
  };
}

describe("progression recommendations & workout volume summary", () => {
  it("recommends bumping weight after clearing 10+ reps with RIR >= 1 across sets", () => {
    const insight = buildExerciseInsight({
      exerciseId: "bench",
      loadType: "barbell",
      unit: "kg",
      bodyWeightKg: 75,
      historicalSets: [
        makeSet({ id: "a", set_order: 1, weight_kg: 60, reps: 10, rir: 1 }),
        makeSet({ id: "b", set_order: 2, weight_kg: 60, reps: 11, rir: 1 }),
        makeSet({ id: "c", set_order: 3, weight_kg: 60, reps: 10, rir: 2 }),
      ],
    });

    expect(insight.lastSession?.summary).toBe("60 kg × 10, 11, 10");
    expect(insight.recommendation.kind).toBe("bump_weight");
    expect(insight.recommendation.headline).toContain("62.5 kg");
  });

  it("holds weight steady when readiness is low and excludes warm-ups from volume", () => {
    const insight = buildExerciseInsight({
      exerciseId: "bench",
      loadType: "barbell",
      unit: "kg",
      bodyWeightKg: 75,
      readinessPct: 35,
      historicalSets: [
        makeSet({ id: "w", set_type: "W", weight_kg: 40, reps: 10 }),
        makeSet({ id: "n1", weight_kg: 60, reps: 10, rir: 1 }),
      ],
    });
    expect(insight.recommendation.kind).toBe("hold");

    const exMap = new Map<string, Exercise>([
      [
        "bench",
        {
          id: "bench",
          name: "Bench Press",
          primary_muscle: "mid_chest",
          secondary_muscles: ["triceps"],
          movement_pattern: "horizontal_push",
          load_type: "barbell",
          is_unilateral: false,
          equipment: "barbell",
          cues: [],
          is_custom: false,
        },
      ],
    ]);

    const vol = computeWorkoutVolumeSummary({
      sets: [
        makeSet({ id: "w", set_type: "W", weight_kg: 40, reps: 10 }),
        makeSet({ id: "n1", weight_kg: 60, reps: 10, is_pr: true }),
        makeSet({ id: "n2", weight_kg: 60, reps: 8, is_pr: false }),
      ],
      exMap,
      bodyWeightKg: 75,
      unit: "kg",
    });

    expect(vol.workingSets).toBe(2);
    expect(vol.warmupSets).toBe(1);
    expect(vol.totalVolumeDisplay).toBe(1080); // 60*10 + 60*8
    expect(vol.prs).toBe(1);
  });
});
