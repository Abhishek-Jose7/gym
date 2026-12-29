import { resolveConsistentOilType } from "./food-db";
import type { MealAnalysisOutput } from "./schemas";

export type MealItem = MealAnalysisOutput["items"][number];

const CONF_WEIGHT: Record<"high" | "medium" | "low", number> = {
  high: 2.0,
  medium: 1.0,
  low: 0.45,
};

const SYNONYM_MAP: Array<[RegExp, string]> = [
  [/\b(daal|dahl|lentil curry|lentils|toor dal|moong dal|masoor dal)\b/g, "dal"],
  [/\b(chicken fry|crispy chicken|chicken 65|fried chicken piece|fried chicken pieces|broasted chicken)\b/g, "fried chicken"],
  [/\b(lamb biryani|goat biryani|gosht biryani|hyderabadi mutton biryani)\b/g, "mutton biryani"],
  [/\b(murgh biryani|hyderabadi chicken biryani)\b/g, "chicken biryani"],
  [/\b(chapati|chapathi|phulka)\b/g, "roti"],
  [/\b(dahi|plain yogurt|yogurt)\b/g, "curd"],
  [/\b(machli|surmai|kingfish|seer fish|pomfret|rohu|basa|tilapia|fish steak|fish fillet)\b/g, "fish"],
  [/\b(french fries|potato fries)\b/g, "fries"],
  [/\b(steamed rice|boiled rice|plain rice|basmati rice)\b/g, "white rice"],
];

const PROTEIN_TAGS = ["mutton", "lamb", "goat", "beef", "chicken", "fish", "prawn", "shrimp", "egg", "paneer", "tofu"];

export function canonicalizeFoodName(raw: string): string {
  let s = raw
    .toLowerCase()
    .replace(/\s*\((cooked|raw\/dry|raw|dry|ready|piece|pieces|bowl|plate)\)\s*/g, " ")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [pat, rep] of SYNONYM_MAP) {
    s = s.replace(pat, rep);
  }
  return s.replace(/\s+/g, " ").trim();
}

function tokenSet(raw: string): Set<string> {
  const stop = new Set(["with", "and", "of", "the", "a", "in", "style", "masala", "spicy", "roasted", "reddish", "yellow", "piece", "pieces", "bowl", "plate"]);
  return new Set(
    canonicalizeFoodName(raw)
      .split(" ")
      .filter((t) => t.length >= 2 && !stop.has(t))
  );
}

function primaryProteinTag(name: string): string | null {
  const c = canonicalizeFoodName(name);
  for (const tag of PROTEIN_TAGS) {
    if (new RegExp(`\\b${tag}\\b`).test(c)) return tag;
  }
  return null;
}

/**
 * Checks whether two food observations likely refer to the SAME physical item on the plate,
 * while strictly refusing to merge distinct proteins (e.g. mutton biryani vs fried chicken).
 */
export function areSameFoodItem(a: MealItem, b: MealItem): boolean {
  if (a.is_hidden_calorie || b.is_hidden_calorie) return false;
  const ca = canonicalizeFoodName(a.name);
  const cb = canonicalizeFoodName(b.name);
  if (!ca || !cb) return false;
  if (ca === cb) return true;

  // Guard: never merge items with conflicting core proteins or dish class (biryani vs plain rice/fry)
  const pa = primaryProteinTag(ca);
  const pb = primaryProteinTag(cb);
  if (pa && pb && pa !== pb) return false;
  if (ca.includes("biryani") !== cb.includes("biryani")) return false;
  if (ca.includes("curry") !== cb.includes("curry") && !ca.includes("dal") && !cb.includes("dal")) return false;

  const ta = tokenSet(a.name);
  const tb = tokenSet(b.name);
  if (ta.size === 0 || tb.size === 0) return false;

  let overlap = 0;
  for (const tok of ta) {
    if (tb.has(tok)) overlap++;
  }
  const jaccard = overlap / (ta.size + tb.size - overlap);
  const minCover = overlap / Math.min(ta.size, tb.size);
  return jaccard >= 0.5 || (minCover >= 0.8 && overlap >= 1);
}

/**
 * Inverse-variance uncertainty-aware weight fusion.
 * Prefers tighter uncertainty intervals & higher-confidence views rather than blindly averaging,
 * NEVER sums overlapping weights, and preserves user-confirmed weights untouched.
 */
