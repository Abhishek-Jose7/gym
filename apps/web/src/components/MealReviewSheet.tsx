"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Bookmark, Flame, Plus, Sparkles, Trash2, X } from "lucide-react";
import { correctMealItems } from "@/lib/ai-client";
import type { AiMealItem } from "@/types/ai";
import type { ConfidenceLevel, MealSlot, OilMode } from "@/types/db";

export interface MealDraft {
  title: string;
  meal_slot: MealSlot;
  source: "photo" | "barcode" | "text" | "manual" | "staple" | "copy" | "label_ocr";
  ai_confidence: ConfidenceLevel | null;
  items: AiMealItem[];
  thumbDataUrl?: string | null;
  logicalDate: string;
  editingStapleId?: string | null;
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

const OIL_GRAMS_MAP: Record<OilMode, { grams: number; label: string; kcalPerG: number }> = {
  none: { grams: 0, label: "Air-Fried / None", kcalPerG: 9 },
  home: { grams: 5, label: "Home-Cooked (~5g)", kcalPerG: 9 },
  restaurant: { grams: 15, label: "Restaurant / Oily (~15g)", kcalPerG: 9 },
};

export function MealReviewSheet({ draft, onCancel, onSave }: MealReviewSheetProps) {
  const [title, setTitle] = useState(draft.title);
  const [items, setItems] = useState<AiMealItem[]>(() => {
    const hasHidden = draft.items.some((i) => i.is_hidden_calorie);
    if (hasHidden || draft.source === "barcode" || draft.source === "label_ocr") {
      return draft.items.map((i) => ({ ...i }));
    }
    return [
      ...draft.items.map((i) => ({ ...i })),
      {
        name: "Cooking Oil / Ghee / Sauce",
        grams: 5,
        unit_label: "~1 tsp",
        kcal: 45,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 5,
        fiber_g: 0,
        confidence: "low",
        is_hidden_calorie: true,
      },
    ];
  });

  const [oilMode, setOilMode] = useState<OilMode>(() => {
    const hidden = draft.items.find((i) => i.is_hidden_calorie);
    if (!hidden || hidden.grams <= 1) return "none";
    if (hidden.grams >= 11) return "restaurant";
    return "home";
  });
  const [multiplier, setMultiplier] = useState(1.0);
  const [correctionText, setCorrectionText] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [correctionErr, setCorrectionErr] = useState<string | null>(null);
  const [saveAsStaple, setSaveAsStaple] = useState(false);
  const [updateSourceStaple, setUpdateSourceStaple] = useState(false);
  const [saving, setSaving] = useState(false);

  const applyOilChip = (mode: OilMode) => {
    setOilMode(mode);
    const spec = OIL_GRAMS_MAP[mode];
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.is_hidden_calorie);
      const oilItem: AiMealItem = {
        name: mode === "none" ? "Cooking Oil (None / Air-Fried)" : "Cooking Oil / Ghee / Sauce",
        grams: spec.grams,
        unit_label: mode === "none" ? "0 tsp" : mode === "home" ? "~1 tsp" : "~1 tbsp",
        kcal: spec.grams * 9,
        protein_g: 0,
        carbs_g: 0,
        fat_g: spec.grams,
        fiber_g: 0,
        confidence: mode === "none" ? "high" : "medium",
        is_hidden_calorie: true,
      };
      if (idx === -1) return [...prev, oilItem];
      const next = [...prev];
      next[idx] = oilItem;
      return next;
    });
  };

  const scaleItemField = (index: number, newGrams: number) => {
    setItems((prev) => {
      const curr = prev[index];
      if (!curr) return prev;
      const safeGrams = Math.max(0, newGrams);
      const ratio = curr.grams > 0 ? safeGrams / curr.grams : 1;
      const next = [...prev];
      next[index] = {
        ...curr,
        grams: safeGrams,
        kcal: curr.grams > 0 ? Math.round(curr.kcal * ratio) : curr.kcal,
        protein_g: curr.grams > 0 ? Math.round(curr.protein_g * ratio * 10) / 10 : curr.protein_g,
        carbs_g: curr.grams > 0 ? Math.round(curr.carbs_g * ratio * 10) / 10 : curr.carbs_g,
        fat_g: curr.grams > 0 ? Math.round(curr.fat_g * ratio * 10) / 10 : curr.fat_g,
        fiber_g: curr.grams > 0 ? Math.round((curr.fiber_g ?? 0) * ratio * 10) / 10 : curr.fiber_g ?? 0,
      };
      return next;
    });
  };

  const handleTextCorrection = async () => {
    const q = correctionText.trim();
    if (!q) return;
    setCorrecting(true);
    setCorrectionErr(null);
    try {
      const res = await correctMealItems(items, q);
      if (res.items.length > 0) {
        setItems(res.items);
        if (res.title) setTitle(res.title);
        setCorrectionText("");
      } else {
        setCorrectionErr("AI returned no updated items.");
      }
    } catch (err) {
      setCorrectionErr(err instanceof Error ? err.message : "Could not recalculate (offline?). Edit items directly below.");
    } finally {
      setCorrecting(false);
    }
  };

  const totals = useMemo(() => {
    const sum = items.reduce(
      (acc, i) => ({
        kcal: acc.kcal + i.kcal,
        p: acc.p + i.protein_g,
        c: acc.c + i.carbs_g,
        f: acc.f + i.fat_g,
      }),
      { kcal: 0, p: 0, c: 0, f: 0 }
    );
    return {
      kcal: Math.round(sum.kcal * multiplier),
      p: Math.round(sum.p * multiplier * 10) / 10,
      c: Math.round(sum.c * multiplier * 10) / 10,
      f: Math.round(sum.f * multiplier * 10) / 10,
    };
  }, [items, multiplier]);

  const handleConfirm = async () => {
    setSaving(true);
    await onSave({
      draft: { ...draft, title: title.trim() || "Logged Meal" },
      items: items.map((i) => ({
        ...i,
        grams: Math.round(i.grams * multiplier * 10) / 10,
        kcal: Math.round(i.kcal * multiplier),
        protein_g: Math.round(i.protein_g * multiplier * 10) / 10,
        carbs_g: Math.round(i.carbs_g * multiplier * 10) / 10,
        fat_g: Math.round(i.fat_g * multiplier * 10) / 10,
        fiber_g: Math.round((i.fiber_g ?? 0) * multiplier * 10) / 10,
      })),
      oilMode,
      multiplier,
      saveAsStaple,
      updateSourceStaple,
    });
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0A0A] flex flex-col">
      <div className="flex items-center justify-between px-4 pt-safe pb-3 border-b border-[#242428] max-w-lg w-full mx-auto">
        <div>
          <h2 className="text-base font-bold">Review &amp; Confirm Meal</h2>
          <p className="text-[11px] text-[#71717A]">
            Edit items directly · 1-tap oil adjuster · zero black-box guesses
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="w-8 h-8 rounded-full bg-[#141416] border border-[#242428] flex items-center justify-center text-[#A1A1AA]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 max-w-lg w-full mx-auto space-y-4">
        {/* Header with optional photo thumb + title */}
        <div className="flex items-center gap-3">
          {draft.thumbDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={draft.thumbDataUrl}
              alt="Meal preview"
              width={64}
              height={64}
              className="w-16 h-16 rounded-xl object-cover border border-[#242428] shrink-0"
            />
          )}
          <div className="flex-1 min-w-0">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#141416] border border-[#242428] text-sm font-semibold"
            />
            {draft.ai_confidence && (
              <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-full capitalize font-medium ${
                    draft.ai_confidence === "high"
                      ? "bg-[#10B981]/15 text-[#10B981]"
                      : draft.ai_confidence === "medium"
                        ? "bg-[#F59E0B]/15 text-[#F59E0B]"
                        : "bg-red-500/15 text-red-400"
                  }`}
                >
                  {draft.ai_confidence} confidence
                </span>
                <span className="text-[#71717A]">{draft.logicalDate}</span>
              </div>
            )}
          </div>
        </div>

        {/* Totals Summary */}
        <div className="grid grid-cols-4 gap-2 p-3 rounded-2xl bg-[#141416] border border-[#242428] text-center tabular-nums">
          <div>
            <div className="text-lg font-bold text-[#F4F4F5]">{totals.kcal}</div>
            <div className="text-[10px] text-[#71717A]">kcal</div>
          </div>
          <div>
            <div className="text-lg font-bold text-[#10B981]">{totals.p}g</div>
            <div className="text-[10px] text-[#71717A]">Protein</div>
          </div>
          <div>
            <div className="text-lg font-bold text-[#60A5FA]">{totals.c}g</div>
            <div className="text-[10px] text-[#71717A]">Carbs</div>
          </div>
          <div>
            <div className="text-lg font-bold text-[#F59E0B]">{totals.f}g</div>
            <div className="text-[10px] text-[#71717A]">Fat</div>
          </div>
        </div>

        {/* Hidden Calorie / Oil Modifier Chips (PRD FR-1.4 & 8.3) */}
        <div className="p-3 rounded-2xl bg-[#141416] border border-[#242428]">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B] mb-2">
            <Flame className="w-3.5 h-3.5" />
            Hidden Calorie Check (Oil / Ghee / Sauce)
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(["none", "home", "restaurant"] as OilMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => applyOilChip(m)}
                className={`py-2 px-1.5 rounded-xl border text-[11px] font-semibold leading-tight transition ${
                  oilMode === m
                    ? "bg-[#F59E0B]/20 border-[#F59E0B] text-[#F59E0B]"
                    : "bg-[#0A0A0A] border-[#242428] text-[#A1A1AA]"
                }`}
              >
                {m === "none" ? "Air-Fried / None" : m === "home" ? "Home-Cooked" : "Restaurant / Oily"}
              </button>
            ))}
          </div>
        </div>

        {/* Portion Multiplier Slider (0.25x – 2.0x) */}
        <div className="p-3 rounded-2xl bg-[#141416] border border-[#242428]">
          <div className="flex items-center justify-between text-xs mb-2 tabular-nums">
            <span className="font-medium text-[#A1A1AA]">Portion Multiplier</span>
            <span className="font-bold text-[#10B981]">{multiplier.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0.25}
            max={2.0}
            step={0.05}
            value={multiplier}
            onChange={(e) => setMultiplier(Number(e.target.value))}
            className="w-full accent-[#10B981]"
          />
          <div className="flex justify-between text-[10px] text-[#71717A] tabular-nums mt-1">
            <span>0.25× (shared)</span>
            <span>1.0×</span>
            <span>2.0×</span>
          </div>
        </div>

        {/* Quick Text Correction Bar (recalculates without re-uploading image) */}
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={correctionText}
              onChange={(e) => setCorrectionText(e.target.value)}
              placeholder='Quick correction: "that&apos;s paneer, not tofu"'
              className="flex-1 px-3 py-2.5 rounded-xl bg-[#141416] border border-[#242428] text-xs"
            />
            <button
              type="button"
              disabled={correcting || !correctionText.trim()}
              onClick={handleTextCorrection}
              className="px-3.5 py-2 rounded-xl bg-[#10B981]/20 border border-[#10B981]/40 text-[#10B981] text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {correcting ? "Fixing…" : "Fix"}
            </button>
          </div>
          {correctionErr && (
            <p className="text-[11px] text-[#F59E0B] flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> {correctionErr}
            </p>
          )}
        </div>

        {/* Itemized Editor */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#A1A1AA] uppercase tracking-wider">
              Items ({items.length})
            </span>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => [
                  ...prev,
                  {
                    name: "New Food",
                    grams: 100,
                    unit_label: "100g",
                    kcal: 150,
                    protein_g: 10,
                    carbs_g: 15,
                    fat_g: 5,
                    fiber_g: 0,
                    confidence: "high",
                    is_hidden_calorie: false,
                  },
                ])
              }
              className="text-xs text-[#10B981] font-medium flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Item
            </button>
          </div>

          {items.map((item, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-2xl border space-y-2 ${
                item.is_hidden_calorie
                  ? "bg-[#F59E0B]/5 border-[#F59E0B]/30"
                  : "bg-[#141416] border-[#242428]"
              }`}
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={item.name}
                  onChange={(e) =>
                    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)))
                  }
                  className="flex-1 bg-transparent text-sm font-medium focus:outline-none"
                />
                {item.is_hidden_calorie && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F59E0B]/20 text-[#F59E0B] font-semibold">
                    Hidden Cal
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-[#71717A] hover:text-red-400 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5 text-[10px] tabular-nums">
                <div>
                  <label className="text-[#71717A] block mb-0.5">grams</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={item.grams}
                    onChange={(e) => scaleItemField(idx, Number(e.target.value) || 0)}
                    className="w-full px-1.5 py-1 rounded bg-[#0A0A0A] border border-[#242428] font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[#71717A] block mb-0.5">kcal</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={item.kcal}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, kcal: Number(e.target.value) || 0 } : it))
                      )
                    }
                    className="w-full px-1.5 py-1 rounded bg-[#0A0A0A] border border-[#242428] font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[#10B981] block mb-0.5">P (g)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={item.protein_g}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, protein_g: Number(e.target.value) || 0 } : it))
                      )
                    }
                    className="w-full px-1.5 py-1 rounded bg-[#0A0A0A] border border-[#242428] font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[#60A5FA] block mb-0.5">C (g)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={item.carbs_g}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, carbs_g: Number(e.target.value) || 0 } : it))
                      )
                    }
                    className="w-full px-1.5 py-1 rounded bg-[#0A0A0A] border border-[#242428] font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[#F59E0B] block mb-0.5">F (g)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={item.fat_g}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, fat_g: Number(e.target.value) || 0 } : it))
                      )
                    }
                    className="w-full px-1.5 py-1 rounded bg-[#0A0A0A] border border-[#242428] font-semibold"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Staple Toggles (deep copy semantics per PRD 8.3) */}
        <div className="space-y-2 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-[#A1A1AA] cursor-pointer">
            <input
              type="checkbox"
              checked={saveAsStaple}
              onChange={(e) => setSaveAsStaple(e.target.checked)}
              className="accent-[#10B981] w-4 h-4 rounded"
            />
            <Bookmark className="w-3.5 h-3.5 text-[#10B981]" />
            Save as reusable 1-tap staple meal
          </label>
          {draft.editingStapleId && (
            <label className="flex items-center gap-2.5 text-xs text-[#F59E0B] cursor-pointer">
              <input
                type="checkbox"
                checked={updateSourceStaple}
                onChange={(e) => setUpdateSourceStaple(e.target.checked)}
                className="accent-[#F59E0B] w-4 h-4 rounded"
              />
              Also update saved staple template? (Historical days stay untouched)
            </label>
          )}
        </div>
      </div>

      <div className="px-4 py-3 pb-safe border-t border-[#242428] bg-[#0A0A0A] max-w-lg w-full mx-auto">
        <button
          type="button"
          disabled={saving || items.length === 0}
          onClick={handleConfirm}
          className="w-full py-3.5 rounded-2xl bg-[#10B981] text-[#0A0A0A] font-bold text-sm active:scale-[0.99] transition disabled:opacity-50"
        >
          {saving ? "Saving…" : `Log Meal (${totals.kcal} kcal · ${totals.p}g P)`}
        </button>
      </div>
    </div>
  );
}
