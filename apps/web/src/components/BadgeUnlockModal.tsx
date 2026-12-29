"use client";

import { Share2, X } from "lucide-react";
import { BADGE_TIER_STYLES, type BadgeStatus } from "@/lib/badges";
import { toLogicalDate } from "@/lib/date";
import { canvasToPngBlob, renderBadgeStoryCanvas } from "@/lib/story-card";
import { BadgeArt } from "./BadgeArt";

interface BadgeUnlockModalProps {
  badge: BadgeStatus | null;
  remainingCount?: number;
  onClose: () => void;
  onViewAll?: () => void;
  onStatusMessage?: (msg: string) => void;
}

export async function shareBadgeStory(badge: BadgeStatus, onStatusMessage?: (msg: string) => void) {
  try {
    const canvas = await renderBadgeStoryCanvas(badge, toLogicalDate());
    const blob = await canvasToPngBlob(canvas);
    const slug = badge.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "badge";
    const file = new File([blob], `locked-in-badge-${slug}.png`, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: `LOCKED IN — ${badge.title}`,
      });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `locked-in-badge-${slug}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onStatusMessage?.("Saved LOCKED IN badge story card PNG!");
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return;
    onStatusMessage?.("Could not share badge image.");
  }
}

export function BadgeUnlockModal({
  badge,
  remainingCount = 0,
  onClose,
  onViewAll,
  onStatusMessage,
}: BadgeUnlockModalProps) {
  if (!badge) return null;
  const st = BADGE_TIER_STYLES[badge.tier];

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Badge unlocked: ${badge.title}`}
        className="w-full max-w-xs rounded-[28px] ui-sheet p-6 text-center space-y-4 relative border"
        style={{ borderColor: st.border }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full ui-subtle flex items-center justify-center text-[var(--ink-2)]"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1 pt-1">
          <div
            className="text-[10px] font-bold uppercase tracking-[0.2em]"
            style={{ color: st.color }}
          >
            Badge Unlocked
          </div>
          <span
            className="inline-block text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full"
            style={{ backgroundColor: st.bg, color: st.color }}
          >
            {st.label}
          </span>
        </div>

        <div className="flex justify-center py-2">
          <BadgeArt badgeId={badge.id} tier={badge.tier} unlocked size={126} />
        </div>

        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight">{badge.title}</h2>
          <p className="text-xs text-[var(--ink-2)] leading-relaxed">{badge.desc}</p>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <button
            type="button"
            onClick={() => void shareBadgeStory(badge, onStatusMessage)}
            className="py-2.5 rounded-full ui-card text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5 text-[var(--accent)]" /> Share
          </button>
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 rounded-full btn-electric text-xs font-bold"
          >
            {remainingCount > 0 ? `Next (${remainingCount})` : "Nice!"}
          </button>
        </div>

        {onViewAll && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onViewAll();
            }}
            className="text-[11px] font-medium text-[var(--ink-3)] hover:text-[var(--ink)] underline underline-offset-2"
          >
            View all badges
          </button>
        )}
      </div>
    </div>
  );
}