export function fuseTwoItemObservations(a: MealItem, b: MealItem): {
  item: MealItem;
  divergencePct: number;
  note?: string;
} {
  // User-confirmed weights strictly win
  if (a.user_confirmed_weight && !b.user_confirmed_weight) {
    return {
      item: { ...a, source_views: ["view_1", "view_2"], view_note: "Kept your confirmed weight" },
      divergencePct: 0,
    };
  }
  if (b.user_confirmed_weight && !a.user_confirmed_weight) {
    return {
      item: { ...b, source_views: ["view_1", "view_2"], view_note: "Kept your confirmed weight" },
      divergencePct: 0,
    };
  }

  const confA = a.confidence ?? "medium";
  const confB = b.confidence ?? "medium";

  const halfA = Math.max(
    10,
    ((a.weight_range_max_g ?? a.grams * 1.18) - (a.weight_range_min_g ?? a.grams * 0.82)) / 2
  );
  const halfB = Math.max(
    10,
    ((b.weight_range_max_g ?? b.grams * 1.18) - (b.weight_range_min_g ?? b.grams * 0.82)) / 2
  );

  // Inverse-variance weights scaled by observation confidence
  const wA = CONF_WEIGHT[confA] / (halfA * halfA);
  const wB = CONF_WEIGHT[confB] / (halfB * halfB);
  const wSum = wA + wB;
  const alphaA = wA / wSum;
  const alphaB = wB / wSum;

  const preferred = alphaA >= alphaB ? a : b;
  const fusedGrams = Math.max(0, Math.round((a.grams * alphaA + b.grams * alphaB) / 5) * 5);

  const divergencePct = Math.abs(a.grams - b.grams) / Math.max((a.grams + b.grams) / 2, 1);
  const highDisagreement = divergencePct > 0.25;

  // Fused uncertainty interval: tighter than a single view when views agree, widened honestly when they disagree
  const baseHalfFused = Math.sqrt(1 / (1 / (halfA * halfA) + 1 / (halfB * halfB)));
  const spreadPenalty = Math.abs(a.grams - b.grams) * (highDisagreement ? 0.55 : 0.25);
  const fusedHalf = Math.max(8, Math.round(baseHalfFused + spreadPenalty));
  const minG = Math.max(0, Math.round(fusedGrams - fusedHalf));
  const maxG = Math.round(fusedGrams + fusedHalf);

  // Scale the preferred observation's nutrient density smoothly to the fused edible weight
  const scale = preferred.grams > 0 ? fusedGrams / preferred.grams : 1;
  const kcal = Math.max(0, Math.round((preferred.kcal * scale) / 5) * 5);
  const proteinG = Math.round(preferred.protein_g * scale * 10) / 10;
  const carbsG = Math.round(preferred.carbs_g * scale * 10) / 10;
  const fatG = Math.round(preferred.fat_g * scale * 10) / 10;
  const fiberG = Math.round((preferred.fiber_g ?? 0) * scale * 10) / 10;
  const natFatG =
    preferred.natural_fat_g !== undefined
      ? Math.round(preferred.natural_fat_g * scale * 10) / 10
      : undefined;
  const pkgFatG =
    preferred.packaged_fat_g !== undefined
      ? Math.round(preferred.packaged_fat_g * scale * 10) / 10
      : undefined;
  const oilG =
    preferred.oil_estimated_grams != null
      ? Math.round(preferred.oil_estimated_grams * scale * 10) / 10
      : null;

  const views = Array.from(new Set([...(a.source_views ?? ["view_1"]), ...(b.source_views ?? ["view_2"])])) as Array<"view_1" | "view_2">;
  const fusedConfidence: "high" | "medium" | "low" = highDisagreement
    ? "low"
    : confA === "high" && confB === "high"
      ? "high"
      : confA === "low" && confB === "low"
        ? "low"
        : "medium";

  const viewNote = highDisagreement
    ? `Views differed (${Math.round(a.grams)}g vs ${Math.round(b.grams)}g) — confirm portion`
    : `Fused from 2 angles (${Math.round(a.grams)}g & ${Math.round(b.grams)}g → ${fusedGrams}g)`;

  const decomposition = preferred.decomposition?.map((d) => ({
    ...d,
    grams: Math.round(d.grams * scale),
  }));

  const safeOilType = resolveConsistentOilType(
    preferred.preparation,
    preferred.oil_type,
    oilG ?? 0,
    (pkgFatG ?? 0) > 0
  );

  return {
    item: {
      ...preferred,
      grams: fusedGrams,
      weight_range_min_g: minG,
      weight_range_max_g: maxG,
      kcal,
      protein_g: proteinG,
      carbs_g: carbsG,
      fat_g: fatG,
      fiber_g: fiberG,
      ...(natFatG !== undefined ? { natural_fat_g: natFatG } : {}),
      ...(pkgFatG !== undefined ? { packaged_fat_g: pkgFatG } : {}),
      oil_estimated_grams: oilG,
      oil_type: safeOilType,
      confidence: fusedConfidence,
      source_views: views,
      view_note: viewNote,
      ...(decomposition ? { decomposition } : {}),
      assumptions: [
        ...(preferred.assumptions ?? []).filter((x) => !/^Fused from 2 angles/i.test(x)),
        viewNote,
      ].slice(-5),
    },
    divergencePct,
    ...(highDisagreement ? { note: `"${preferred.name}" differed by ${Math.round(divergencePct * 100)}% across angles.` } : {}),
  };
}

/**
 * Reconciles two independent observations (Angle A + Angle B) of a meal photo upload.
 * - Matches identical physical items without ever summing overlapping weights.
 * - Distinguishes newly revealed items visible only in one angle.
 * - Estimates whether both images depict the same plate.
 */
