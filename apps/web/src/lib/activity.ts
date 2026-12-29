import type { ActivityKind, GoalType } from "@/types/db";

export interface ActivityMeta {
  kind: ActivityKind;
  label: string;
  met: number;
  defaultMinutes: number;
  supportsDistance: boolean;
}

export const ACTIVITY_OPTIONS: readonly ActivityMeta[] = [
  { kind: "steps", label: "Steps", met: 3.2, defaultMinutes: 0, supportsDistance: false },
  { kind: "walk", label: "Walk", met: 3.5, defaultMinutes: 30, supportsDistance: true },
  { kind: "trek", label: "Trek / Hike", met: 6.0, defaultMinutes: 90, supportsDistance: true },
  { kind: "run", label: "Run", met: 8.8, defaultMinutes: 30, supportsDistance: true },
  { kind: "cycle", label: "Cycle", met: 6.8, defaultMinutes: 45, supportsDistance: true },
  { kind: "sport", label: "Sport", met: 7.0, defaultMinutes: 60, supportsDistance: false },
  { kind: "swim", label: "Swim", met: 7.0, defaultMinutes: 30, supportsDistance: true },
  { kind: "yoga", label: "Yoga", met: 2.8, defaultMinutes: 40, supportsDistance: false },
];

export function getActivityMeta(kind: ActivityKind): ActivityMeta {
  return ACTIVITY_OPTIONS.find((a) => a.kind === kind) ?? ACTIVITY_OPTIONS[0];
}

/**
 * Estimates energy expenditure using Compendium of Physical Activities METs:
 *   kcal = MET * bodyWeightKg * (minutes / 60)
 */
export function estimateActivityKcal(
  kind: ActivityKind,
  minutes: number,
  bodyWeightKg: number
): number {
  const safeMin = Math.max(0, Math.min(1440, minutes));
  const safeBw = bodyWeightKg > 25 ? bodyWeightKg : 75;
  const { met } = getActivityMeta(kind);
  return Math.round(met * safeBw * (safeMin / 60));
}

export function estimateDistanceKcal(
  kind: ActivityKind,
  distanceKm: number,
  bodyWeightKg: number
): number {
  const safeKm = Math.max(0, Math.min(500, distanceKm));
  const safeBw = bodyWeightKg > 25 ? bodyWeightKg : 75;
  const kcalPerKgKm =
    kind === "run" ? 1.03 : kind === "trek" ? 0.95 : kind === "cycle" ? 0.42 : kind === "swim" ? 3.2 : 0.72;
  return Math.round(safeKm * safeBw * kcalPerKgKm);
}

export function estimateStepsKcal(steps: number, bodyWeightKg: number): number {
  const safeSteps = Math.max(0, Math.min(150_000, steps));
  const safeBw = bodyWeightKg > 25 ? bodyWeightKg : 75;
  // ~0.00055 kcal per step per kg (~41 kcal per 1,000 steps at 75 kg)
  return Math.round(safeSteps * safeBw * 0.00055);
}

export function getDailyStepGoal(goalType: GoalType): number {
  if (goalType === "cut") return 10_000;
  if (goalType === "recomp") return 8_000;
  return 7_500;
}
