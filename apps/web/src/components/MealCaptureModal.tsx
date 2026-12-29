"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  Copy,
  FileText,
  Loader2,
  MessageSquareText,
  ScanBarcode,
  Search,
  Upload,
  X,
} from "lucide-react";
import { analyzeMealPhoto, ocrNutritionLabel, parseMealText } from "@/lib/ai-client";
import { isLateNightWindow, toLogicalDate, yesterdayLogicalDate } from "@/lib/date";
import { db } from "@/lib/db";
import { lookupBarcodeWithFallback, searchFoodsGrounded } from "@/lib/food-apis";
import { ensurePrepStateLabel, inferPrepState, isConvertibleStaple } from "@/lib/food-utils";
import { compressImageForAi } from "@/lib/image";
import { ALL_MEAL_SLOTS, inferDefaultMealSlot } from "@/lib/reminders";
import { uuidv7 } from "@/lib/uuid";
import type { MealDraft } from "./MealReviewSheet";
import type { CachedFoodRecord, MealLog, MealSlot, UserProfile } from "@/types/db";

export type CaptureInitialMode = "photo" | "barcode" | "text" | "search" | "staples";

interface MealCaptureModalProps {
  open: boolean;
  initialMode: CaptureInitialMode;
  userId: string;
  profile: UserProfile;
  todayMeals: MealLog[];
  onClose: () => void;
  onDraftReady: (draft: MealDraft) => void;
  onPendingSaved: (msg: string) => void;
  savedStaples: MealLog[];
  onRelogStaple: (staple: MealLog, logicalDate: string) => Promise<void>;
  onCopyYesterday: (logicalDate: string) => Promise<void>;
}

function formatSearchFoodLabel(food: CachedFoodRecord): { displayName: string; prepHint?: string } {
  if (!isConvertibleStaple(food.name)) return { displayName: food.name };
  const state = inferPrepState(food.name);
  const label = state === "raw" || state === "dry" ? "raw/dry" : "cooked";
  return {
    displayName: ensurePrepStateLabel(food.name, state),
    prepHint: label,
  };
}

