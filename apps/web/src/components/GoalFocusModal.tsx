"use client";

import { useMemo, useState } from "react";
import { Check, Play, Target, X } from "lucide-react";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import {
  buildGoalRecommendations,
  formatGoalMuscleChip,
  TRAINING_GOALS,
  type SuggestedGoalWorkout,
  type TrainingGoalId,
} from "@/lib/training-goals";
import type { Exercise, MuscleGroup, UserProfile, WorkoutSession, WorkoutSet } from "@/types/db";

interface GoalFocusModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  exercises: Exercise[];
  sessions?: WorkoutSession[];
  sets?: WorkoutSet[];
  recovery?: Record<MuscleGroup, MuscleRecoveryStatus>;
  muscleScores?: Partial<Record<MuscleGroup, number>>;
  onSaveGoals: (goalIds: TrainingGoalId[]) => Promise<void>;
  onStartSuggestedWorkout: (workout: SuggestedGoalWorkout) => Promise<void>;
}

export function GoalFocusModal({
  open,
  onClose,
  profile,
  exercises,
  sessions,
  sets,
  recovery,
  muscleScores,
  onSaveGoals,
  onStartSuggestedWorkout,
}: GoalFocusModalProps) {
  const [selectedIds, setSelectedIds] = useState<TrainingGoalId[]>(() => {
    const saved = (profile.training_goals ?? []).filter((id): id is TrainingGoalId =>
      TRAINING_GOALS.some((g) => g.id === id)
    );
    return saved.length > 0 ? saved : [];
  });
  const [saving, setSaving] = useState(false);

  const plan = useMemo(
    () =>
      buildGoalRecommendations({
        goalIds: selectedIds,
        exercises,
        equipmentProfile: profile.equipment_profile,
        injuries: profile.injuries,
        sessions,
        sets,
        recovery,
        muscleScores,
        weeklyGoalWorkouts: profile.weekly_goal_workouts,
      }),
    [selectedIds, exercises, profile.equipment_profile, profile.injuries, profile.weekly_goal_workouts, sessions, sets, recovery, muscleScores]
  );

  if (!open) return null;

  const toggleGoal = (id: TrainingGoalId) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveGoals(selectedIds);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Training goals and workout suggestions"
        className="w-full max-w-md max-h-[88vh] rounded-t-[28px] sm:rounded-[28px] ui-sheet flex flex-col overflow-hidden text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 pb-3 flex items-center justify-between border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-[var(--accent-bg)] text-[var(--accent)] flex items-center justify-center">
              <Target className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold leading-tight">Training Goal</h2>
              <p className="text-xs text-[var(--ink-3)]">Pick one or more — we tailor suggestions</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close goals"
            className="w-8 h-8 rounded-full ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Multi-select Goal Grid */}
          <div className="grid grid-cols-2 gap-2">
            {TRAINING_GOALS.map((g) => {
              const active = selectedIds.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggleGoal(g.id)}
                  className={`p-3 rounded-2xl border text-left transition ${
                    active
                      ? "bg-[var(--accent-bg)] border-[var(--accent)]"
                      : "ui-card border-[var(--border)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <span className={`text-xs font-bold ${active ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>
                      {g.shortLabel}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                  </div>
                  <p className="text-[10px] text-[var(--ink-3)] mt-1 leading-snug">{g.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Live Tailored Recommendations */}
          <div className="p-3.5 rounded-2xl ui-card space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-[var(--ink)]">
                {selectedIds.length === 0
                  ? "Preview (Aesthetic default)"
                  : `Your Plan (${plan.selected.map((s) => s.shortLabel).join(" + ")})`}
              </span>
              <span className="text-[var(--ink-3)] tabular-nums">{plan.blendedRestSec}s rest</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2 rounded-xl ui-subtle">
                <div className="text-[10px] text-[var(--ink-3)]">Rep range</div>
                <div className="font-semibold text-[var(--ink)] mt-0.5">{plan.blendedRepRange}</div>
              </div>
              <div className="p-2 rounded-xl ui-subtle">
                <div className="text-[10px] text-[var(--ink-3)]">Recommended split</div>
                <div className="font-semibold text-[var(--ink)] mt-0.5 leading-snug">
                  {plan.weeklySplitHint.split(" · ")[0]}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-[var(--ink-2)] leading-snug">{plan.weeklySplitHint}</p>
            {plan.weakestFocusMuscles.length > 0 && (
              <p className="text-[10px] text-[var(--accent)] font-medium">
                Prioritizing your lowest-ranked muscles:{" "}
                {plan.weakestFocusMuscles.map(formatGoalMuscleChip).join(", ")}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              {plan.priorityMuscles.map((m) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded-full ui-subtle text-[10px] font-medium text-[var(--ink-2)]"
                >
                  {formatGoalMuscleChip(m)}
                </span>
              ))}
            </div>
            <p className="text-[10px] text-[var(--ink-3)] leading-snug pt-1 border-t border-[var(--border)]">
              {plan.nutritionCue}
            </p>
          </div>

          {/* Suggested Workouts (1-tap Start!) */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)] px-0.5">
              Suggested Workouts (matched to your gear)
            </div>
            {plan.workouts.map((w) => (
              <div key={w.id} className="p-3.5 rounded-2xl ui-card space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{w.title}</div>
                    <p className="text-[10px] text-[var(--ink-3)] mt-0.5">{w.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    disabled={w.exercises.length === 0}
                    onClick={() => {
                      void onStartSuggestedWorkout(w);
                      onClose();
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-lg btn-electric text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"
                  >
                    <Play className="w-3 h-3" /> Start
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {w.exercises.map((ex) => (
                    <span
                      key={ex.id}
                      className="px-2 py-0.5 rounded-md ui-subtle text-[10px] text-[var(--ink-2)]"
                    >
                      {ex.name}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 border-t border-[var(--border)] flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-3 rounded-xl ui-card text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="flex-1 py-3 rounded-xl btn-electric text-xs font-bold disabled:opacity-40"
          >
            {saving ? "Saving…" : selectedIds.length === 0 ? "Save Goal" : `Save ${selectedIds.length} Goal${selectedIds.length > 1 ? "s" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}
