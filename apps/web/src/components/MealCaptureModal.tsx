"use client";

import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Copy,
  FileText,
  Loader2,
  ScanBarcode,
  Search,
  Sparkles,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { analyzeMealPhoto, ocrNutritionLabel, parseMealText } from "@/lib/ai-client";
import { isLateNightWindow, toLogicalDate, yesterdayLogicalDate } from "@/lib/date";
import { db } from "@/lib/db";
import { lookupBarcodeWithFallback, searchFoodsGrounded } from "@/lib/food-apis";
import { compressImageForAi } from "@/lib/image";
import { uuidv7 } from "@/lib/uuid";
import type { MealDraft } from "./MealReviewSheet";
import type { CachedFoodRecord, MealLog, MealSlot } from "@/types/db";

export type CaptureInitialMode = "photo" | "barcode" | "text" | "search" | "staples";

interface MealCaptureModalProps {
  open: boolean;
  initialMode: CaptureInitialMode;
  userId: string;
  onClose: () => void;
  onDraftReady: (draft: MealDraft) => void;
  onPendingSaved: (msg: string) => void;
  savedStaples: MealLog[];
  onRelogStaple: (staple: MealLog, logicalDate: string) => Promise<void>;
  onCopyYesterday: (logicalDate: string) => Promise<void>;
}

