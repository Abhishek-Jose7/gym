"use client";

import { useState } from "react";
import { Loader2, Utensils, X } from "lucide-react";
import { requestFillMyMacros } from "@/lib/ai-client";
import type { AiMacroSuggestion } from "@/types/ai";
import type { DietType, UserProfile } from "@/types/db";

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

interface FallbackTemplate extends AiMacroSuggestion {
  diet: Array<DietType>;
  tags: string[];
}

function offlineFallbackSuggestions(input: {
  remKcal: number;
  remP: number;
  dietType: DietType;
  vegOnlyToday: boolean;
  allergies: string[];
}): AiMacroSuggestion[] {
  const safeP = Math.max(20, Math.round(input.remP));
  const safeKcal = Math.max(200, Math.round(input.remKcal));
  const wheyScoops = Math.min(2, Math.max(1, Math.round(safeP / 24)));
  const allergyTerms = input.allergies.map((a) => a.trim().toLowerCase()).filter(Boolean);

  const pool: FallbackTemplate[] = [
    {
      title: "Tofu & Quinoa Power Bowl",
      description: "Plant-based protein closer with steady carbs.",
      prep_minutes: 10,
      kcal: Math.min(safeKcal, 430),
      protein_g: Math.min(safeP, 34),
      carbs_g: 42,
      fat_g: 13,
      diet: ["vegan", "veg", "eggetarian", "non_veg"],
      tags: ["soy", "tofu", "quinoa"],
      items: [
        { name: "Firm tofu (cooked)", grams: 160, kcal: 220, protein_g: 24, carbs_g: 4, fat_g: 12 },
        { name: "Quinoa (cooked)", grams: 150, kcal: 180, protein_g: 7, carbs_g: 32, fat_g: 3 },
      ],
    },
    {
      title: "Roasted Chana & Sprouts Chaat",
      description: "Zero-cook vegan snack with solid fiber and protein.",
      prep_minutes: 5,
      kcal: Math.min(safeKcal, 320),
      protein_g: Math.min(safeP, 20),
      carbs_g: 44,
      fat_g: 5,
      diet: ["vegan", "veg", "eggetarian", "non_veg"],
      tags: ["chickpea", "chana", "sprouts"],
      items: [
        { name: "Roasted chana (ready)", grams: 60, kcal: 220, protein_g: 13, carbs_g: 34, fat_g: 3 },
        { name: "Moong sprouts (cooked)", grams: 100, kcal: 90, protein_g: 7, carbs_g: 14, fat_g: 1 },
      ],
    },
    {
      title: "Plant Protein Shake & Banana",
      description: "Fast dairy-free way to close remaining protein.",
      prep_minutes: 2,
      kcal: Math.min(safeKcal, 290),
      protein_g: Math.min(safeP, 30),
      carbs_g: 32,
      fat_g: 3,
      diet: ["vegan", "veg", "eggetarian", "non_veg"],
      tags: ["pea", "banana"],
      items: [
        { name: "Pea protein isolate (ready)", grams: 35, kcal: 135, protein_g: 28, carbs_g: 2, fat_g: 2 },
        { name: "Banana (ready)", grams: 120, kcal: 110, protein_g: 1.5, carbs_g: 28, fat_g: 0.4 },
      ],
    },
    {
      title: "Greek Yogurt / Hung Curd Bowl",
      description: "Quick high-protein bowl for late evening.",
      prep_minutes: 3,
      kcal: Math.min(safeKcal, 340),
      protein_g: Math.min(safeP, 36),
      carbs_g: 30,
      fat_g: 5,
      diet: ["veg", "eggetarian", "non_veg"],
      tags: ["dairy", "milk", "lactose", "whey", "yogurt", "curd", "banana"],
      items: [
        { name: "0% Greek Yogurt / Hung Curd (ready)", grams: 250, kcal: 150, protein_g: 25, carbs_g: 10, fat_g: 0 },
        { name: "Whey isolate (ready)", grams: 15, kcal: 56, protein_g: 12, carbs_g: 1, fat_g: 0.4 },
        { name: "Banana (ready)", grams: 100, kcal: 90, protein_g: 1, carbs_g: 23, fat_g: 0.3 },
      ],
    },
    {
      title: "Paneer Bhurji & Whole-Wheat Roti",
      description: "Savory vegetarian meal with strong satiety.",
      prep_minutes: 10,
      kcal: Math.min(safeKcal, 440),
      protein_g: Math.min(safeP, 34),
      carbs_g: 28,
      fat_g: 18,
      diet: ["veg", "eggetarian", "non_veg"],
      tags: ["dairy", "milk", "lactose", "paneer", "gluten", "wheat", "roti"],
      items: [
        { name: "Low-fat paneer (cooked)", grams: 150, kcal: 270, protein_g: 30, carbs_g: 4, fat_g: 15 },
        { name: "Whole wheat roti (cooked)", grams: 45, kcal: 120, protein_g: 4, carbs_g: 23, fat_g: 1 },
      ],
    },
    {
      title: `${wheyScoops}-Scoop Shake & Toast`,
      description: "Simple option when protein is still behind.",
      prep_minutes: 3,
      kcal: Math.min(safeKcal, wheyScoops * 120 + 180),
      protein_g: wheyScoops * 24 + 6,
      carbs_g: 24,
      fat_g: 7,
      diet: ["veg", "eggetarian", "non_veg"],
      tags: ["dairy", "milk", "lactose", "whey", "gluten", "wheat", "peanut", "nut"],
      items: [
        { name: `Whey protein (${wheyScoops} scoop)`, grams: wheyScoops * 30, kcal: wheyScoops * 120, protein_g: wheyScoops * 24, carbs_g: wheyScoops * 3, fat_g: wheyScoops * 1.5 },
        { name: "Whole-wheat toast (ready)", grams: 45, kcal: 120, protein_g: 4, carbs_g: 22, fat_g: 1.5 },
      ],
    },
    {
      title: "Boiled Eggs & Toast",
      description: "Classic fast protein & carb closer.",
      prep_minutes: 8,
      kcal: Math.min(safeKcal, 360),
      protein_g: Math.min(safeP, 26),
      carbs_g: 26,
      fat_g: 16,
      diet: ["eggetarian", "non_veg"],
      tags: ["egg", "gluten", "wheat"],
      items: [
        { name: "3 Boiled eggs (cooked)", grams: 150, kcal: 230, protein_g: 19, carbs_g: 1.5, fat_g: 15 },
        { name: "Whole-wheat toast (ready)", grams: 45, kcal: 120, protein_g: 4, carbs_g: 22, fat_g: 1.5 },
      ],
    },
    {
      title: "Grilled Chicken & Rice",
      description: "Lean high-protein whole-food meal.",
      prep_minutes: 12,
      kcal: Math.min(safeKcal, 430),
      protein_g: Math.min(safeP, 42),
      carbs_g: 38,
      fat_g: 8,
      diet: ["non_veg"],
      tags: ["chicken", "rice"],
      items: [
        { name: "Chicken breast (cooked)", grams: 140, kcal: 230, protein_g: 40, carbs_g: 0, fat_g: 5 },
        { name: "White rice (cooked)", grams: 140, kcal: 182, protein_g: 3.5, carbs_g: 38, fat_g: 0.4 },
      ],
    },
  ];

  const effectiveDiet: DietType =
    input.vegOnlyToday && (input.dietType === "non_veg" || input.dietType === "eggetarian")
      ? "veg"
      : input.dietType;

  const filtered = pool.filter((item) => {
    if (!item.diet.includes(effectiveDiet)) return false;
    if (allergyTerms.length > 0) {
      const hay = `${item.title} ${item.tags.join(" ")} ${item.items.map((x) => x.name).join(" ")}`.toLowerCase();
      if (allergyTerms.some((term) => hay.includes(term))) return false;
    }
    return true;
  });

  return (filtered.length > 0 ? filtered : pool.filter((x) => x.diet.includes("vegan"))).slice(0, 3);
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
  const [vegOnlyToday, setVegOnlyToday] = useState(false);
  const [suggestions, setSuggestions] = useState<AiMacroSuggestion[] | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);

  if (!open) return null;

  const generate = async () => {
    setLoading(true);
    setUsedFallback(false);
    try {
      const allergies = (profile.allergies ?? []).join(", ");
      const dietParts = [
        vegOnlyToday ? "VEGETARIAN ONLY TODAY (no meat/fish/eggs)" : profile.diet_type ?? "non_veg",
        profile.diet_preference || "balanced",
        allergies ? `allergies/avoid: ${allergies}` : "",
      ].filter(Boolean);
      const res = await requestFillMyMacros({
        remaining_kcal: remainingKcal,
        remaining_protein_g: remainingProtein,
        remaining_carbs_g: remainingCarbs,
        remaining_fat_g: remainingFat,
        recent_foods: recentFoods,
        diet_preference: dietParts.join("; "),
      });
      setSuggestions(res.suggestions);
    } catch {
      setUsedFallback(true);
      setSuggestions(
        offlineFallbackSuggestions({
          remKcal: remainingKcal,
          remP: remainingProtein,
          dietType: profile.diet_type ?? "non_veg",
          vegOnlyToday,
          allergies: profile.allergies ?? [],
        })
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl bg-[var(--bg)] border-t border-[var(--border)] p-5 pb-safe text-[var(--ink)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Utensils className="w-4 h-4 text-[var(--ink-2)]" />
            <h2 className="text-base font-semibold">Meal ideas</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-2 py-3 border-y border-[var(--border)] text-center tabular-nums mb-4">
          <div>
            <div className="text-sm font-semibold">~{Math.max(0, Math.round(remainingKcal))}</div>
            <div className="text-[10px] text-[var(--ink-3)]">est. kcal left</div>
          </div>
          <div>
            <div className="text-sm font-semibold text-[var(--accent)]">~{Math.max(0, Math.round(remainingProtein))}g</div>
            <div className="text-[10px] text-[var(--ink-3)]">est. P left</div>
          </div>
          <div>
            <div className="text-sm font-semibold">{Math.max(0, Math.round(remainingCarbs))}g</div>
            <div className="text-[10px] text-[var(--ink-3)]">C left</div>
          </div>
          <div>
            <div className="text-sm font-semibold">{Math.max(0, Math.round(remainingFat))}g</div>
            <div className="text-[10px] text-[var(--ink-3)]">F left</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setVegOnlyToday((v) => !v);
            setSuggestions(null);
          }}
          className={`w-full mb-3 py-2.5 px-3 rounded-lg border text-xs font-medium flex items-center justify-between ${
            vegOnlyToday
              ? "bg-[var(--accent-bg)] border-transparent text-[var(--accent)] font-semibold"
              : "ui-subtle text-[var(--ink-2)]"
          }`}
        >
          <span>Veg only today</span>
          <span className="font-semibold">{vegOnlyToday ? "ON" : "OFF"}</span>
        </button>

        {!suggestions && (
          <button
            type="button"
            disabled={loading}
            onClick={generate}
            className="w-full py-3 rounded-xl btn-electric font-semibold text-sm flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? "Finding ideas…" : "Suggest 3 meals"}
          </button>
        )}

        {usedFallback && (
          <p className="text-[11px] text-[var(--amber)] mb-2">
            Offline — showing quick options matching your diet and allergies.
          </p>
        )}

        {suggestions && (
          <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl bg-[var(--surface)] overflow-hidden">
            {suggestions.map((s, idx) => (
              <div key={idx} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm">{s.title}</div>
                    <div className="text-xs text-[var(--ink-2)]">{s.description}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onPickSuggestion(s);
                      onClose();
                    }}
                    className="shrink-0 px-3 py-1.5 rounded-lg btn-electric text-xs font-semibold"
                  >
                    Log
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px] tabular-nums text-[var(--ink-3)]">
                  <span>{Math.round(s.kcal)} kcal</span>
                  <span className="text-[var(--accent)] font-medium">{Math.round(s.protein_g)}g P</span>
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
