"use client";

import { Camera, Dumbbell, ScanBarcode, X } from "lucide-react";

interface FabActionSheetProps {
  open: boolean;
  onClose: () => void;
  onSnapMeal: () => void;
  onScanBarcodeOrText: () => void;
  onStartWorkout: () => void;
}

export function FabActionSheet({
  open,
  onClose,
  onSnapMeal,
  onScanBarcodeOrText,
  onStartWorkout,
}: FabActionSheetProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#242428] mx-auto mb-4" />
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold tracking-tight">Quick Action</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-[#1C1C20] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSnapMeal();
            }}
            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-[#0A0A0A] border border-[#242428] hover:border-[#10B981]/50 active:scale-[0.99] transition text-left"
          >
            <div className="w-11 h-11 rounded-xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Snap Meal Photo</div>
              <div className="text-xs text-[#A1A1AA]">
                On-device WebP compression · decomposed macros + hidden oil check
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onScanBarcodeOrText();
            }}
            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-[#0A0A0A] border border-[#242428] hover:border-[#10B981]/50 active:scale-[0.99] transition text-left"
          >
            <div className="w-11 h-11 rounded-xl bg-[#3B82F6]/15 text-[#60A5FA] flex items-center justify-center shrink-0">
              <ScanBarcode className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Scan Barcode / Quick Text</div>
              <div className="text-xs text-[#A1A1AA]">
                Open Food Facts · USDA · Nutrition Label OCR · natural language
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onStartWorkout();
            }}
            className="w-full flex items-center gap-3.5 p-4 rounded-2xl bg-[#10B981] text-[#0A0A0A] active:scale-[0.99] transition text-left"
          >
            <div className="w-11 h-11 rounded-xl bg-[#0A0A0A]/15 flex items-center justify-center shrink-0">
              <Dumbbell className="w-5 h-5" />
            </div>
            <div>
              <div className="font-semibold text-sm">Start Workout</div>
              <div className="text-xs text-[#0A0A0A]/75">
                Launch today&apos;s split or start a freestyle session
              </div>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
