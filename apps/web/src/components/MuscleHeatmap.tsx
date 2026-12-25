"use client";

import { useState } from "react";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { HumanAnatomySvg, type AnatomySex } from "./HumanAnatomySvg";
import type { MuscleGroup } from "@/types/db";

interface MuscleHeatmapProps {
  recovery: Record<MuscleGroup, MuscleRecoveryStatus>;
  sex?: AnatomySex;
  onSelectMuscle?: (muscle: MuscleGroup) => void;
}

function fillForReadiness(pct: number): string {
  if (pct >= 80) return "#10B981"; // Ready (Emerald)
  if (pct >= 45) return "#F59E0B"; // Recovering (Amber)
  return "#EF4444"; // Fatigued (Red)
}

export function MuscleHeatmap({ recovery, sex = "male", onSelectMuscle }: MuscleHeatmapProps) {
  const [selected, setSelected] = useState<MuscleGroup>("mid_chest");

  const handlePick = (m: MuscleGroup) => {
    setSelected(m);
    onSelectMuscle?.(m);
  };

  const info = recovery[selected];

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3 text-[11px] text-[#A1A1AA] px-1">
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" /> Ready (≥80%)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" /> Recovering
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" /> Fatigued
        </span>
      </div>

      <HumanAnatomySvg
        selectedMuscle={selected}
        onSelectMuscle={handlePick}
        sex={sex}
        getRegionInfo={(m) => {
          const r = recovery[m];
          return {
            color: fillForReadiness(r.readinessPct),
            badgeText: `${r.readinessPct}%`,
            subtitle: r.status,
            fillOpacity: r.readinessPct >= 80 ? 0.62 : r.readinessPct >= 45 ? 0.78 : 0.9,
          };
        }}
      />

      {/* Selected Muscle Detail Card */}
      <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428]">
        <div className="flex items-center justify-between mb-2">
          <div>
            <h3 className="font-semibold text-sm capitalize">{selected.replace("_", " ")}</h3>
            <p className="text-[11px] text-[#71717A]">
              {info.hoursSinceLastTrained !== null
                ? `Last trained ${info.hoursSinceLastTrained}h ago`
                : "No sets logged in trailing 7 days"}
            </p>
          </div>
          <div className="text-right tabular-nums">
            <div
              className="text-xl font-bold"
              style={{ color: fillForReadiness(info.readinessPct) }}
            >
              {info.readinessPct}%
            </div>
            <div className="text-[10px] uppercase tracking-wider text-[#71717A]">Readiness</div>
          </div>
        </div>

        {/* Weekly sets vs 10–20 hypertrophy band */}
        <div className="mt-3">
          <div className="flex items-center justify-between text-xs mb-1.5 tabular-nums">
            <span className="text-[#A1A1AA]">Weekly Effective Sets</span>
            <span>
              <strong className="text-[#F4F4F5]">{info.weeklyEffectiveSets}</strong>{" "}
              <span className="text-[#71717A]">/ 10–20 target</span>
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#0A0A0A] overflow-hidden relative">
            <div
              className="absolute inset-y-0 bg-[#10B981]/15 border-x border-[#10B981]/40"
              style={{ left: "40%", width: "40%" }}
              title="Optimal 10–20 sets/wk band"
            />
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, (info.weeklyEffectiveSets / 25) * 100)}%`,
                backgroundColor:
                  info.band === "optimal"
                    ? "#10B981"
                    : info.band === "over"
                      ? "#F59E0B"
                      : "#60A5FA",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
