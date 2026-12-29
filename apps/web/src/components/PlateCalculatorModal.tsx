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
  45: "bg-sky-600 border-sky-300 h-20 text-white",
  25: "bg-rose-600 border-rose-300 h-20 text-white",
  35: "bg-amber-400 border-amber-200 h-18 text-black",
  20: "bg-sky-600 border-sky-300 h-20 text-white",
  15: "bg-amber-400 border-amber-200 h-16 text-black",
  10: "bg-emerald-500 border-emerald-200 h-14 text-black",
  5: "bg-white border-zinc-200 h-12 text-black",
  2.5: "bg-zinc-400 border-zinc-200 h-10 text-black",
  1.25: "bg-zinc-600 border-zinc-300 h-8 text-white",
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
      className="fixed inset-0 z-50 bg-black/45  flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-2xl glass-card-strong p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold">Barbell Plate Calculator</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full glass-pill flex items-center justify-center text-[var(--ink-2)]"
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
            className="flex-1 px-4 py-3 rounded-2xl glass-pill text-xl font-bold tabular-nums"
          />
          <div className="flex p-1 rounded-2xl glass-pill">
            {(["kg", "lb"] as UnitSystem[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => {
                  if (u !== unit) {
                    const num = Number(target) || 0;
                    setTarget(
                      String(u === "lb" ? Math.round(num * 2.20462) : Math.round(num / 2.20462))
                    );
                    setUnit(u);
                    setBar(u === "kg" ? 20 : 45);
                  }
                }}
                className={`px-3.5 rounded-xl text-xs font-bold uppercase ${
                  unit === u ? "btn-electric" : "text-[var(--ink-3)]"
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        {/* 1-tap non-standard gym barbell weights (20 / 15 / 10 kg or 45 / 35 / 25 lb) */}
        <div className="flex items-center gap-2 mb-5">
          <span className="text-xs text-[var(--ink-2)]">Bar:</span>
          {(unit === "kg" ? [20, 15, 10] : [45, 35, 25]).map((bw) => (
            <button
              key={bw}
              type="button"
              onClick={() => setBar(bw)}
              className={`px-3 py-1 rounded-full text-xs font-bold tabular-nums border ${
                bar === bw ? "btn-accent border-transparent" : "glass-pill text-[var(--ink-2)]"
              }`}
            >
              {bw} {unit}
            </button>
          ))}
        </div>

        <div className="h-28 rounded-2xl glass-pill px-4 flex items-center justify-start gap-1.5 overflow-x-auto mb-4">
          <div className="w-6 h-5 bg-zinc-500 rounded-sm shrink-0" title="Bar shaft" />
          <div className="w-2.5 h-9 bg-zinc-400 rounded-sm shrink-0" title="Sleeve collar" />
          {expandedPlates.length === 0 ? (
            <span className="text-xs text-[var(--ink-3)] ml-2">
              Empty bar ({bar} {unit})
            </span>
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

        <div className="flex items-center justify-between text-xs text-[var(--ink-2)] tabular-nums">
          <span>
            Per side:{" "}
            <strong className="text-[var(--ink)]">
              {breakdown.perSide.length === 0
                ? "None"
                : breakdown.perSide.map((p) => `${p.count}×${p.plate}${unit}`).join(" + ")}
            </strong>
          </span>
          <span>
            Loaded: <strong className="text-[var(--ink)]">{breakdown.achievedWeight} {unit}</strong>
          </span>
        </div>
        {breakdown.remainderPerSide > 0 && (
          <p className="text-[11px] text-[var(--amber)] mt-2 tabular-nums">
            Closest loadable weight is {breakdown.remainderPerSide} {unit} light per side.
          </p>
        )}
      </div>
    </div>
  );
}
