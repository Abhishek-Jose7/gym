"use client";

import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Share2, X } from "lucide-react";
import {
  canvasToPngBlob,
  renderLockedInStoryCanvas,
  type StoryCardStyle,
} from "@/lib/story-card";
import type { ActivityEntry } from "@/types/db";

interface ActivityStoryModalProps {
  activity: ActivityEntry | null;
  dateLabel: string;
  steps?: number;
  onClose: () => void;
  onStatusMessage: (msg: string) => void;
}

export function ActivityStoryModal({
  activity,
  dateLabel,
  steps,
  onClose,
  onStatusMessage,
}: ActivityStoryModalProps) {
  const [style, setStyle] = useState<StoryCardStyle>("dark");
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!activity) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setRendering(true);
    void renderLockedInStoryCanvas({
      activity,
      dateLabel,
      style,
      steps,
      photoDataUrl,
    })
      .then((canvas) => canvasToPngBlob(canvas))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return objectUrl;
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activity, dateLabel, style, steps, photoDataUrl]);

  if (!activity) return null;

  const handlePickPhoto = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPhotoDataUrl(reader.result);
        setStyle("photo");
      }
    };
    reader.readAsDataURL(file);
    if (photoInputRef.current) photoInputRef.current.value = "";
  };

  const buildBlob = async (): Promise<Blob> => {
    const canvas = await renderLockedInStoryCanvas({
      activity,
      dateLabel,
      style,
      steps,
      photoDataUrl,
    });
    return canvasToPngBlob(canvas);
  };

  const handleDownload = async () => {
    try {
      const blob = await buildBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = activity.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28) || "activity";
      a.download = `locked-in-${slug}${style === "transparent" ? "-sticker" : ""}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onStatusMessage(
        style === "transparent"
          ? "Saved transparent sticker PNG — drop it over any Story photo!"
          : "Saved LOCKED IN Story card PNG."
      );
    } catch {
      onStatusMessage("Could not export story image.");
    }
  };

  const handleShare = async () => {
    try {
      const blob = await buildBlob();
      const slug = activity.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28) || "activity";
      const file = new File([blob], `locked-in-${slug}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `LOCKED IN — ${activity.label}`,
        });
        return;
      }
      await handleDownload();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      await handleDownload();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="LOCKED IN Story Card"
        className="w-full max-w-sm max-h-[92vh] rounded-t-[28px] sm:rounded-[28px] ui-sheet flex flex-col overflow-hidden text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold leading-tight">Share &ldquo;LOCKED IN&rdquo;</h2>
            <p className="text-[11px] text-[var(--ink-3)]">Estimated stats · 9:16 Story card</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share card"
            className="w-8 h-8 rounded-full ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-3">
          {/* Style switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
            {(
              [
                ["dark", "OLED Dark"],
                ["photo", "Over Photo"],
                ["transparent", "Sticker PNG"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === "photo" && !photoDataUrl) {
                    photoInputRef.current?.click();
                  } else {
                    setStyle(id);
                  }
                }}
                className={`py-1.5 rounded-full text-[11px] font-semibold transition ${
                  style === id
                    ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                    : "text-[var(--ink-3)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handlePickPhoto(e.target.files?.[0])}
          />

          {/* Live 9:16 preview (checkerboard when Transparent Sticker mode!) */}
          <div
            className="mx-auto w-full max-w-[235px] aspect-[9/16] rounded-2xl overflow-hidden border border-[var(--border)] relative flex items-center justify-center"
            style={
              style === "transparent"
                ? {
                    backgroundImage:
                      "linear-gradient(45deg, #24262b 25%, transparent 25%), linear-gradient(-45deg, #24262b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #24262b 75%), linear-gradient(-45deg, transparent 75%, #24262b 75%)",
                    backgroundSize: "18px 18px",
                    backgroundPosition: "0 0, 0 9px, 9px -9px, -9px 0",
                    backgroundColor: "#14161a",
                  }
                : { backgroundColor: "#08090B" }
            }
          >
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt="LOCKED IN story card preview"
                className="w-full h-full object-contain"
              />
            ) : (
              <span className="text-xs text-[var(--ink-3)]">
                {rendering ? "Rendering…" : "Preview unavailable"}
              </span>
            )}
          </div>

          {style === "photo" && (
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="w-full py-2 rounded-xl ui-subtle text-xs font-medium text-[var(--ink-2)] flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              {photoDataUrl ? "Change background photo" : "Choose a photo"}
            </button>
          )}
          {style === "transparent" && (
            <p className="text-[10px] text-center text-[var(--ink-3)]">
              Transparent overlay — paste directly on top of any Instagram Story photo just like Strava.
            </p>
          )}
        </div>

        <div className="px-4 py-3 pb-safe border-t border-[var(--border)] grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="py-2.5 rounded-full ui-card text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Save PNG
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            className="py-2.5 rounded-full btn-electric text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5" /> Share Story
          </button>
        </div>
      </div>
    </div>
  );
}
