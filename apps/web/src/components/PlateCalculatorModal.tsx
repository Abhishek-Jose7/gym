"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { calculatePlates } from "@/lib/plates";
import type { UnitSystem } from "@/types/db";

interface PlateCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  initialWeight: number;
  unit: UnitSystem;
}

const PLATE_COLORS: Record<number, string> = {
  45: "bg-blue-600 border-blue-400 h-20",
  25: "bg-red-600 border-red-400 h-20",
  35: "bg-yellow-500 border-yellow-300 h-18 text-black",
  20: "bg-blue-600 border-blue-400 h-20",
  15: "bg-yellow-500 border-yellow-300 h-16 text-black",
  10: "bg-emerald-600 border-emerald-400 h-14",
  5: "bg-zinc-200 border-white h-12 text-black",
  2.5: "bg-zinc-500 border-zinc-300 h-10",
  1.25: "bg-zinc-700 border-zinc-400 h-8",
};

export function PlateCalculatorModal({
  open,
  onClose,
  initialWeight,
  unit: defaultUnit,
}: PlateCalculatorModalProps) {
  const [unit, setUnit] = useState<UnitSystem>(defaultUnit);
  const [target, setTarget] = useState(
    String(initialWeight > 0 ? Math.round(initialWeight) : defaultUnit === "kg" ? 100 : 225)
  );
  const [bar, setBar] = useState<number>(defaultUnit === "kg" ? 20 : 45);

  if (!open) return null;

  const breakdown = calculatePlates(Number(target) || 0, unit, bar);
  const expandedPlates = breakdown.perSide.flatMap((p) =>
    Array.from({ length: p.count }, () => p.plate)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#141416] border border-[#242428] p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold">Barbell Plate Calculator</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#0A0A0A] border border-[#242428] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-2 mb-4">
          <input
            type="number"
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="flex-1 px-4 py-3 rounded-2xl bg-[#0A0A0A] border border-[#242428] text-xl font-bold tabular-nums"
          />
          <div className="flex p-1 rounded-2xl bg-[#0A0A0A] border border-[#242428]">
            {(["kg", "lb"] as UnitSystem[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => {
                  if (u !== unit) {
                    const num = Number(target) || 0;
                    setTarget(String(u === "lb" ? Math.round(num * 2.20462) : Math.round(num / 2.20462)));
                    setUnit(u);
                    setBar(u === "kg" ? 20 : 45);
                  }
                }}
                className={`px-3.5 rounded-xl text-xs font-bold uppercase ${
                  unit === u ? "bg-[#10B981] text-[#0A0A0A]" : "text-[#71717A]"
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 mb-5">
          <span className="text-xs text-[#A1A1AA]">Bar:</span>
          {(unit === "kg" ? [20, 15, 25] : [45, 35]).map((bw) => (
            <button
              key={bw}
              type="button"
              onClick={() => setBar(bw)}
              className={`px-3 py-1 rounded-full text-xs font-semibold tabular-nums border ${
                bar === bw
                  ? "bg-[#10B981]/15 border-[#10B981] text-[#10B981]"
                  : "bg-[#0A0A0A] border-[#242428] text-[#71717A]"
              }`}
            >
              {bw} {unit}
            </button>
          ))}
        </div>

        {/* Visual sleeve diagram */}
        <div className="h-28 rounded-2xl bg-[#0A0A0A] border border-[#242428] px-4 flex items-center justify-start gap-1.5 overflow-x-auto mb-4">
          <div className="w-6 h-5 bg-zinc-500 rounded-sm shrink-0" title="Bar shaft" />
          <div className="w-2.5 h-9 bg-zinc-400 rounded-sm shrink-0" title="Sleeve collar" />
          {expandedPlates.length === 0 ? (
            <span className="text-xs text-[#71717A] ml-2">Empty bar ({bar} {unit})</span>
          ) : (
            expandedPlates.map((p, idx) => (
              <div
                key={`${p}-${idx}`}
                className={`min-w-8 px-1 rounded border flex items-center justify-center text-[10px] font-bold tabular-nums shrink-0 ${
                  PLATE_COLORS[p] ?? "bg-zinc-600 border-zinc-400 h-12"
                }`}
              >
                {p}
              </div>
            ))
          )}
          <div className="flex-1 h-4 bg-zinc-600 rounded-r min-w-4" />
        </div>

        <div className="flex items-center justify-between text-xs text-[#A1A1AA] tabular-nums">
          <span>
            Per side:{" "}
            <strong className="text-[#F4F4F5]">
              {breakdown.perSide.length === 0
                ? "None"
                : breakdown.perSide.map((p) => `${p.count}×${p.plate}${unit}`).join(" + ")}
            </strong>
          </span>
          <span>
            Loaded: <strong className="text-[#10B981]">{breakdown.achievedWeight} {unit}</strong>
          </span>
        </div>
        {breakdown.remainderPerSide > 0 && (
          <p className="text-[11px] text-[#F59E0B] mt-2 tabular-nums">
            Closest loadable weight is {breakdown.remainderPerSide} {unit} light per side.
          </p>
        )}
      </div>
    </div>
  );
}
