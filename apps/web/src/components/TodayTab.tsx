"use client";

import { useMemo, useRef, useState } from "react";
import {
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Flame,
  Info,
  Loader2,
  MessageSquare,
  Minus,
  Mountain,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Settings,
  Share2,
  Target,
  Trash2,
  Trophy,
  Upload,
  Utensils,
  X,
} from "lucide-react";
import { parseActivityScreenshot } from "@/lib/ai-client";
import {
  ACTIVITY_OPTIONS,
  estimateActivityKcal,
  estimateDistanceKcal,
  estimateStepsKcal,
  getActivityMeta,
} from "@/lib/activity";
import type { BadgeStatus } from "@/lib/badges";
import { addDays, parseLogicalDate } from "@/lib/date";
import { compressImageForAi } from "@/lib/image";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import type { ReevalStatus } from "@/lib/reevaluation";
import { ALL_MEAL_SLOTS } from "@/lib/reminders";
import { TRAINING_GOALS, type SuggestedGoalWorkout, type TrainingGoalId } from "@/lib/training-goals";
import { formatWeightWithUnit } from "@/lib/units";
import { ActivityStoryModal } from "./ActivityStoryModal";
import { BadgesModal } from "./BadgesModal";
import { CalendarModal } from "./CalendarModal";
import { GoalFocusModal } from "./GoalFocusModal";
import { SwUpdateBanner } from "./SwUpdateBanner";
import type {
  ActivityEntry,
  ActivityKind,
  BodyMetric,
  Exercise,
  MealItem,
  MealLog,
  MealSlot,
  MuscleGroup,
  Routine,
  UserProfile,
  WorkoutSession,
  WorkoutSet,
} from "@/types/db";

export interface DailyHistoryRow {
  date: string;
  mealCount: number;
  totalKcal: number;
  totalProtein: number;
  workoutCount: number;
  totalSets: number;
  workoutNames: string[];
  waterMl: number;
  weightKg: number | null;
  isFastingDay: boolean;
  isRestDay: boolean;
  isIncomplete: boolean;
}

export interface WeeklyTrainingInsights {
  volumeDisplay: number;
  setsThisWeek: number;
  prsThisWeek: number;
  deltaPct: number | null;
}

interface TodayTabProps {
  profile: UserProfile;
  todayLogicalDate: string;
  selectedDate: string;
  onSelectDate: (date: string) => void;
  selectedMetric: BodyMetric | undefined;
  selectedMeals: MealLog[];
  mealItemsByLogId: Map<string, MealItem[]>;
  selectedWorkouts: WorkoutSession[];
  allSets: WorkoutSet[];
  dayHistory: DailyHistoryRow[];
  mealDates: Set<string>;
  workoutDates: Set<string>;
  restDates: Set<string>;
  routines: Routine[];
  weeklyTrainingInsights: WeeklyTrainingInsights;
  savedStaples: MealLog[];
  activeSession: WorkoutSession | undefined;
  swUpdateReady: boolean;
  onReloadSw: () => void;
  onOpenSettings: () => void;
  onAddWater: (date: string, deltaMl?: number) => void;
  onToggleCreatine: (date: string) => void;
  onQuickWeighIn: (displayWeight: number, date: string) => void;
  onUpdateSteps: (date: string, steps: number) => void;
  onAddActivity: (date: string, entry: Omit<ActivityEntry, "id">) => Promise<void>;
  onDeleteActivity: (date: string, entryId: string) => Promise<void>;
  onStartWorkoutPicker: () => void;
  onResumeWorkout: () => void;
  onOpenCapture: (mode: "photo" | "barcode" | "text" | "search" | "staples") => void;
  onOpenFillMacros: () => void;
  onRetryPendingMeal: (meal: MealLog) => Promise<void>;
  onDeleteMeal: (mealId: string) => Promise<void>;
  onEditMeal: (meal: MealLog) => Promise<void>;
  onUpdateMealSlot: (meal: MealLog, nextSlot: MealSlot) => Promise<void>;
  onScaleMealFinished: (meal: MealLog, pct: 50 | 75 | 100) => Promise<void>;
  onEditWorkout: (session: WorkoutSession) => void;
  onDeleteWorkout: (session: WorkoutSession) => Promise<void>;
  onToggleFastingDay: (date: string) => Promise<void>;
  onToggleRestDay: (date: string) => Promise<void>;
  onRelogStaple: (staple: MealLog) => Promise<void>;
  hasLoggedWeight: boolean;
  latestBodyWeightKg: number;
  online: boolean;
  weeklyWorkoutsDone: number;
  weeklyGoalStreak: number;
  badges?: BadgeStatus[];
  exercises?: Exercise[];
  sessions?: WorkoutSession[];
  recovery?: Record<MuscleGroup, MuscleRecoveryStatus>;
  muscleScores?: Partial<Record<MuscleGroup, number>>;
  onSaveGoals?: (goalIds: TrainingGoalId[]) => Promise<void>;
  onStartSuggestedWorkout?: (workout: SuggestedGoalWorkout) => Promise<void>;
  reevalStatus?: ReevalStatus;
  onStartReeval?: () => void;
  onSnoozeReeval?: () => void;
  onStatusMessage?: (msg: string) => void;
}

