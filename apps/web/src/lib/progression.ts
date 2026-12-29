import { toLogicalDate } from "./date";
import { effectiveLoadKg, estimate1RM, kgToDisplay } from "./units";
import type { Exercise, LoadType, UnitSystem, WorkoutSet } from "@/types/db";

export interface ExerciseSessionHistory {
  sessionId: string;
  date: string;
  sets: WorkoutSet[];
  volumeDisplay: number;
  bestE1rmDisplay: number;
  summary: string;
}

export interface ProgressionRecommendation {
  headline: string;
  detail: string;
  kind: "bump_weight" | "add_reps" | "hold" | "start";
}

export interface ExerciseInsight {
  lastSession: ExerciseSessionHistory | null;
  history: ExerciseSessionHistory[];
  bestE1rmDisplay: number;
  recommendation: ProgressionRecommendation;
}

function setLoadKg(s: WorkoutSet, loadType: LoadType): number {
  return loadType === "weighted_bw" ? s.added_weight_kg : s.weight_kg;
}

export function buildExerciseInsight(input: {
  exerciseId: string;
  loadType: LoadType;
  unit: UnitSystem;
  bodyWeightKg: number;
  historicalSets: WorkoutSet[];
  excludeSessionId?: string;
  readinessPct?: number;
  deloadMode?: boolean;
  /** Goal-adaptive rep ceiling (e.g. 6 for Strength, 10 for Hypertrophy, 15 for Stamina). */
  targetRepMax?: number;
  /** Movement pattern so isolations step in smaller jumps than compounds. */
  movementPattern?: string;
}): ExerciseInsight {
  const { exerciseId, loadType, unit, bodyWeightKg, historicalSets, excludeSessionId } = input;
  const isCompound = [
    "squat",
    "hip_hinge",
    "horizontal_push",
    "incline_push",
    "decline_push",
    "vertical_push",
    "horizontal_pull",
    "vertical_pull",
  ].includes(input.movementPattern ?? "");
  const step =
    unit === "lb" ? (isCompound ? 5 : 2.5) : input.movementPattern && !isCompound ? 1.25 : 2.5;
  const repThreshold = input.targetRepMax ?? (isCompound ? 8 : 10);

  const relevant = historicalSets.filter(
    (s) =>
      !s.deleted_at &&
      s.completed_at &&
      s.exercise_id === exerciseId &&
      s.set_type !== "W" &&
      s.session_id !== excludeSessionId
  );

  const bySession = new Map<string, WorkoutSet[]>();
  for (const s of relevant) {
    const arr = bySession.get(s.session_id) ?? [];
    arr.push(s);
    bySession.set(s.session_id, arr);
  }

  const history: ExerciseSessionHistory[] = Array.from(bySession.entries())
    .map(([sessionId, sets]) => {
      const sorted = [...sets].sort((a, b) => a.set_order - b.set_order);
      const latestIso = sorted[sorted.length - 1]?.completed_at ?? sorted[0]?.completed_at ?? "";
      const date = latestIso ? toLogicalDate(new Date(latestIso)) : "";
      let volKg = 0;
      let bestE1rmKg = 0;
      for (const s of sorted) {
        const effKg = effectiveLoadKg(loadType, s.weight_kg, s.added_weight_kg, bodyWeightKg);
        if (s.reps > 0) {
          volKg += effKg * s.reps;
          if (!s.is_spotted) {
            const e = estimate1RM(effKg, s.reps);
            if (e > bestE1rmKg) bestE1rmKg = e;
          }
        }
      }
      const firstLoadDisp = kgToDisplay(setLoadKg(sorted[0], loadType), unit);
      const allSameLoad = sorted.every(
        (s) => Math.abs(kgToDisplay(setLoadKg(s, loadType), unit) - firstLoadDisp) < 0.01
      );
      const summary =
        loadType === "bodyweight"
          ? `BW × ${sorted.map((s) => s.reps).join(", ")}`
          : allSameLoad
            ? `${firstLoadDisp} ${unit} × ${sorted.map((s) => s.reps).join(", ")}`
            : sorted
                .map((s) => `${kgToDisplay(setLoadKg(s, loadType), unit)}${unit}×${s.reps}`)
                .join(" · ");

      return {
        sessionId,
        date,
        sets: sorted,
        volumeDisplay: Math.round(kgToDisplay(volKg, unit)),
        bestE1rmDisplay: Math.round(kgToDisplay(bestE1rmKg, unit) * 10) / 10,
        summary,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const lastSession = history[0] ?? null;
  const bestE1rmDisplay = history.reduce((m, h) => Math.max(m, h.bestE1rmDisplay), 0);

  let recommendation: ProgressionRecommendation;
  if (input.deloadMode) {
    recommendation = {
      headline: "Recovery week — keep it light",
      detail: "Use 60–70% of your normal weight and stop well before failure.",
      kind: "hold",
    };
  } else if (!lastSession) {
    recommendation = {
      headline: "Log a starting baseline",
      detail: "Choose a controlled weight you can lift cleanly for 8–12 reps.",
      kind: "start",
    };
  } else if ((input.readinessPct ?? 100) < 45) {
    recommendation = {
      headline: "Hold weight steady today",
      detail: `Muscle readiness is ${input.readinessPct}%. Match last time (${lastSession.summary}) instead of pushing heavier.`,
      kind: "hold",
    };
  } else {
    const cleanSets = lastSession.sets.filter((s) => !s.is_spotted && s.reps > 0);
    const minReps = cleanSets.length > 0 ? Math.min(...cleanSets.map((s) => s.reps)) : 0;
    const avgRir =
      cleanSets.filter((s) => s.rir !== null).length > 0
        ? cleanSets.reduce((a, b) => a + (b.rir ?? 1), 0) / cleanSets.length
        : 1;
    const lastLoadDisp = cleanSets[0] ? kgToDisplay(setLoadKg(cleanSets[0], loadType), unit) : 0;
    const prevSession = history[1];
    const stalled =
      Boolean(
        prevSession &&
          history[0].bestE1rmDisplay > 0 &&
          history[0].bestE1rmDisplay <= prevSession.bestE1rmDisplay * 1.005
      ) && history.length >= 2;

    if (cleanSets.length >= 2 && minReps >= repThreshold && avgRir >= 1) {
      const nextLoad = Math.round((lastLoadDisp + step) * 4) / 4;
      recommendation = {
        headline: loadType === "bodyweight" ? "Add a rep or light resistance" : `Try ${nextLoad} ${unit} today (+${step})`,
        detail: `You cleared ${minReps}+ reps (target ${repThreshold}) across ${cleanSets.length} sets last time.`,
        kind: "bump_weight",
      };
    } else if (stalled) {
      recommendation = {
        headline: `Break the plateau — change rep focus`,
        detail: `Flat over your last 2 sessions (${lastSession.summary}). Try 1 extra controlled set or shift slightly lighter for +2–3 reps.`,
        kind: "add_reps",
      };
    } else if (cleanSets.length > 0) {
      recommendation = {
        headline: `Aim for +1 rep${lastLoadDisp > 0 ? ` at ${lastLoadDisp} ${unit}` : ""}`,
        detail: `Last session: ${lastSession.summary}. Hit ${repThreshold} clean reps before bumping load.`,
        kind: "add_reps",
      };
    } else {
      recommendation = {
        headline: "Match last session cleanly",
        detail: `Previous: ${lastSession.summary}`,
        kind: "hold",
      };
    }
  }

  return { lastSession, history: history.slice(0, 8), bestE1rmDisplay, recommendation };
}

export function computeWorkoutVolumeSummary(input: {
  sets: WorkoutSet[];
  exMap: Map<string, Exercise>;
  bodyWeightKg: number;
  unit: UnitSystem;
}): {
  workingSets: number;
  warmupSets: number;
  totalVolumeDisplay: number;
  prs: number;
} {
  let workingSets = 0;
  let warmupSets = 0;
  let volKg = 0;
  let prs = 0;

  for (const s of input.sets) {
    if (s.deleted_at || !s.completed_at) continue;
    if (s.set_type === "W") {
      warmupSets++;
      continue;
    }
    workingSets++;
    if (s.is_pr && !s.is_spotted) prs++;
    const ex = input.exMap.get(s.exercise_id);
    const effKg = effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, input.bodyWeightKg);
    if (s.reps > 0) volKg += effKg * s.reps;
  }

  return {
    workingSets,
    warmupSets,
    totalVolumeDisplay: Math.round(kgToDisplay(volKg, input.unit)),
    prs,
  };
}