export function reconcileMultiViewObservations(
  viewA: MealAnalysisOutput,
  viewB: MealAnalysisOutput
): MealAnalysisOutput {
  const itemsA = (viewA.items ?? []).filter((i) => !i.is_hidden_calorie);
  const itemsB = (viewB.items ?? []).filter((i) => !i.is_hidden_calorie);
  const matchedB = new Set<number>();
  const fusedItems: MealItem[] = [];
  const divergenceNotes: string[] = [];
  let matchedCount = 0;

  for (const a of itemsA) {
    let matchIdx = -1;
    for (let j = 0; j < itemsB.length; j++) {
      if (matchedB.has(j)) continue;
      if (areSameFoodItem(a, itemsB[j])) {
        matchIdx = j;
        break;
      }
    }

    if (matchIdx !== -1) {
      matchedB.add(matchIdx);
      matchedCount++;
      const fused = fuseTwoItemObservations(
        { ...a, source_views: a.source_views ?? ["view_1"] },
        { ...itemsB[matchIdx], source_views: itemsB[matchIdx].source_views ?? ["view_2"] }
      );
      fusedItems.push(fused.item);
      if (fused.note) divergenceNotes.push(fused.note);
    } else {
      fusedItems.push({
        ...a,
        source_views: ["view_1"],
        view_note: "Visible in Angle 1 only",
        confidence: a.confidence === "high" ? "medium" : a.confidence,
      });
    }
  }

  for (let j = 0; j < itemsB.length; j++) {
    if (matchedB.has(j)) continue;
    const b = itemsB[j];
    fusedItems.push({
      ...b,
      source_views: ["view_2"],
      view_note: "Visible in Angle 2 only",
      confidence: b.confidence === "high" ? "medium" : b.confidence,
    });
  }

  const maxItems = Math.max(itemsA.length, itemsB.length, 1);
  const overlapRatio = matchedCount / maxItems;
  const isSamePlate = matchedCount > 0 && overlapRatio >= 0.4;
  const samePlateConfidence: "high" | "medium" | "low" =
    overlapRatio >= 0.85 ? "high" : overlapRatio >= 0.5 ? "medium" : "low";

  const totalWeightG = Math.round(fusedItems.reduce((s, i) => s + i.grams, 0));
  const totalMinG = Math.round(fusedItems.reduce((s, i) => s + (i.weight_range_min_g ?? i.grams), 0));
  const totalMaxG = Math.round(fusedItems.reduce((s, i) => s + (i.weight_range_max_g ?? i.grams), 0));
  const overallConfidence: "high" | "medium" | "low" = fusedItems.some((i) => i.confidence === "low")
    ? "low"
    : fusedItems.some((i) => i.confidence === "medium")
      ? "medium"
      : "high";

  const note = !isSamePlate
    ? "These two photos may show different plates — review each item before saving."
    : divergenceNotes.length > 0
      ? divergenceNotes.join(" ")
      : `Reconciled ${matchedCount} overlapping item${matchedCount === 1 ? "" : "s"} across 2 angles (no double-counting).`;

  return {
    is_food: viewA.is_food || viewB.is_food,
    image_type: viewA.image_type ?? viewB.image_type ?? "plate_photo",
    detected_drink_container: Boolean(viewA.detected_drink_container || viewB.detected_drink_container),
    error_reason: "",
    title: viewA.title || viewB.title || "Scanned Meal",
    overall_confidence: overallConfidence,
    views_received: 2,
    is_same_plate: isSamePlate,
    same_plate_confidence: samePlateConfidence,
    view_reconciliation_note: note,
    total_weight_g: totalWeightG,
    total_weight_range_min_g: totalMinG,
    total_weight_range_max_g: totalMaxG,
    requires_clarification: Boolean(viewA.requires_clarification || viewB.requires_clarification || !isSamePlate || divergenceNotes.length > 0),
    clarification_question: !isSamePlate
      ? "Are both photos of the same plate, or two separate servings?"
      : viewA.clarification_question || viewB.clarification_question || "",
    items: fusedItems,
  };
}

/**
 * Safety guard for single-call multi-image VLM outputs: if a model accidentally emits
 * the exact same dish twice (once from Angle 1 and once from Angle 2), fuse them cleanly
 * instead of summing overlapping weights.
 */
export function deduplicateOverlappingItems(items: MealItem[]): {
  items: MealItem[];
  dedupedCount: number;
} {
  const out: MealItem[] = [];
  let dedupedCount = 0;

  for (const item of items) {
    if (item.is_hidden_calorie) {
      out.push(item);
      continue;
    }
    const existingIdx = out.findIndex((other) => areSameFoodItem(other, item));
    if (existingIdx === -1) {
      out.push(item);
      continue;
    }
    dedupedCount++;
    out[existingIdx] = fuseTwoItemObservations(out[existingIdx], item).item;
  }

  return { items: out, dedupedCount };
}
