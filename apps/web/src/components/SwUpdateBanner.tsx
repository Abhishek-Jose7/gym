"use client";

import { RefreshCw } from "lucide-react";

interface SwUpdateBannerProps {
  visible: boolean;
  onReload: () => void;
}

export function SwUpdateBanner({ visible, onReload }: SwUpdateBannerProps) {
  if (!visible) return null;
  return (
    <div className="p-3 rounded-xl ui-card flex items-center justify-between gap-3">
      <div className="text-xs text-[var(--ink)]">
        <span className="font-semibold">New update ready</span> — reload when you&apos;re done.
      </div>
      <button
        type="button"
        onClick={onReload}
        className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg btn-electric text-xs font-semibold active:scale-95 transition"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        Reload
      </button>
    </div>
  );
}
