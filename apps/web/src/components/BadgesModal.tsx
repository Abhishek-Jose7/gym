"use client";

import { useState } from "react";
import { Lock, Trophy, X } from "lucide-react";
import { BADGE_TIER_STYLES, type BadgeCategory, type BadgeStatus } from "@/lib/badges";
import { BadgeArt } from "./BadgeArt";

interface BadgesModalProps {
  open: boolean;
  onClose: () => void;
  badges: BadgeStatus[];
}

export function BadgesModal({ open, onClose, badges }: BadgesModalProps) {
  const [filter, setFilter] = useState<"all" | "earned" | BadgeCategory>("all");

  if (!open) return null;

  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const visible = badges
    .filter((b) => {
      if (filter === "all") return true;
      if (filter === "earned") return b.unlocked;
      return b.category === filter;
    })
    .sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || b.progressPct - a.progressPct);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your badges"
        className="w-full max-w-md max-h-[85vh] rounded-t-[28px] sm:rounded-[28px] ui-sheet flex flex-col overflow-hidden text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 pb-3 flex items-center justify-between border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-[var(--accent-bg)] text-[var(--accent)] flex items-center justify-center">
              <Trophy className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold leading-tight">Badges</h2>
              <p className="text-xs text-[var(--ink-3)] tabular-nums">
                {unlockedCount} of {badges.length} earned from real logs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close badges"
            className="w-8 h-8 rounded-full ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 flex gap-1.5 overflow-x-auto border-b border-[var(--border)]">
          {(
            [
              ["all", "All"],
              ["earned", "Earned"],
              ["training", "Training"],
              ["strength", "Strength"],
              ["consistency", "Habits"],
              ["nutrition", "Food & Water"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                filter === id ? "btn-electric" : "ui-subtle text-[var(--ink-2)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-2 gap-3">
          {visible.length === 0 ? (
            <div className="col-span-2 py-10 text-center text-xs text-[var(--ink-3)]">
              No badges earned here yet — keep logging workouts and meals!
            </div>
          ) : (
            visible.map((badge) => {
              const st = BADGE_TIER_STYLES[badge.tier];
              return (
                <div
                  key={badge.id}
                  className="p-3.5 rounded-[22px] ui-card flex flex-col justify-between gap-2.5 text-center relative overflow-hidden"
                  style={{
                    borderColor: badge.unlocked ? st.border : undefined,
                    opacity: badge.unlocked ? 1 : 0.78,
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: badge.unlocked ? st.bg : "var(--surface-2)",
                        color: badge.unlocked ? st.color : "var(--ink-3)",
                      }}
                    >
                      {st.label}
                    </span>
                    {!badge.unlocked && (
                      <Lock className="w-3 h-3 text-[var(--ink-3)] shrink-0" aria-label="Locked" />
                    )}
                  </div>

                  <div className="flex justify-center py-0.5">
                    <BadgeArt
                      badgeId={badge.id}
                      tier={badge.tier}
                      unlocked={badge.unlocked}
                      size={74}
                    />
                  </div>

                  <div>
                    <div className="text-xs font-bold leading-snug">{badge.title}</div>
                    <p className="text-[10px] text-[var(--ink-3)] mt-0.5 leading-snug">
                      {badge.desc}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${badge.progressPct}%`,
                          backgroundColor: badge.unlocked ? st.color : "var(--ink-3)",
                        }}
                      />
                    </div>
                    <div className="text-[10px] tabular-nums text-[var(--ink-2)] font-medium">
                      {badge.progressLabel}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
