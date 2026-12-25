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

/**
 * Calculates initial TDEE and hypertrophy macro split via Mifflin-St Jeor.
 */
export function calculateInitialTargets(input: {
  sex: "male" | "female" | "other";
  age: number;
  height_cm: number;
  weight_kg: number;
  activity_level: keyof typeof ACTIVITY_MULTIPLIERS;
  goal_type: GoalType;
}): MacroTargets {
  const s = input.sex === "female" ? -161 : input.sex === "male" ? 5 : -78;
  const bmr = 10 * input.weight_kg + 6.25 * input.height_cm - 5 * input.age + s;
  const tdee = bmr * ACTIVITY_MULTIPLIERS[input.activity_level];

  const delta =
    input.goal_type === "cut"
      ? -400
      : input.goal_type === "lean_bulk"
        ? 250
        : input.goal_type === "recomp"
          ? -100
          : 0;

  const kcal = Math.max(1300, Math.round((tdee + delta) / 25) * 25);
  // High-protein hypertrophy baseline: ~2.0 g/kg (clamped safely)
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
 * Computes 7-day Exponential Moving Average (alpha = 2 / (7 + 1) = 0.25) over sorted weigh-ins.
 */
export function computeEmaSeries(
  entries: Array<{ logical_date: string; weight_kg: number }>
): Array<{ logical_date: string; weight_kg: number; ema_weight_kg: number }> {
  const sorted = [...entries]
    .filter((e) => Number.isFinite(e.weight_kg) && e.weight_kg > 20)
    .sort((a, b) => a.logical_date.localeCompare(b.logical_date));

  const alpha = 0.25;
  let ema: number | null = null;

  return sorted.map((e) => {
    ema = ema === null ? e.weight_kg : alpha * e.weight_kg + (1 - alpha) * ema;
    return {
      logical_date: e.logical_date,
      weight_kg: e.weight_kg,
      ema_weight_kg: Math.round(ema * 100) / 100,
    };
  });
}

export interface AdaptiveTdeeResult {
  canAdjust: boolean;
  recommendedKcal: number;
  adjustmentKcal: number; // Clamped to ±50..±150 kcal (or 0 if holding steady)
  estimatedTdee: number | null;
  weighInCount7d: number;
  completeNutritionDays7d: number;
  avgIntake7d: number | null;
  weeklyRatePct: number | null; // % bodyweight change/week
  reason: string;
}

/**
 * Weekly Sunday Adaptive Expenditure Engine with strict PRD Section 8.5 minimum-data guardrails:
 *   ONLY executes when the trailing 7-day window contains:
 *     - >= 4 weigh-ins
 *     - >= 5 complete nutrition days (days with >= 60% of target calories logged)
 *   Otherwise holds targets steady and explains exactly why.
 */
export function evaluateSundayAdaptiveTdee(input: {
  todayLogicalDate: string;
  currentKcalTarget: number;
  goalType: GoalType;
  bodyMetrics: BodyMetric[];
  mealLogs: MealLog[];
}): AdaptiveTdeeResult {
  const windowDates = rollingDates(input.todayLogicalDate, 7);
  const windowSet = new Set(windowDates);

  // 1. Count valid weigh-ins in trailing 7-day window
  const allWeighIns = input.bodyMetrics
    .filter((b) => !b.deleted_at && b.weight_kg !== null && b.weight_kg > 20)
    .map((b) => ({ logical_date: b.logical_date, weight_kg: b.weight_kg! }));
  const emaAll = computeEmaSeries(allWeighIns);
  const ema7d = emaAll.filter((e) => windowSet.has(e.logical_date));
  const weighInCount7d = ema7d.length;

  // 2. Sum calories per day and count complete days (>= 60% of target)
  const dailyKcal = new Map<string, number>();
  for (const m of input.mealLogs) {
    if (m.deleted_at || !windowSet.has(m.logical_date)) continue;
    dailyKcal.set(m.logical_date, (dailyKcal.get(m.logical_date) ?? 0) + m.total_kcal);
  }
  const threshold = input.currentKcalTarget * 0.6;
  const completeDays = Array.from(dailyKcal.values()).filter((k) => k >= threshold);
  const completeNutritionDays7d = completeDays.length;
  const avgIntake7d =
    completeDays.length > 0
      ? Math.round(completeDays.reduce((a, b) => a + b, 0) / completeDays.length)
      : null;

  // Minimum-data guardrail (PRD Section 8.5)
  if (weighInCount7d < 4 || completeNutritionDays7d < 5 || avgIntake7d === null) {
    const missingParts: string[] = [];
    if (weighInCount7d < 4) missingParts.push(`${weighInCount7d}/4 weigh-ins`);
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
      avgIntake7d,
      weeklyRatePct: null,
      reason: `Holding target steady at ${input.currentKcalTarget} kcal to prevent skew — need ${missingParts.join(" and ")} in the trailing 7 days.`,
    };
  }

  // 3. Compare EMA trend across trailing window (use prior week EMA if available for better slope)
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
      : Math.max(1, windowDates.indexOf(ema7d[ema7d.length - 1].logical_date) - windowDates.indexOf(ema7d[0].logical_date))
  );

  const weeklyDeltaKg = ((endEma - startEma) / daySpan) * 7;
  // ~7700 kcal per kg body tissue change
  const inferredDailyDeltaKcal = (weeklyDeltaKg * 7700) / 7;
  const estimatedTdee = Math.max(1200, Math.round(avgIntake7d - inferredDailyDeltaKcal));
  const weeklyRatePct = Math.round(((weeklyDeltaKg / endEma) * 100) * 100) / 100;

  // Target weekly % bodyweight change by goal
  const desiredRatePct =
    input.goalType === "cut"
      ? -0.6
      : input.goalType === "lean_bulk"
        ? 0.25
        : input.goalType === "recomp"
          ? -0.1
          : 0.0;

  const rateErrorPct = weeklyRatePct - desiredRatePct; // >0 means gaining too fast / losing too slow

  let adjustmentKcal = 0;
  let reason = "";

  if (Math.abs(rateErrorPct) < 0.15) {
    adjustmentKcal = 0;
    reason = `Right on pace (${weeklyRatePct > 0 ? "+" : ""}${weeklyRatePct}%/wk vs ${desiredRatePct}% target). Estimated TDEE is ${estimatedTdee} kcal — keep targets steady.`;
  } else {
    // Convert error into a clamped ±50 to ±150 kcal nudge
    const rawAdj = Math.round((-rateErrorPct * 250) / 25) * 25;
    const magnitude = Math.max(50, Math.min(150, Math.abs(rawAdj)));
    adjustmentKcal = rawAdj < 0 ? -magnitude : magnitude;
    reason =
      adjustmentKcal < 0
        ? `EMA trend (${weeklyRatePct > 0 ? "+" : ""}${weeklyRatePct}%/wk) is slightly ahead of your ${input.goalType.replace("_", " ")} goal. Estimated TDEE: ${estimatedTdee} kcal. Suggesting ${adjustmentKcal} kcal.`
        : `EMA trend (${weeklyRatePct > 0 ? "+" : ""}${weeklyRatePct}%/wk) is below your ${input.goalType.replace("_", " ")} pace. Estimated TDEE: ${estimatedTdee} kcal. Suggesting +${adjustmentKcal} kcal.`;
  }

  return {
    canAdjust: true,
    recommendedKcal: Math.max(1300, input.currentKcalTarget + adjustmentKcal),
    adjustmentKcal,
    estimatedTdee,
    weighInCount7d,
    completeNutritionDays7d,
    avgIntake7d,
    weeklyRatePct,
    reason,
  };
}
