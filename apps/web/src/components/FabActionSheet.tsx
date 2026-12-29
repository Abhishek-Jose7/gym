"use client";

import { Camera, Dumbbell, MessageSquareText, ScanBarcode, X } from "lucide-react";

interface FabActionSheetProps {
  open: boolean;
  onClose: () => void;
  onSnapMeal: () => void;
  onQuickTextLog: () => void;
  onScanBarcodeOrText: () => void;
  onStartWorkout: () => void;
}

export function FabActionSheet({
  open,
  onClose,
  onSnapMeal,
  onQuickTextLog,
  onScanBarcodeOrText,
  onStartWorkout,
}: FabActionSheetProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-2xl bg-[var(--bg)] border-t border-[var(--border)] p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold">Quick Add</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onStartWorkout();
            }}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-xl ui-card text-left"
          >
            <div className="w-10 h-10 rounded-lg btn-electric flex items-center justify-center shrink-0">
              <Dumbbell className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Start workout</div>
              <div className="text-xs text-[var(--ink-3)]">Pick your split day and add exercises</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onQuickTextLog();
            }}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-xl ui-card text-left"
          >
            <div className="w-10 h-10 rounded-lg bg-[var(--blue-bg)] text-[var(--blue)] flex items-center justify-center shrink-0">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Type a meal</div>
              <div className="text-xs text-[var(--ink-3)]">e.g. &ldquo;2 eggs, toast and whey shake&rdquo;</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSnapMeal();
            }}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-xl ui-card text-left"
          >
            <div className="w-10 h-10 rounded-lg bg-[var(--accent-bg)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Scan meal, label or receipt</div>
              <div className="text-xs text-[var(--ink-3)]">Take a photo or upload from gallery</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onScanBarcodeOrText();
            }}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-xl ui-card text-left"
          >
            <div className="w-10 h-10 rounded-lg ui-subtle text-[var(--ink)] flex items-center justify-center shrink-0">
              <ScanBarcode className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Scan barcode</div>
              <div className="text-xs text-[var(--ink-3)]">Packaged foods &amp; nutrition labels</div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