function formatDayHeading(logicalDate: string, today: string): string {
  if (logicalDate === today) return "Today";
  if (logicalDate === addDays(today, -1)) return "Yesterday";
  return parseLogicalDate(logicalDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatDateSubtitle(logicalDate: string): string {
  return parseLogicalDate(logicalDate).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const SLOT_COLORS: Record<string, string> = {
  breakfast: "var(--amber)",
  lunch: "var(--accent)",
  dinner: "var(--blue)",
  snack: "var(--ink-2)",
  pre_workout: "var(--accent)",
  post_workout: "var(--blue)",
};

const RING_SIZE = 114;
const RING_STROKE = 9;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function TodayTab({
  profile,
  todayLogicalDate,
  selectedDate,
  onSelectDate,
  selectedMetric,
  selectedMeals,
  mealItemsByLogId,
  selectedWorkouts,
  allSets,
  dayHistory,
  mealDates,
  workoutDates,
  restDates,
  routines,
  weeklyTrainingInsights,
  savedStaples,
  activeSession,
  swUpdateReady,
  onReloadSw,
  onOpenSettings,
  onAddWater,
  onToggleCreatine,
  onQuickWeighIn,
  onAddActivity,
  onDeleteActivity,
  onStartWorkoutPicker,
  onResumeWorkout,
  onOpenCapture,
  onOpenFillMacros,
  onRetryPendingMeal,
  onDeleteMeal,
  onEditMeal,
  onUpdateMealSlot,
  onScaleMealFinished,
  onEditWorkout,
  onDeleteWorkout,
  onToggleFastingDay,
  onToggleRestDay,
  onRelogStaple,
  hasLoggedWeight,
  latestBodyWeightKg,
  online,
  weeklyWorkoutsDone,
  weeklyGoalStreak,
  badges = [],
  exercises = [],
  sessions = [],
  recovery,
  muscleScores,
  onSaveGoals,
  onStartSuggestedWorkout,
  reevalStatus,
  onStartReeval,
  onSnoozeReeval,
  onStatusMessage,
}: TodayTabProps) {
  const hideCalories = Boolean(profile.hide_exact_calories);
  const isToday = selectedDate === todayLogicalDate;
  const showCreatine = Boolean(profile.track_creatine || selectedMetric?.creatine_taken);

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [badgesOpen, setBadgesOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);

  const activeGoalLabels = useMemo(() => {
    const ids = profile.training_goals ?? [];
    return TRAINING_GOALS.filter((g) => ids.includes(g.id)).map((g) => g.shortLabel);
  }, [profile.training_goals]);
  const [nutritionModalOpen, setNutritionModalOpen] = useState(false);
  const [trainingExpanded, setTrainingExpanded] = useState(false);
  const [fastingInfoOpen, setFastingInfoOpen] = useState(false);
  const [weighOpen, setWeighOpen] = useState(false);
  const [weighVal, setWeighVal] = useState("");
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityKind, setActivityKind] = useState<ActivityKind>("steps");
  const [activityTitle, setActivityTitle] = useState("");
  const [activitySteps, setActivitySteps] = useState("");
  const [activityMin, setActivityMin] = useState("30");
  const [activityKm, setActivityKm] = useState("");
  const [activityElev, setActivityElev] = useState("");
  const [activityPace, setActivityPace] = useState("");
  const [activityHr, setActivityHr] = useState("");
  const [activityKcalOverride, setActivityKcalOverride] = useState<number | null>(null);
  const [activitySource, setActivitySource] = useState<string | null>(null);
  const [parsingScreenshot, setParsingScreenshot] = useState(false);
  const [storyActivity, setStoryActivity] = useState<ActivityEntry | null>(null);
  const activityShotRef = useRef<HTMLInputElement>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);

  const totals = useMemo(
    () =>
      selectedMeals.reduce(
        (acc, m) => {
          if (m.source === "pending_ai") return acc;
          return {
            kcal: acc.kcal + m.total_kcal,
            p: acc.p + m.protein_g,
            c: acc.c + m.carbs_g,
            f: acc.f + m.fat_g,
            fib: acc.fib + (m.fiber_g ?? 0),
          };
        },
        { kcal: 0, p: 0, c: 0, f: 0, fib: 0 }
      ),
    [selectedMeals]
  );

  // Meal distribution across slots (compact Nutrition Insights)
  const slotDistribution = useMemo(() => {
    const map = new Map<string, { slot: string; kcal: number; protein: number; count: number }>();
    for (const m of selectedMeals) {
      if (m.source === "pending_ai") continue;
      const cur = map.get(m.meal_slot) ?? { slot: m.meal_slot, kcal: 0, protein: 0, count: 0 };
      cur.kcal += m.total_kcal;
      cur.protein += m.protein_g;
      cur.count++;
      map.set(m.meal_slot, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.kcal - a.kcal);
  }, [selectedMeals]);

  const scheduledWeekdays = useMemo(() => {
    const s = new Set<number>();
    for (const r of routines) {
      if (!r.deleted_at && r.day_of_week !== null && r.day_of_week !== undefined) {
        s.add(r.day_of_week);
      }
    }
    return s;
  }, [routines]);

  const weekDays = useMemo(() => {
    const anchor = parseLogicalDate(todayLogicalDate);
    const offsetToMon = (anchor.getDay() + 6) % 7;
    const monday = addDays(todayLogicalDate, -offsetToMon);
    return WEEKDAY_LETTERS.map((label, i) => {
      const iso = addDays(monday, i);
      const jsDay = parseLogicalDate(iso).getDay();
      const done = workoutDates.has(iso);
      const markedRest = restDates.has(iso);
      const isDayToday = iso === todayLogicalDate;
      const isPast = iso < todayLogicalDate;
      const isFuture = iso > todayLogicalDate;
      const isScheduled = scheduledWeekdays.size > 0 ? scheduledWeekdays.has(jsDay) : true;
      const hasActive = isDayToday && Boolean(activeSession);

      let state: "done" | "active" | "away" | "missed" | "rest" | "today" | "upcoming" = "upcoming";
      if (done) state = "done";
      else if (markedRest) state = "away";
      else if (hasActive) state = "active";
      else if (isDayToday) state = "today";
      else if (isPast && isScheduled) state = scheduledWeekdays.size > 0 ? "missed" : "rest";
      else if (isPast) state = "rest";
      else if (isFuture && !isScheduled && scheduledWeekdays.size > 0) state = "rest";

      return {
        label,
        iso,
        state,
        done,
        isToday: isDayToday,
        isSelected: iso === selectedDate,
        isFuture,
      };
    });
  }, [todayLogicalDate, selectedDate, workoutDates, restDates, scheduledWeekdays, activeSession]);

  const kcalTarget = Math.max(100, profile.kcal_target);
  const remainingKcal = Math.round(kcalTarget - totals.kcal);
  const isOver = remainingKcal < 0;
  const kcalRatio = Math.min(1, totals.kcal / kcalTarget);
  const proteinTargetG = Math.max(1, Math.round(profile.protein_g));
  const proteinEatenG = Math.round(totals.p);
  const proteinLeftG = proteinTargetG - proteinEatenG;
  const proteinRatio = Math.min(1, totals.p / proteinTargetG);
  const carbsRatio = Math.min(1, totals.c / Math.max(1, profile.carbs_g));
  const fatRatio = Math.min(1, totals.f / Math.max(1, profile.fat_g));
  const isIncompleteDay = totals.kcal > 0 && totals.kcal < kcalTarget * 0.6;
  const activityLog = selectedMetric?.activity_log ?? [];

  const ringRatio = hideCalories ? proteinRatio : kcalRatio;
  const ringOffset = RING_CIRCUMFERENCE * (1 - ringRatio);
  const ringColor = hideCalories
    ? "var(--accent)"
    : isOver
      ? "var(--amber)"
      : "var(--ink)";

  const waterLiters = (selectedMetric?.water_ml ?? 0) / 1000;
  const weeklyGoal = Math.max(1, profile.weekly_goal_workouts ?? 4);
  const goalPct = Math.round((weeklyWorkoutsDone / weeklyGoal) * 100);
  const selectedIsRest = Boolean(selectedMetric?.is_rest_day);

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto text-[var(--ink)] space-y-4">
      {/* Header */}
      <header className="flex items-start justify-between pt-2 pb-1 px-0.5">
        <div>
          <button
            type="button"
            onClick={() => setCalendarOpen(true)}
            className="flex items-center gap-1.5 text-left group"
          >
            <h1 className="text-[30px] font-bold tracking-tight leading-none">
              {formatDayHeading(selectedDate, todayLogicalDate)}
            </h1>
            <ChevronDown className="w-5 h-5 text-[var(--ink-3)] mt-1 group-hover:text-[var(--ink)] transition-colors" />
          </button>
          <button
            type="button"
            onClick={() => setCalendarOpen(true)}
            className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-3)] hover:text-[var(--ink-2)] transition-colors"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{formatDateSubtitle(selectedDate)}</span>
            {!online && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--amber)]">Offline</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <div className="flex items-center rounded-full ui-card p-0.5">
            <button
              type="button"
              aria-label="Previous day"
              onClick={() => onSelectDate(addDays(selectedDate, -1))}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next day"
              disabled={isToday}
              onClick={() => onSelectDate(addDays(selectedDate, 1))}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] disabled:opacity-25 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setBadgesOpen(true)}
            aria-label="Open badges"
            className="h-9 px-2.5 rounded-full ui-card flex items-center gap-1.5 text-xs font-semibold tabular-nums text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <Trophy className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span>
              {badges.filter((b) => b.unlocked).length}/{badges.length}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="w-9 h-9 rounded-full ui-card flex items-center justify-center text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {isToday && swUpdateReady && !activeSession && (
        <SwUpdateBanner visible={true} onReload={onReloadSw} />
      )}

      {/* Compact Dashboard Goal Button (multi-select training focus + tailored workouts) */}
      <button
        type="button"
        onClick={() => setGoalOpen(true)}
        className="w-full px-3.5 py-2.5 rounded-2xl ui-card flex items-center justify-between gap-2 text-left hover:bg-[var(--surface-2)] transition"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-full bg-[var(--accent-bg)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Target className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold truncate">
              {activeGoalLabels.length === 0
                ? "Set your training goal"
                : `Goal: ${activeGoalLabels[0]}${activeGoalLabels.length > 1 ? ` +${activeGoalLabels.length - 1}` : ""}`}
            </div>
            <div className="text-[10px] text-[var(--ink-3)] truncate">
              {activeGoalLabels.length === 0
                ? "Aesthetic, strength, size or multiple — get tailored workouts"
                : "Tap to switch goals or launch a suggested workout"}
            </div>
          </div>
        </div>
        <ChevronRight className="w-4 h-4 text-[var(--ink-3)] shrink-0" />
      </button>

      {isToday && reevalStatus?.due && !activeSession && (
        <section className="rounded-2xl ui-card p-3.5 border border-[var(--accent)]/40 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[var(--accent)]">Monthly Check-In Ready</div>
            <p className="text-[11px] text-[var(--ink-2)] mt-0.5 leading-snug">
              Test top sets on {reevalStatus.suggestedLifts.length} of your regular lifts to update your real ranks.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onSnoozeReeval && (
              <button
                type="button"
                onClick={onSnoozeReeval}
                className="px-2.5 py-1.5 rounded-lg ui-subtle text-[10px] font-semibold text-[var(--ink-2)]"
              >
                Later
              </button>
            )}
            {onStartReeval && (
              <button
                type="button"
                onClick={onStartReeval}
                className="px-3 py-1.5 rounded-lg btn-electric text-[11px] font-bold"
              >
                Start
              </button>
            )}
          </div>
        </section>
      )}

      {/* Hero Nutrition + Hydration Glass Card (tap ring for detailed breakdown!) */}
      <section className="rounded-[26px] ui-card p-5 space-y-4">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setNutritionModalOpen(true)}
            aria-label="Open detailed nutrition breakdown"
            className="relative shrink-0 rounded-full active:scale-95 transition-transform focus:outline-none focus:ring-2 focus:ring-[var(--ink)]/40"
            style={{ width: RING_SIZE, height: RING_SIZE }}
          >
            <svg width={RING_SIZE} height={RING_SIZE} className="-rotate-90" aria-hidden="true">
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="var(--surface-2)"
                strokeWidth={RING_STROKE}
              />
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke={ringColor}
                strokeWidth={RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center tabular-nums">
              {!hideCalories ? (
                <>
                  <span className="text-[22px] font-bold tracking-tight leading-none">
                    {Math.abs(remainingKcal).toLocaleString()}
                  </span>
                  <span
                    className={`text-[10px] font-medium mt-1 ${isOver ? "text-[var(--amber)]" : "text-[var(--ink-3)]"
                      }`}
                  >
                    {isOver ? "est. over · tap" : "est. left · tap"}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[21px] font-bold tracking-tight leading-none">
                    {Math.round(totals.p)}g
                  </span>
                  <span className="text-[10px] font-medium text-[var(--ink-3)] mt-1">
                    protein
                  </span>
                </>
              )}
            </div>
          </button>

          <div className="flex-1 min-w-0 space-y-2.5">
            {!hideCalories ? (
              <div className="flex items-baseline justify-between text-[11px] text-[var(--ink-3)] tabular-nums">
                <span>
                  <strong className="text-[var(--ink)] font-semibold">
                    ~{Math.round(totals.kcal).toLocaleString()}
                  </strong>{" "}
                  est. eaten ({Math.round(kcalRatio * 100)}%)
                </span>
                <span>~{kcalTarget.toLocaleString()} est. goal</span>
              </div>
            ) : (
              <div className="flex items-baseline justify-between text-xs tabular-nums">
                <span className="font-semibold text-[var(--ink)]">
                  {profile.pause_mode ? "Paused" : `${weeklyGoalStreak}-week streak`}
                </span>
                <span className="text-[var(--ink-3)]">{weeklyWorkoutsDone} sessions</span>
              </div>
            )}

            <MacroBar
              label="Protein"
              value={proteinEatenG}
              target={proteinTargetG}
              ratio={proteinRatio}
              color="var(--accent)"
            />

            {!hideCalories && (
              <>
                <MacroBar
                  label="Carbs"
                  value={totals.c}
                  target={profile.carbs_g}
                  ratio={carbsRatio}
                  color="var(--blue)"
                />
                <MacroBar
                  label="Fat"
                  value={totals.f}
                  target={profile.fat_g}
                  ratio={fatRatio}
                  color="var(--amber)"
                />
              </>
            )}
          </div>
        </div>

        {/* Compact Nutrition Insights Strip: protein remaining + clearly labeled meal calorie split */}
        <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span
              className={
                proteinLeftG <= 0 ? "text-[var(--accent)] font-semibold" : "text-[var(--ink-2)] font-medium"
              }
            >
              {proteinLeftG > 0
                ? `~${proteinLeftG}g est. protein left${isToday ? " today" : ""}`
                : proteinLeftG === 0
                  ? "Est. protein goal hit"
                  : `Est. protein goal hit (+${Math.abs(proteinLeftG)}g)`}
            </span>
            <span className="text-[10px] text-[var(--ink-3)]">Estimated</span>
          </div>

          {!hideCalories && slotDistribution.length > 0 && totals.kcal > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
                <span className="font-medium uppercase tracking-wider">Calories by meal</span>
                <button
                  type="button"
                  onClick={() => setNutritionModalOpen(true)}
                  className="hover:text-[var(--ink)] font-medium"
                >
                  Meal split ›
                </button>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--surface-2)] overflow-hidden flex gap-px">
                {slotDistribution.map((sl) => (
                  <div
                    key={sl.slot}
                    title={`${sl.slot.replace("_", " ")}: ${Math.round(sl.kcal)} kcal`}
                    style={{
                      width: `${Math.max(4, (sl.kcal / totals.kcal) * 100)}%`,
                      backgroundColor: SLOT_COLORS[sl.slot] ?? "var(--ink-3)",
                    }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-[var(--ink-3)] tabular-nums">
                {slotDistribution.map((sl) => (
                  <span key={sl.slot} className="inline-flex items-center gap-1 capitalize">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: SLOT_COLORS[sl.slot] ?? "var(--ink-3)" }}
                    />
                    {sl.slot.replace("_", " ")} {Math.round((sl.kcal / totals.kcal) * 100)}%
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Inline Water Bar directly inside top card */}
        <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[var(--blue-bg)] text-[var(--blue)] flex items-center justify-center shrink-0">
              <Droplets className="w-4 h-4" />
            </span>
            <div className="tabular-nums leading-tight">
              <div className="text-[11px] font-medium text-[var(--ink-3)]">Water</div>
              <div className="text-sm font-semibold text-[var(--ink)]">{waterLiters.toFixed(2)} L</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={(selectedMetric?.water_ml ?? 0) <= 0}
              onClick={() => onAddWater(selectedDate, -250)}
              aria-label="Remove 250 ml water"
              className="w-8 h-8 rounded-full ui-subtle text-[var(--ink-2)] hover:text-[var(--ink)] flex items-center justify-center active:scale-95 transition disabled:opacity-35"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={2.5} />
            </button>
            <button
              type="button"
              onClick={() => onAddWater(selectedDate, 250)}
              className="px-3.5 py-2 rounded-full ui-subtle hover:bg-[var(--blue-bg)] text-xs font-semibold text-[var(--blue)] flex items-center gap-1 active:scale-95 transition"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              250 ml
            </button>
          </div>
        </div>

        {/* Clearer Fasting / Low-calorie day explanation */}
        {!hideCalories && isIncompleteDay && (
          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[var(--ink-2)] truncate">
                  {selectedMetric?.is_fasting_day
                    ? "Fasting day · counted in weekly average"
                    : "Low calories logged today"}
                </span>
                <button
                  type="button"
                  onClick={() => setFastingInfoOpen((v) => !v)}
                  aria-label="Explain fasting and weekly average"
                  className="text-[var(--ink-3)] hover:text-[var(--ink)] shrink-0"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => void onToggleFastingDay(selectedDate)}
                className="shrink-0 font-semibold text-[var(--ink)] hover:underline underline-offset-2"
              >
                {selectedMetric?.is_fasting_day ? "Undo" : "Mark fasting"}
              </button>
            </div>
            {fastingInfoOpen && (
              <p className="text-[11px] text-[var(--ink-3)] bg-[var(--surface-2)] rounded-xl p-2.5 leading-relaxed">
                Your weekly calorie check-in ignores days under 60% of your goal so forgetting to log dinner doesn&apos;t throw off your target. Tap <strong>Mark fasting</strong> if you intentionally ate very lightly today.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Quick Log 4-Tile Strip (Today only) */}
      {isToday && (
        <section className="grid grid-cols-4 gap-2.5" aria-label="Quick log meal">
          {[
            { label: "Photo", Icon: Camera, onClick: () => onOpenCapture("photo") },
            { label: "Type", Icon: MessageSquare, onClick: () => onOpenCapture("text") },
            { label: "Search", Icon: Search, onClick: () => onOpenCapture("search") },
            { label: "Ideas", Icon: Utensils, onClick: onOpenFillMacros },
          ].map(({ label, Icon, onClick }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className="rounded-[20px] ui-card py-3.5 px-2 flex flex-col items-center gap-1.5 active:scale-[0.97] hover:bg-[var(--surface-2)] transition"
            >
              <span className="w-8 h-8 rounded-full ui-subtle flex items-center justify-center text-[var(--ink)]">
                <Icon className="w-4 h-4" strokeWidth={1.9} />
              </span>
              <span className="text-[11px] font-medium text-[var(--ink-2)]">{label}</span>
            </button>
          ))}
        </section>
      )}

      {/* Compact, Collapsible Training Glass Card */}
      <section className="rounded-[24px] ui-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTrainingExpanded((v) => !v)}
            className="flex items-center gap-2 text-left min-w-0"
          >
            <h2 className="text-[15px] font-semibold tracking-tight">Training</h2>
            {weeklyGoalStreak > 0 && !profile.pause_mode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--amber-bg)] text-[var(--amber)] text-[10px] font-semibold tabular-nums">
                <Flame className="w-3 h-3" />
                {weeklyGoalStreak}w
              </span>
            )}
            <ChevronDown
              className={`w-4 h-4 text-[var(--ink-3)] transition-transform ${trainingExpanded ? "rotate-180" : ""}`}
            />
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right tabular-nums leading-tight">
              <div className="text-xs font-semibold text-[var(--ink)]">
                {weeklyWorkoutsDone} {weeklyWorkoutsDone === 1 ? "session" : "sessions"}
              </div>
              <div className="text-[10px] text-[var(--ink-3)]">
                Goal: {weeklyGoal} · {goalPct}%
              </div>
            </div>
            {isToday && activeSession ? (
              <button
                type="button"
                onClick={onResumeWorkout}
                className="px-3.5 py-2 rounded-full btn-electric text-xs font-semibold flex items-center gap-1"
              >
                <Play className="w-3 h-3 fill-current" /> Resume
              </button>
            ) : selectedWorkouts.length === 0 ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void onToggleRestDay(selectedDate)}
                  className={`px-3 py-2 rounded-full text-[11px] font-semibold transition ${
                    selectedIsRest
                      ? "bg-[var(--blue-bg)] text-[var(--blue)]"
                      : "ui-subtle text-[var(--ink-2)] hover:text-[var(--ink)]"
                  }`}
                >
                  {selectedIsRest ? "Resting ✓" : "Rest day"}
                </button>
                {isToday && !selectedIsRest && (
                  <button
                    type="button"
                    onClick={onStartWorkoutPicker}
                    className="px-4 py-2 rounded-full btn-electric text-xs font-semibold"
                  >
                    Start
                  </button>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {/* Slim 7-day activity row */}
        <div className="grid grid-cols-7 gap-1">
          {weekDays.map((day) => {
            const titleText =
              day.state === "done"
                ? "Completed session"
                : day.state === "away"
                  ? "Planned rest / away"
                  : day.state === "active"
                    ? "In progress"
                    : day.state === "missed"
                      ? "Missed planned session"
                      : day.state === "rest"
                        ? "Rest day"
                        : day.state === "today"
                          ? "Today"
                          : "Upcoming";

            return (
              <button
                key={day.iso}
                type="button"
                disabled={day.isFuture}
                onClick={() => onSelectDate(day.iso)}
                aria-label={`${formatDateSubtitle(day.iso)}, ${titleText}`}
                className="flex flex-col items-center gap-1 disabled:opacity-45"
              >
                <span
                  className={`text-[10px] font-medium ${day.isToday ? "text-[var(--ink)] font-semibold" : "text-[var(--ink-3)]"
                    }`}
                >
                  {day.label}
                </span>
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition ${day.state === "done"
                    ? "bg-[var(--accent)]"
                    : day.state === "away"
                      ? "bg-[var(--blue-bg)] border border-[var(--blue)]/40"
                      : day.state === "active"
                        ? "bg-[var(--accent-bg)] border border-[var(--accent)]"
                        : day.state === "missed"
                          ? "border border-dashed border-[var(--amber)]/55 bg-[var(--amber-bg)]/40"
                          : day.state === "today"
                            ? "ui-subtle border-[var(--border-strong)]"
                            : "bg-transparent border border-[var(--border)]/55"
                    } ${day.isSelected ? "ring-2 ring-[var(--ink)]/45" : ""}`}
                >
                  {day.state === "done" ? (
                    <Check className="w-3.5 h-3.5" strokeWidth={2.75} style={{ color: "var(--on-accent)" }} />
                  ) : day.state === "away" ? (
                    <span className="w-2 h-[1.5px] rounded-full bg-[var(--blue)]" />
                  ) : day.state === "active" ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                  ) : day.state === "missed" ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--amber)]/80" />
                  ) : day.state === "rest" ? (
                    <span className="w-2 h-[1.5px] rounded-full bg-[var(--ink-3)]/50" />
                  ) : day.state === "today" ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--ink)]" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>

        {/* Expanded Training Details: Insights + Day Sessions + Rest/Away action */}
        {trainingExpanded && (
          <div className="pt-3 border-t border-[var(--border)] space-y-3">
            {/* Training Insights strip */}
            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="p-2.5 rounded-xl ui-subtle">
                <div className="text-xs font-bold text-[var(--ink)]">
                  {weeklyTrainingInsights.volumeDisplay > 0
                    ? `${weeklyTrainingInsights.volumeDisplay.toLocaleString()} ${profile.unit_system}`
                    : "—"}
                </div>
                <div className="text-[10px] text-[var(--ink-3)]">
                  Week volume
                  {weeklyTrainingInsights.deltaPct !== null && (
                    <span
                      className={`ml-1 font-semibold ${weeklyTrainingInsights.deltaPct >= 0 ? "text-[var(--accent)]" : "text-[var(--amber)]"
                        }`}
                    >
                      {weeklyTrainingInsights.deltaPct >= 0 ? `+${weeklyTrainingInsights.deltaPct}%` : `${weeklyTrainingInsights.deltaPct}%`}
                    </span>
                  )}
                </div>
              </div>
              <div className="p-2.5 rounded-xl ui-subtle">
                <div className="text-xs font-bold text-[var(--ink)]">
                  {weeklyTrainingInsights.setsThisWeek}
                </div>
                <div className="text-[10px] text-[var(--ink-3)]">Working sets</div>
              </div>
              <div className="p-2.5 rounded-xl ui-subtle">
                <div className="text-xs font-bold text-[var(--amber)]">
                  {weeklyTrainingInsights.prsThisWeek}
                </div>
                <div className="text-[10px] text-[var(--ink-3)]">PRs this wk</div>
              </div>
            </div>

            {/* Completed workouts on selected date (distinguishes 0 sets cleanly!) */}
            {selectedWorkouts.length > 0 && (
              <div className="space-y-2">
                {selectedWorkouts.map((sess) => {
                  const working = allSets.filter(
                    (st) => st.session_id === sess.id && !st.deleted_at && st.completed_at && st.set_type !== "W"
                  );
                  const warmups = allSets.filter(
                    (st) => st.session_id === sess.id && !st.deleted_at && st.completed_at && st.set_type === "W"
                  );
                  const prs = working.filter((st) => st.is_pr && !st.is_spotted).length;
                  const durMin = Math.max(
                    0,
                    Math.round((Date.parse(sess.ended_at ?? sess.started_at) - Date.parse(sess.started_at)) / 60_000)
                  );
                  const setLabel =
                    working.length > 0
                      ? `${working.length} working sets`
                      : warmups.length > 0
                        ? `${warmups.length} warm-up sets only`
                        : "Checked in · no sets logged";
                  return (
                    <div key={sess.id} className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{sess.split_day_name}</div>
                        <div className="text-xs text-[var(--ink-3)] tabular-nums">
                          {setLabel}
                          {durMin > 0 ? ` · ${durMin} min` : ""}
                          {prs > 0 ? ` · ${prs} PR` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${working.length > 0
                            ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                            : "ui-subtle text-[var(--ink-3)]"
                            }`}
                        >
                          {working.length > 0 ? "Logged" : "Empty"}
                        </span>
                        <button
                          type="button"
                          onClick={() => onEditWorkout(sess)}
                          aria-label={`Edit ${sess.split_day_name}`}
                          className="w-7 h-7 rounded-full ui-subtle text-[var(--ink-2)] hover:text-[var(--ink)] flex items-center justify-center"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteWorkout(sess)}
                          aria-label={`Delete ${sess.split_day_name}`}
                          className="w-7 h-7 rounded-full ui-subtle text-[var(--red)] hover:bg-[var(--red-bg)] flex items-center justify-center"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Out of town / busy single-day Rest / Away toggle */}
            {selectedWorkouts.length === 0 && !activeSession && (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl ui-subtle">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--ink)]">
                    {selectedIsRest ? "Marked as Rest / Away day" : "Out of town or can't train?"}
                  </div>
                  <div className="text-[10px] text-[var(--ink-3)]">
                    {selectedIsRest
                      ? "Won't show as missed. Use Pause Mode in Profile for multi-day trips."
                      : "Keep your week clean without counting as missed."}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onToggleRestDay(selectedDate)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold ${selectedIsRest ? "bg-[var(--blue-bg)] text-[var(--blue)]" : "btn-electric"
                    }`}
                >
                  {selectedIsRest ? "Undo" : "Mark Away"}
                </button>
              </div>
            )}

            <div className="flex items-center justify-center gap-3 text-[10px] text-[var(--ink-3)]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[var(--accent)]" /> Done
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-[1.5px] bg-[var(--blue)] inline-block" /> Away
              </span>
              {scheduledWeekdays.size > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full border border-dashed border-[var(--amber)]/70" /> Missed
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-[1.5px] bg-[var(--ink-3)]/70 inline-block" /> Rest
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Compact Check-In Card (Weight + optional opt-in Creatine) */}
      <section className="rounded-[22px] ui-card p-3.5 space-y-3">
        <div className={`grid gap-2.5 ${showCreatine ? "grid-cols-2" : "grid-cols-1"}`}>
          <button
            type="button"
            onClick={() => setWeighOpen((v) => !v)}
            className="rounded-2xl ui-subtle px-3.5 py-3 flex items-center justify-between gap-2 text-left active:scale-[0.98] transition"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Scale className="w-4 h-4 text-[var(--ink-2)] shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[var(--ink-3)]">Body Weight</div>
                <div className="text-sm font-semibold tabular-nums truncate">
                  {selectedMetric?.weight_kg
                    ? formatWeightWithUnit(selectedMetric.weight_kg, profile.unit_system)
                    : hasLoggedWeight
                      ? `Tap to log (last ${formatWeightWithUnit(latestBodyWeightKg, profile.unit_system)})`
                      : "Tap to log"}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[11px] font-semibold text-[var(--ink)] shrink-0">
              {selectedMetric?.weight_kg ? "Edit" : "Log"}
            </span>
          </button>

          {showCreatine && (
            <button
              type="button"
              onClick={() => onToggleCreatine(selectedDate)}
              className="rounded-2xl ui-subtle px-3.5 py-3 flex flex-col justify-center text-left active:scale-[0.98] transition"
            >
              <div className="text-[11px] font-medium text-[var(--ink-3)]">Creatine</div>
              <div
                className={`text-sm font-semibold mt-0.5 flex items-center gap-1 ${selectedMetric?.creatine_taken ? "text-[var(--accent)]" : "text-[var(--ink-2)]"
                  }`}
              >
                {selectedMetric?.creatine_taken && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                <span>{selectedMetric?.creatine_taken ? "Taken" : "Mark"}</span>
              </div>
            </button>
          )}
        </div>

        {weighOpen && (
          <div className="flex gap-2">
            <input
              type="number"
              inputMode="decimal"
              value={weighVal}
              onChange={(e) => setWeighVal(e.target.value)}
              placeholder={
                hasLoggedWeight
                  ? `${profile.unit_system} (last ${formatWeightWithUnit(latestBodyWeightKg, profile.unit_system)})`
                  : `Weight (${profile.unit_system})`
              }
              className="flex-1 px-3.5 py-2.5 rounded-xl ui-input text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const n = Number(weighVal);
                if (n > 20) {
                  onQuickWeighIn(n, selectedDate);
                  setWeighVal("");
                  setWeighOpen(false);
                }
              }}
              className="px-4 py-2.5 rounded-xl btn-electric text-xs font-semibold"
            >
              Save
            </button>
          </div>
        )}

        {/* Log Activity Only (Steps / Walk / Trek / Run / Cycle / Sport / Swim / Yoga + Strava import) */}
        <div className="pt-3 border-t border-[var(--border)] space-y-2.5">
          {activityLog.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {activityLog.map((act) => (
                <div
                  key={act.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ui-subtle text-[11px] text-[var(--ink-2)] tabular-nums"
                >
                  <Mountain className="w-3 h-3 text-[var(--blue)] shrink-0" />
                  <span className="font-semibold text-[var(--ink)]">{act.label}</span>
                  {act.steps ? <span>{act.steps.toLocaleString()} steps</span> : null}
                  {act.minutes > 0 ? <span>{act.steps ? "· " : ""}{act.minutes}m</span> : null}
                  {act.distance_km ? <span>· {act.distance_km} km</span> : null}
                  {act.elevation_m ? <span>· +{act.elevation_m}m</span> : null}
                  {!hideCalories && act.est_kcal ? <span>· ~{act.est_kcal} kcal est.</span> : null}
                  <button
                    type="button"
                    aria-label={`Share ${act.label} story card`}
                    onClick={() => setStoryActivity(act)}
                    className="ml-0.5 text-[var(--accent)] hover:opacity-80"
                  >
                    <Share2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${act.label}`}
                    onClick={() => void onDeleteActivity(selectedDate, act.id)}
                    className="text-[var(--ink-3)] hover:text-[var(--red)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--ink-3)]">
              Log steps, distance walked, trek, or import Strava.
            </span>
            <button
              type="button"
              onClick={() => setActivityOpen((v) => !v)}
              className="shrink-0 text-xs font-semibold text-[var(--blue)] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> {activityOpen ? "Close" : "Log activity"}
            </button>
          </div>

          {activityOpen && (
            <div className="p-3 rounded-2xl ui-subtle space-y-2.5">
              {/* Strava / Garmin / Apple Fitness screenshot import (library/files, no forced camera) */}
              <input
                ref={activityShotRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (activityShotRef.current) activityShotRef.current.value = "";
                  if (!file) return;
                  setParsingScreenshot(true);
                  try {
                    const comp = await compressImageForAi(file, 1024, 0.8);
                    const res = await parseActivityScreenshot({
                      imageBase64: comp.base64,
                      mimeType: comp.mimeType,
                    });
                    if (!res.is_activity) {
                      onStatusMessage?.(res.error_reason || "No activity summary found in that screenshot.");
                      return;
                    }
                    setActivityKind(res.kind);
                    setActivityTitle(res.title || getActivityMeta(res.kind).label);
                    setActivityMin(res.minutes > 0 ? String(Math.round(res.minutes)) : "");
                    setActivityKm(res.distance_km ? String(res.distance_km) : "");
                    setActivitySteps(res.steps && res.steps > 0 ? String(Math.round(res.steps)) : "");
                    setActivityElev(res.elevation_m ? String(Math.round(res.elevation_m)) : "");
                    setActivityPace(res.pace_text ?? "");
                    setActivityHr(res.avg_hr ? String(Math.round(res.avg_hr)) : "");
                    setActivityKcalOverride(res.calories && res.calories > 0 ? Math.round(res.calories) : null);
                    setActivitySource(res.source_app || "Screenshot");
                    onStatusMessage?.(`Estimated values imported from ${res.source_app || "screenshot"} — review & save!`);
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : "";
                    if (/MISSING_BEARER_TOKEN|INVALID_TOKEN|INVALID_JWT|JWT_EXPIRED|UNAUTHORIZED/i.test(msg)) {
                      onStatusMessage?.("Sign in from Settings to scan screenshots.");
                    } else if (/OFFLINE/.test(msg)) {
                      onStatusMessage?.("You're offline — enter activity manually.");
                    } else {
                      onStatusMessage?.("Couldn't read screenshot — enter manually.");
                    }
                  } finally {
                    setParsingScreenshot(false);
                  }
                }}
              />
              <button
                type="button"
                disabled={parsingScreenshot}
                onClick={() => activityShotRef.current?.click()}
                className="w-full py-2 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--ink)] flex items-center justify-center gap-1.5 disabled:opacity-55"
              >
                {parsingScreenshot ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading screenshot…
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Import Strava / fitness screenshot
                  </>
                )}
              </button>

              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {ACTIVITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => {
                      setActivityKind(opt.kind);
                      if (!activitySource && opt.defaultMinutes > 0) setActivityMin(String(opt.defaultMinutes));
                    }}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium transition ${
                      activityKind === opt.kind
                        ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                        : "bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-2)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={activityTitle}
                onChange={(e) => setActivityTitle(e.target.value)}
                placeholder={`Label (e.g. ${activityKind === "steps" ? "Evening walk" : `Morning ${getActivityMeta(activityKind).label}`})`}
                className="w-full px-3 py-2 rounded-xl ui-input text-xs"
              />

              {activityKind === "steps" ? (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={150000}
                    value={activitySteps}
                    onChange={(e) => {
                      setActivitySteps(e.target.value);
                      setActivityKcalOverride(null);
                    }}
                    placeholder="Number of steps"
                    className="px-3 py-2 rounded-xl ui-input text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={500}
                    value={activityKm}
                    onChange={(e) => setActivityKm(e.target.value)}
                    placeholder="km (optional)"
                    className="px-3 py-2 rounded-xl ui-input text-xs tabular-nums"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1440}
                    value={activityMin}
                    onChange={(e) => {
                      setActivityMin(e.target.value);
                      setActivityKcalOverride(null);
                    }}
                    placeholder="Minutes (optional)"
                    className="px-3 py-2 rounded-xl ui-input text-xs tabular-nums"
                  />
                  {getActivityMeta(activityKind).supportsDistance ? (
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={500}
                      value={activityKm}
                      onChange={(e) => {
                        setActivityKm(e.target.value);
                        setActivityKcalOverride(null);
                      }}
                      placeholder="Distance km"
                      className="px-3 py-2 rounded-xl ui-input text-xs tabular-nums"
                    />
                  ) : (
                    <div className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--ink-3)] flex items-center tabular-nums">
                      ~{activityKcalOverride ?? estimateActivityKcal(activityKind, Number(activityMin) || 0, latestBodyWeightKg)} kcal est.
                    </div>
                  )}
                </div>
              )}

              {(activityElev || activityPace || activityHr || activityKind === "trek") && (
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="number"
                    inputMode="numeric"
                    value={activityElev}
                    onChange={(e) => setActivityElev(e.target.value)}
                    placeholder="Elev (m)"
                    className="px-2.5 py-1.5 rounded-xl ui-input text-[11px] tabular-nums"
                  />
                  <input
                    type="text"
                    value={activityPace}
                    onChange={(e) => setActivityPace(e.target.value)}
                    placeholder="Pace"
                    className="px-2.5 py-1.5 rounded-xl ui-input text-[11px] tabular-nums"
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    value={activityHr}
                    onChange={(e) => setActivityHr(e.target.value)}
                    placeholder="Avg HR"
                    className="px-2.5 py-1.5 rounded-xl ui-input text-[11px] tabular-nums"
                  />
                </div>
              )}
              {(() => {
                const stepsVal = Math.max(0, Math.round(Number(activitySteps) || 0));
                const minsVal = Math.max(0, Math.min(1440, Math.round(Number(activityMin) || 0)));
                const kmVal = Number(activityKm) > 0 ? Math.round(Number(activityKm) * 10) / 10 : 0;
                const estBurn =
                  activityKcalOverride ??
                  (activityKind === "steps" && stepsVal > 0
                    ? estimateStepsKcal(stepsVal, latestBodyWeightKg)
                    : minsVal > 0
                      ? estimateActivityKcal(activityKind, minsVal, latestBodyWeightKg)
                      : kmVal > 0
                        ? estimateDistanceKcal(activityKind, kmVal, latestBodyWeightKg)
                        : 0);
                const canSave = activityKind === "steps" ? stepsVal > 0 || kmVal > 0 : minsVal > 0 || kmVal > 0 || stepsVal > 0;
                return (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-2)] tabular-nums">
                      Estimated burn: <strong>~{estBurn} kcal</strong>
                    </span>
                    <button
                      type="button"
                      disabled={!canSave}
                      onClick={async () => {
                        const elevRaw = Number(activityElev);
                        const elev = Number.isFinite(elevRaw) && elevRaw > 0 ? Math.round(elevRaw) : undefined;
                        const hrRaw = Number(activityHr);
                        const hr = Number.isFinite(hrRaw) && hrRaw >= 30 ? Math.round(hrRaw) : undefined;
                        const meta = getActivityMeta(activityKind);
                        const built: Omit<ActivityEntry, "id"> = {
                          kind: activityKind,
                          label: activityTitle.trim() || meta.label,
                          minutes: activityKind === "steps" ? 0 : minsVal,
                          steps: stepsVal > 0 ? stepsVal : undefined,
                          distance_km: kmVal > 0 ? kmVal : undefined,
                          elevation_m: elev,
                          pace_text: activityPace.trim() || undefined,
                          avg_hr: hr,
                          est_kcal: estBurn,
                          source: activitySource || undefined,
                        };
                        await onAddActivity(selectedDate, built);
                        setStoryActivity({ ...built, id: "preview" });
                        setActivityTitle("");
                        setActivitySteps("");
                        setActivityKm("");
                        setActivityElev("");
                        setActivityPace("");
                        setActivityHr("");
                        setActivityKcalOverride(null);
                        setActivitySource(null);
                        setActivityOpen(false);
                      }}
                      className="px-3.5 py-1.5 rounded-xl btn-electric text-xs font-semibold disabled:opacity-45"
                    >
                      Save &amp; Share
                    </button>
                  </div>
                );
              })()}
              <p className="text-[10px] text-[var(--ink-3)]">
                All calories, burns &amp; totals are estimated and tracked for reference only.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Meals Glass Card */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[15px] font-semibold tracking-tight">Meals</h2>
          {isToday && (
            <button
              type="button"
              onClick={() => onOpenCapture("staples")}
              className="text-xs font-medium text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
            >
              Copy yesterday
            </button>
          )}
        </div>

        {isToday && savedStaples.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {savedStaples.slice(0, 6).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => void onRelogStaple(st)}
                className="shrink-0 px-3 py-1.5 rounded-full ui-card text-[11px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
              >
                + {st.title}
              </button>
            ))}
          </div>
        )}

        <div className="rounded-[24px] ui-card overflow-hidden">
          {selectedMeals.length === 0 ? (
            <div className="px-5 py-7 text-center space-y-1">
              <p className="text-sm font-medium text-[var(--ink-2)]">
                {isToday ? "Nothing logged yet" : "No meals logged"}
              </p>
              <p className="text-xs text-[var(--ink-3)]">
                {isToday
                  ? "Snap a plate, type what you ate, or search above."
                  : "Pick another day from the calendar above."}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {selectedMeals.map((meal) => {
                const isPending = meal.source === "pending_ai";
                const items = mealItemsByLogId.get(meal.id) ?? [];
                const isExpanded = expandedMealId === meal.id;

                return (
                  <div key={meal.id} className="px-4 py-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedMealId(isExpanded ? null : meal.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="text-sm font-semibold truncate">{meal.title}</div>
                        <div className="text-xs text-[var(--ink-3)] tabular-nums mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span className="capitalize">{meal.meal_slot.replace("_", " ")}</span>
                          <span>·</span>
                          <span>
                            {new Date(meal.logged_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                          {!isPending && (
                            <>
                              <span>·</span>
                              <span className="text-[var(--accent)] font-medium">
                                {Math.round(meal.protein_g)}g P
                              </span>
                            </>
                          )}
                          {meal.finished_pct && meal.finished_pct < 100 && (
                            <>
                              <span>·</span>
                              <span>{meal.finished_pct}%</span>
                            </>
                          )}
                        </div>
                      </button>

                      {isPending ? (
                        <button
                          type="button"
                          disabled={retryingId === meal.id}
                          onClick={async () => {
                            setRetryingId(meal.id);
                            await onRetryPendingMeal(meal);
                            setRetryingId(null);
                          }}
                          className="shrink-0 px-3 py-1.5 rounded-full bg-[var(--amber-bg)] text-[var(--amber)] text-xs font-semibold flex items-center gap-1.5"
                        >
                          <RefreshCw className={`w-3 h-3 ${retryingId === meal.id ? "animate-spin" : ""}`} />
                          Retry
                        </button>
                      ) : (
                        !hideCalories && (
                          <div className="text-right tabular-nums shrink-0">
                            <div className="text-sm font-semibold">~{Math.round(meal.total_kcal)}</div>
                            <div className="text-[10px] text-[var(--ink-3)]">est. kcal</div>
                          </div>
                        )
                      )}
                    </div>

                    {isExpanded && !isPending && (
                      <div className="pt-2.5 border-t border-[var(--border)] space-y-2.5">
                        {items.length > 0 && (
                          <div className="space-y-1.5">
                            {items.map((it) => (
                              <div
                                key={it.id}
                                className="flex items-center justify-between text-xs text-[var(--ink-2)] tabular-nums gap-2"
                              >
                                <span className="truncate">
                                  {it.name} ({Math.round(it.grams)}g)
                                </span>
                                <span className="shrink-0 text-[var(--ink-3)]">
                                  {!hideCalories ? `${Math.round(it.kcal)} · ` : ""}
                                  {Math.round(it.protein_g)}g P
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                          {ALL_MEAL_SLOTS.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => void onUpdateMealSlot(meal, slot)}
                              className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-medium capitalize transition ${
                                meal.meal_slot === slot
                                  ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                                  : "ui-subtle text-[var(--ink-3)] hover:text-[var(--ink-2)]"
                              }`}
                            >
                              {slot.replace("_", " ")}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {([100, 75, 50] as const).map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => void onScaleMealFinished(meal, pct)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${(meal.finished_pct ?? 100) === pct
                                  ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                                  : "ui-subtle text-[var(--ink-3)]"
                                  }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => void onEditMeal(meal)}
                              className="text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] flex items-center gap-1 px-2 py-1 rounded-lg ui-subtle transition-colors"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteMeal(meal.id)}
                              className="text-xs font-medium text-[var(--red)] flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--red-bg)] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Richer Recent Days Daily Summaries */}
      {dayHistory.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[15px] font-semibold tracking-tight">Recent Days</h2>
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              className="text-xs font-medium text-[var(--ink-3)] hover:text-[var(--ink)] flex items-center gap-1 transition-colors"
            >
              <Calendar className="w-3.5 h-3.5" />
              Calendar
            </button>
          </div>

          <div className="rounded-[24px] ui-card divide-y divide-[var(--border)] overflow-hidden">
            {dayHistory.slice(0, 7).map((day) => {
              const active = day.date === selectedDate;
              const trainingLine =
                day.workoutCount > 0
                  ? day.totalSets > 0
                    ? `${day.workoutNames.slice(0, 2).join(", ") || `${day.workoutCount} ${day.workoutCount === 1 ? "session" : "sessions"}`} · ${day.totalSets} sets`
                    : `${day.workoutNames.slice(0, 1).join("") || "Session"} · no sets logged`
                  : null;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onSelectDate(day.date)}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors ${active ? "bg-[var(--surface-2)]" : "hover:bg-[var(--surface-2)]/50"
                    }`}
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${day.workoutCount > 0 && day.totalSets > 0
                        ? "bg-[var(--accent)]"
                        : day.isRestDay
                          ? "bg-[var(--blue)]"
                          : "bg-[var(--ink-3)]/40"
                        }`}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[13px] font-semibold text-[var(--ink)] flex items-center gap-2">
                        <span>{formatDayHeading(day.date, todayLogicalDate)}</span>
                        {day.isFastingDay && (
                          <span className="text-[10px] font-medium text-[var(--amber)]">Fasting</span>
                        )}
                        {day.isRestDay && (
                          <span className="text-[10px] font-medium text-[var(--blue)]">Away</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--ink-3)] truncate tabular-nums">
                        {trainingLine && (
                          <span className={day.totalSets > 0 ? "text-[var(--accent)]/90 font-medium" : "text-[var(--ink-3)]"}>
                            {trainingLine}
                          </span>
                        )}
                        {trainingLine && (day.mealCount > 0 || day.waterMl > 0) && <span> · </span>}
                        {day.mealCount > 0 && <span>{Math.round(day.totalProtein)}g protein</span>}
                        {day.waterMl > 0 && (
                          <span>
                            {day.mealCount > 0 ? " · " : ""}
                            {(day.waterMl / 1000).toFixed(1)}L water
                          </span>
                        )}
                        {day.weightKg !== null && (
                          <span> · {formatWeightWithUnit(day.weightKg, profile.unit_system)}</span>
                        )}
                        {!trainingLine && day.mealCount === 0 && day.waterMl === 0 && day.weightKg === null && (
                          <span>{day.isRestDay ? "Planned rest / away" : "Rest day"}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    {!hideCalories && day.mealCount > 0 ? (
                      <>
                        <div className="text-[13px] font-semibold text-[var(--ink)]">
                          ~{Math.round(day.totalKcal).toLocaleString()}
                        </div>
                        <div className="text-[10px] text-[var(--ink-3)]">est. kcal</div>
                      </>
                    ) : day.mealCount > 0 ? (
                      <div className="text-xs font-semibold text-[var(--accent)]">
                        {Math.round(day.totalProtein)}g P
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--ink-3)]">—</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Detailed Nutrition Breakdown Sheet (opened by tapping the calorie ring!) */}
      {nutritionModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setNutritionModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Detailed nutrition breakdown"
            className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] ui-sheet p-5 pb-safe space-y-4 text-[var(--ink)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold">Nutrition Breakdown</h2>
                <p className="text-xs text-[var(--ink-3)]">{formatDateSubtitle(selectedDate)}</p>
              </div>
              <button
                type="button"
                onClick={() => setNutritionModalOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full ui-subtle flex items-center justify-center text-[var(--ink-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!hideCalories && (
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="p-3 rounded-2xl ui-subtle">
                  <div className="text-lg font-bold">~{Math.round(totals.kcal).toLocaleString()}</div>
                  <div className="text-[10px] text-[var(--ink-3)]">Est. Eaten</div>
                </div>
                <div className="p-3 rounded-2xl ui-subtle">
                  <div className={`text-lg font-bold ${isOver ? "text-[var(--amber)]" : ""}`}>
                    ~{Math.abs(remainingKcal).toLocaleString()}
                  </div>
                  <div className="text-[10px] text-[var(--ink-3)]">{isOver ? "Est. Over" : "Est. Remaining"}</div>
                </div>
                <div className="p-3 rounded-2xl ui-subtle">
                  <div className="text-lg font-bold">~{kcalTarget.toLocaleString()}</div>
                  <div className="text-[10px] text-[var(--ink-3)]">Est. Goal</div>
                </div>
              </div>
            )}

            <div className="space-y-3">
              <MacroBar label="Protein" value={totals.p} target={profile.protein_g} ratio={proteinRatio} color="var(--accent)" />
              {!hideCalories && (
                <>
                  <MacroBar label="Carbs" value={totals.c} target={profile.carbs_g} ratio={carbsRatio} color="var(--blue)" />
                  <MacroBar label="Fat" value={totals.f} target={profile.fat_g} ratio={fatRatio} color="var(--amber)" />
                </>
              )}
              <div className="flex items-center justify-between text-xs text-[var(--ink-3)] pt-1 tabular-nums">
                <span>Fiber logged: <strong className="text-[var(--ink)]">{Math.round(totals.fib)}g</strong></span>
                <span>Water: <strong className="text-[var(--blue)]">{waterLiters.toFixed(2)} L</strong></span>
              </div>
            </div>

            {slotDistribution.length > 0 && (
              <div className="pt-3 border-t border-[var(--border)] space-y-2">
                <div className="text-xs font-semibold text-[var(--ink-2)]">By Meal</div>
                <div className="space-y-1.5 tabular-nums text-xs">
                  {slotDistribution.map((sl) => (
                    <div key={sl.slot} className="flex items-center justify-between">
                      <span className="flex items-center gap-2 capitalize">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: SLOT_COLORS[sl.slot] ?? "var(--ink-3)" }}
                        />
                        {sl.slot.replace("_", " ")} ({sl.count})
                      </span>
                      <span className="text-[var(--ink-2)]">
                        {!hideCalories ? `${Math.round(sl.kcal)} kcal · ` : ""}
                        {Math.round(sl.protein)}g P
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="text-[10px] text-[var(--ink-3)] text-center pt-1">
              All calories, macros &amp; daily goals are estimated for reference only.
            </p>
          </div>
        </div>
      )}

      <CalendarModal
        open={calendarOpen}
        selectedDate={selectedDate}
        todayDate={todayLogicalDate}
        mealDates={mealDates}
        workoutDates={workoutDates}
        onSelectDate={onSelectDate}
        onClose={() => setCalendarOpen(false)}
      />

      <BadgesModal
        open={badgesOpen}
        onClose={() => setBadgesOpen(false)}
        badges={badges}
        onStatusMessage={onStatusMessage}
      />

      <ActivityStoryModal
        activity={storyActivity}
        dateLabel={selectedDate}
        onClose={() => setStoryActivity(null)}
        onStatusMessage={(msg) => onStatusMessage?.(msg)}
      />

      {onSaveGoals && onStartSuggestedWorkout && (
        <GoalFocusModal
          open={goalOpen}
          onClose={() => setGoalOpen(false)}
          profile={profile}
          exercises={exercises}
          sessions={sessions}
          sets={allSets}
          recovery={recovery}
          muscleScores={muscleScores}
          onSaveGoals={onSaveGoals}
          onStartSuggestedWorkout={onStartSuggestedWorkout}
        />
      )}
    </div>
  );
}

function MacroBar({
  label,
  value,
  target,
  ratio,
  color,
}: {
  label: string;
  value: number;
  target: number;
  ratio: number;
  color: string;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-xs tabular-nums">
        <span className="font-medium text-[var(--ink-2)]">{label}</span>
        <span className="text-[var(--ink-3)]">
          <strong className="font-semibold text-[var(--ink)]">{Math.round(value)}</strong> / {target}g
        </span>
      </div>
      <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
        <div
          className="h-full rounded-full transition-[width] duration-500 ease-out"
          style={{ width: `${ratio * 100}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}
