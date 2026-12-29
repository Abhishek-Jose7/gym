"use client";

import { useState } from "react";
import { Layers, Plus, Trash2, X } from "lucide-react";
import {
  applyDynamicSplit,
  autoNameDayFromMuscles,
  SPLIT_MUSCLE_CHIPS,
  SPLIT_PRESETS,
  type CustomDayDraft,
} from "@/lib/split-builder";
import { uuidv7 } from "@/lib/uuid";
import type { MuscleGroup, UserProfile } from "@/types/db";

interface SplitBuilderModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onApplied: (msg: string) => void;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SplitBuilderModal({ open, onClose, profile, onApplied }: SplitBuilderModalProps) {
  const [splitName, setSplitName] = useState("6-Day Hybrid");
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [days, setDays] = useState<CustomDayDraft[]>(() =>
    SPLIT_PRESETS.find((p) => p.id === "hybrid_6")!.days.map((d) => ({
      id: uuidv7(),
      day_name: d.day_name,
      day_of_week: d.day_of_week,
      muscles: [...d.muscles],
    }))
  );
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const loadPreset = (presetId: string) => {
    const p = SPLIT_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setSplitName(p.name);
    setDays(
      p.days.map((d) => ({
        id: uuidv7(),
        day_name: d.day_name,
        day_of_week: d.day_of_week,
        muscles: [...d.muscles],
      }))
    );
  };

  const toggleDayMuscle = (dayId: string, muscle: MuscleGroup) => {
    setDays((prev) =>
      prev.map((d) => {
        if (d.id !== dayId) return d;
        const exists = d.muscles.includes(muscle);
        const nextMuscles = exists ? d.muscles.filter((m) => m !== muscle) : [...d.muscles, muscle];
        return {
          ...d,
          muscles: nextMuscles,
          day_name: autoNameDayFromMuscles(nextMuscles),
        };
      })
    );
  };

  const handleSave = async () => {
    const validDays = days.filter((d) => d.muscles.length > 0);
    if (validDays.length === 0) return;
    setSaving(true);
    try {
      const created = await applyDynamicSplit({
        userId: profile.id,
        splitName,
        days: validDays,
        equipmentProfile: profile.equipment_profile,
        injuries: profile.injuries,
        replaceExisting,
      });
      onApplied(`Built ${splitName} (${created.length} blank days ready — add lifts or snap machines on start).`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[92vh] rounded-t-[28px] glass-card-strong border-b-0 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[var(--border)]">
          <div>
            <h2 className="text-base font-bold flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[var(--ink-2)]" />
              Dynamic Split Builder
            </h2>
            <p className="text-[11px] text-[var(--ink-3)]">
              Pick a preset or build any day-by-day combo — days start blank so you add your exact lifts or snap machines.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--surface-2)] border border-[var(--border)] flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Quick Presets */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-2)]">
              Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SPLIT_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => loadPreset(p.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    splitName === p.name
                      ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                      : "bg-[var(--surface-2)] border-[var(--border)] text-[var(--ink-2)]"
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          {/* Split Name */}
          <input
            type="text"
            value={splitName}
            onChange={(e) => setSplitName(e.target.value)}
            placeholder="Split name (e.g. My 6-Day Aesthetic)"
            className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs font-semibold"
          />

          {/* Dynamic Day Cards */}
          <div className="space-y-3">
            {days.map((day, idx) => (
              <div key={day.id} className="p-3 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] space-y-2.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold px-2 py-1 rounded-lg glass-card-surface text-[var(--accent)] shrink-0">
                    D{idx + 1}
                  </span>
                  <input
                    type="text"
                    value={day.day_name}
                    onChange={(e) =>
                      setDays((prev) =>
                        prev.map((d) => (d.id === day.id ? { ...d, day_name: e.target.value } : d))
                      )
                    }
                    className="flex-1 bg-transparent text-xs font-bold focus:outline-none min-w-0"
                  />
                  <select
                    value={day.day_of_week ?? ""}
                    onChange={(e) =>
                      setDays((prev) =>
                        prev.map((d) =>
                          d.id === day.id
                            ? { ...d, day_of_week: e.target.value === "" ? null : Number(e.target.value) }
                            : d
                        )
                      )
                    }
                    className="px-2 py-1 rounded-lg glass-card-surface border border-[var(--border)] text-[10px]"
                  >
                    <option value="">Rot.</option>
                    {WEEKDAYS.map((w, wi) => (
                      <option key={w} value={wi}>{w}</option>
                    ))}
                  </select>
                  {days.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setDays((prev) => prev.filter((d) => d.id !== day.id))}
                      aria-label="Remove day"
                      className="text-[var(--ink-3)] hover:text-red-400 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Muscle chips */}
                <div className="flex flex-wrap gap-1">
                  {SPLIT_MUSCLE_CHIPS.map((chip) => {
                    const active = day.muscles.includes(chip.id);
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => toggleDayMuscle(day.id, chip.id)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border transition ${
                          active
                            ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                            : "glass-card-surface border-[var(--border)] text-[var(--ink-3)]"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {days.length < 7 && (
              <button
                type="button"
                onClick={() =>
                  setDays((prev) => [
                    ...prev,
                    {
                      id: uuidv7(),
                      day_name: "Custom Day",
                      day_of_week: (prev.length + 1) % 7,
                      muscles: [],
                    },
                  ])
                }
                className="w-full py-2.5 rounded-xl bg-[var(--surface-2)] border border-dashed border-[var(--border)] text-xs font-semibold text-[var(--accent)] flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Training Day
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--ink-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
              className="accent-[var(--ink)]"
            />
            Replace existing routine templates with this split
          </label>
        </div>

        <div className="px-5 py-3 pb-safe border-t border-[var(--border)]">
          <button
            type="button"
            disabled={saving || days.every((d) => d.muscles.length === 0)}
            onClick={() => void handleSave()}
            className="w-full py-3.5 rounded-2xl btn-electric text-sm font-bold disabled:opacity-45"
          >
            {saving ? "Building Split…" : `Save Split (${days.filter((d) => d.muscles.length > 0).length} Days)`}
          </button>
        </div>
      </div>
    </div>
  );
}
