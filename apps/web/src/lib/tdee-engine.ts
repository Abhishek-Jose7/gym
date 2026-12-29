import type { BodyMetric, GoalType, MealLog } from "@/types/db";
import { rollingDates } from "./date";

const ACTIVITY_MULTIPLIERS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  athlete: 1.9,
} as const;

export interface MacroTargets {
  kcal_target: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export function calculateInitialTargets(input: {
  sex: "male" | "female" | "other";
  age: number;
  height_cm: number;
  weight_kg: number;
  activity_level: keyof typeof ACTIVITY_MULTIPLIERS;
  goal_type: GoalType;
  goal_rate_pct?: number;
}): MacroTargets {
  const s = input.sex === "female" ? -161 : input.sex === "male" ? 5 : -78;
  const bmr = 10 * input.weight_kg + 6.25 * input.height_cm - 5 * input.age + s;
  const tdee = bmr * ACTIVITY_MULTIPLIERS[input.activity_level];

  const defaultDelta =
    input.goal_type === "cut"
      ? -400
      : input.goal_type === "lean_bulk"
        ? 250
        : input.goal_type === "recomp"
          ? -100
          : 0;
  // ~7700 kcal/kg bodyweight -> daily delta = (rate% * weightKg * 7700) / (100 * 7)
  const delta =
    input.goal_rate_pct !== undefined
      ? Math.round((input.goal_rate_pct / 100) * input.weight_kg * 1100)
      : defaultDelta;

  const kcal = Math.max(1300, Math.round((tdee + delta) / 25) * 25);
  const proteinG = Math.round(Math.max(80, Math.min(280, input.weight_kg * 2.0)));
  const fatG = Math.round(Math.max(40, (kcal * 0.25) / 9));
  const carbsG = Math.round(Math.max(50, (kcal - proteinG * 4 - fatG * 9) / 4));

  return {
    kcal_target: kcal,
    protein_g: proteinG,
    carbs_g: carbsG,
    fat_g: fatG,
  };
}

/**
 * Computes 7-day EMA (alpha = 0.25) strictly excluding user-flagged water-weight outliers.
 */
export function computeEmaSeries(
  entries: Array<{ logical_date: string; weight_kg: number; is_outlier?: boolean }>
): Array<{ logical_date: string; weight_kg: number; ema_weight_kg: number; is_outlier?: boolean }> {
  const sorted = [...entries]
    .filter((e) => Number.isFinite(e.weight_kg) && e.weight_kg > 20)
    .sort((a, b) => a.logical_date.localeCompare(b.logical_date));

  const alpha = 0.25;
  let ema: number | null = null;

  return sorted.map((e) => {
    if (!e.is_outlier) {
      ema = ema === null ? e.weight_kg : alpha * e.weight_kg + (1 - alpha) * ema;
    }
    return {
      logical_date: e.logical_date,
      weight_kg: e.weight_kg,
      ema_weight_kg: Math.round((ema ?? e.weight_kg) * 100) / 100,
      is_outlier: e.is_outlier,
    };
  });
}

export interface AdaptiveTdeeResult {
  canAdjust: boolean;
  recommendedKcal: number;
  adjustmentKcal: number;
  estimatedTdee: number | null;
  weighInCount7d: number;
  completeNutritionDays7d: number;
  incompleteDays7d: string[];
  avgIntake7d: number | null;
  weeklyRatePct: number | null;
  reason: string;
}

/**
 * Weekly Sunday Adaptive Expenditure Engine with strict safeguards:
 *  - Pause / Sick Mode freezes all adjustments cleanly.
 *  - Mid-week goal_type switch resets `adaptiveWindowStart` so mixed targets are never averaged.
 *  - Outlier weigh-ins (creatine/high-sodium) stay visible on chart but excluded from EMA/TDEE.
 *  - Days < 60% target kcal are treated as Incomplete Days and excluded unless marked as Fasting Days.
 */
export function evaluateSundayAdaptiveTdee(input: {
  todayLogicalDate: string;
  currentKcalTarget: number;
  goalType: GoalType;
  bodyMetrics: BodyMetric[];
  mealLogs: MealLog[];
  pauseMode?: boolean;
  adaptiveWindowStart?: string | null;
}): AdaptiveTdeeResult {
  if (input.pauseMode) {
    return {
      canAdjust: false,
      recommendedKcal: input.currentKcalTarget,
      adjustmentKcal: 0,
      estimatedTdee: null,
      weighInCount7d: 0,
      completeNutritionDays7d: 0,
      incompleteDays7d: [],
      avgIntake7d: null,
      weeklyRatePct: null,
      reason: "Pause / Sick Mode is active — weekly TDEE adjustments are safely frozen.",
    };
  }

  const rawWindow = rollingDates(input.todayLogicalDate, 7);
  const windowDates = input.adaptiveWindowStart
    ? rawWindow.filter((d) => d >= input.adaptiveWindowStart!)
    : rawWindow;
  const windowSet = new Set(windowDates);

  const fastingDates = new Set(
    input.bodyMetrics.filter((b) => !b.deleted_at && b.is_fasting_day).map((b) => b.logical_date)
  );

  // Exclude flagged outlier weigh-ins from EMA math
  const nonOutlierWeighIns = input.bodyMetrics
    .filter((b) => !b.deleted_at && !b.is_outlier && b.weight_kg !== null && b.weight_kg > 20)
    .map((b) => ({ logical_date: b.logical_date, weight_kg: b.weight_kg!, is_outlier: false }));
  const emaAll = computeEmaSeries(nonOutlierWeighIns);
  const ema7d = emaAll.filter((e) => windowSet.has(e.logical_date));
  const weighInCount7d = ema7d.length;

  // Sum daily kcal, excluding incomplete days (<60% target) unless marked as Fasting Day
  const dailyKcal = new Map<string, number>();
  for (const m of input.mealLogs) {
    if (m.deleted_at || !windowSet.has(m.logical_date) || m.source === "pending_ai") continue;
    dailyKcal.set(m.logical_date, (dailyKcal.get(m.logical_date) ?? 0) + m.total_kcal);
    if (m.is_fasting_day) fastingDates.add(m.logical_date);
  }

  const threshold = input.currentKcalTarget * 0.6;
  const includedValues: number[] = [];
  const incompleteDays7d: string[] = [];

  for (const date of windowDates) {
    const kcal = dailyKcal.get(date) ?? 0;
    if (fastingDates.has(date)) {
      includedValues.push(kcal);
    } else if (kcal >= threshold) {
      includedValues.push(kcal);
    } else if (kcal > 0) {
      incompleteDays7d.push(date);
    }
  }

  const completeNutritionDays7d = includedValues.length;
  const avgIntake7d =
    includedValues.length > 0
      ? Math.round(includedValues.reduce((a, b) => a + b, 0) / includedValues.length)
      : null;

  if (weighInCount7d < 4 || completeNutritionDays7d < 5 || avgIntake7d === null) {
    const missingParts: string[] = [];
    if (weighInCount7d < 4) missingParts.push(`${weighInCount7d}/4 weigh-ins (outliers excluded)`);
    if (completeNutritionDays7d < 5) {
      missingParts.push(`${completeNutritionDays7d}/5 complete nutrition days (≥60% target)`);
    }
    return {
      canAdjust: false,
      recommendedKcal: input.currentKcalTarget,
      adjustmentKcal: 0,
      estimatedTdee: null,
      weighInCount7d,
      completeNutritionDays7d,
      incompleteDays7d,
      avgIntake7d,
      weeklyRatePct: null,
      reason: `Holding steady at ${input.currentKcalTarget} kcal — need ${missingParts.join(" and ")} since ${windowDates[0] ?? input.todayLogicalDate}.`,
    };
  }

  const prevWindowDates = new Set(rollingDates(windowDates[0], 7));
  const prevEmaEntries = emaAll.filter((e) => prevWindowDates.has(e.logical_date));

  const endEma = ema7d[ema7d.length - 1].ema_weight_kg;
  const startEma =
    prevEmaEntries.length > 0
      ? prevEmaEntries[prevEmaEntries.length - 1].ema_weight_kg
      : ema7d[0].ema_weight_kg;
  const daySpan = Math.max(
    1,
    prevEmaEntries.length > 0
      ? 7
      : Math.max(
        1,
        windowDates.indexOf(ema7d[ema7d.length - 1].logical_date) -
        windowDates.indexOf(ema7d[0].logical_date)
      )
  );

  const weeklyDeltaKg = ((endEma - startEma) / daySpan) * 7;
  const inferredDailyDeltaKcal = (weeklyDeltaKg * 7700) / 7;
  const estimatedTdee = Math.max(1200, Math.round(avgIntake7d - inferredDailyDeltaKcal));
  const weeklyRatePct = Math.round((weeklyDeltaKg / endEma) * 100 * 100) / 100;

  const desiredRatePct =
    input.goalType === "cut"
      ? -0.6
      : input.goalType === "lean_bulk"
        ? 0.25
        : input.goalType === "recomp"
          ? -0.1
          : 0.0;

  const rateErrorPct = weeklyRatePct - desiredRatePct;
  let adjustmentKcal = 0;
  let reason = "";

  if (Math.abs(rateErrorPct) < 0.15) {
    adjustmentKcal = 0;
    reason = `Right on pace (${weeklyRatePct > 0 ? "+" : ""}${weeklyRatePct}%/wk vs ${desiredRatePct}% target). Estimated TDEE is ${estimatedTdee} kcal — keep targets steady.`;
  } else {
    const rawAdj = Math.round((-rateErrorPct * 250) / 25) * 25;
    const magnitude = Math.max(50, Math.min(150, Math.abs(rawAdj)));
    adjustmentKcal = rawAdj < 0 ? -magnitude : magnitude;
    reason =
      adjustmentKcal < 0
        ? `Trend (${weeklyRatePct > 0 ? "+" : ""}${weeklyRatePct}%/wk) is ahead of your ${input.goalType.replace("_", " ")} pace. Estimated TDEE: ${estimatedTdee} kcal. Optional tweak: ${adjustmentKcal} kcal.`
        : `Trend (${weeklyRatePct > 0 ? "+" : ""}${weeklyRatePct}%/wk) is below your ${input.goalType.replace("_", " ")} pace. Estimated TDEE: ${estimatedTdee} kcal. Optional tweak: +${adjustmentKcal} kcal.`;
  }

  return {
    canAdjust: true,
    recommendedKcal: Math.max(1300, input.currentKcalTarget + adjustmentKcal),
    adjustmentKcal,
    estimatedTdee,
    weighInCount7d,
    completeNutritionDays7d,
    incompleteDays7d,
    avgIntake7d,
    weeklyRatePct,
    reason,
  };
}
