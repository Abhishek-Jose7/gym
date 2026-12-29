"use client";

import { useMemo } from "react";
import { Download, MoreVertical, PlusSquare, Share, X } from "lucide-react";
import { detectInstallPlatform, getInstallSteps } from "@/lib/pwa-install";

interface InstallTopBannerProps {
  hasNativePrompt: boolean;
  onInstallClick: () => void;
  onDismiss: () => void;
}

/**
 * Unmistakable floating install popup shown every time the app is opened in a browser tab
 * (never inside the installed Home Screen app). Uses the native 1-tap button when Chromium
 * provides `beforeinstallprompt`, and otherwise shows crisp device-specific steps directly.
 */
export function InstallTopBanner({
  hasNativePrompt,
  onInstallClick,
  onDismiss,
}: InstallTopBannerProps) {
  const platform = useMemo(
    () =>
      typeof navigator !== "undefined"
        ? detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints)
        : "desktop",
    []
  );
  const steps = useMemo(
    () =>
      getInstallSteps(
        platform,
        typeof navigator !== "undefined" ? navigator.userAgent : ""
      ),
    [platform]
  );

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Install LOCKIN"
        className="w-full max-w-sm rounded-[24px] ui-sheet p-5 text-[var(--ink)] space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[var(--cta-bg)] text-[var(--cta-ink)] flex items-center justify-center shrink-0">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Install LOCKIN</h2>
              <p className="text-xs text-[var(--ink-3)] mt-0.5">
                Full-screen offline app on your Home Screen.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--ink-3)] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hasNativePrompt ? (
          <button
            type="button"
            onClick={onInstallClick}
            className="w-full py-3.5 rounded-full btn-electric text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition"
          >
            <Download className="w-4 h-4" />
            Install App Now
          </button>
        ) : (
          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            {steps.warning && (
              <p className="text-[11px] text-[var(--amber)] bg-[var(--amber-bg)] px-2.5 py-2 rounded-lg leading-relaxed">
                {steps.warning}
              </p>
            )}
            {steps.steps.map((s, idx) => (
              <div key={s.title} className="flex items-start gap-2.5 text-xs">
                <span className="w-5 h-5 rounded-md ui-subtle flex items-center justify-center shrink-0 mt-0.5 text-[var(--ink-2)]">
                  {s.icon === "share" ? (
                    <Share className="w-3 h-3" />
                  ) : s.icon === "menu" ? (
                    <MoreVertical className="w-3 h-3" />
                  ) : (
                    <PlusSquare className="w-3 h-3" />
                  )}
                </span>
                <div>
                  <span className="font-medium text-[var(--ink)]">
                    {idx + 1}. {s.title}
                  </span>
                  <span className="block text-[11px] text-[var(--ink-3)] leading-snug">
                    {s.detail}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onDismiss}
          className="w-full py-2 rounded-full text-xs font-medium text-[var(--ink-3)] hover:text-[var(--ink-2)]"
        >
          Not now
        </button>
      </div>
    </div>
  );
}
