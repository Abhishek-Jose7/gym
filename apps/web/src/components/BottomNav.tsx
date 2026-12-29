"use client";

import { BarChart3, Dumbbell, Home, Plus, Shield, User } from "lucide-react";

export type AppTab = "today" | "train" | "ranks" | "progress" | "profile";

interface BottomNavProps {
  activeTab: AppTab;
  onChangeTab: (tab: AppTab) => void;
  onOpenFab: () => void;
  hideFab?: boolean;
  fabLabel?: string;
}

const TABS: Array<{ id: AppTab; label: string; Icon: typeof Home }> = [
  { id: "today", label: "Today", Icon: Home },
  { id: "train", label: "Train", Icon: Dumbbell },
  { id: "ranks", label: "Ranks", Icon: Shield },
  { id: "progress", label: "Progress", Icon: BarChart3 },
  { id: "profile", label: "Profile", Icon: User },
];

export function BottomNav({ activeTab, onChangeTab, onOpenFab, hideFab, fabLabel }: BottomNavProps) {
  const contextualLabel =
    fabLabel ?? (activeTab === "train" ? "Start workout" : "Add");
  const FabIcon = activeTab === "train" ? Dumbbell : Plus;

  return (
    <>
      {!hideFab && (
        <button
          type="button"
          onClick={onOpenFab}
          aria-label={contextualLabel}
          className="fixed right-4 z-40 h-12 px-4 rounded-full btn-electric flex items-center gap-2 text-xs font-semibold active:scale-95 transition-transform shadow-lg"
          style={{ bottom: "calc(78px + env(safe-area-inset-bottom, 0px))" }}
        >
          <FabIcon className="w-4 h-4" strokeWidth={2.3} />
          <span>{contextualLabel}</span>
        </button>
      )}

      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-40 ui-nav"
        style={{ paddingBottom: "max(8px, env(safe-area-inset-bottom, 0px))" }}
      >
        <div className="max-w-lg mx-auto h-[58px] px-2 flex items-center justify-between">
          {TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTab(id)}
                className={`flex flex-col items-center justify-center gap-1 flex-1 h-12 rounded-xl text-[10px] transition-colors ${
                  active ? "text-[var(--ink)] font-semibold" : "text-[var(--ink-3)] font-medium"
                }`}
              >
                <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.2 : 1.75} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
