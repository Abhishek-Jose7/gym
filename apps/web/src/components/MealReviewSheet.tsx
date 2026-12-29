"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Bookmark, Database, Loader2, Plus, Trash2, X } from "lucide-react";
import { correctMealItems } from "@/lib/ai-client";
import { searchFoodsGrounded } from "@/lib/food-apis";
import {
  checkMealMacroMismatch,
  clampMealTotals,
  DRINK_DISAMBIGUATION_CHIPS,
  ensurePrepStateLabel,
  hasOpaqueDrinkContainer,
  inferPrepState,
  isConvertibleStaple,
  toggleCookedRaw,
} from "@/lib/food-utils";
import {
  calculateFromFoodReference,
  formatPreparationLabel,
  getSavedPortionHint,
  PREPARATION_OPTIONS,
  recordPortionCorrection,
} from "@/lib/nutrition-engine";
import {
  BIRYANI_BALANCE_PRESETS,
  CURRY_BALANCE_PRESETS,
  DAL_THICKNESS_PRESETS,
  detectBiryaniProtein,
  detectCurryDish,
  detectDalDish,
  getBiryaniShareBreakdown,
  recalculateBiryaniRatio,
  recalculateCurryRatio,
  recalculateDalThickness,
  recalculateItemForPreparation,
} from "@/lib/nutrition-reference";
import { ALL_MEAL_SLOTS } from "@/lib/reminders";
import type { AiMealItem, PreparationMethod, VisionImageType } from "@/types/ai";
import type { CachedFoodRecord, ConfidenceLevel, MealSlot, OilMode } from "@/types/db";

export interface MealDraft {
  title: string;
  meal_slot: MealSlot;
  source: "photo" | "barcode" | "text" | "manual" | "staple" | "copy" | "label_ocr";
  ai_confidence: ConfidenceLevel | null;
  imageType?: VisionImageType;
  sanityWarning?: string;
  requiresClarification?: boolean;
  clarificationQuestion?: string;
  detectedDrinkContainer?: boolean;
  viewsReceived?: number;
  isSamePlate?: boolean;
  samePlateConfidence?: ConfidenceLevel;
  viewReconciliationNote?: string;
  items: AiMealItem[];
  thumbDataUrl?: string | null;
  logicalDate: string;
  editingStapleId?: string | null;
  editingMealId?: string | null;
  existingThumbKey?: string | null;
  existingLoggedAt?: string | null;
}

interface MealReviewSheetProps {
  draft: MealDraft;
  onCancel: () => void;
  onSave: (payload: {
    draft: MealDraft;
    items: AiMealItem[];
    oilMode: OilMode;
    multiplier: number;
    saveAsStaple: boolean;
    updateSourceStaple: boolean;
  }) => Promise<void>;
}

const SHARED_OIL_OPTIONS: Array<{ mode: OilMode; grams: number; label: string }> = [
  { mode: "none", grams: 0, label: "None" },
  { mode: "home", grams: 5, label: "+5g (1 tsp)" },
  { mode: "restaurant", grams: 15, label: "+15g (1 tbsp)" },
];

const PLATE_FINISH_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.25, label: "¼" },
  { value: 0.5, label: "½" },
  { value: 0.75, label: "¾" },
  { value: 1.0, label: "All" },
  { value: 1.5, label: "1½×" },
  { value: 2.0, label: "2×" },
];

const QUICK_CORRECTION_CHIPS = [
  "Less oil / home-cooked",
  "Restaurant / richer",
  "Smaller bowl than it looks",
  "Skipped the gravy / sauce",
];

const ITEM_PREP_SELECT_OPTIONS: Array<{ id: PreparationMethod; label: string }> = [
  ...PREPARATION_OPTIONS.map((p) => ({ id: p.id, label: p.label })),
  { id: "raw", label: "Raw" },
  { id: "cooked", label: "Cooked" },
  { id: "unknown", label: "Unknown" },
];

function shouldLabelPrepState(source: MealDraft["source"], imageType?: VisionImageType): boolean {
  if (source === "barcode" || source === "label_ocr") return false;
  if (imageType === "nutrition_label") return false;
  return true;
}

function clampNonNeg(val: number, max: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.min(max, Math.max(0, val));
}

function confidenceStyle(level?: ConfidenceLevel): string {
  if (level === "high") return "bg-[var(--accent-bg)] text-[var(--accent)]";
  if (level === "low") return "bg-[var(--amber-bg)] text-[var(--amber)]";
  return "bg-[var(--surface-2)] text-[var(--ink-2)]";
}

function confidenceLabel(level?: ConfidenceLevel): string {
  if (level === "high") return "High";
  if (level === "low") return "Low";
  return "Med";
}

