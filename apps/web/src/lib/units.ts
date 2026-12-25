import type { LoadType, UnitSystem } from "@/types/db";

export const KG_TO_LB = 2.2046226218;

/**
 * Converts canonical kg into display unit with gym-friendly rounding
 * (0.5 kg increments or 1.0 lb increments) so switching units mid-program
 * never produces awkward `132.277 lb` decimals.
 */
export function kgToDisplay(kg: number, unit: UnitSystem): number {
  if (!Number.isFinite(kg)) return 0;
  if (unit === "kg") {
    return Math.round(kg * 2) / 2;
  }
  return Math.round(kg * KG_TO_LB);
}

/**
 * Converts user-entered display weight into canonical kg stored in Dexie/Supabase.
 */
export function displayToKg(value: number, unit: UnitSystem): number {
  if (!Number.isFinite(value)) return 0;
  if (unit === "kg") return Math.round(value * 1000) / 1000;
  return Math.round((value / KG_TO_LB) * 1000) / 1000;
}

export function formatWeight(kg: number, unit: UnitSystem): string {
  const val = kgToDisplay(kg, unit);
  return Number.isInteger(val) ? `${val}` : val.toFixed(1);
}

export function formatWeightWithUnit(kg: number, unit: UnitSystem): string {
  return `${formatWeight(kg, unit)} ${unit}`;
}

/**
 * Computes effective load lifted (in canonical kg) handling bodyweight,
 * weighted bodyweight, and assisted counterweight movements accurately.
 */
export function effectiveLoadKg(
  loadType: LoadType,
  weightKg: number,
  addedWeightKg: number,
  bodyWeightKg: number
): number {
  const safeBw = bodyWeightKg > 20 ? bodyWeightKg : 75;
  switch (loadType) {
    case "bodyweight":
      return safeBw;
    case "weighted_bw":
      return Math.max(0, safeBw + (addedWeightKg || weightKg || 0));
    case "assisted":
      // Inverse relationship: less counterweight = MORE strength / MORE effective load!
      return Math.max(1, safeBw - Math.max(0, weightKg));
    default:
      return Math.max(0, weightKg);
  }
}

/**
 * Epley Estimated 1RM formula. Returns load directly for 1-rep sets.
 */
export function estimate1RM(effectiveKg: number, reps: number): number {
  if (effectiveKg <= 0 || reps <= 0) return 0;
  if (reps === 1) return effectiveKg;
  return Math.round(effectiveKg * (1 + reps / 30) * 10) / 10;
}
