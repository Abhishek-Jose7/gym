"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import {
  detectInstallPlatform,
  getInstallSteps,
  type BeforeInstallPromptEvent,
  type InstallPlatform,
  type InstallStepIcon,
} from "@/lib/pwa-install";

interface InstallPwaPromptProps {
  deferredPrompt: BeforeInstallPromptEvent | null;
  onPromptConsumed: () => void;
  onInstalled: () => void;
  onContinueInBrowser: () => void;
  variant?: "fullscreen" | "modal";
}

function StepIcon({ icon }: { icon: InstallStepIcon }) {
  switch (icon) {
    case "share":
      return <Share className="w-4 h-4 text-[var(--accent)]" />;
    case "plus":
      return <PlusSquare className="w-4 h-4 text-[var(--accent)]" />;
    case "menu":
      return <MoreVertical className="w-4 h-4 text-[var(--accent)]" />;
    case "external":
      return <ExternalLink className="w-4 h-4 text-[var(--accent)]" />;
    default:
      return <Download className="w-4 h-4 text-[var(--accent)]" />;
  }
}

export function InstallPwaPrompt({
  deferredPrompt,
  onPromptConsumed,
  onInstalled,
  onContinueInBrowser,
  variant = "fullscreen",
}: InstallPwaPromptProps) {
  const detected = useMemo<InstallPlatform>(() => {
    if (typeof navigator === "undefined") return "desktop";
    return detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints);
  }, []);

  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const [selectedPlatform, setSelectedPlatform] = useState<InstallPlatform>(detected);
  const [showManualSteps, setShowManualSteps] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [dismissedNative, setDismissedNative] = useState(false);

  const instructions = useMemo(
    () => getInstallSteps(selectedPlatform, selectedPlatform === detected ? userAgent : ""),
    [selectedPlatform, detected, userAgent]
  );

  const canUseButton = Boolean(deferredPrompt) && !dismissedNative;
  const shouldShowSteps = !canUseButton || showManualSteps;

  const handleInstallClick = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      onPromptConsumed();
      if (choice.outcome === "accepted") {
        onInstalled();
      } else {
        setDismissedNative(true);
        setShowManualSteps(true);
      }
    } catch {
      onPromptConsumed();
      setDismissedNative(true);
      setShowManualSteps(true);
    } finally {
      setInstalling(false);
    }
  };

  const innerContent = (
    <div className="w-full max-w-md mx-auto flex flex-col justify-between gap-6 flex-1">
      <div className="space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="w-11 h-11 rounded-xl ui-card flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5 text-[var(--ink)]" />
          </div>
          {variant === "modal" && (
            <button
              type="button"
              onClick={onContinueInBrowser}
              aria-label="Close"
              className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Install LOCKIN
          </h1>
          <p className="text-sm text-[var(--ink-2)] leading-relaxed">
            Save LOCKIN to your Home Screen for a smoother, full-screen experience that works even with zero gym signal.
          </p>
        </div>

        {/* Simple Benefit Pills */}
        <div className="grid grid-cols-3 gap-2">
          <div className="p-2.5 rounded-xl ui-subtle text-center space-y-1">
            <Zap className="w-3.5 h-3.5 mx-auto text-[var(--ink)]" />
            <div className="text-[11px] font-medium text-[var(--ink-2)]">Faster open</div>
          </div>
          <div className="p-2.5 rounded-xl ui-subtle text-center space-y-1">
            <WifiOff className="w-3.5 h-3.5 mx-auto text-[var(--ink)]" />
            <div className="text-[11px] font-medium text-[var(--ink-2)]">Works offline</div>
          </div>
          <div className="p-2.5 rounded-xl ui-subtle text-center space-y-1">
            <Smartphone className="w-3.5 h-3.5 mx-auto text-[var(--ink)]" />
            <div className="text-[11px] font-medium text-[var(--ink-2)]">Full screen</div>
          </div>
        </div>

        {/* Primary One-Tap Install Button (when browser supports it) */}
        {canUseButton && (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstallClick()}
              className="w-full py-3.5 rounded-xl btn-electric text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {installing ? "Opening install prompt…" : "Download & Save App"}
            </button>
            <button
              type="button"
              onClick={() => setShowManualSteps((v) => !v)}
              className="w-full text-center text-xs text-[var(--ink-3)] hover:text-[var(--ink-2)] underline underline-offset-2"
            >
              {showManualSteps ? "Hide manual steps" : "See manual steps instead"}
            </button>
          </div>
        )}

        {/* Device-Specific Manual Steps (when button isn't possible or user wants them) */}
        {shouldShowSteps && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                {instructions.heading}
              </span>
              <div className="flex p-0.5 rounded-lg ui-subtle shrink-0">
                {(
                  [
                    ["ios", "iOS"],
                    ["android", "Android"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedPlatform(id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                      selectedPlatform === id
                        ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                        : "text-[var(--ink-3)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {instructions.warning && (
              <div className="p-3 rounded-xl bg-[var(--amber-bg)] text-[var(--amber)] text-xs flex items-start gap-2 leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{instructions.warning}</span>
              </div>
            )}

            <div className="space-y-2">
              {instructions.steps.map((step, idx) => (
                <div
                  key={step.title}
                  className="p-3.5 rounded-xl ui-card flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-[var(--accent-bg)] flex items-center justify-center shrink-0 mt-0.5">
                    <StepIcon icon={step.icon} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--ink)]">
                      {idx + 1}. {step.title}
                    </div>
                    <p className="text-xs text-[var(--ink-2)] mt-0.5 leading-relaxed">
                      {step.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <p className="text-[11px] text-[var(--ink-3)] leading-relaxed">
              {instructions.subheading}
            </p>
          </div>
        )}
      </div>

      {/* Dismiss to Browser */}
      <button
        type="button"
        onClick={onContinueInBrowser}
        className="w-full py-3 rounded-xl ui-card text-sm font-medium text-[var(--ink-2)] hover:text-[var(--ink)] active:scale-[0.99] transition"
      >
        {variant === "modal" ? "Close" : "Continue in browser"}
      </button>
    </div>
  );

  if (variant === "modal") {
    return (
      <div
        className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onContinueInBrowser}
      >
        <div
          className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--bg)] border border-[var(--border)] p-5 pb-safe flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {innerContent}
        </div>
      </div>
    );
  }

  return (
    <main className="fixed inset-0 z-50 bg-[var(--bg)] overflow-y-auto p-6 pt-safe pb-safe flex flex-col">
      {innerContent}
    </main>
  );
}