export function MealReviewSheet({ draft, onCancel, onSave }: MealReviewSheetProps) {
  const [title, setTitle] = useState(draft.title);
  const [mealSlot, setMealSlot] = useState<MealSlot>(draft.meal_slot);
  const initialGramsRef = useMemo(() => draft.items.map((it) => it.grams), [draft.items]);

  const [items, setItems] = useState<AiMealItem[]>(() => {
    const labelPrep = shouldLabelPrepState(draft.source, draft.imageType);
    return draft.items.map((i) => {
      if (i.is_hidden_calorie || !labelPrep) return i;
      const state = inferPrepState(i.name, i.prep_state);
      return {
        ...i,
        prep_state: state,
        name: ensurePrepStateLabel(i.name, state),
      };
    });
  });

  const isNutritionLabel = draft.imageType === "nutrition_label" || draft.source === "label_ocr";

  const [oilMode, setOilMode] = useState<OilMode>(() => {
    const hidden = draft.items.find((i) => i.is_hidden_calorie);
    if (!hidden || hidden.grams <= 0) return "none";
    if (hidden.grams >= 11) return "restaurant";
    return "home";
  });

  const [multiplier, setMultiplier] = useState(1.0);
  const [correctionText, setCorrectionText] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [correctionErr, setCorrectionErr] = useState<string | null>(null);
  const [clarificationDismissed, setClarificationDismissed] = useState(false);
  const [clarificationReply, setClarificationReply] = useState("");
  const [saveAsStaple, setSaveAsStaple] = useState(false);
  const [updateSourceStaple, setUpdateSourceStaple] = useState(false);
  const [saving, setSaving] = useState(false);

  const [dbMatchIdx, setDbMatchIdx] = useState<number | null>(null);
  const [dbMatches, setDbMatches] = useState<CachedFoodRecord[]>([]);
  const [dbSearching, setDbSearching] = useState(false);
  const [expandedBiryaniMix, setExpandedBiryaniMix] = useState<Record<number, boolean>>({});

  const showDrinkChips = useMemo(
    () =>
      hasOpaqueDrinkContainer(
        `${draft.title} ${draft.items.map((i) => i.name).join(" ")}`,
        draft.detectedDrinkContainer
      ),
    [draft.detectedDrinkContainer, draft.items, draft.title]
  );

  const upsertSharedOilItem = (grams: number) => {
    const safeG = Math.max(0, Math.round(grams * 10) / 10);
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.is_hidden_calorie && /^extra shared oil/i.test(i.name));
      if (safeG <= 0) {
        return idx === -1 ? prev : prev.filter((_, i) => i !== idx);
      }
      const oilItem: AiMealItem = {
        name: "Extra shared oil / ghee",
        grams: safeG,
        unit_label: `${safeG}g`,
        kcal: Math.round(safeG * 9),
        protein_g: 0,
        carbs_g: 0,
        fat_g: safeG,
        fiber_g: 0,
        oil_type: "marinade_brush",
        oil_added: "yes",
        oil_estimated_grams: safeG,
        oil_included_in_reference: true,
        confidence: "medium",
        prep_state: "ready",
        source_reference: "User added extra oil (9 kcal/g)",
        assumptions: ["Separate added fat not already included in individual items"],
        is_hidden_calorie: true,
      };
      if (idx === -1) return [...prev, oilItem];
      const next = [...prev];
      next[idx] = oilItem;
      return next;
    });
    setOilMode(safeG <= 0 ? "none" : safeG >= 11 ? "restaurant" : "home");
  };

  const handleItemPreparationChange = (index: number, nextPrep: PreparationMethod) => {
    setItems((prev) =>
      prev.map((it, i) => (i === index ? recalculateItemForPreparation(it, nextPrep) : it))
    );
  };

  const handleItemOilChange = (index: number, rawOilG: number) => {
    const safeOilG = clampNonNeg(rawOilG, 200);
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== index) return it;
        const prevOilG = Math.max(0, it.oil_estimated_grams ?? 0);
        const diffG = safeOilG - prevOilG;
        return {
          ...it,
          oil_estimated_grams: safeOilG,
          oil_added: safeOilG > 0 ? "yes" : "no",
          oil_included_in_reference: true,
          fat_g: clampNonNeg(Math.round((it.fat_g + diffG) * 10) / 10, 1000),
          kcal: clampNonNeg(Math.round(it.kcal + diffG * 9), 15000),
          assumptions: [
            ...(it.assumptions ?? []).filter((a) => !/^User oil adjustment/i.test(a)),
            `User oil adjustment: ${safeOilG}g (${Math.round(safeOilG * 9)} kcal)`,
          ].slice(-4),
        };
      })
    );
  };

  const scaleItemField = (index: number, rawGrams: number) => {
    const safeGrams = clampNonNeg(rawGrams, 5000);
    setItems((prev) => {
      const curr = prev[index];
      if (!curr) return prev;
      const ratio = curr.grams > 0 ? safeGrams / curr.grams : 1;
      const next = [...prev];
      next[index] = {
        ...curr,
        grams: safeGrams,
        user_confirmed_weight: true,
        weight_range_min_g:
          curr.weight_range_min_g !== undefined ? Math.round(curr.weight_range_min_g * ratio) : undefined,
        weight_range_max_g:
          curr.weight_range_max_g !== undefined ? Math.round(curr.weight_range_max_g * ratio) : undefined,
        kcal: curr.grams > 0 ? clampNonNeg(Math.round(curr.kcal * ratio), 15000) : curr.kcal,
        protein_g: curr.grams > 0 ? clampNonNeg(Math.round(curr.protein_g * ratio * 10) / 10, 1000) : curr.protein_g,
        carbs_g: curr.grams > 0 ? clampNonNeg(Math.round(curr.carbs_g * ratio * 10) / 10, 2000) : curr.carbs_g,
        fat_g: curr.grams > 0 ? clampNonNeg(Math.round(curr.fat_g * ratio * 10) / 10, 1000) : curr.fat_g,
        fiber_g: curr.grams > 0 ? clampNonNeg(Math.round((curr.fiber_g ?? 0) * ratio * 10) / 10, 500) : curr.fiber_g ?? 0,
        natural_fat_g:
          curr.natural_fat_g !== undefined && curr.grams > 0
            ? Math.round(curr.natural_fat_g * ratio * 10) / 10
            : curr.natural_fat_g,
        packaged_fat_g:
          curr.packaged_fat_g !== undefined && curr.grams > 0
            ? Math.round(curr.packaged_fat_g * ratio * 10) / 10
            : curr.packaged_fat_g,
        oil_estimated_grams:
          curr.oil_estimated_grams != null && curr.grams > 0
            ? Math.round(curr.oil_estimated_grams * ratio * 10) / 10
            : curr.oil_estimated_grams,
      };
      return next;
    });
  };

  const updateItemNumber = (
    index: number,
    field: "kcal" | "protein_g" | "carbs_g" | "fat_g",
    raw: string,
    max: number
  ) => {
    const val = clampNonNeg(Number(raw) || 0, max);
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, [field]: val } : it)));
  };

  const runCorrection = async (text: string) => {
    const q = text.trim();
    if (!q) return;
    setCorrecting(true);
    setCorrectionErr(null);
    try {
      const res = await correctMealItems(items, q);
      if (res.items.length > 0) {
        setItems(res.items);
        if (res.title) setTitle(res.title);
        setCorrectionText("");
        setClarificationReply("");
        setClarificationDismissed(true);
        const hidden = res.items.find((i) => i.is_hidden_calorie);
        setOilMode(!hidden || hidden.grams <= 0 ? "none" : hidden.grams >= 11 ? "restaurant" : "home");
      } else {
        setCorrectionErr("Couldn't update items — edit them directly below.");
      }
    } catch {
      setCorrectionErr("Couldn't reach the updater right now. Edit items directly below.");
    } finally {
      setCorrecting(false);
    }
  };

  const handleFindDbMatch = async (index: number, rawName: string) => {
    if (dbMatchIdx === index) {
      setDbMatchIdx(null);
      return;
    }
    setDbMatchIdx(index);
    setDbSearching(true);
    setDbMatches([]);
    try {
      const clean = rawName.replace(/\s*\((cooked|raw\/dry|raw|dry|ready)\)\s*/gi, "").trim();
      const hits = await searchFoodsGrounded(clean);
      setDbMatches(hits.slice(0, 6));
    } finally {
      setDbSearching(false);
    }
  };

  const macroMismatch = useMemo(() => {
    const sum = items.reduce(
      (acc, i) => ({
        kcal: acc.kcal + i.kcal,
        protein_g: acc.protein_g + i.protein_g,
        carbs_g: acc.carbs_g + i.carbs_g,
        fat_g: acc.fat_g + i.fat_g,
      }),
      { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
    );
    return checkMealMacroMismatch(sum, isNutritionLabel ? 30 : 45, 0.25);
  }, [items, isNutritionLabel]);

  const applyExpectedKcalFromMacros = () => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.is_hidden_calorie) return it;
        const exp = Math.round(it.protein_g * 4 + it.carbs_g * 4 + it.fat_g * 9);
        return exp >= 0 ? { ...it, kcal: clampNonNeg(exp, 15000) } : it;
      })
    );
  };

  const totals = useMemo(() => {
    const mainItems = items.filter((i) => !i.is_hidden_calorie);
    const sum = items.reduce(
      (acc, i) => ({
        kcal: acc.kcal + i.kcal,
        p: acc.p + i.protein_g,
        c: acc.c + i.carbs_g,
        f: acc.f + i.fat_g,
      }),
      { kcal: 0, p: 0, c: 0, f: 0 }
    );
    const weightG = Math.round(mainItems.reduce((a, b) => a + b.grams, 0) * multiplier);
    const minG = Math.round(
      mainItems.reduce((a, b) => a + (b.weight_range_min_g ?? b.grams * 0.82), 0) * multiplier
    );
    const maxG = Math.round(
      mainItems.reduce((a, b) => a + (b.weight_range_max_g ?? b.grams * 1.18), 0) * multiplier
    );
    const totalOilG = Math.round(
      items.reduce((a, b) => a + (b.oil_estimated_grams ?? (b.is_hidden_calorie ? b.grams : 0)), 0) *
        multiplier *
        10
    ) / 10;
    const totalNaturalFatG = Math.round(
      mainItems.reduce((a, b) => a + (b.natural_fat_g ?? 0), 0) * multiplier * 10
    ) / 10;
    const preps = Array.from(
      new Set(
        mainItems
          .map((i) => (i.preparation && i.preparation !== "unknown" ? formatPreparationLabel(i.preparation) : null))
          .filter(Boolean) as string[]
      )
    );

    const clamped = clampMealTotals({
      kcal: sum.kcal * multiplier,
      protein_g: sum.p * multiplier,
      carbs_g: sum.c * multiplier,
      fat_g: sum.f * multiplier,
    });
    return {
      kcal: clamped.total_kcal,
      p: clamped.protein_g,
      c: clamped.carbs_g,
      f: clamped.fat_g,
      weightG,
      minG,
      maxG,
      totalOilG,
      totalNaturalFatG,
      prepSummary: preps.length === 0 ? "Set per item" : preps.join(" · "),
    };
  }, [items, multiplier]);

  const handleConfirm = async () => {
    if (items.length === 0) return;
    setSaving(true);
    items.forEach((it, idx) => {
      if (it.is_hidden_calorie) return;
      const finalGrams = it.grams * multiplier;
      if (initialGramsRef[idx] !== undefined && Math.abs(finalGrams - initialGramsRef[idx]) >= 5) {
        recordPortionCorrection(it.name, finalGrams);
      }
    });
    await onSave({
      draft: { ...draft, title: title.trim() || "Logged Meal", meal_slot: mealSlot },
      items: items.map((i) => ({
        ...i,
        grams: clampNonNeg(Math.round(i.grams * multiplier * 10) / 10, 5000),
        kcal: clampNonNeg(Math.round(i.kcal * multiplier), 15000),
        protein_g: clampNonNeg(Math.round(i.protein_g * multiplier * 10) / 10, 1000),
        carbs_g: clampNonNeg(Math.round(i.carbs_g * multiplier * 10) / 10, 2000),
        fat_g: clampNonNeg(Math.round(i.fat_g * multiplier * 10) / 10, 1000),
        fiber_g: clampNonNeg(Math.round((i.fiber_g ?? 0) * multiplier * 10) / 10, 500),
      })),
      oilMode,
      multiplier,
      saveAsStaple,
      updateSourceStaple,
    });
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      {/* Header */}
      <header className="px-4 pt-safe pb-3 border-b border-[var(--border)] max-w-lg w-full mx-auto flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold tracking-tight">
            {draft.editingMealId ? "Edit meal" : "Review meal"}
          </h2>
          <p className="text-xs text-[var(--ink-3)]">{draft.logicalDate}</p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close"
          className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center text-[var(--ink-2)]"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 max-w-lg w-full mx-auto space-y-4">
        {/* Title & photo card */}
        <section className="rounded-[22px] ui-card p-4 space-y-4">
          <div className="flex items-center gap-3">
            {draft.thumbDataUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={draft.thumbDataUrl}
                alt="Meal preview"
                width={56}
                height={56}
                className="w-14 h-14 rounded-2xl object-cover border border-[var(--border)] shrink-0"
              />
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl ui-input text-sm font-semibold"
              />
              <div className="flex items-center gap-2 text-[11px] text-[var(--ink-3)]">
                {draft.ai_confidence && (
                  <span className={`px-2 py-0.5 rounded-full font-semibold ${confidenceStyle(draft.ai_confidence)}`}>
                    {confidenceLabel(draft.ai_confidence)} confidence
                  </span>
                )}
                {draft.imageType && (
                  <span className="capitalize">{draft.imageType.replace("_", " ")}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {ALL_MEAL_SLOTS.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setMealSlot(slot)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium capitalize transition ${
                  mealSlot === slot
                    ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                    : "ui-subtle text-[var(--ink-3)] hover:text-[var(--ink-2)]"
                }`}
              >
                {slot.replace("_", " ")}
              </button>
            ))}
          </div>

          {/* Estimated totals grid */}
          {!isNutritionLabel && (
            <div className="pt-3 border-t border-[var(--border)] text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)] text-center">
              Estimated totals
            </div>
          )}
          <div className={`grid grid-cols-4 gap-2 text-center tabular-nums ${isNutritionLabel ? "pt-3 border-t border-[var(--border)]" : ""}`}>
            <div>
              <div className="text-xl font-bold text-[var(--ink)]">
                {!isNutritionLabel ? `~${totals.kcal}` : totals.kcal}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">kcal</div>
            </div>
            <div>
              <div className="text-xl font-bold text-[var(--accent)]">
                {!isNutritionLabel ? `~${totals.p}g` : `${totals.p}g`}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">Protein</div>
            </div>
            <div>
              <div className="text-xl font-bold text-[var(--blue)]">
                {!isNutritionLabel ? `~${totals.c}g` : `${totals.c}g`}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">Carbs</div>
            </div>
            <div>
              <div className="text-xl font-bold text-[var(--amber)]">
                {!isNutritionLabel ? `~${totals.f}g` : `${totals.f}g`}
              </div>
              <div className="text-[11px] text-[var(--ink-3)]">Fat</div>
            </div>
          </div>

          {/* Transparent Roll-up Summary */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-3 border-t border-[var(--border)] text-[11px] text-[var(--ink-3)] tabular-nums">
            <div className="truncate">
              <span className="text-[var(--ink-2)] font-medium">Est. weight:</span>{" "}
              {totals.weightG}g{!isNutritionLabel ? ` (${totals.minG}–${totals.maxG}g)` : ""}
            </div>
            <div className="truncate">
              <span className="text-[var(--ink-2)] font-medium">Est. oil:</span> {totals.totalOilG}g
              {totals.totalOilG > 0 ? " (in macros)" : ""}
              {totals.totalNaturalFatG > 0 ? ` · Nat ${totals.totalNaturalFatG}g` : ""}
            </div>
            <div className="col-span-2 truncate">
              <span className="text-[var(--ink-2)] font-medium">Methods:</span>{" "}
              {isNutritionLabel ? "Packaged nutrition label" : totals.prepSummary}
            </div>
            {draft.viewsReceived === 2 && (
              <div className="col-span-2 text-[10px] text-[var(--ink-2)] pt-1 border-t border-[var(--border)]/60">
                <span className="font-semibold">
                  {draft.isSamePlate === false ? "Check plate match:" : "2 angles reconciled:"}
                </span>{" "}
                {draft.viewReconciliationNote ||
                  `Same plate (${draft.samePlateConfidence ?? "medium"} confidence) — overlapping items not double-counted.`}
              </div>
            )}
          </div>
        </section>

        {/* Interactive Clarification Question */}
        {draft.requiresClarification && draft.clarificationQuestion && !clarificationDismissed && (
          <section className="rounded-[20px] ui-card p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-[var(--ink)] leading-relaxed">
                Quick question: {draft.clarificationQuestion}
              </p>
              <button
                type="button"
                aria-label="Dismiss question"
                onClick={() => setClarificationDismissed(true)}
                className="text-[var(--ink-3)] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={clarificationReply}
                onChange={(e) => setClarificationReply(e.target.value)}
                placeholder="Type your answer…"
                className="flex-1 px-3 py-2 rounded-xl ui-input text-xs"
              />
              <button
                type="button"
                disabled={correcting || !clarificationReply.trim()}
                onClick={() => void runCorrection(clarificationReply)}
                className="px-3.5 py-2 rounded-xl btn-electric text-xs font-semibold disabled:opacity-45"
              >
                {correcting ? "Updating…" : "Apply"}
              </button>
            </div>
          </section>
        )}

        {/* Sanity notice or live 4/4/9 mismatch */}
        {(draft.sanityWarning || macroMismatch.mismatch) && (
          <section className="rounded-[20px] px-4 py-3 bg-[var(--amber-bg)] text-[var(--amber)] flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {macroMismatch.mismatch
                  ? `Calories (${Math.round(totals.kcal / Math.max(multiplier, 0.01))}) don't match these macros (~${macroMismatch.expectedKcal} kcal).`
                  : draft.sanityWarning}
              </span>
            </div>
            {macroMismatch.mismatch && (
              <button
                type="button"
                onClick={applyExpectedKcalFromMacros}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] text-[11px] font-semibold"
              >
                Use ~{macroMismatch.expectedKcal}
              </button>
            )}
          </section>
        )}

        {/* Packaged label quick weight chips */}
        {isNutritionLabel && items.length > 0 && (
          <section className="rounded-[20px] ui-card px-4 py-3 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--ink-2)] shrink-0">Amount eaten</span>
            <div className="flex gap-1.5 overflow-x-auto">
              {[25, 30, 40, 50, 100].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => scaleItemField(0, g)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                    Math.round(items[0].grams) === g
                      ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                      : "bg-[var(--surface-2)] text-[var(--ink-2)]"
                  }`}
                >
                  {g}g
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Opaque Mug / Glass / Shaker Chips */}
        {showDrinkChips && (
          <section className="rounded-[20px] ui-card p-4 space-y-2">
            <div className="text-xs font-medium text-[var(--ink-2)]">
              What&apos;s in the cup or shaker?
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DRINK_DISAMBIGUATION_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setItems((prev) => [...prev, { ...chip.item }])}
                  className="px-3 py-1.5 rounded-full bg-[var(--surface-2)] text-xs font-medium text-[var(--ink)]"
                >
                  + {chip.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Elevated Post-Scan Comment / Correction Bar */}
        <section className="rounded-[20px] ui-card p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--ink)]">
              Something look off? Comment to adjust
            </span>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={correctionText}
              onChange={(e) => setCorrectionText(e.target.value)}
              placeholder='e.g. "half bowl, fried fish not sweet potato, less oil"'
              className="flex-1 px-3.5 py-2 rounded-xl ui-input text-xs"
            />
            <button
              type="button"
              disabled={correcting || !correctionText.trim()}
              onClick={() => void runCorrection(correctionText)}
              className="px-4 py-2 rounded-xl btn-electric text-xs font-semibold disabled:opacity-45 shrink-0"
            >
              {correcting ? "Updating…" : "Apply"}
            </button>
          </div>
          {!isNutritionLabel && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_CORRECTION_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={correcting}
                  onClick={() => {
                    setCorrectionText(chip);
                    void runCorrection(chip);
                  }}
                  className="shrink-0 px-2.5 py-1 rounded-full ui-subtle text-[10px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] disabled:opacity-45"
                >
                  {chip}
                </button>
              ))}
            </div>
          )}
          {correctionErr && (
            <p className="text-[11px] text-[var(--amber)] flex items-center gap-1 px-0.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {correctionErr}
            </p>
          )}
        </section>

        {/* Independent Itemized Cards */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-3)]">
              Items ({items.length}) · Edit independently
            </span>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => [
                  ...prev,
                  {
                    name: "New item (cooked)",
                    grams: 100,
                    weight_range_min_g: 85,
                    weight_range_max_g: 115,
                    unit_label: "100g",
                    prep_state: "cooked",
                    preparation: "cooked",
                    preparation_confidence: "medium",
                    kcal: 150,
                    protein_g: 10,
                    carbs_g: 15,
                    fat_g: 5,
                    fiber_g: 0,
                    natural_fat_g: 5,
                    oil_estimated_grams: 0,
                    oil_included_in_reference: true,
                    source_reference: "Manual entry",
                    assumptions: [],
                    confidence: "high",
                    is_hidden_calorie: false,
                  },
                ])
              }
              className="text-xs font-semibold text-[var(--ink-2)] hover:text-[var(--ink)] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add item
            </button>
          </div>

          {items.length === 0 ? (
            <div className="rounded-[22px] ui-card p-6 text-center text-xs text-[var(--ink-3)]">
              No items left. Tap &ldquo;Add item&rdquo; or discard this meal.
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item, idx) => {
                const lastHint = item.is_hidden_calorie ? null : getSavedPortionHint(item.name);
                const showRange =
                  !isNutritionLabel &&
                  item.weight_range_min_g !== undefined &&
                  item.weight_range_max_g !== undefined;
                return (
                  <div
                    key={idx}
                    className="rounded-[20px] ui-card p-3.5 space-y-2.5"
                  >
                    {/* Row 1: Name + confidence + quick actions */}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it))
                          )
                        }
                        className="flex-1 bg-transparent text-sm font-semibold text-[var(--ink)] focus:outline-none min-w-0"
                      />
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${confidenceStyle(item.confidence)}`}
                      >
                        {confidenceLabel(item.confidence)}
                      </span>
                      {!item.is_hidden_calorie && isConvertibleStaple(item.name) && (
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) =>
                              prev.map((it, i) => (i === idx ? toggleCookedRaw(it) : it))
                            )
                          }
                          className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[10px] font-medium text-[var(--ink-2)] shrink-0"
                        >
                          {inferPrepState(item.name, item.prep_state) === "cooked" ? "Cooked⇄Raw" : "Raw⇄Cooked"}
                        </button>
                      )}
                      {!item.is_hidden_calorie && (
                        <button
                          type="button"
                          aria-label="Match food database"
                          title="Match verified food database values"
                          onClick={() => void handleFindDbMatch(idx, item.name)}
                          className="p-1 text-[var(--ink-3)] hover:text-[var(--ink)] shrink-0"
                        >
                          <Database className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Remove item"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[var(--ink-3)] hover:text-[var(--red)] p-1 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Row 2: Per-item Cooking Method + Oil grams + Range */}
                    {!isNutritionLabel && !item.is_hidden_calorie && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
                        <label className="flex items-center gap-1.5 text-[var(--ink-3)]">
                          <span>Prep</span>
                          <select
                            aria-label={`Cooking method for ${item.name}`}
                            value={item.preparation ?? "unknown"}
                            onChange={(e) =>
                              handleItemPreparationChange(idx, e.target.value as PreparationMethod)
                            }
                            className="px-2 py-1 rounded-lg ui-input text-[11px] font-medium text-[var(--ink)]"
                          >
                            {ITEM_PREP_SELECT_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex items-center gap-1.5 text-[var(--ink-3)]">
                          <span>Oil</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={200}
                            step={0.5}
                            aria-label={`Cooking oil grams for ${item.name}`}
                            value={item.oil_estimated_grams ?? 0}
                            onChange={(e) => handleItemOilChange(idx, Number(e.target.value) || 0)}
                            className="w-12 px-1.5 py-1 rounded-lg ui-input text-[11px] font-medium text-[var(--ink)]"
                          />
                          <span>g</span>
                        </label>

                        {showRange && (
                          <span className="text-[var(--ink-3)]">
                            Range {Math.round(item.weight_range_min_g!)}–{Math.round(item.weight_range_max_g!)}g
                          </span>
                        )}

                        {lastHint && Math.abs(lastHint - item.grams) >= 5 && (
                          <button
                            type="button"
                            onClick={() => scaleItemField(idx, lastHint)}
                            className="px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-2)] font-medium underline underline-offset-2"
                          >
                            Your last: {lastHint}g
                          </button>
                        )}
                      </div>
                    )}

                    {/* Grounded DB Matches dropdown */}
                    {dbMatchIdx === idx && (
                      <div className="p-2.5 rounded-xl bg-[var(--surface-2)] space-y-1.5">
                        {dbSearching ? (
                          <div className="text-[11px] text-[var(--ink-3)] flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin" /> Checking food database…
                          </div>
                        ) : dbMatches.length === 0 ? (
                          <div className="text-[11px] text-[var(--ink-3)]">
                            No database matches found — edit values directly below.
                          </div>
                        ) : (
                          <div className="divide-y divide-[var(--border)]">
                            {dbMatches.map((ref) => {
                              const calc = calculateFromFoodReference(ref, item.grams || ref.serving_size_g);
                              return (
                                <button
                                  key={ref.id}
                                  type="button"
                                  onClick={() => {
                                    setItems((prev) => prev.map((it, i) => (i === idx ? calc : it)));
                                    setDbMatchIdx(null);
                                  }}
                                  className="w-full py-1.5 text-left flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="truncate text-[var(--ink)] font-medium">{ref.name}</span>
                                  <span className="shrink-0 text-[var(--ink-3)] tabular-nums">
                                    {calc.kcal} kcal · {calc.protein_g}g P
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Editable weight & macros */}
                    <div className="grid grid-cols-5 gap-1.5 text-[10px] tabular-nums">
                      <div>
                        <label className="text-[var(--ink-3)] block mb-0.5">g</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={5000}
                          value={item.grams}
                          onChange={(e) => scaleItemField(idx, Number(e.target.value) || 0)}
                          className="w-full px-2 py-1.5 rounded-lg ui-input font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[var(--ink-3)] block mb-0.5">kcal</label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={15000}
                          value={item.kcal}
                          onChange={(e) => updateItemNumber(idx, "kcal", e.target.value, 15000)}
                          className="w-full px-2 py-1.5 rounded-lg ui-input font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[var(--ink-3)] block mb-0.5">P</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={1000}
                          value={item.protein_g}
                          onChange={(e) => updateItemNumber(idx, "protein_g", e.target.value, 1000)}
                          className="w-full px-2 py-1.5 rounded-lg ui-input font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[var(--ink-3)] block mb-0.5">C</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={2000}
                          value={item.carbs_g}
                          onChange={(e) => updateItemNumber(idx, "carbs_g", e.target.value, 2000)}
                          className="w-full px-2 py-1.5 rounded-lg ui-input font-semibold"
                        />
                      </div>
                      <div>
                        <label className="text-[var(--ink-3)] block mb-0.5">F</label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          max={1000}
                          value={item.fat_g}
                          onChange={(e) => updateItemNumber(idx, "fat_g", e.target.value, 1000)}
                          className="w-full px-2 py-1.5 rounded-lg ui-input font-semibold"
                        />
                      </div>
                    </div>

                    {/* Transparent Source, Multi-View Origin, Oil Accounting, Decomposition & Assumptions */}
                    {(item.source_reference ||
                      item.natural_fat_g !== undefined ||
                      (item.packaged_fat_g ?? 0) > 0 ||
                      item.source_views?.length ||
                      item.is_fallback_match ||
                      item.decomposition?.length ||
                      (item.assumptions && item.assumptions.length > 0)) && (
                      <div className="pt-2 border-t border-[var(--border)] text-[10px] text-[var(--ink-3)] space-y-0.5 leading-snug">
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5 tabular-nums">
                          {item.source_views && item.source_views.length > 0 && (
                            <span className="text-[var(--ink-2)] font-medium">
                              {item.source_views.length === 2
                                ? "Angles 1+2"
                                : item.source_views[0] === "view_1"
                                  ? "Angle 1 only"
                                  : "Angle 2 only"}
                            </span>
                          )}
                          {item.user_confirmed_weight && (
                            <span className="text-[var(--accent)] font-medium">· Confirmed wt</span>
                          )}
                          {item.is_fallback_match && (
                            <span className="text-[var(--amber)] font-semibold">· Fallback match</span>
                          )}
                          {item.natural_fat_g !== undefined && <span>Natural fat: {item.natural_fat_g}g</span>}
                          {(item.packaged_fat_g ?? 0) > 0 && (
                            <span>· Packaged fat: {item.packaged_fat_g}g</span>
                          )}
                          {item.oil_type && item.oil_type !== "none" && item.oil_type !== "unknown" && (
                            <span>
                              · {item.oil_type.replace(/_/g, " ")} (
                              {item.oil_accounting === "added_separately" ? "added" : "included in macros"})
                            </span>
                          )}
                          {item.source_reference && <span>· {item.source_reference}</span>}
                        </div>
                        {item.decomposition && item.decomposition.length > 0 && (
                          <div className="text-[var(--ink-2)]/90 tabular-nums">
                            Est. breakdown:{" "}
                            {item.decomposition.map((d) => `${d.grams}g ${d.ingredient}`).join(" · ")}
                          </div>
                        )}
                        {(() => {
                          const variant = detectBiryaniProtein(item.name);
                          if (!variant) return null;
                          const rawShare = item.meat_to_rice_ratio ?? 0.27;
                          const split = getBiryaniShareBreakdown(variant, rawShare);
                          const ricePct = Math.round(split.riceShare * 100);
                          const proteinPct = Math.round(split.proteinShare * 100);
                          const gheePct = Math.round(split.gheeShare * 100);
                          const masalaPct = Math.round(split.masalaShare * 100);
                          const isFineTuning = Boolean(expandedBiryaniMix[idx]);
                          return (
                            <div className="pt-2 space-y-1.5">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="font-medium text-[var(--ink-2)]">
                                  How loaded is this plate?
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedBiryaniMix((prev) => ({
                                      ...prev,
                                      [idx]: !prev[idx],
                                    }))
                                  }
                                  className="text-[var(--ink-3)] hover:text-[var(--ink-2)] underline underline-offset-2"
                                >
                                  {isFineTuning ? "Hide slider" : "Fine-tune"}
                                </button>
                              </div>
                              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
                                {BIRYANI_BALANCE_PRESETS.map((preset) => {
                                  const isActive = Math.abs(split.proteinShare - preset.share) <= 0.025;
                                  const label =
                                    preset.id === "extra" ? `Extra ${variant.shortLabel}` : preset.label;
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        setItems((prev) =>
                                          prev.map((it, i) =>
                                            i === idx ? recalculateBiryaniRatio(it, preset.share) : it
                                          )
                                        )
                                      }
                                      className={`py-1 px-1.5 rounded-full text-[10px] font-medium transition truncate ${
                                        isActive
                                          ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                                          : "text-[var(--ink-3)]"
                                      }`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="text-[10px] text-[var(--ink-3)] tabular-nums">
                                Same plate size — trades rice for {variant.shortLabel} (~{ricePct}% rice · ~
                                {proteinPct}% {variant.shortLabel} · {masalaPct}% masala · {gheePct}% ghee/oil)
                              </div>
                              {isFineTuning && (
                                <label className="block pt-1 space-y-1 text-[10px] text-[var(--ink-2)] tabular-nums">
                                  <div className="flex items-center justify-between">
                                    <span>Share of whole cooked dish</span>
                                    <span className="font-semibold text-[var(--ink)]">
                                      {proteinPct}% {variant.shortLabel}
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={10}
                                    max={45}
                                    step={1}
                                    value={proteinPct}
                                    onChange={(e) => {
                                      const nextRatio = Number(e.target.value) / 100;
                                      setItems((prev) =>
                                        prev.map((it, i) =>
                                          i === idx ? recalculateBiryaniRatio(it, nextRatio) : it
                                        )
                                      );
                                    }}
                                    className="w-full accent-[var(--accent)]"
                                  />
                                  <div className="flex justify-between text-[9px] text-[var(--ink-3)]">
                                    <span>Mostly rice</span>
                                    <span>Extra {variant.shortLabel}</span>
                                  </div>
                                </label>
                              )}
                            </div>
                          );
                        })()}
                        {(() => {
                          const dal = detectDalDish(item.name);
                          if (!dal) return null;
                          return (
                            <div className="pt-2 space-y-1.5">
                              <div className="text-[10px] font-medium text-[var(--ink-2)]">
                                How thick is the dal?
                              </div>
                              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
                                {DAL_THICKNESS_PRESETS.map((preset) => {
                                  const isActive = (item.source_reference ?? "")
                                    .toLowerCase()
                                    .includes(preset.label.toLowerCase());
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        setItems((prev) =>
                                          prev.map((it, i) =>
                                            i === idx ? recalculateDalThickness(it, preset.id) : it
                                          )
                                        )
                                      }
                                      className={`py-1 px-1.5 rounded-full text-[10px] font-medium transition truncate ${
                                        isActive
                                          ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                                          : "text-[var(--ink-3)]"
                                      }`}
                                    >
                                      {preset.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}
                        {(() => {
                          const curry = detectCurryDish(item.name);
                          if (!curry) return null;
                          const curShare = item.meat_to_rice_ratio ?? 0.38;
                          return (
                            <div className="pt-2 space-y-1.5">
                              <div className="text-[10px] font-medium text-[var(--ink-2)]">
                                Gravy vs. {curry.shortLabel} in this bowl?
                              </div>
                              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
                                {CURRY_BALANCE_PRESETS.map((preset) => {
                                  const isActive = Math.abs(curShare - preset.share) <= 0.04;
                                  const label =
                                    preset.id === "extra" ? `Extra ${curry.shortLabel}` : preset.label;
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        setItems((prev) =>
                                          prev.map((it, i) =>
                                            i === idx ? recalculateCurryRatio(it, preset.share) : it
                                          )
                                        )
                                      }
                                      className={`py-1 px-1.5 rounded-full text-[10px] font-medium transition truncate ${
                                        isActive
                                          ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                                          : "text-[var(--ink-3)]"
                                      }`}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                              <div className="text-[10px] text-[var(--ink-3)] tabular-nums">
                                Same bowl size — swaps gravy for {curry.shortLabel} (~
                                {Math.round(curShare * 100)}% {curry.shortLabel} · ~
                                {Math.round((1 - curShare) * 100)}% gravy)
                              </div>
                            </div>
                          );
                        })()}
                        {item.assumptions && item.assumptions.length > 0 && (
                          <div className="text-[var(--ink-3)]/85">{item.assumptions.join(" · ")}</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Plain-English leftover / seconds selector + extra shared oil */}
        <section className="rounded-[20px] ui-card p-4 space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs tabular-nums">
              <span className="font-medium text-[var(--ink-2)]">
                How much of this plate did you eat?
              </span>
              {multiplier !== 1 && (
                <span className="font-semibold text-[var(--accent)]">
                  {totals.kcal} kcal
                </span>
              )}
            </div>
            <div className="grid grid-cols-6 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
              {PLATE_FINISH_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMultiplier(opt.value)}
                  className={`py-1.5 rounded-full text-xs font-semibold transition ${
                    multiplier === opt.value
                      ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                      : "text-[var(--ink-3)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-[var(--ink-3)]">
              Only for leftovers or second helpings — if one item looks wrong, edit its grams above.
            </p>
          </div>

          {!isNutritionLabel && (
            <div className="pt-3 border-t border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--ink-2)]">Extra shared oil / ghee</span>
                <span className="text-[11px] text-[var(--ink-3)]">Per-item oil is set above</span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
                {SHARED_OIL_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => upsertSharedOilItem(opt.grams)}
                    className={`py-1.5 rounded-full text-xs font-medium transition ${
                      oilMode === opt.mode
                        ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                        : "text-[var(--ink-3)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            <label className="flex items-center gap-2 text-xs text-[var(--ink-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={saveAsStaple}
                onChange={(e) => setSaveAsStaple(e.target.checked)}
                className="accent-[var(--ink)] w-4 h-4 rounded"
              />
              <Bookmark className="w-3.5 h-3.5 text-[var(--ink-3)]" />
              Save as a quick staple meal
            </label>
            {draft.editingStapleId && (
              <label className="flex items-center gap-2 text-xs text-[var(--amber)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={updateSourceStaple}
                  onChange={(e) => setUpdateSourceStaple(e.target.checked)}
                  className="accent-[var(--ink)] w-4 h-4 rounded"
                />
                Also update saved staple (past days stay unchanged)
              </label>
            )}
          </div>
        </section>
      </div>

      {/* Bottom bar */}
      <div className="px-4 py-3 pb-safe border-t border-[var(--border)] bg-[var(--bg)] max-w-lg w-full mx-auto flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-3 rounded-full ui-card text-xs font-medium text-[var(--ink-2)] shrink-0"
        >
          {draft.editingMealId ? "Cancel" : "Discard"}
        </button>
        <button
          type="button"
          disabled={saving || items.length === 0}
          onClick={handleConfirm}
          className="flex-1 py-3 rounded-full btn-electric text-sm font-semibold active:scale-[0.99] transition disabled:opacity-45"
        >
          {saving
            ? "Saving…"
            : `${draft.editingMealId ? "Update" : "Save"} (${!isNutritionLabel ? "~" : ""}${totals.kcal} kcal · ${!isNutritionLabel ? "~" : ""}${totals.p}g P)`}
        </button>
      </div>
    </div>
  );
}
