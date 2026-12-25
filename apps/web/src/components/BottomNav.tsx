"use client";

import { Dumbbell, Flame, Plus, ShieldHalf, TrendingUp } from "lucide-react";

export type AppTab = "today" | "train" | "ranks" | "progress";

interface BottomNavProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  onOpenFab: () => void;
}

export function BottomNav({ activeTab, onChangeTab, onOpenFab }: BottomNavProps) {
  const itemClass = (tab: AppTab) =>
    `flex flex-col items-center justify-center gap-1 flex-1 py-2 text-[10px] font-medium transition-colors ${
      activeTab === tab ? "text-[#10B981]" : "text-[#71717A] hover:text-[#A1A1AA]"
    }`;

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-40 bg-[#0A0A0A]/92 backdrop-blur-xl border-t border-[#242428]"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div className="max-w-lg mx-auto h-16 px-2 flex items-center justify-between relative">
        <button type="button" onClick={() => onChangeTab("today")} className={itemClass("today")}>
          <Flame className="w-5 h-5" strokeWidth={activeTab === "today" ? 2.4 : 1.9} />
          <span>Today</span>
        </button>

        <button type="button" onClick={() => onChangeTab("train")} className={itemClass("train")}>
          <Dumbbell className="w-5 h-5" strokeWidth={activeTab === "train" ? 2.4 : 1.9} />
          <span>Train</span>
        </button>

        {/* Dead-Center Symmetrical Thumb-Reachable Quick-Action FAB (+) */}
        <div className="flex-1 flex items-center justify-center">
          <button
            type="button"
            onClick={onOpenFab}
            aria-label="Quick actions"
            className="-mt-7 w-14 h-14 rounded-full bg-[#10B981] text-[#0A0A0A] shadow-[0_6px_24px_rgba(16,185,129,0.38)] border-4 border-[#0A0A0A] flex items-center justify-center active:scale-95 transition-transform"
          >
            <Plus className="w-7 h-7" strokeWidth={2.6} />
          </button>
        </div>

        <button type="button" onClick={() => onChangeTab("ranks")} className={itemClass("ranks")}>
          <ShieldHalf className="w-5 h-5" strokeWidth={activeTab === "ranks" ? 2.4 : 1.9} />
          <span>Ranks</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab("progress")}
          className={itemClass("progress")}
        >
          <TrendingUp className="w-5 h-5" strokeWidth={activeTab === "progress" ? 2.4 : 1.9} />
          <span>Progress</span>
        </button>
      </div>
    </nav>
  );
}
