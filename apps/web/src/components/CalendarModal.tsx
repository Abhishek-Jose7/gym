"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { parseLogicalDate } from "@/lib/date";

interface CalendarModalProps {
  open: boolean;
  selectedDate: string;
  todayDate: string;
  mealDates: Set<string>;
  workoutDates: Set<string>;
  onSelectDate: (date: string) => void;
  onClose: () => void;
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad(monthIdx + 1)}-${pad(day)}`;
}

export function CalendarModal({
  open,
  selectedDate,
  todayDate,
  mealDates,
  workoutDates,
  onSelectDate,
  onClose,
}: CalendarModalProps) {
  const initial = parseLogicalDate(selectedDate);
  const [viewYear, setViewYear] = useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = useState(initial.getMonth()); // 0..11

  const today = parseLogicalDate(todayDate);
  const isCurrentOrFutureMonth =
    viewYear > today.getFullYear() ||
    (viewYear === today.getFullYear() && viewMonth >= today.getMonth());

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) out.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      out.push({ iso: toIso(viewYear, viewMonth, d), day: d });
    }
    return out;
  }, [viewYear, viewMonth]);

  if (!open) return null;

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-[26px] sm:rounded-[26px] ui-sheet p-5 pb-safe text-[var(--ink)] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous year"
              onClick={() => setViewYear((y) => y - 1)}
              className="px-2 h-8 rounded-lg ui-subtle text-xs font-medium text-[var(--ink-2)]"
            >
              «
            </button>
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <span className="text-sm font-semibold tracking-tight">{monthLabel}</span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Next month"
              disabled={isCurrentOrFutureMonth}
              onClick={() => shiftMonth(1)}
              className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)] disabled:opacity-25"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Close calendar"
              onClick={onClose}
              className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Weekday labels */}
        <div className="grid grid-cols-7 text-center text-[11px] font-medium text-[var(--ink-3)]">
          {WEEKDAYS.map((w, i) => (
            <span key={`${w}-${i}`}>{w}</span>
          ))}
        </div>

        {/* Days grid */}
        <div className="grid grid-cols-7 gap-y-1 text-center tabular-nums">
          {cells.map((cell, idx) => {
            if (!cell) return <span key={`empty-${idx}`} />;
            const isFuture = cell.iso > todayDate;
            const isSelected = cell.iso === selectedDate;
            const isToday = cell.iso === todayDate;
            const hasMeal = mealDates.has(cell.iso);
            const hasWorkout = workoutDates.has(cell.iso);

            return (
              <button
                key={cell.iso}
                type="button"
                disabled={isFuture}
                onClick={() => {
                  onSelectDate(cell.iso);
                  onClose();
                }}
                className={`mx-auto w-9 h-9 rounded-full flex flex-col items-center justify-center gap-0.5 text-xs font-medium transition disabled:opacity-20 ${
                  isSelected
                    ? "bg-[var(--cta-bg)] text-[var(--cta-ink)] font-semibold"
                    : isToday
                      ? "border border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--ink)]"
                      : "text-[var(--ink-2)] hover:bg-[var(--surface-2)]"
                }`}
              >
                <span className="leading-none">{cell.day}</span>
                <span className="flex items-center gap-0.5 h-1">
                  {hasMeal && (
                    <span
                      className={`w-1 h-1 rounded-full ${
                        isSelected ? "bg-[var(--cta-ink)]/70" : "bg-[var(--ink-3)]"
                      }`}
                    />
                  )}
                  {hasWorkout && (
                    <span
                      className={`w-1 h-1 rounded-full ${
                        isSelected ? "bg-[var(--cta-ink)]" : "bg-[var(--accent)]"
                      }`}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Legend & Jump to Today */}
        <div className="flex items-center justify-between pt-3 border-t border-[var(--border)] text-[11px] text-[var(--ink-3)]">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--ink-3)]" /> Meals
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" /> Workout
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectDate(todayDate);
              onClose();
            }}
            className="font-semibold text-[var(--ink)] underline underline-offset-2"
          >
            Today
          </button>
        </div>
      </div>
    </div>
  );
}
