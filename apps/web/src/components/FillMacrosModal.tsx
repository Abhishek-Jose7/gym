"use client";

import { useState } from "react";
import { Loader2, Sparkles, X } from "lucide-react";
import { requestFillMyMacros } from "@/lib/ai-client";
import type { AiMacroSuggestion } from "@/types/ai";
import type { UserProfile } from "@/types/db";

interface FillMacrosModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  remainingKcal: number;
  remainingProtein: number;
  remainingCarbs: number;
  remainingFat: number;
  recentFoods: string[];
  onPickSuggestion: (s: AiMacroSuggestion) => void;
}

function offlineFallbackSuggestions(remKcal: number, remP: number): AiMacroSuggestion[] {
  const safeP = Math.max(20, Math.round(remP));
  const safeKcal = Math.max(200, Math.round(remKcal));
  const wheyScoops = Math.min(2, Math.max(1, Math.round(safeP / 24)));
  return [
    {
      title: "Greek Yogurt / Skyr Protein Bowl",
      description: "Zero-cook high-protein closer with quick carbs for recovery.",
      prep_minutes: 3,
      kcal: Math.min(safeKcal, 380),
      protein_g: Math.min(safeP, 38),
      carbs_g: 36,
      fat_g: 7,
      items: [
        { name: "0% Greek Yogurt / Hung Curd", grams: 250, kcal: 150, protein_g: 25, carbs_g: 10, fat_g: 0 },
        { name: "Whey Protein Isolate", grams: 18, kcal: 65, protein_g: 15, carbs_g: 1, fat_g: 0.5 },
        { name: "Banana + Chia", grams: 110, kcal: 140, protein_g: 3, carbs_g: 25, fat_g: 4 },
      ],
    },
    {
      title: `${wheyScoops}-Scoop Shake + Peanut Butter Toast`,
      description: "Fastest option when protein is still behind late in the evening.",
      prep_minutes: 4,
      kcal: Math.min(safeKcal, wheyScoops * 120 + 210),
      protein_g: wheyScoops * 24 + 8,
      carbs_g: 28,
      fat_g: 10,
      items: [
        { name: `Whey Protein (${wheyScoops} scoop)`, grams: wheyScoops * 30, kcal: wheyScoops * 120, protein_g: wheyScoops * 24, carbs_g: wheyScoops * 3, fat_g: wheyScoops * 1.5 },
        { name: "Whole-wheat toast + 1 tbsp PB", grams: 55, kcal: 195, protein_g: 8, carbs_g: 22, fat_g: 8.5 },
      ],
    },
    {
      title: "Paneer / Chicken & Egg Bhurji Wrap",
      description: "Savory whole-food plate hitting strong satiety and protein density.",
      prep_minutes: 10,
      kcal: Math.min(safeKcal, 460),
      protein_g: Math.min(safeP, 42),
      carbs_g: 32,
      fat_g: 16,
      items: [
        { name: "Low-fat Paneer or Chicken Breast", grams: 140, kcal: 230, protein_g: 32, carbs_g: 3, fat_g: 9 },
        { name: "2 Whole Eggs", grams: 100, kcal: 143, protein_g: 12.5, carbs_g: 1, fat_g: 9.5 },
        { name: "Whole Wheat Roti", grams: 45, kcal: 120, protein_g: 4, carbs_g: 23, fat_g: 1 },
      ],
    },
  ];
}

export function FillMacrosModal({
  open,
  onClose,
  profile,
  remainingKcal,
  remainingProtein,
  remainingCarbs,
  remainingFat,
  recentFoods,
  onPickSuggestion,
}: FillMacrosModalProps) {
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<AiMacroSuggestion[] | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);

  if (!open) return null;

  const generate = async () => {
    setLoading(true);
    setUsedFallback(false);
    try {
      const res = await requestFillMyMacros({
        remaining_kcal: remainingKcal,
        remaining_protein_g: remainingProtein,
        remaining_carbs_g: remainingCarbs,
        remaining_fat_g: remainingFat,
        recent_foods: recentFoods,
        diet_preference: profile.diet_preference || "balanced",
      });
      setSuggestions(res.suggestions);
    } catch {
      setUsedFallback(true);
      setSuggestions(offlineFallbackSuggestions(remainingKcal, remainingProtein));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#10B981]" />
            <h2 className="text-base font-bold">Fill My Macros</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#0A0A0A] border border-[#242428] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-2 p-3 rounded-xl bg-[#0A0A0A] border border-[#242428] text-center tabular-nums mb-4">
          <div>
            <div className="text-sm font-bold">{Math.max(0, Math.round(remainingKcal))}</div>
            <div className="text-[10px] text-[#71717A]">kcal left</div>
          </div>
          <div>
            <div className="text-sm font-bold text-[#10B981]">{Math.max(0, Math.round(remainingProtein))}g</div>
            <div className="text-[10px] text-[#71717A]">P left</div>
          </div>
          <div>
            <div className="text-sm font-bold text-[#60A5FA]">{Math.max(0, Math.round(remainingCarbs))}g</div>
            <div className="text-[10px] text-[#71717A]">C left</div>
          </div>
          <div>
            <div className="text-sm font-bold text-[#F59E0B]">{Math.max(0, Math.round(remainingFat))}g</div>
            <div className="text-[10px] text-[#71717A]">F left</div>
          </div>
        </div>

        {!suggestions && (
          <button
            type="button"
            disabled={loading}
            onClick={generate}
            className="w-full py-3.5 rounded-2xl bg-[#10B981] text-[#0A0A0A] font-bold text-sm flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loading ? "Generating 3 Meal Combos…" : "Suggest 3 Meals Tailored to Me"}
          </button>
        )}

        {usedFallback && (
          <p className="text-[11px] text-[#F59E0B] mb-2">
            AI router offline/unavailable — showing smart local high-protein templates instead.
          </p>
        )}

        {suggestions && (
          <div className="space-y-2.5">
            {suggestions.map((s, idx) => (
              <div key={idx} className="p-3.5 rounded-2xl bg-[#0A0A0A] border border-[#242428] space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm">{s.title}</div>
                    <div className="text-xs text-[#A1A1AA]">{s.description}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onPickSuggestion(s);
                      onClose();
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-[#10B981] text-[#0A0A0A] text-xs font-bold"
                  >
                    Log
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px] tabular-nums text-[#A1A1AA]">
                  <span>{Math.round(s.kcal)} kcal</span>
                  <span className="text-[#10B981] font-semibold">{Math.round(s.protein_g)}g P</span>
                  <span>{Math.round(s.carbs_g)}g C</span>
                  <span>{Math.round(s.fat_g)}g F</span>
                  {s.prep_minutes ? <span>· {s.prep_minutes}m</span> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
