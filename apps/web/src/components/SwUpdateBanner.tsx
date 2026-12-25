"use client";

import { RefreshCw } from "lucide-react";

interface SwUpdateBannerProps {
  visible: boolean;
  onReload: () => void;
}

/**
 * PRD Section 8.2: Only rendered on the Today tab when NO workout is active
 * so a service worker update never wipes unsaved sets mid-session.
 */
export function SwUpdateBanner({ visible, onReload }: SwUpdateBannerProps) {
  if (!visible) return null;
  return (
    <div className="mb-3 p-3 rounded-xl bg-[#141416] border border-[#10B981]/40 flex items-center justify-between gap-3">
      <div className="text-xs text-[#F4F4F5]">
        <span className="font-semibold text-[#10B981]">Update ready</span> — tap to load the latest version safely.
      </div>
      <button
        type="button"
        onClick={onReload}
        className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#10B981] text-[#0A0A0A] text-xs font-semibold active:scale-95 transition"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        Reload
      </button>
    </div>
  );
}
