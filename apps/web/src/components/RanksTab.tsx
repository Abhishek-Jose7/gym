"use client";

import { useMemo, useState } from "react";
import { Award, Eye, Flame, Shield, Sparkles, Target, TrendingUp } from "lucide-react";
import { formatMuscleLabel } from "@/lib/muscles";
import {
  buildDemoPhysiqueRanks,
  computePhysiqueRanks,
  RANK_TIERS,
  type MuscleRankDetail,
} from "@/lib/ranks";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { formatWeightWithUnit } from "@/lib/units";
import { HumanAnatomySvg, type AnatomySex } from "./HumanAnatomySvg";
import type { Exercise, MuscleGroup, UnitSystem, WorkoutSet } from "@/types/db";

interface RanksTabProps {
  sets: WorkoutSet[];
  exercises: Exercise[];
  recovery: Record<MuscleGroup, MuscleRecoveryStatus>;
  bodyWeightKg: number;
  unit: UnitSystem;
  anatomySex?: AnatomySex;
  onTrainMuscle: (muscle: MuscleGroup) => void;
}

function readinessColor(pct: number): string {
  if (pct >= 80) return "#10B981";
  if (pct >= 45) return "#F59E0B";
  return "#EF4444";
}

export function RanksTab({
  sets,
  exercises,
  recovery,
  bodyWeightKg,
  unit,
  anatomySex = "male",
  onTrainMuscle,
}: RanksTabProps) {
  const realRanks = useMemo(
    () => computePhysiqueRanks({ sets, exercises, bodyWeightKg, recovery }),
    [sets, exercises, bodyWeightKg, recovery]
  );

  const [demoMode, setDemoMode] = useState(false);
  const [viewMode, setViewMode] = useState<"ranks" | "recovery">("ranks");
  const [sex, setSex] = useState<AnatomySex>(anatomySex);
  const [selected, setSelected] = useState<MuscleGroup>("mid_chest");
  const [sortOrder, setSortOrder] = useState<"weakest" | "strongest">("weakest");

  const summary = demoMode ? buildDemoPhysiqueRanks() : realRanks;
  const activeDetail: MuscleRankDetail = summary.muscles[selected];

  const colorFor = (m: MuscleGroup) =>
    viewMode === "ranks"
      ? summary.muscles[m].color
      : readinessColor(summary.muscles[m].readinessPct);

  const badgeText = (m: MuscleGroup) =>
    viewMode === "ranks"
      ? summary.muscles[m].tier
      : `${summary.muscles[m].readinessPct}%`;

  const roster = useMemo(() => {
    const majors: MuscleGroup[] = [
      "upper_chest",
      "mid_chest",
      "lower_chest",
      "front_delts",
      "side_delts",
      "rear_delts",
      "lats",
      "upper_back",
      "lower_back",
      "traps",
      "biceps",
      "triceps",
      "forearms",
      "quads",
      "hamstrings",
      "glutes",
      "calves",
      "abs",
    ];
    const list = majors.map((m) => summary.muscles[m]);
    return list.sort((a, b) => (sortOrder === "weakest" ? a.score - b.score : b.score - a.score));
  }, [summary, sortOrder]);

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-4">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Physique Ranks</h1>
          <p className="text-[11px] text-[#71717A]">
            Upper/Mid/Lower Chest · Front/Side/Rear Delts · F → S+
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex p-0.5 rounded-lg bg-[#141416] border border-[#242428] text-[10px] font-bold">
            {(["male", "female"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSex(g)}
                className={`px-2 py-1 rounded capitalize ${
                  sex === g ? "bg-[#0A0A0A] text-[#10B981]" : "text-[#71717A]"
                }`}
              >
                {g === "male" ? "M" : "F"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setDemoMode((v) => !v)}
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1 transition ${
              demoMode
                ? "bg-[#A855F7]/20 border-[#A855F7] text-purple-300"
                : "bg-[#141416] border-[#242428] text-[#A1A1AA]"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {demoMode ? "Demo" : "Preview"}
          </button>
        </div>
      </header>

      {/* Overall Hunter / Lifter Rank Hero Card */}
      <section
        className="p-4 rounded-2xl bg-[#141416] border relative overflow-hidden"
        style={{
          borderColor: `${summary.overallTier.color}55`,
          boxShadow: `0 0 36px -14px ${summary.overallTier.glow}`,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className="w-16 h-16 rounded-2xl flex flex-col items-center justify-center border-2 shrink-0"
              style={{
                background: `radial-gradient(circle at 30% 30%, ${summary.overallTier.glow}, #0A0A0A 78%)`,
                borderColor: summary.overallTier.color,
              }}
            >
              <span
                className="text-2xl font-black leading-none"
                style={{ color: summary.overallTier.color }}
              >
                {summary.overallTier.tier}
              </span>
              <span className="text-[8px] uppercase tracking-widest text-[#A1A1AA] mt-0.5">
                Rank
              </span>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-[#71717A]">
                Overall Physique
              </div>
              <div className="text-lg font-bold tracking-tight flex items-center gap-1.5">
                <span>{summary.overallTier.label}</span>
                {demoMode && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-semibold">
                    SAMPLE
                  </span>
                )}
              </div>
              <div className="text-xs text-[#A1A1AA] tabular-nums mt-0.5">
                {summary.totalXp.toLocaleString()} XP · Symmetry{" "}
                <strong className="text-[#F4F4F5]">{summary.symmetryScore}/100</strong>
              </div>
            </div>
          </div>

          <div className="text-right tabular-nums shrink-0">
            <div className="text-xl font-black" style={{ color: summary.overallTier.color }}>
              {summary.overallScore}
            </div>
            <div className="text-[9px] uppercase tracking-wider text-[#71717A]">Power</div>
          </div>
        </div>

        {/* XP progress to next overall letter */}
        <div className="mt-3.5">
          <div className="flex justify-between text-[10px] text-[#A1A1AA] mb-1 tabular-nums">
            <span>
              {summary.nextTier
                ? `Next: Rank ${summary.nextTier.tier} (${summary.nextTier.label})`
                : "Max Apex Tier Reached"}
            </span>
            <span className="font-semibold" style={{ color: summary.overallTier.color }}>
              {summary.progressPct}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#0A0A0A] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${summary.progressPct}%`,
                backgroundColor: summary.overallTier.color,
                boxShadow: `0 0 10px ${summary.overallTier.glow}`,
              }}
            />
          </div>
        </div>

        {/* Push/Pull & Upper/Lower Balance */}
        <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-[#242428] text-[11px] tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-[#71717A]">Push / Pull</span>
            <span className="font-semibold text-[#F4F4F5]">
              {summary.pushPullRatio !== null ? `${summary.pushPullRatio.toFixed(2)}×` : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#71717A]">Upper / Lower</span>
            <span className="font-semibold text-[#F4F4F5]">
              {summary.upperLowerRatio !== null ? `${summary.upperLowerRatio.toFixed(2)}×` : "—"}
            </span>
          </div>
        </div>
      </section>

      {/* Mode Switch + Tier Legend */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#141416] border border-[#242428]">
          <button
            type="button"
            onClick={() => setViewMode("ranks")}
            className={`py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              viewMode === "ranks" ? "bg-[#0A0A0A] text-[#10B981] border border-[#242428]" : "text-[#71717A]"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> Rank Tiers (F→S+)
          </button>
          <button
            type="button"
            onClick={() => setViewMode("recovery")}
            className={`py-1.5 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
              viewMode === "recovery" ? "bg-[#0A0A0A] text-[#10B981] border border-[#242428]" : "text-[#71717A]"
            }`}
          >
            <Flame className="w-3.5 h-3.5" /> Recovery %
          </button>
        </div>

        {viewMode === "ranks" && (
          <div className="flex items-center justify-between gap-1 px-1 overflow-x-auto">
            {RANK_TIERS.map((r) => (
              <div
                key={r.tier}
                className="flex items-center gap-1 text-[9px] font-bold shrink-0"
                style={{ color: r.color }}
                title={`${r.tier}: ${r.label}`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color }} />
                <span>{r.tier}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Real Sculpted Human Anatomy Map (Anterior & Posterior + Annotated Callouts) */}
      <HumanAnatomySvg
        selectedMuscle={selected}
        onSelectMuscle={setSelected}
        sex={sex}
        showCallouts
        getRegionInfo={(m) => ({
          color: colorFor(m),
          badgeText: badgeText(m),
          subtitle: summary.muscles[m].label,
          fillOpacity:
            viewMode === "ranks"
              ? summary.muscles[m].score === 0
                ? 0.32
                : 0.78
              : 0.72,
        })}
      />

      {/* Selected Muscle RPG Stat Inspector */}
      <section
        className="p-4 rounded-2xl bg-[#141416] border space-y-3"
        style={{ borderColor: `${activeDetail.color}55` }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-xl border-2 flex items-center justify-center text-xl font-black shrink-0 ${activeDetail.bgClass}`}
              style={{ borderColor: activeDetail.color, boxShadow: `0 0 18px -4px ${activeDetail.glow}` }}
            >
              {activeDetail.tier}
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">
                {formatMuscleLabel(activeDetail.muscle)}
              </h2>
              <p className="text-xs font-medium" style={{ color: activeDetail.color }}>
                {activeDetail.label} · {activeDetail.xp.toLocaleString()} XP
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onTrainMuscle(activeDetail.muscle)}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-[11px] font-semibold text-[#10B981] hover:border-[#10B981]/50"
          >
            Train →
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
          <div className="p-2 rounded-xl bg-[#0A0A0A] border border-[#242428]">
            <div className="text-xs font-bold">
              {activeDetail.bestE1rmKg > 0
                ? formatWeightWithUnit(activeDetail.bestE1rmKg, unit)
                : "—"}
            </div>
            <div className="text-[9px] text-[#71717A]">Best e1RM</div>
          </div>
          <div className="p-2 rounded-xl bg-[#0A0A0A] border border-[#242428]">
            <div className="text-xs font-bold" style={{ color: activeDetail.color }}>
              {activeDetail.bwRatio > 0 ? `${activeDetail.bwRatio}× BW` : "—"}
            </div>
            <div className="text-[9px] text-[#71717A]">Ratio</div>
          </div>
          <div className="p-2 rounded-xl bg-[#0A0A0A] border border-[#242428]">
            <div className="text-xs font-bold text-[#10B981]">
              {activeDetail.readinessPct}%
            </div>
            <div className="text-[9px] text-[#71717A]">Ready</div>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1 tabular-nums">
            <span className="text-[#A1A1AA]">
              {activeDetail.nextTier
                ? `Next: Rank ${activeDetail.nextTier.tier}${
                    activeDetail.targetKgForNextRank
                      ? ` (~${formatWeightWithUnit(activeDetail.targetKgForNextRank, unit)} e1RM)`
                      : ""
                  }`
                : "Peak Apex achieved!"}
            </span>
            <span className="font-bold" style={{ color: activeDetail.color }}>
              {activeDetail.progressPct}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#0A0A0A] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${activeDetail.progressPct}%`, backgroundColor: activeDetail.color }}
            />
          </div>
        </div>

        {activeDetail.bestExerciseName && (
          <p className="text-[11px] text-[#71717A]">
            Top lift: <strong className="text-[#F4F4F5]">{activeDetail.bestExerciseName}</strong> ·{" "}
            {activeDetail.weeklyEffectiveSets} sets last 7d
          </p>
        )}
      </section>

      {/* Weak-Link & Strongest Spotlight */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setSelected(summary.strongestMuscle.muscle)}
          className="p-3 rounded-2xl bg-[#141416] border border-[#242428] text-left space-y-1"
        >
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#10B981]">
            <TrendingUp className="w-3 h-3" /> Strongest
          </div>
          <div className="text-sm font-bold">
            {formatMuscleLabel(summary.strongestMuscle.muscle)}
          </div>
          <div className="text-[11px] font-bold" style={{ color: summary.strongestMuscle.color }}>
            Rank {summary.strongestMuscle.tier} · {summary.strongestMuscle.label}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSelected(summary.weakestMuscle.muscle)}
          className="p-3 rounded-2xl bg-[#141416] border border-[#F59E0B]/35 text-left space-y-1"
        >
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#F59E0B]">
            <Target className="w-3 h-3" /> Weak Link
          </div>
          <div className="text-sm font-bold">
            {formatMuscleLabel(summary.weakestMuscle.muscle)}
          </div>
          <div className="text-[11px] font-bold" style={{ color: summary.weakestMuscle.color }}>
            Rank {summary.weakestMuscle.tier} · {summary.weakestMuscle.label}
          </div>
        </button>
      </div>

      {/* Achievements / Badges Strip */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA] flex items-center gap-1.5">
          <Award className="w-3.5 h-3.5 text-[#F59E0B]" />
          Badges ({summary.badges.filter((b) => b.unlocked).length}/{summary.badges.length})
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {summary.badges.map((b) => (
            <div
              key={b.id}
              className={`p-3 rounded-2xl border flex items-start gap-2.5 ${
                b.unlocked ? "bg-[#141416]" : "bg-[#0A0A0A] opacity-55 border-[#242428]"
              }`}
              style={b.unlocked ? { borderColor: `${b.color}66` } : undefined}
            >
              <Shield
                className="w-4 h-4 shrink-0 mt-0.5"
                style={{ color: b.unlocked ? b.color : "#52525B" }}
              />
              <div>
                <div className="text-xs font-bold leading-tight">{b.title}</div>
                <div className="text-[10px] text-[#71717A] mt-0.5">{b.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Ranked Muscle Roster */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
            All Muscle Levels
          </h3>
          <button
            type="button"
            onClick={() => setSortOrder((s) => (s === "weakest" ? "strongest" : "weakest"))}
            className="text-[11px] text-[#10B981] font-medium"
          >
            Sort: {sortOrder === "weakest" ? "Weakest First" : "Strongest First"}
          </button>
        </div>

        <div className="space-y-1.5">
          {roster.map((m) => (
            <button
              key={m.muscle}
              type="button"
              onClick={() => setSelected(m.muscle)}
              className="w-full p-2.5 rounded-xl bg-[#141416] border border-[#242428] flex items-center gap-3 text-left"
            >
              <div
                className={`w-8 h-8 rounded-lg border font-black text-xs flex items-center justify-center shrink-0 ${m.bgClass}`}
                style={{ borderColor: m.color }}
              >
                {m.tier}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold truncate">{formatMuscleLabel(m.muscle)}</span>
                  <span className="text-[10px] text-[#A1A1AA] tabular-nums">{m.label}</span>
                </div>
                <div className="h-1.5 rounded-full bg-[#0A0A0A] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.min(100, m.progressPct)}%`, backgroundColor: m.color }}
                  />
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