export function MealCaptureModal({
  open,
  initialMode,
  userId,
  profile,
  todayMeals,
  onClose,
  onDraftReady,
  onPendingSaved,
  savedStaples,
  onRelogStaple,
  onCopyYesterday,
}: MealCaptureModalProps) {
  const [mode, setMode] = useState<CaptureInitialMode>(initialMode);
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [logicalDate, setLogicalDate] = useState<string>(() => toLogicalDate());
  const [lateNightPrompt, setLateNightPrompt] = useState(false);

  // Photo state (separate camera vs library inputs so Android/iOS both work cleanly!)
  const cameraFileRef = useRef<HTMLInputElement>(null);
  const libraryFileRef = useRef<HTMLInputElement>(null);
  const cameraFileRef2 = useRef<HTMLInputElement>(null);
  const libraryFileRef2 = useRef<HTMLInputElement>(null);
  const labelCameraRef = useRef<HTMLInputElement>(null);
  const labelLibraryRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressed, setCompressed] = useState<{
    base64: string;
    mimeType: "image/webp" | "image/jpeg";
    byteSize: number;
    dataUrl: string;
  } | null>(null);
  const [previewUrl2, setPreviewUrl2] = useState<string | null>(null);
  const [compressed2, setCompressed2] = useState<{
    base64: string;
    mimeType: "image/webp" | "image/jpeg";
    byteSize: number;
    dataUrl: string;
  } | null>(null);
  const [contextHint, setContextHint] = useState("");

  // Text / Barcode / Search state
  const [freeText, setFreeText] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [barcodeMiss, setBarcodeMiss] = useState(false);
  const [scannerActive, setScannerActive] = useState(false);
  const scannerDivId = "lockin-qr-reader";
  const scannerInstanceRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CachedFoodRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setMode(initialMode);
      setErrorMsg(null);
      setBarcodeMiss(false);
      setLateNightPrompt(isLateNightWindow());
      setLogicalDate(toLogicalDate());
      setMealSlot(inferDefaultMealSlot({ profile, todayMeals }));
    } else if (!open) {
      stopScanner();
    }
    wasOpenRef.current = open;
  }, [open, initialMode, profile, todayMeals]);

  useEffect(() => () => stopScanner(), []);

  useEffect(() => {
    if (!open || mode !== "search") return;
    let cancelled = false;
    const t = setTimeout(() => {
      void searchFoodsGrounded(searchQuery).then((res) => {
        if (!cancelled) setSearchResults(res);
      });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, mode, searchQuery]);

  const stopScanner = () => {
    const inst = scannerInstanceRef.current;
    if (inst) {
      scannerInstanceRef.current = null;
      void inst.stop().then(() => inst.clear()).catch(() => {});
    }
    setScannerActive(false);
  };

  if (!open) return null;

  const handlePhotoPicked = async (file: File | undefined, slot: 1 | 2 = 1) => {
    if (!file) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await compressImageForAi(file, 1024, 0.8);
      const next = {
        base64: res.base64,
        mimeType: res.mimeType,
        byteSize: res.byteSize,
        dataUrl: res.dataUrl,
      };
      if (slot === 2) {
        setCompressed2(next);
        setPreviewUrl2(res.dataUrl);
      } else {
        setCompressed(next);
        setPreviewUrl(res.dataUrl);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load photo.");
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzePhoto = async () => {
    if (!compressed) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await analyzeMealPhoto({
        imageBase64: compressed.base64,
        mimeType: compressed.mimeType,
        ...(compressed2
          ? { secondaryImageBase64: compressed2.base64, secondaryMimeType: compressed2.mimeType }
          : {}),
        contextHint: contextHint.trim(),
      });
      const realItems = (res.items ?? []).filter((it) => !it.is_hidden_calorie);
      if (!res.is_food || res.items.length === 0 || realItems.length === 0) {
        setErrorMsg(
          res.error_reason?.trim() ||
            "No food, nutrition label, or receipt detected in this photo. Try retaking it or type the meal."
        );
        return;
      }
      onDraftReady({
        title: res.title || "Scanned Meal",
        meal_slot: mealSlot,
        source: "photo",
        ai_confidence: res.overall_confidence ?? "medium",
        imageType: res.image_type,
        sanityWarning: res.sanity_warning,
        requiresClarification: res.requires_clarification,
        clarificationQuestion: res.clarification_question,
        detectedDrinkContainer: res.detected_drink_container,
        viewsReceived: res.views_received ?? (compressed2 ? 2 : 1),
        isSamePlate: res.is_same_plate,
        samePlateConfidence: res.same_plate_confidence,
        viewReconciliationNote: res.view_reconciliation_note,
        items: res.items,
        thumbDataUrl: compressed.dataUrl,
        logicalDate,
      });
      setPreviewUrl(null);
      setCompressed(null);
      setPreviewUrl2(null);
      setCompressed2(null);
      setContextHint("");
      onClose();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "";
      const needsAuth = /MISSING_BEARER_TOKEN|INVALID_TOKEN|INVALID_JWT|JWT_EXPIRED|UNAUTHORIZED/i.test(errMsg);
      const isOffline = errMsg === "OFFLINE" || (typeof navigator !== "undefined" && !navigator.onLine);
      const isTimeout = err instanceof Error && (err.name === "AbortError" || /timeout|abort/i.test(errMsg));
      const isCap = /429|daily.*cap/i.test(errMsg);
      const blobKey = `meal-thumb-${uuidv7()}`;
      const now = new Date().toISOString();
      await Promise.all([
        db.local_blobs.put({
          key: blobKey,
          mime_type: compressed.mimeType,
          data_url: compressed.dataUrl,
          created_at: now,
        }),
        db.meal_logs.put({
          id: uuidv7(),
          user_id: userId,
          logical_date: logicalDate,
          logged_at: now,
          meal_slot: mealSlot,
          source: "pending_ai",
          title: contextHint.trim() || "Saved photo (waiting to scan)",
          local_thumb_blob_key: blobKey,
          pending_context_hint: contextHint.trim() || null,
          total_kcal: 0,
          protein_g: 0,
          carbs_g: 0,
          fat_g: 0,
          fiber_g: 0,
          ai_confidence: null,
          oil_mode: null,
          is_saved_staple: false,
          sync_status: "pending",
          updated_at: now,
          deleted_at: null,
        }),
      ]);
      onPendingSaved(
        needsAuth
          ? "Saved locally — sign in again from Settings, then tap Retry on Today."
          : isOffline
            ? "You're offline — photo saved locally. Tap Retry on Today when back online."
            : isCap
              ? `Saved locally — ${errMsg}`
              : isTimeout
                ? "Scan took too long — photo saved locally. Tap Retry on Today."
                : `Saved locally — couldn't analyze right now (${errMsg || "server busy"}). Tap Retry on Today.`
      );
      setPreviewUrl(null);
      setCompressed(null);
      setContextHint("");
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleParseText = async () => {
    const q = freeText.trim();
    if (q.length < 3) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await parseMealText(q);
      const realItems = (res.items ?? []).filter((it) => !it.is_hidden_calorie);
      if (!res.is_food || res.items.length === 0 || realItems.length === 0) {
        setErrorMsg(res.error_reason?.trim() || "Couldn't find any food in that description.");
        return;
      }
      onDraftReady({
        title: res.title || q.slice(0, 40),
        meal_slot: mealSlot,
        source: "text",
        ai_confidence: res.overall_confidence ?? "medium",
        imageType: res.image_type,
        sanityWarning: res.sanity_warning,
        requiresClarification: res.requires_clarification,
        clarificationQuestion: res.clarification_question,
        detectedDrinkContainer: res.detected_drink_container,
        viewsReceived: 1,
        isSamePlate: res.is_same_plate,
        samePlateConfidence: res.same_plate_confidence,
        viewReconciliationNote: res.view_reconciliation_note,
        items: res.items,
        logicalDate,
      });
      setFreeText("");
      onClose();
    } catch {
      setErrorMsg("Couldn't look that up right now. Try Search or enter manually below.");
    } finally {
      setLoading(false);
    }
  };

  const handleBarcodeLookup = async (codeRaw: string) => {
    const code = codeRaw.trim();
    if (!code) return;
    setLoading(true);
    setErrorMsg(null);
    setBarcodeMiss(false);
    try {
      const found = await lookupBarcodeWithFallback(code);
      if (!found) {
        setBarcodeMiss(true);
        setErrorMsg("Barcode not found. Snap the nutrition label below to read it directly.");
        return;
      }
      const ratio = found.serving_size_g / 100;
      onDraftReady({
        title: found.brand ? `${found.brand} ${found.name}` : found.name,
        meal_slot: mealSlot,
        source: "barcode",
        ai_confidence: "high",
        logicalDate,
        items: [
          {
            name: found.name,
            grams: found.serving_size_g,
            unit_label: `1 serving (${found.serving_size_g}g)`,
            kcal: Math.round(found.kcal_per_100g * ratio),
            protein_g: Math.round(found.protein_per_100g * ratio * 10) / 10,
            carbs_g: Math.round(found.carbs_per_100g * ratio * 10) / 10,
            fat_g: Math.round(found.fat_per_100g * ratio * 10) / 10,
            fiber_g: Math.round(found.fiber_per_100g * ratio * 10) / 10,
            confidence: "high",
            is_hidden_calorie: false,
          },
        ],
      });
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const startLiveBarcodeScanner = async () => {
    setErrorMsg(null);
    setScannerActive(true);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode(scannerDivId);
      scannerInstanceRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 140 } },
        (decodedText) => {
          stopScanner();
          setBarcodeInput(decodedText);
          void handleBarcodeLookup(decodedText);
        },
        () => {}
      );
    } catch {
      setScannerActive(false);
      setErrorMsg("Camera unavailable — type the barcode number or snap the nutrition label.");
    }
  };

  const handleLabelOcrFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const img = await compressImageForAi(file, 1024, 0.85);
      const res = await ocrNutritionLabel({
        imageBase64: img.base64,
        mimeType: img.mimeType,
      });
      if (!res.is_label) {
        setErrorMsg(res.error_reason || "Couldn't read a nutrition label in that photo.");
        return;
      }
      const servingG = res.serving_size_g || 100;
      const ratio = servingG / 100;
      const cacheId = barcodeInput.trim() ? `ocr:${barcodeInput.trim()}` : `ocr:${uuidv7()}`;
      await db.food_cache.put({
        id: cacheId,
        source: "label_ocr",
        barcode: barcodeInput.trim() || null,
        name: res.product_name || "Scanned Product",
        brand: "",
        serving_size_g: servingG,
        kcal_per_100g: res.kcal_per_100g,
        protein_per_100g: res.protein_per_100g,
        carbs_per_100g: res.carbs_per_100g,
        fat_per_100g: res.fat_per_100g,
        fiber_per_100g: res.fiber_per_100g ?? 0,
        cached_at: new Date().toISOString(),
      });
      onDraftReady({
        title: res.product_name || "Packaged Product",
        meal_slot: mealSlot,
        source: "label_ocr",
        ai_confidence: res.confidence ?? "medium",
        imageType: "nutrition_label",
        sanityWarning: res.sanity_warning,
        logicalDate,
        thumbDataUrl: img.dataUrl,
        items: [
          {
            name: res.product_name || "Packaged Product",
            grams: servingG,
            unit_label: `${servingG}g serving`,
            kcal: Math.round(res.kcal_per_100g * ratio),
            protein_g: Math.round(res.protein_per_100g * ratio * 10) / 10,
            carbs_g: Math.round(res.carbs_per_100g * ratio * 10) / 10,
            fat_g: Math.round(res.fat_per_100g * ratio * 10) / 10,
            fiber_g: Math.round((res.fiber_per_100g ?? 0) * ratio * 10) / 10,
            confidence: res.confidence ?? "medium",
            is_hidden_calorie: false,
          },
        ],
      });
      onClose();
    } catch {
      setErrorMsg("Couldn't read that label right now. Try entering it manually.");
    } finally {
      setLoading(false);
    }
  };

  const today = toLogicalDate();
  const yesterday = yesterdayLogicalDate();

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-2xl bg-[var(--bg)] border-t border-[var(--border)] p-5 pb-safe text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold tracking-tight">Log meal</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Late-Night Logging */}
        {lateNightPrompt && (
          <div className="mb-3 p-3 rounded-xl bg-[var(--amber-bg)] flex items-center justify-between gap-2 text-xs text-[var(--amber)]">
            <span>Late-night meal? Log under:</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setLogicalDate(yesterday)}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  logicalDate === yesterday ? "btn-electric" : "ui-card text-[var(--ink-2)]"
                }`}
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => setLogicalDate(today)}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  logicalDate === today ? "btn-electric" : "ui-card text-[var(--ink-2)]"
                }`}
              >
                Today
              </button>
            </div>
          </div>
        )}

        {/* Meal Slot Row */}
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
          {ALL_MEAL_SLOTS.map((slot) => (
            <button
              key={slot}
              type="button"
              onClick={() => setMealSlot(slot)}
              className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium capitalize border transition ${
                mealSlot === slot
                  ? "bg-[var(--cta-bg)] border-[var(--cta-bg)] text-[var(--cta-ink)]"
                  : "ui-subtle text-[var(--ink-2)]"
              }`}
            >
              {slot.replace("_", " ")}
            </button>
          ))}
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-xl ui-subtle mb-4">
          {(
            [
              ["photo", "Photo", Camera],
              ["text", "Type", MessageSquareText],
              ["barcode", "Barcode", ScanBarcode],
              ["search", "Search", Search],
              ["staples", "Copy", Copy],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                stopScanner();
                setMode(id);
                setErrorMsg(null);
              }}
              className={`flex flex-col items-center gap-0.5 py-2 rounded-lg text-[10px] font-medium transition ${
                mode === id
                  ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] font-semibold"
                  : "text-[var(--ink-3)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mb-3 p-3 rounded-xl bg-[var(--amber-bg)] text-xs text-[var(--amber)] flex items-start gap-2 leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* PHOTO CAPTURE */}
        {mode === "photo" && (
          <div className="space-y-3">
            <input
              ref={cameraFileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                void handlePhotoPicked(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <input
              ref={libraryFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handlePhotoPicked(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <input
              ref={cameraFileRef2}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                void handlePhotoPicked(e.target.files?.[0], 2);
                e.currentTarget.value = "";
              }}
            />
            <input
              ref={libraryFileRef2}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handlePhotoPicked(e.target.files?.[0], 2);
                e.currentTarget.value = "";
              }}
            />
            {previewUrl ? (
              <div className="space-y-2.5">
                <div className={`grid gap-2 ${previewUrl2 ? "grid-cols-2" : "grid-cols-1"}`}>
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewUrl}
                      alt="Meal photo 1"
                      width={768}
                      height={512}
                      className="w-full h-44 object-cover rounded-xl border border-[var(--border)]"
                    />
                    <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-semibold text-white">
                      Angle 1
                    </span>
                    <button
                      type="button"
                      aria-label="Remove photo 1"
                      onClick={() => {
                        setPreviewUrl(null);
                        setCompressed(null);
                        setPreviewUrl2(null);
                        setCompressed2(null);
                      }}
                      className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/70 flex items-center justify-center text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {previewUrl2 && (
                    <div className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrl2}
                        alt="Meal photo 2 (side angle)"
                        width={768}
                        height={512}
                        className="w-full h-44 object-cover rounded-xl border border-[var(--border)]"
                      />
                      <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-semibold text-white">
                        Angle 2
                      </span>
                      <button
                        type="button"
                        aria-label="Remove second photo"
                        onClick={() => {
                          setPreviewUrl2(null);
                          setCompressed2(null);
                        }}
                        className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/70 flex items-center justify-center text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                {!previewUrl2 && (
                  <div className="p-2.5 rounded-xl ui-subtle flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-2)] leading-tight">
                      Optional: add a side angle for better portion depth (1 credit)
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => cameraFileRef2.current?.click()}
                        className="px-2.5 py-1.5 rounded-lg ui-card text-[10px] font-semibold flex items-center gap-1"
                      >
                        <Camera className="w-3 h-3" /> Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => libraryFileRef2.current?.click()}
                        className="px-2.5 py-1.5 rounded-lg ui-card text-[10px] font-semibold flex items-center gap-1"
                      >
                        <Upload className="w-3 h-3" /> Library
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraFileRef.current?.click()}
                    className="h-36 rounded-2xl ui-card flex flex-col items-center justify-center gap-2 hover:bg-[var(--surface-2)] active:scale-[0.98] transition"
                  >
                    <span className="w-10 h-10 rounded-full ui-subtle flex items-center justify-center">
                      <Camera className="w-5 h-5 text-[var(--ink)]" />
                    </span>
                    <span className="text-sm font-semibold text-[var(--ink)]">Take photo</span>
                    <span className="text-[11px] text-[var(--ink-3)]">Open camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => libraryFileRef.current?.click()}
                    className="h-36 rounded-2xl ui-card flex flex-col items-center justify-center gap-2 hover:bg-[var(--surface-2)] active:scale-[0.98] transition"
                  >
                    <span className="w-10 h-10 rounded-full ui-subtle flex items-center justify-center">
                      <Upload className="w-5 h-5 text-[var(--ink)]" />
                    </span>
                    <span className="text-sm font-semibold text-[var(--ink)]">Photo library</span>
                    <span className="text-[11px] text-[var(--ink-3)]">Choose saved pic</span>
                  </button>
                </div>
                <p className="text-[11px] text-[var(--ink-3)] text-center">
                  Works with plates, nutrition labels, and food order screenshots.
                </p>
              </div>
            )}

            <input
              type="text"
              value={contextHint}
              onChange={(e) => setContextHint(e.target.value)}
              placeholder='Optional note (e.g. "home-cooked, less oil, half bowl")'
              className="w-full px-3 py-2.5 rounded-lg ui-input text-xs"
            />

            <button
              type="button"
              disabled={!compressed || loading}
              onClick={handleAnalyzePhoto}
              className="w-full py-3 rounded-xl btn-electric font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? "Checking photos…" : compressed2 ? "Estimate macros (2 angles)" : "Estimate macros"}
            </button>
          </div>
        )}

        {/* NATURAL LANGUAGE TEXT */}
        {mode === "text" && (
          <div className="space-y-3">
            <textarea
              rows={3}
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
              placeholder='e.g. "2 boiled eggs, 150g chicken breast, 2 rotis, 1 bowl dal"'
              className="w-full px-3.5 py-3 rounded-xl ui-input text-sm resize-none"
            />
            <button
              type="button"
              disabled={loading || freeText.trim().length < 3}
              onClick={handleParseText}
              className="w-full py-3 rounded-xl btn-electric font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? "Calculating…" : "Break down macros"}
            </button>
            <button
              type="button"
              onClick={() => {
                onDraftReady({
                  title: "Custom meal",
                  meal_slot: mealSlot,
                  source: "manual",
                  ai_confidence: "high",
                  logicalDate,
                  items: [
                    {
                      name: "Food item",
                      grams: 100,
                      unit_label: "1 serving",
                      kcal: 0,
                      protein_g: 0,
                      carbs_g: 0,
                      fat_g: 0,
                      fiber_g: 0,
                      confidence: "high",
                      is_hidden_calorie: false,
                    },
                  ],
                });
                onClose();
              }}
              className="w-full py-2.5 rounded-xl ui-card text-xs font-medium text-[var(--ink-2)]"
            >
              Enter numbers manually
            </button>
          </div>
        )}

        {/* BARCODE + LABEL FALLBACK */}
        {mode === "barcode" && (
          <div className="space-y-3">
            <div
              id={scannerDivId}
              className={scannerActive ? "rounded-xl overflow-hidden border border-[var(--border)]" : "hidden"}
            />
            {!scannerActive && (
              <button
                type="button"
                onClick={startLiveBarcodeScanner}
                className="w-full py-3 rounded-xl ui-card text-sm font-medium flex items-center justify-center gap-2"
              >
                <ScanBarcode className="w-4 h-4 text-[var(--ink)]" />
                Open barcode camera
              </button>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Or enter barcode number"
                className="flex-1 px-3 py-2.5 rounded-lg ui-input text-xs tabular-nums"
              />
              <button
                type="button"
                disabled={loading || !barcodeInput.trim()}
                onClick={() => handleBarcodeLookup(barcodeInput)}
                className="px-4 py-2.5 rounded-lg btn-electric text-xs font-semibold disabled:opacity-40"
              >
                {loading ? "…" : "Find"}
              </button>
            </div>

            <input
              ref={labelCameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                void handleLabelOcrFile(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <input
              ref={labelLibraryRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void handleLabelOcrFile(e.target.files?.[0]);
                e.currentTarget.value = "";
              }}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => labelCameraRef.current?.click()}
                className={`py-2.5 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  barcodeMiss
                    ? "bg-[var(--amber-bg)] border-[var(--amber)]/40 text-[var(--amber)]"
                    : "ui-subtle text-[var(--ink-2)]"
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                Scan label
              </button>
              <button
                type="button"
                onClick={() => labelLibraryRef.current?.click()}
                className={`py-2.5 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${
                  barcodeMiss
                    ? "bg-[var(--amber-bg)] border-[var(--amber)]/40 text-[var(--amber)]"
                    : "ui-subtle text-[var(--ink-2)]"
                }`}
              >
                {barcodeMiss ? <FileText className="w-3.5 h-3.5" /> : <Upload className="w-3.5 h-3.5" />}
                Label from library
              </button>
            </div>
          </div>
        )}

        {/* FOOD SEARCH */}
        {mode === "search" && (
          <div className="space-y-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search foods (rice, oats, chicken, paneer…)"
              className="w-full px-3.5 py-2.5 rounded-lg ui-input text-xs"
            />
            <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl bg-[var(--surface)]">
              {searchResults.length === 0 ? (
                <p className="text-xs text-[var(--ink-3)] py-6 text-center px-4">
                  No matches yet. Type a food name to search or scan a barcode.
                </p>
              ) : (
                searchResults.map((food) => {
                  const ratio = food.serving_size_g / 100;
                  const formatted = formatSearchFoodLabel(food);
                  return (
                    <button
                      key={food.id}
                      type="button"
                      onClick={() => {
                        onDraftReady({
                          title: formatted.displayName,
                          meal_slot: mealSlot,
                          source: food.source === "open_food_facts" ? "barcode" : "manual",
                          ai_confidence: "high",
                          logicalDate,
                          items: [
                            {
                              name: formatted.displayName,
                              grams: food.serving_size_g,
                              unit_label: `${food.serving_size_g}g`,
                              kcal: Math.round(food.kcal_per_100g * ratio),
                              protein_g: Math.round(food.protein_per_100g * ratio * 10) / 10,
                              carbs_g: Math.round(food.carbs_per_100g * ratio * 10) / 10,
                              fat_g: Math.round(food.fat_per_100g * ratio * 10) / 10,
                              fiber_g: Math.round(food.fiber_per_100g * ratio * 10) / 10,
                              confidence: "high",
                              prep_state: formatted.prepHint === "raw/dry" ? "raw" : "cooked",
                              is_hidden_calorie: false,
                            },
                          ],
                        });
                        onClose();
                      }}
                      className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-[var(--surface-2)] transition"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--ink)] truncate">
                          {formatted.displayName}
                        </div>
                        <div className="text-[11px] text-[var(--ink-3)] tabular-nums">
                          {Math.round(food.kcal_per_100g)} kcal · {food.protein_per_100g}g P per 100g
                          {food.brand ? ` · ${food.brand}` : ""}
                        </div>
                      </div>
                      <span className="text-xs font-medium text-[var(--ink-2)] shrink-0">Add</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* COPY YESTERDAY & STAPLES */}
        {mode === "staples" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={async () => {
                await onCopyYesterday(logicalDate);
                onClose();
              }}
              className="w-full py-3 rounded-xl ui-card text-xs font-medium flex items-center justify-center gap-2"
            >
              <Copy className="w-4 h-4 text-[var(--ink-2)]" />
              Copy yesterday&apos;s meals ({yesterday})
            </button>
            <div className="text-[11px] font-semibold text-[var(--ink-3)] uppercase tracking-wider pt-1">
              Saved staples
            </div>
            {savedStaples.length === 0 ? (
              <p className="text-xs text-[var(--ink-3)] py-2">
                Save a meal as a staple when logging to add it again in one tap.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl bg-[var(--surface)] max-h-56 overflow-y-auto">
                {savedStaples.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={async () => {
                      await onRelogStaple(st, logicalDate);
                      onClose();
                    }}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-[var(--surface-2)]"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-medium text-[var(--ink)] truncate">{st.title}</div>
                      <div className="text-[11px] text-[var(--ink-3)] tabular-nums">
                        {Math.round(st.total_kcal)} kcal · {Math.round(st.protein_g)}g P
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[var(--ink)] shrink-0">+ Log</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
