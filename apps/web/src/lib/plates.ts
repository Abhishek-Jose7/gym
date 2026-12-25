import type { UnitSystem } from "@/types/db";

export interface PlateBreakdown {
  unit: UnitSystem;
  barWeight: number;
  targetWeight: number;
  perSide: Array<{ plate: number; count: number }>;
  achievedWeight: number;
  remainderPerSide: number;
}

export const METRIC_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25];
export const IMPERIAL_PLATES_LB = [45, 35, 25, 10, 5, 2.5];

export function calculatePlates(
  targetWeight: number,
  unit: UnitSystem,
  barWeight?: number
): PlateBreakdown {
  const defaultBar = unit === "kg" ? 20 : 45;
  const bar = barWeight ?? defaultBar;
  const plates = unit === "kg" ? METRIC_PLATES_KG : IMPERIAL_PLATES_LB;

  if (!Number.isFinite(targetWeight) || targetWeight <= bar) {
    return {
      unit,
      barWeight: bar,
      targetWeight: Math.max(0, targetWeight || 0),
      perSide: [],
      achievedWeight: bar,
      remainderPerSide: 0,
    };
  }

  let remaining = (targetWeight - bar) / 2;
  const perSide: Array<{ plate: number; count: number }> = [];

  for (const plate of plates) {
    const count = Math.floor((remaining + 1e-6) / plate);
    if (count > 0) {
      perSide.push({ plate, count });
      remaining = Math.max(0, remaining - count * plate);
    }
  }

  const sideSum = perSide.reduce((acc, p) => acc + p.plate * p.count, 0);
  const achievedWeight = Math.round((bar + sideSum * 2) * 100) / 100;
  return {
    unit,
    barWeight: bar,
    targetWeight,
    perSide,
    achievedWeight,
    remainderPerSide: Math.round(remaining * 100) / 100,
  };
}