export function MealCaptureModal({
  open,
  initialMode,
  userId,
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

  // Photo state
  const fileRef = useRef<HTMLInputElement>(null);
  const labelFileRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [compressed, setCompressed] = useState<{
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

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setErrorMsg(null);
      setBarcodeMiss(false);
      setLateNightPrompt(isLateNightWindow());
      setLogicalDate(toLogicalDate());
      const hr = new Date().getHours();
      setMealSlot(hr < 11 ? "breakfast" : hr < 15 ? "lunch" : hr < 18 ? "snack" : "dinner");
    } else {
      stopScanner();
    }
    return () => {
      stopScanner();
    };
  }, [open, initialMode]);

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

  const handlePhotoPicked = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await compressImageForAi(file, 768, 0.78);
      setCompressed({
        base64: res.base64,
        mimeType: res.mimeType,
        byteSize: res.byteSize,
        dataUrl: res.dataUrl,
      });
      setPreviewUrl(res.dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not process image.");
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
        contextHint: contextHint.trim(),
      });
      if (!res.is_food) {
        setErrorMsg(res.error_reason || "Photo looks unclear or non-food. Retake in better lighting or type the meal.");
        return;
      }
      onDraftReady({
        title: res.title || "Scanned Meal",
        meal_slot: mealSlot,
        source: "photo",
        ai_confidence: res.overall_confidence ?? "medium",
        items: res.items,
        thumbDataUrl: compressed.dataUrl,
        logicalDate,
      });
      setPreviewUrl(null);
      setCompressed(null);
      setContextHint("");
      onClose();
    } catch (err) {
      // PRD Section 8.1: Save offline photo locally as "Pending AI Scan" instead of crashing!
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
          title: contextHint.trim() || "Pending AI Scan",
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
        `Saved locally as "Pending AI Scan" (${err instanceof Error ? err.message : "offline"}). Retry anytime once online.`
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
      if (!res.is_food || res.items.length === 0) {
        setErrorMsg(res.error_reason || "Could not parse food items from that description.");
        return;
      }
      onDraftReady({
        title: res.title || q.slice(0, 40),
        meal_slot: mealSlot,
        source: "text",
        ai_confidence: res.overall_confidence ?? "medium",
        items: res.items,
        logicalDate,
      });
      setFreeText("");
      onClose();
    } catch (err) {
      setErrorMsg(
        `AI text parser unavailable (${err instanceof Error ? err.message : "offline"}). Try Search or Manual entry.`
      );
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
        setErrorMsg("Barcode not found in Open Food Facts or USDA. Snap the Nutrition Facts label below!");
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
      setErrorMsg("Camera unavailable — enter barcode digits manually or upload a Nutrition Facts label.");
    }
  };

  const handleLabelOcrFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const img = await compressImageForAi(file, 768, 0.82);
      const res = await ocrNutritionLabel({
        imageBase64: img.base64,
        mimeType: img.mimeType,
      });
      if (!res.is_label) {
        setErrorMsg(res.error_reason || "Could not read a nutrition facts label in that photo.");
        return;
      }
      const servingG = res.serving_size_g || 100;
      const ratio = servingG / 100;
      // Cache locally for future instant offline barcode lookup
      const cacheId = barcodeInput.trim() ? `ocr:${barcodeInput.trim()}` : `ocr:${uuidv7()}`;
      await db.food_cache.put({
        id: cacheId,
        source: "label_ocr",
        barcode: barcodeInput.trim() || null,
        name: res.product_name || "Scanned Label Product",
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Label OCR failed.");
    } finally {
      setLoading(false);
    }
  };

  const today = toLogicalDate();
  const yesterday = yesterdayLogicalDate();

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end justify-center" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold">Log Meal</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#0A0A0A] border border-[#242428] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Late-Night Logging Pill (00:00–03:59 local time, PRD Section 8.3) */}
        {lateNightPrompt && (
          <div className="mb-3 p-2.5 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 flex items-center justify-between gap-2 text-xs">
            <span className="text-[#F59E0B]">Late-night snack? Log to:</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setLogicalDate(yesterday)}
                className={`px-2.5 py-1 rounded-lg font-semibold ${
                  logicalDate === yesterday ? "bg-[#F59E0B] text-[#0A0A0A]" : "bg-[#0A0A0A] text-[#A1A1AA]"
                }`}
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => setLogicalDate(today)}
                className={`px-2.5 py-1 rounded-lg font-semibold ${
                  logicalDate === today ? "bg-[#F59E0B] text-[#0A0A0A]" : "bg-[#0A0A0A] text-[#A1A1AA]"
                }`}
              >
                Today
              </button>
            </div>
          </div>
        )}

        {/* Meal Slot Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
          {(["breakfast", "lunch", "dinner", "snack", "pre_workout", "post_workout"] as MealSlot[]).map((slot) => (
            <button
              key={slot}
              type="button"
              onClick={() => setMealSlot(slot)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium capitalize border ${
                mealSlot === slot
                  ? "bg-[#10B981]/15 border-[#10B981] text-[#10B981]"
                  : "bg-[#0A0A0A] border-[#242428] text-[#71717A]"
              }`}
            >
              {slot.replace("_", " ")}
            </button>
          ))}
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#0A0A0A] border border-[#242428] mb-4">
          {(
            [
              ["photo", "Photo", Camera],
              ["text", "Text", Sparkles],
              ["barcode", "Scan", ScanBarcode],
              ["search", "DB", Search],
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
              className={`flex flex-col items-center gap-0.5 py-2 rounded-lg text-[10px] font-semibold transition ${
                mode === id ? "bg-[#141416] text-[#10B981] border border-[#242428]" : "text-[#71717A]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mb-3 p-3 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-xs text-[#F59E0B] flex items-start gap-2">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* PHOTO CAPTURE */}
        {mode === "photo" && (
          <div className="space-y-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handlePhotoPicked(e.target.files?.[0])}
            />
            {previewUrl ? (
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt="Captured meal" width={768} height={512} className="w-full h-56 object-cover rounded-2xl border border-[#242428]" />
                <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/75 text-[10px] text-[#10B981] font-mono tabular-nums">
                  {compressed ? `${Math.round(compressed.byteSize / 1024)} KB ${compressed.mimeType.split("/")[1].toUpperCase()}` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewUrl(null);
                    setCompressed(null);
                  }}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 flex items-center justify-center text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full h-44 rounded-2xl border-2 border-dashed border-[#242428] bg-[#0A0A0A] flex flex-col items-center justify-center gap-2 hover:border-[#10B981]/60 transition"
              >
                <div className="w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
                  <Camera className="w-6 h-6" />
                </div>
                <div className="text-sm font-semibold">Tap to Snap or Upload Meal</div>
                <div className="text-[11px] text-[#71717A]">Auto-resized to ≤768px WebP on device (~40–80 KB)</div>
              </button>
            )}

            <input
              type="text"
              value={contextHint}
              onChange={(e) => setContextHint(e.target.value)}
              placeholder='Optional 1-line hint: "home-cooked, less oil, only ate 2 pieces"'
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
            />

            <button
              type="button"
              disabled={!compressed || loading}
              onClick={handleAnalyzePhoto}
              className="w-full py-3.5 rounded-2xl bg-[#10B981] text-[#0A0A0A] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {loading ? "Analyzing Meal…" : "Analyze Macros + Hidden Oils"}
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
              className="w-full px-3.5 py-3 rounded-2xl bg-[#0A0A0A] border border-[#242428] text-sm resize-none"
            />
            <button
              type="button"
              disabled={loading || freeText.trim().length < 3}
              onClick={handleParseText}
              className="w-full py-3.5 rounded-2xl bg-[#10B981] text-[#0A0A0A] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {loading ? "Parsing…" : "Parse to Itemized Macros"}
            </button>
            <button
              type="button"
              onClick={() => {
                onDraftReady({
                  title: "Manual Meal",
                  meal_slot: mealSlot,
                  source: "manual",
                  ai_confidence: "high",
                  logicalDate,
                  items: [
                    {
                      name: "Custom Item",
                      grams: 100,
                      unit_label: "1 serving",
                      kcal: 200,
                      protein_g: 20,
                      carbs_g: 20,
                      fat_g: 5,
                      fiber_g: 0,
                      confidence: "high",
                      is_hidden_calorie: false,
                    },
                  ],
                });
                onClose();
              }}
              className="w-full py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs font-semibold text-[#A1A1AA]"
            >
              Or Enter Manually Offline
            </button>
          </div>
        )}

        {/* BARCODE + LABEL OCR FALLBACK */}
        {mode === "barcode" && (
          <div className="space-y-3">
            <div id={scannerDivId} className={scannerActive ? "rounded-2xl overflow-hidden border border-[#242428]" : "hidden"} />
            {!scannerActive && (
              <button
                type="button"
                onClick={startLiveBarcodeScanner}
                className="w-full py-3.5 rounded-2xl bg-[#0A0A0A] border border-[#242428] text-sm font-semibold flex items-center justify-center gap-2 hover:border-[#10B981]/60"
              >
                <ScanBarcode className="w-4 h-4 text-[#10B981]" />
                Open Camera Barcode Scanner
              </button>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Enter EAN / UPC digits"
                className="flex-1 px-3 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs tabular-nums"
              />
              <button
                type="button"
                disabled={loading || !barcodeInput.trim()}
                onClick={() => handleBarcodeLookup(barcodeInput)}
                className="px-4 py-2.5 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold disabled:opacity-40"
              >
                {loading ? "…" : "Lookup"}
              </button>
            </div>

            <input
              ref={labelFileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handleLabelOcrFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => labelFileRef.current?.click()}
              className={`w-full py-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-2 ${
                barcodeMiss
                  ? "bg-[#F59E0B]/15 border-[#F59E0B] text-[#F59E0B]"
                  : "bg-[#0A0A0A] border-[#242428] text-[#A1A1AA]"
              }`}
            >
              {barcodeMiss ? <FileText className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
              Snap Nutrition Facts Label (OCR Fallback)
            </button>
          </div>
        )}

        {/* LOCAL + USDA SEARCH */}
        {mode === "search" && (
          <div className="space-y-3">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search local cache & USDA FoodData Central…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
            />
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {searchResults.length === 0 ? (
                <p className="text-xs text-[#71717A] py-4 text-center">
                  No matches yet. Type a food name or scan a barcode to cache locally.
                </p>
              ) : (
                searchResults.map((food) => (
                  <button
                    key={food.id}
                    type="button"
                    onClick={() => {
                      const ratio = food.serving_size_g / 100;
                      onDraftReady({
                        title: food.name,
                        meal_slot: mealSlot,
                        source: "manual",
                        ai_confidence: "high",
                        logicalDate,
                        items: [
                          {
                            name: food.name,
                            grams: food.serving_size_g,
                            unit_label: `${food.serving_size_g}g`,
                            kcal: Math.round(food.kcal_per_100g * ratio),
                            protein_g: Math.round(food.protein_per_100g * ratio * 10) / 10,
                            carbs_g: Math.round(food.carbs_per_100g * ratio * 10) / 10,
                            fat_g: Math.round(food.fat_per_100g * ratio * 10) / 10,
                            fiber_g: Math.round(food.fiber_per_100g * ratio * 10) / 10,
                            confidence: "high",
                            is_hidden_calorie: false,
                          },
                        ],
                      });
                      onClose();
                    }}
                    className="w-full p-3 rounded-xl bg-[#0A0A0A] border border-[#242428] text-left flex items-center justify-between hover:border-[#10B981]/50"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-semibold truncate">{food.name}</div>
                      <div className="text-[10px] text-[#71717A]">
                        {food.source} · per 100g: {food.kcal_per_100g} kcal · {food.protein_per_100g}g P
                      </div>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] font-semibold shrink-0">
                      Add
                    </span>
                  </button>
                ))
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
              className="w-full py-3 rounded-2xl bg-[#0A0A0A] border border-[#242428] text-xs font-semibold flex items-center justify-center gap-2 hover:border-[#10B981]/50"
            >
              <Copy className="w-4 h-4 text-[#10B981]" />
              Copy Previous Day&apos;s Meals ({yesterday})
            </button>
            <div className="text-[11px] font-semibold text-[#A1A1AA] uppercase tracking-wider">
              Saved Staple Meals
            </div>
            {savedStaples.length === 0 ? (
              <p className="text-xs text-[#71717A]">
                Save any reviewed meal as a staple for 1-tap deep-copy re-logging.
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {savedStaples.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={async () => {
                      await onRelogStaple(st, logicalDate);
                      onClose();
                    }}
                    className="w-full p-3 rounded-xl bg-[#0A0A0A] border border-[#242428] flex items-center justify-between text-left hover:border-[#10B981]/50"
                  >
                    <div>
                      <div className="text-xs font-semibold">{st.title}</div>
                      <div className="text-[10px] text-[#71717A] tabular-nums">
                        {Math.round(st.total_kcal)} kcal · {Math.round(st.protein_g)}g P · {Math.round(st.carbs_g)}g C · {Math.round(st.fat_g)}g F
                      </div>
                    </div>
                    <span className="text-[10px] px-2 py-1 rounded-lg bg-[#10B981] text-[#0A0A0A] font-bold">
                      + Log
                    </span>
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
