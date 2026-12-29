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

const UNILATERAL_NAME_PATTERN =
  /\b(alternate|alternating|alt\.?|single[- ]?arm|one[- ]?arm|single[- ]?leg|one[- ]?leg|unilateral|concentration|bulgarian|split squat|lunge|step[- ]?up|pistol|kickback|suitcase|bayesian|cross[- ]?body)\b/i;

const LOWER_BODY_PATTERN = /\b(leg|lunge|squat|calf|calves|glute|hamstring|quad|step[- ]?up|hip)\b/i;
const ARM_NAME_PATTERN = /\b(curl|row|press|fly|raise|extension|tricep|bicep|kickback|pullover|shrug)\b/i;

export interface ExerciseLoggingHint {
  isUnilateral: boolean;
  isPerHandWeight: boolean;
  badgeText: string | null;
  weightHeader: string;
  weightPlaceholder: string;
  repsHeader: string;
  repsPlaceholder: string;
  helperText: string | null;
}

/**
 * Single source of truth for clarifying "per hand vs total" weight and
 * "per arm/leg vs combined" reps across workout logging, calibration, and Ranks editing.
 * Matches `normalizeE1rmForRank` in `ranks.ts` (all DB lifts log 1 dumbbell; curls on bar log total bar).
 */
export function getExerciseLoggingHint(
  ex: {
    name?: string;
    load_type: LoadType;
    is_unilateral?: boolean;
    primary_muscle?: string;
    metric_schema?: string;
  },
  unit: UnitSystem
): ExerciseLoggingHint {
  const n = ex.name ?? "";
  const isUnilateral = Boolean(ex.is_unilateral || UNILATERAL_NAME_PATTERN.test(n));
  const isDumbbell = ex.load_type === "dumbbell";
  const isLower =
    LOWER_BODY_PATTERN.test(n) ||
    ["quads", "hamstrings", "glutes", "adductors", "calves"].includes(ex.primary_muscle ?? "");
  const isArm = !isLower && (ARM_NAME_PATTERN.test(n) || ["biceps", "triceps", "forearms", "front_delts", "side_delts", "rear_delts"].includes(ex.primary_muscle ?? ""));
  const sideWord = isLower ? "leg" : isArm ? "arm" : "side";

  if (ex.metric_schema === "duration_sec") {
    return {
      isUnilateral,
      isPerHandWeight: false,
      badgeText: isUnilateral ? "Per side" : null,
      weightHeader: "Sec",
      weightPlaceholder: "sec",
      repsHeader: "—",
      repsPlaceholder: "hold",
      helperText: isUnilateral ? `Hold time per ${sideWord}` : null,
    };
  }

  if (ex.metric_schema === "reps_only" || ex.load_type === "bodyweight") {
    return {
      isUnilateral,
      isPerHandWeight: false,
      badgeText: isUnilateral ? `Per ${sideWord}` : null,
      weightHeader: "BW",
      weightPlaceholder: "BW",
      repsHeader: isUnilateral ? `Reps/${sideWord}` : "Reps",
      repsPlaceholder: isUnilateral ? `per ${sideWord}` : "0",
      helperText: isUnilateral
        ? `Enter reps for 1 ${sideWord} (e.g. 10 each ${sideWord} = enter 10)`
        : null,
    };
  }

  if (ex.load_type === "weighted_bw") {
    return {
      isUnilateral,
      isPerHandWeight: false,
      badgeText: "+Added",
      weightHeader: `+${unit}`,
      weightPlaceholder: `+${unit}`,
      repsHeader: isUnilateral ? `Reps/${sideWord}` : "Reps",
      repsPlaceholder: isUnilateral ? `/${sideWord}` : "0",
      helperText: isUnilateral
        ? `Extra weight added · reps per ${sideWord}`
        : "Extra weight added on top of bodyweight",
    };
  }

  if (ex.load_type === "assisted") {
    return {
      isUnilateral,
      isPerHandWeight: false,
      badgeText: "Assist (−)",
      weightHeader: `Assist ${unit}`,
      weightPlaceholder: "assist",
      repsHeader: "Reps",
      repsPlaceholder: "0",
      helperText: "Counterweight pin setting (lower number = stronger)",
    };
  }

  if (isDumbbell && isUnilateral) {
    return {
      isUnilateral: true,
      isPerHandWeight: true,
      badgeText: `Per hand · /${sideWord}`,
      weightHeader: `${unit}/hand`,
      weightPlaceholder: `${unit}/hand`,
      repsHeader: `Reps/${sideWord}`,
      repsPlaceholder: `/${sideWord}`,
      helperText: `1 dumbbell weight · reps per ${sideWord} (e.g. 10 each ${sideWord} = enter 10)`,
    };
  }

  if (isDumbbell) {
    return {
      isUnilateral: false,
      isPerHandWeight: true,
      badgeText: "Per hand",
      weightHeader: `${unit}/hand`,
      weightPlaceholder: `${unit}/hand`,
      repsHeader: "Reps",
      repsPlaceholder: "0",
      helperText: `Weight of 1 dumbbell (e.g. two 12 ${unit} dumbbells = enter 12)`,
    };
  }

  if (isUnilateral) {
    return {
      isUnilateral: true,
      isPerHandWeight: false,
      badgeText: `Per ${sideWord}`,
      weightHeader: unit,
      weightPlaceholder: unit,
      repsHeader: `Reps/${sideWord}`,
      repsPlaceholder: `/${sideWord}`,
      helperText: `Weight & reps for 1 ${sideWord} (e.g. 10 each ${sideWord} = enter 10)`,
    };
  }

  if (ex.load_type === "barbell" && /curl/i.test(n)) {
    return {
      isUnilateral: false,
      isPerHandWeight: false,
      badgeText: null,
      weightHeader: unit,
      weightPlaceholder: unit,
      repsHeader: "Reps",
      repsPlaceholder: "0",
      helperText: "Total weight including the bar",
    };
  }

  return {
    isUnilateral: false,
    isPerHandWeight: false,
    badgeText: null,
    weightHeader: unit,
    weightPlaceholder: unit,
    repsHeader: "Reps",
    repsPlaceholder: "0",
    helperText: null,
  };
}
