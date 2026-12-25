"use client";

import { useState } from "react";
import {
  Camera,
  Check,
  Clock,
  Droplets,
  Dumbbell,
  Pill,
  Play,
  RefreshCw,
  Scale,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import { formatWeightWithUnit } from "@/lib/units";
import { SwUpdateBanner } from "./SwUpdateBanner";
import type { BodyMetric, MealLog, Routine, UserProfile, WorkoutSession } from "@/types/db";

interface TodayTabProps {
  profile: UserProfile;
  todayMetric: BodyMetric | undefined;
  todayMeals: MealLog[];
  savedStaples: MealLog[];
  todayRoutine: Routine | undefined;
  activeSession: WorkoutSession | undefined;
  swUpdateReady: boolean;
  onReloadSw: () => void;
  onOpenSettings: () => void;
  onAddWater: () => void;
  onToggleCreatine: () => void;
  onQuickWeighIn: (displayWeight: number) => void;
  onStartRoutine: (routine?: Routine) => void;
  onResumeWorkout: () => void;
  onOpenCapture: (mode: "photo" | "barcode" | "text" | "staples") => void;
  onOpenFillMacros: () => void;
  onRetryPendingMeal: (meal: MealLog) => Promise<void>;
  onDeleteMeal: (mealId: string) => Promise<void>;
  onRelogStaple: (staple: MealLog) => Promise<void>;
  latestBodyWeightKg: number;
  online: boolean;
  pendingSyncCount: number;
}

export function TodayTab({
  profile,
  todayMetric,
  todayMeals,
  savedStaples,
  todayRoutine,
  activeSession,
  swUpdateReady,
  onReloadSw,
  onOpenSettings,
  onAddWater,
  onToggleCreatine,
  onQuickWeighIn,
  onStartRoutine,
  onResumeWorkout,
  onOpenCapture,
  onOpenFillMacros,
  onRetryPendingMeal,
  onDeleteMeal,
  onRelogStaple,
  latestBodyWeightKg,
  online,
  pendingSyncCount,
}: TodayTabProps) {
  const [weighOpen, setWeighOpen] = useState(false);
  const [weighVal, setWeighVal] = useState("");
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const totals = todayMeals.reduce(
    (acc, m) => {
      if (m.source === "pending_ai") return acc;
      return {
        kcal: acc.kcal + m.total_kcal,
        p: acc.p + m.protein_g,
        c: acc.c + m.carbs_g,
        f: acc.f + m.fat_g,
      };
    },
    { kcal: 0, p: 0, c: 0, f: 0 }
  );

  // PRD Section 8.3: Cap ring cleanly at 100%, switch to neutral amber on overage (zero guilt!)
  const kcalTarget = Math.max(100, profile.kcal_target);
  const overKcal = Math.round(totals.kcal - kcalTarget);
  const isOver = overKcal > 0;
  const kcalPct = Math.min(1, totals.kcal / kcalTarget);
  const ringRadius = 38;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - kcalPct);
  const proteinPct = Math.min(100, (totals.p / Math.max(1, profile.protein_g)) * 100);

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-4">
      {/* Header */}
      <header className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">LOCKIN</h1>
            <span
              className={`w-2 h-2 rounded-full ${online ? "bg-[#10B981]" : "bg-[#F59E0B]"}`}
              title={online ? "Online" : "Offline — Local-first active"}
            />
            {pendingSyncCount > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#141416] border border-[#242428] text-[#71717A] tabular-nums">
                {pendingSyncCount} unsynced
              </span>
            )}
          </div>
          <p className="text-xs text-[#71717A]">
            {new Date().toLocaleDateString("en-US", {
              weekday: "long",
              month: "short",
              day: "numeric",
            })}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          className="w-9 h-9 rounded-full bg-[#141416] border border-[#242428] flex items-center justify-center text-[#A1A1AA] hover:text-[#F4F4F5]"
        >
          <Settings className="w-4 h-4" />
        </button>
      </header>

      {/* Safe SW Update Banner (only shown on Today when no workout is active) */}
      <SwUpdateBanner visible={swUpdateReady && !activeSession} onReload={onReloadSw} />

      {/* Calorie Ring + Protein Bar Card */}
      <section className="p-4 rounded-2xl bg-[#141416] border border-[#242428]">
        <div className="flex items-center gap-4">
          <div className="relative w-24 h-24 shrink-0">
            <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke="#242428"
                strokeWidth="8"
              />
              <circle
                cx="48"
                cy="48"
                r={ringRadius}
                fill="none"
                stroke={isOver ? "#F59E0B" : "#10B981"}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
                className="transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
              <span className={`text-sm font-bold ${isOver ? "text-[#F59E0B]" : "text-[#F4F4F5]"}`}>
                {isOver ? `+${overKcal}` : Math.round(kcalTarget - totals.kcal)}
              </span>
              <span className="text-[9px] uppercase tracking-wider text-[#71717A]">
                {isOver ? "over" : "left"}
              </span>
            </div>
          </div>

          <div className="flex-1 min-w-0 space-y-2.5">
            <div className="flex items-baseline justify-between tabular-nums">
              <span className="text-lg font-bold">{Math.round(totals.kcal)}</span>
              <span className="text-xs text-[#71717A]">/ {kcalTarget} kcal</span>
            </div>

            {/* Protein Progress Bar */}
            <div>
              <div className="flex justify-between text-xs mb-1 tabular-nums">
                <span className="font-semibold text-[#10B981]">Protein</span>
                <span>
                  <strong>{Math.round(totals.p)}g</strong>{" "}
                  <span className="text-[#71717A]">/ {profile.protein_g}g</span>
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#0A0A0A] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#10B981] transition-all duration-300"
                  style={{ width: `${proteinPct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#A1A1AA] tabular-nums">
              <span>C: {Math.round(totals.c)} / {profile.carbs_g}g</span>
              <span>F: {Math.round(totals.f)} / {profile.fat_g}g</span>
            </div>
          </div>
        </div>

        {/* 1-Tap Daily Micro-Habit Chips (FR-5.1) */}
        <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-[#242428]">
          <button
            type="button"
            onClick={onAddWater}
            className="py-2 px-2 rounded-xl bg-[#0A0A0A] border border-[#242428] flex items-center justify-center gap-1.5 text-[11px] font-medium tabular-nums active:scale-95 transition"
          >
            <Droplets className="w-3.5 h-3.5 text-[#60A5FA]" />
            <span>{((todayMetric?.water_ml ?? 0) / 1000).toFixed(2)}L</span>
          </button>

          <button
            type="button"
            onClick={onToggleCreatine}
            className={`py-2 px-2 rounded-xl border flex items-center justify-center gap-1.5 text-[11px] font-semibold active:scale-95 transition ${
              todayMetric?.creatine_taken
                ? "bg-[#10B981]/15 border-[#10B981]/50 text-[#10B981]"
                : "bg-[#0A0A0A] border-[#242428] text-[#A1A1AA]"
            }`}
          >
            {todayMetric?.creatine_taken ? <Check className="w-3.5 h-3.5" /> : <Pill className="w-3.5 h-3.5" />}
            Creatine
          </button>

          <button
            type="button"
            onClick={() => setWeighOpen((v) => !v)}
            className={`py-2 px-2 rounded-xl border flex items-center justify-center gap-1.5 text-[11px] font-medium tabular-nums active:scale-95 transition ${
              todayMetric?.weight_kg
                ? "bg-[#10B981]/10 border-[#10B981]/40 text-[#F4F4F5]"
                : "bg-[#0A0A0A] border-[#242428] text-[#A1A1AA]"
            }`}
          >
            <Scale className="w-3.5 h-3.5 text-[#10B981]" />
            <span>
              {todayMetric?.weight_kg
                ? formatWeightWithUnit(todayMetric.weight_kg, profile.unit_system)
                : "Weigh-in"}
            </span>
          </button>
        </div>

        {weighOpen && (
          <div className="flex gap-2 mt-2.5">
            <input
              type="number"
              inputMode="decimal"
              value={weighVal}
              onChange={(e) => setWeighVal(e.target.value)}
              placeholder={`Morning weight (${profile.unit_system}) — last ${formatWeightWithUnit(latestBodyWeightKg, profile.unit_system)}`}
              className="flex-1 px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const n = Number(weighVal);
                if (n > 20) {
                  onQuickWeighIn(n);
                  setWeighVal("");
                  setWeighOpen(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold"
            >
              Save
            </button>
          </div>
        )}
      </section>

      {/* Scheduled Split Hero Card */}
      <section className="p-4 rounded-2xl bg-[#141416] border border-[#242428] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#10B981] mb-0.5">
            <Dumbbell className="w-3 h-3" />
            {activeSession ? "Session In Progress" : "Today's Scheduled Split"}
          </div>
          <h2 className="text-base font-bold truncate">
            {activeSession ? activeSession.split_day_name : todayRoutine?.day_name || "Freestyle Session"}
          </h2>
          <p className="text-xs text-[#71717A] truncate">
            {activeSession
              ? "Auto-saved continuously on-device"
              : todayRoutine
                ? `${todayRoutine.split_name} · ${todayRoutine.exercise_order.length} exercises · Wk ${todayRoutine.mesocycle_week}/${todayRoutine.mesocycle_length}${todayRoutine.deload_mode ? " (Deload)" : ""}`
                : "Infers target muscles from your first lifts"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => (activeSession ? onResumeWorkout() : onStartRoutine(todayRoutine))}
          className="shrink-0 px-4 py-2.5 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold flex items-center gap-1.5 active:scale-95 transition"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {activeSession ? "Resume" : "Start"}
        </button>
      </section>

      {/* Quick Nutrition Actions */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onOpenCapture("photo")}
          className="py-2.5 px-2 rounded-xl bg-[#141416] border border-[#242428] text-xs font-medium flex items-center justify-center gap-1.5 hover:border-[#10B981]/50"
        >
          <Camera className="w-3.5 h-3.5 text-[#10B981]" /> Snap
        </button>
        <button
          type="button"
          onClick={() => onOpenCapture("text")}
          className="py-2.5 px-2 rounded-xl bg-[#141416] border border-[#242428] text-xs font-medium flex items-center justify-center gap-1.5 hover:border-[#10B981]/50"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#60A5FA]" /> Quick Log
        </button>
        <button
          type="button"
          onClick={onOpenFillMacros}
          className="py-2.5 px-2 rounded-xl bg-[#141416] border border-[#242428] text-xs font-medium flex items-center justify-center gap-1.5 hover:border-[#10B981]/50"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#F59E0B]" /> Fill Macros
        </button>
      </div>

      {/* Saved Staples 1-Tap Strip */}
      {savedStaples.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {savedStaples.slice(0, 6).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onRelogStaple(st)}
              className="shrink-0 px-3 py-1.5 rounded-full bg-[#141416] border border-[#242428] text-[11px] font-medium flex items-center gap-1.5 hover:border-[#10B981]/50"
            >
              <span className="text-[#10B981]">+</span> {st.title}
            </button>
          ))}
        </div>
      )}

      {/* Chronological Meals */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
            Today&apos;s Meals ({todayMeals.length})
          </h3>
          <button
            type="button"
            onClick={() => onOpenCapture("staples")}
            className="text-xs text-[#10B981] font-medium"
          >
            Copy Yesterday
          </button>
        </div>

        {todayMeals.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#141416] border border-dashed border-[#242428] text-center">
            <p className="text-sm font-medium text-[#A1A1AA]">Nothing logged yet today</p>
            <p className="text-xs text-[#71717A] mt-1">
              Tap the <strong className="text-[#10B981]">+</strong> button to snap a meal, scan a barcode, or type what you ate.
            </p>
          </div>
        ) : (
          todayMeals.map((meal) => {
            const isPending = meal.source === "pending_ai";
            return (
              <div
                key={meal.id}
                className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                  isPending
                    ? "bg-[#F59E0B]/5 border-[#F59E0B]/40"
                    : "bg-[#141416] border-[#242428]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm truncate">{meal.title}</span>
                    {isPending && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F59E0B]/20 text-[#F59E0B] font-semibold shrink-0">
                        Pending AI Scan
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#71717A] mt-0.5 tabular-nums">
                    <span className="capitalize">{meal.meal_slot.replace("_", " ")}</span>
                    <span>·</span>
                    <span className="flex items-center gap-0.5">
                      <Clock className="w-3 h-3" />
                      {new Date(meal.logged_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {!isPending && (
                      <>
                        <span>·</span>
                        <span className="text-[#10B981] font-medium">{Math.round(meal.protein_g)}g P</span>
                      </>
                    )}
                  </div>
                </div>

                {isPending ? (
                  <button
                    type="button"
                    disabled={retryingId === meal.id}
                    onClick={async () => {
                      setRetryingId(meal.id);
                      await onRetryPendingMeal(meal);
                      setRetryingId(null);
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-[#F59E0B] text-[#0A0A0A] text-xs font-bold flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${retryingId === meal.id ? "animate-spin" : ""}`} />
                    Retry
                  </button>
                ) : (
                  <div className="flex items-center gap-2.5 shrink-0">
                    <div className="text-right tabular-nums">
                      <div className="text-sm font-bold">{Math.round(meal.total_kcal)}</div>
                      <div className="text-[10px] text-[#71717A]">kcal</div>
                    </div>
                    <button
                      type="button"
                      aria-label="Delete meal"
                      onClick={() => onDeleteMeal(meal.id)}
                      className="p-1.5 text-[#71717A] hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
