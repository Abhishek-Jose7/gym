import type { z } from "zod";
import type { MealItemOutputSchema, PreparationMethodSchema } from "./schemas";

export type PreparationMethod = z.infer<typeof PreparationMethodSchema>;
export type OilType =
  | "none"
  | "tadka"
  | "ghee_layered"
  | "biryani_ghee_oil"
  | "absorbed_frying"
  | "pan_seared"
  | "packaged_prefried"
  | "gravy_oil"
  | "marinade_brush"
  | "unknown";

export interface DecompositionComponent {
  ingredient: string;
  grams: number;
  share_pct: number;
}

export interface CookedFoodRef {
  id: string;
  label: string;
  source: string;
  /** Keywords matched against normalized item name. */
  match: RegExp;
  /** Optional negative guard to avoid mis-matching composite dishes or variants. */
  exclude?: RegExp;
  /** Restrict match to specific preparations when defined. */
  preparations?: PreparationMethod[];
  /** Explicit fallback flag (e.g. generic fried rice when a mixed rice dish has no exact match). */
  is_fallback?: boolean;
  /** Default meat/protein share of edible weight for mixed dishes (e.g., 0.27 for mutton biryani). */
  default_meat_ratio?: number;
  /** Default preparation when the model omits or returns generic "cooked"/"unknown". */
  default_preparation?: PreparationMethod;
  /** Optional ingredient decomposition template (shares sum to ~1.0). */
  decomposition_template?: Array<{ ingredient: string; share: number }>;
  /** Per 100g edible cooked weight BEFORE separately added cooking oil/tadka (unless oilIncludedInRef=true). */
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  /** Naturally occurring base fat (g/100g) independent of added oil/tadka. */
  natural_fat_per_100g: number;
  /** Pre-existing fat from packaged/pre-fried ingredients (g/100g). */
  packaged_fat_per_100g?: number;
  /** Whether fat_per_100g & kcal_per_100g already include cooking/absorbed oil. */
  oil_included_in_ref: boolean;
  /** Typical extra carbs/100g for light spice/masala batter when fried/pan-fried (e.g. masala fish). */
  coating_carbs_when_fried_per_100g?: number;
  /** Default cooking oil grams per 100g edible food when oil_included_in_ref=false. */
  default_oil_type?: OilType;
  default_oil_per_100g?: Partial<Record<PreparationMethod, number>> & { default?: number };
  /** Minimum plausible protein g/100g for category guardrails (e.g. fish should never read like veggies). */
  min_protein_per_100g?: number;
  is_protein_food?: boolean;
}

/**
 * Ensures `oil_type` never contradicts `preparation` (e.g., never outputs
 * `boiled` paired with `pan_seared` or `steamed` paired with `absorbed_frying`).
 */
export function resolveConsistentOilType(
  preparation: PreparationMethod,
  preferred: OilType | undefined,
  oilGrams: number,
  isPackagedPrefried = false
): OilType {
  if (oilGrams <= 0) return "none";
  if (isPackagedPrefried) return "packaged_prefried";
  switch (preparation) {
    case "boiled":
    case "steamed":
      // Dal/lentil tempering can legitimately add tadka after boiling
      return preferred === "tadka" ? "tadka" : "none";
    case "raw":
      return "none";
    case "dum_cooked":
    case "layered_dum":
      return preferred === "biryani_ghee_oil" ? "biryani_ghee_oil" : "ghee_layered";
    case "tempered_tadka":
      return "tadka";
    case "slow_cooked_gravy":
    case "braised":
      return "gravy_oil";
    case "deep_fried":
      return "absorbed_frying";
    case "pan_fried":
      return preferred === "tadka" ? "tadka" : "pan_seared";
    case "air_fried":
    case "grilled":
    case "baked":
    case "roasted":
      return "marinade_brush";
    default:
      return preferred && preferred !== "none" ? preferred : "unknown";
  }
}

/**
 * Dynamically decomposes a mixed biryani dish from its component weights
 * (cooked basmati rice + cooked protein + fried onion/yogurt masala + layered ghee/oil)
 * instead of blindly mapping biryani to generic fried rice.
 */
export function buildBiryaniDecompositionRef(input: {
  variant: "mutton" | "chicken" | "egg" | "fish_prawn" | "paneer" | "veg";
  meatToRiceRatio?: number;
}): {
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  natural_fat_per_100g: number;
  embedded_oil_per_100g: number;
  decomposition_template: Array<{ ingredient: string; share: number }>;
  source: string;
} {
  // Per-100g USDA/IFCT component anchors (rice, masala, ghee/oil, protein)
  const proteinAnchor = {
    mutton: { name: "Cooked mutton/lamb", kcal: 248, p: 26.0, c: 0, f: 16.0, fib: 0, defaultShare: 0.27 },
    chicken: { name: "Cooked chicken (bone-in avg)", kcal: 195, p: 27.5, c: 0, f: 9.0, fib: 0, defaultShare: 0.27 },
    egg: { name: "Boiled egg", kcal: 155, p: 12.6, c: 1.1, f: 10.6, fib: 0, defaultShare: 0.24 },
    fish_prawn: { name: "Cooked fish/prawns", kcal: 126, p: 22.5, c: 0, f: 3.8, fib: 0, defaultShare: 0.26 },
    paneer: { name: "Cooked paneer", kcal: 265, p: 18.3, c: 1.2, f: 20.8, fib: 0, defaultShare: 0.22 },
    veg: { name: "Mixed vegetables", kcal: 62, p: 2.2, c: 12.0, f: 0.4, fib: 3.2, defaultShare: 0.25 },
  }[input.variant];

  const gheeShare = input.variant === "mutton" ? 0.055 : input.variant === "veg" ? 0.045 : 0.05;
  const masalaShare = 0.08; // yogurt, caramelized onion, tomato, spices
  const maxProteinShare = 1 - gheeShare - masalaShare - 0.35;
  const proteinShare =
    input.meatToRiceRatio != null && Number.isFinite(input.meatToRiceRatio)
      ? Math.max(0.08, Math.min(maxProteinShare, input.meatToRiceRatio))
      : proteinAnchor.defaultShare;
  const riceShare = Math.max(0.35, 1 - proteinShare - masalaShare - gheeShare);

  // Basmati cooked (130 kcal, 2.7P, 28.2C, 0.3F, 0.4Fib); yogurt/onion masala (95 kcal, 3.0P, 11.5C, 4.0F, 1.8Fib); ghee/oil (900 kcal, 100F)
  const kcal =
    riceShare * 130 +
    proteinShare * proteinAnchor.kcal +
    masalaShare * 95 +
    gheeShare * 900;
  const p = riceShare * 2.7 + proteinShare * proteinAnchor.p + masalaShare * 3.0;
  const c = riceShare * 28.2 + proteinShare * proteinAnchor.c + masalaShare * 11.5;
  const naturalFat = riceShare * 0.3 + proteinShare * proteinAnchor.f + masalaShare * 4.0;
  const embeddedOil = gheeShare * 100;
  const f = naturalFat + embeddedOil;
  const fib = riceShare * 0.4 + proteinShare * proteinAnchor.fib + masalaShare * 1.8;

  return {
    kcal_per_100g: Math.round(kcal * 10) / 10,
    protein_per_100g: Math.round(p * 10) / 10,
    carbs_per_100g: Math.round(c * 10) / 10,
    fat_per_100g: Math.round(f * 10) / 10,
    fiber_per_100g: Math.round(fib * 10) / 10,
    natural_fat_per_100g: Math.round(naturalFat * 10) / 10,
    embedded_oil_per_100g: Math.round(embeddedOil * 10) / 10,
    decomposition_template: [
      { ingredient: "Basmati rice (cooked)", share: riceShare },
      { ingredient: proteinAnchor.name, share: proteinShare },
      { ingredient: "Yogurt & onion masala", share: masalaShare },
      { ingredient: "Ghee / cooking oil", share: gheeShare },
    ],
    source: `IFCT/USDA decomposed ${input.variant.replace("_", "/")} biryani (${Math.round(proteinShare * 100)}% protein · ${Math.round(riceShare * 100)}% rice · ${Math.round(gheeShare * 100)}% ghee/oil)`,
  };
}

/**
 * Curated per-100g cooked-food nutritional references grounded in
 * USDA FoodData Central and Indian Food Composition Tables (IFCT).
 * Zero meal-combo hardcoding — every component is matched and computed independently.
 */
export const COOKED_FOOD_REFERENCES: CookedFoodRef[] = [
  // ── Fish & Seafood (NEVER confused with vegetables) ────────────────────────
  {
    id: "ifct_usda_salmon_cooked",
    label: "Salmon / fatty fish (cooked)",
    source: "USDA FDC 175168 (cooked fatty fish)",
    match: /\b(salmon|mackerel|bangda|hilsa|ilish|sardine|trout)\b/i,
    kcal_per_100g: 206,
    protein_per_100g: 22.1,
    carbs_per_100g: 0,
    fat_per_100g: 12.4,
    fiber_per_100g: 0,
    natural_fat_per_100g: 12.4,
    oil_included_in_ref: false,
    coating_carbs_when_fried_per_100g: 3.0,
    default_oil_type: "pan_seared",
    default_oil_per_100g: {
      deep_fried: 9.0,
      pan_fried: 5.5,
      air_fried: 1.5,
      grilled: 1.5,
      baked: 2.0,
      roasted: 2.0,
      boiled: 0,
      steamed: 0,
      default: 0,
    },
    min_protein_per_100g: 16,
    is_protein_food: true,
  },
  {
    id: "ifct_usda_fish_white_cooked",
    label: "Fish fillet / steak (cooked)",
    source: "USDA FDC / IFCT cooked lean-medium fish",
    match:
      /\b(fish|surmai|seer|kingfish|pomfret|rohu|katla|tilapia|cod|basa|snapper|tuna|halibut|haddock|rawas|mahi|barramundi|mackeral|machli|machher)\b/i,
    exclude: /\b(fish sauce|fish curry)\b/i,
    kcal_per_100g: 126,
    protein_per_100g: 22.5,
    carbs_per_100g: 0,
    fat_per_100g: 3.8,
    fiber_per_100g: 0,
    natural_fat_per_100g: 3.8,
    oil_included_in_ref: false,
    coating_carbs_when_fried_per_100g: 3.0,
    default_oil_type: "absorbed_frying",
    default_oil_per_100g: {
      deep_fried: 9.0,
      pan_fried: 6.0,
      air_fried: 1.5,
      grilled: 2.0,
      baked: 2.0,
      roasted: 2.0,
      boiled: 0,
      steamed: 0,
      cooked: 2.0,
      default: 2.0,
    },
    min_protein_per_100g: 16,
    is_protein_food: true,
  },
  {
    id: "usda_shrimp_cooked",
    label: "Prawns / shrimp (cooked)",
    source: "USDA FDC 175180 (cooked shrimp)",
    match: /\b(prawn|prawns|shrimp|jhinga)\b/i,
    kcal_per_100g: 99,
    protein_per_100g: 24.0,
    carbs_per_100g: 0.2,
    fat_per_100g: 0.3,
    fiber_per_100g: 0,
    natural_fat_per_100g: 0.3,
    oil_included_in_ref: false,
    coating_carbs_when_fried_per_100g: 3.0,
    default_oil_per_100g: {
      deep_fried: 8.5,
      pan_fried: 5.5,
      air_fried: 1.5,
      grilled: 2.0,
      boiled: 0,
      steamed: 0,
      default: 2.0,
    },
    min_protein_per_100g: 18,
    is_protein_food: true,
  },

  // ── French Fries (STRICT distinction: deep-fried vs air-fried vs frozen) ──
  {
    id: "usda_fries_deep_fried",
    label: "French fries (deep-fried)",
    source: "USDA FDC 170033 (deep-fried french fries)",
    match: /\b(french fries|fries|potato fries|chips)\b/i,
    exclude: /\b(sweet potato|air[\s-]?fried|baked|oven)\b/i,
    preparations: ["deep_fried"],
    kcal_per_100g: 312,
    protein_per_100g: 3.4,
    carbs_per_100g: 41.4,
    fat_per_100g: 14.7,
    fiber_per_100g: 3.8,
    natural_fat_per_100g: 0.2,
    oil_included_in_ref: true,
    default_oil_type: "absorbed_frying",
  },
  {
    id: "usda_fries_frozen_air_fried",
    label: "Frozen pre-seasoned French fries (air-fried/baked)",
    source: "USDA FDC (oven/air-fried frozen french fries)",
    match: /\b(frozen|pre[\s-]?fried|mccain|seasoned).*(fries|french fries)|\b(fries|french fries).*(frozen|pre[\s-]?fried)\b/i,
    preparations: ["air_fried", "baked", "roasted"],
    kcal_per_100g: 168,
    protein_per_100g: 2.6,
    carbs_per_100g: 27.8,
    fat_per_100g: 5.1,
    fiber_per_100g: 2.6,
    natural_fat_per_100g: 0.1,
    packaged_fat_per_100g: 5.0,
    oil_included_in_ref: true,
    default_oil_type: "packaged_prefried",
  },
  {
    id: "usda_fries_air_fried_fresh",
    label: "French fries (air-fried / baked)",
    source: "USDA FDC potato baked/air-fried base + oil spray",
    match: /\b(french fries|fries|potato fries)\b/i,
    exclude: /\b(sweet potato|deep[\s-]?fried)\b/i,
    preparations: ["air_fried", "baked", "roasted"],
    kcal_per_100g: 128,
    protein_per_100g: 2.6,
    carbs_per_100g: 29.0,
    fat_per_100g: 0.2,
    fiber_per_100g: 2.8,
    natural_fat_per_100g: 0.2,
    oil_included_in_ref: false,
    default_oil_type: "marinade_brush",
    default_oil_per_100g: {
      air_fried: 2.0,
      baked: 3.0,
      roasted: 3.0,
      default: 2.0,
    },
  },
  {
    id: "usda_fries_unspecified",
    label: "French fries (prep unspecified)",
    source: "USDA FDC potato reference (adjust prep)",
    match: /\b(french fries|fries|potato fries)\b/i,
    exclude: /\b(sweet potato)\b/i,
    kcal_per_100g: 312,
    protein_per_100g: 3.4,
    carbs_per_100g: 41.4,
    fat_per_100g: 14.7,
    fiber_per_100g: 3.8,
    natural_fat_per_100g: 0.2,
    oil_included_in_ref: true,
    default_oil_type: "absorbed_frying",
  },

  // ── Biryani & Regional Mixed Rice Dishes (NEVER mapped to generic fried rice!) ──
  ...(() => {
    const mB = buildBiryaniDecompositionRef({ variant: "mutton" });
    const cB = buildBiryaniDecompositionRef({ variant: "chicken" });
    const eB = buildBiryaniDecompositionRef({ variant: "egg" });
    const fB = buildBiryaniDecompositionRef({ variant: "fish_prawn" });
    const pB = buildBiryaniDecompositionRef({ variant: "paneer" });
    const vB = buildBiryaniDecompositionRef({ variant: "veg" });
    const biryaniEntries: CookedFoodRef[] = [
      {
        id: "ifct_mutton_biryani_dum",
        label: "Mutton / lamb biryani (dum-cooked)",
        source: mB.source,
        match: /\b(mutton|lamb|goat|gosht)\b.*\bbiryani\b|\bbiryani\b.*\b(mutton|lamb|goat|gosht)\b/i,
        default_preparation: "dum_cooked",
        default_meat_ratio: 0.27,
        decomposition_template: mB.decomposition_template,
        kcal_per_100g: mB.kcal_per_100g,
        protein_per_100g: mB.protein_per_100g,
        carbs_per_100g: mB.carbs_per_100g,
        fat_per_100g: mB.fat_per_100g,
        fiber_per_100g: mB.fiber_per_100g,
        natural_fat_per_100g: mB.natural_fat_per_100g,
        oil_included_in_ref: true,
        default_oil_type: "ghee_layered",
        min_protein_per_100g: 6.5,
      },
      {
        id: "ifct_chicken_biryani_dum",
        label: "Chicken biryani (dum-cooked)",
        source: cB.source,
        match: /\b(chicken|murgh)\b.*\bbiryani\b|\bbiryani\b.*\b(chicken|murgh)\b/i,
        default_preparation: "dum_cooked",
        default_meat_ratio: 0.27,
        decomposition_template: cB.decomposition_template,
        kcal_per_100g: cB.kcal_per_100g,
        protein_per_100g: cB.protein_per_100g,
        carbs_per_100g: cB.carbs_per_100g,
        fat_per_100g: cB.fat_per_100g,
        fiber_per_100g: cB.fiber_per_100g,
        natural_fat_per_100g: cB.natural_fat_per_100g,
        oil_included_in_ref: true,
        default_oil_type: "ghee_layered",
        min_protein_per_100g: 7.0,
      },
      {
        id: "ifct_egg_biryani_dum",
        label: "Egg biryani (dum-cooked)",
        source: eB.source,
        match: /\b(egg|anda)\b.*\bbiryani\b|\bbiryani\b.*\b(egg|anda)\b/i,
        default_preparation: "dum_cooked",
        default_meat_ratio: 0.24,
        decomposition_template: eB.decomposition_template,
        kcal_per_100g: eB.kcal_per_100g,
        protein_per_100g: eB.protein_per_100g,
        carbs_per_100g: eB.carbs_per_100g,
        fat_per_100g: eB.fat_per_100g,
        fiber_per_100g: eB.fiber_per_100g,
        natural_fat_per_100g: eB.natural_fat_per_100g,
        oil_included_in_ref: true,
        default_oil_type: "ghee_layered",
        min_protein_per_100g: 4.5,
      },
      {
        id: "ifct_fish_prawn_biryani_dum",
        label: "Fish / prawn biryani (dum-cooked)",
        source: fB.source,
        match: /\b(fish|prawn|prawns|shrimp|machli)\b.*\bbiryani\b|\bbiryani\b.*\b(fish|prawn|prawns|shrimp)\b/i,
        default_preparation: "dum_cooked",
        default_meat_ratio: 0.26,
        decomposition_template: fB.decomposition_template,
        kcal_per_100g: fB.kcal_per_100g,
        protein_per_100g: fB.protein_per_100g,
        carbs_per_100g: fB.carbs_per_100g,
        fat_per_100g: fB.fat_per_100g,
        fiber_per_100g: fB.fiber_per_100g,
        natural_fat_per_100g: fB.natural_fat_per_100g,
        oil_included_in_ref: true,
        default_oil_type: "ghee_layered",
        min_protein_per_100g: 6.0,
      },
      {
        id: "ifct_paneer_biryani_dum",
        label: "Paneer biryani (dum-cooked)",
        source: pB.source,
        match: /\bpaneer\b.*\bbiryani\b|\bbiryani\b.*\bpaneer\b/i,
        default_preparation: "dum_cooked",
        default_meat_ratio: 0.22,
        decomposition_template: pB.decomposition_template,
        kcal_per_100g: pB.kcal_per_100g,
        protein_per_100g: pB.protein_per_100g,
        carbs_per_100g: pB.carbs_per_100g,
        fat_per_100g: pB.fat_per_100g,
        fiber_per_100g: pB.fiber_per_100g,
        natural_fat_per_100g: pB.natural_fat_per_100g,
        oil_included_in_ref: true,
        default_oil_type: "ghee_layered",
        min_protein_per_100g: 5.0,
      },
      {
        id: "ifct_veg_biryani_dum",
        label: "Veg biryani (dum-cooked)",
        source: vB.source,
        match: /\b(veg|vegetable|subz|hyderabadi veg|jackfruit|kathal)\b.*\bbiryani\b|\bbiryani\b/i,
        default_preparation: "dum_cooked",
        decomposition_template: vB.decomposition_template,
        kcal_per_100g: vB.kcal_per_100g,
        protein_per_100g: vB.protein_per_100g,
        carbs_per_100g: vB.carbs_per_100g,
        fat_per_100g: vB.fat_per_100g,
        fiber_per_100g: vB.fiber_per_100g,
        natural_fat_per_100g: vB.natural_fat_per_100g,
        oil_included_in_ref: true,
        default_oil_type: "ghee_layered",
      },
    ];
    return biryaniEntries;
  })(),

  // ── Regional Rice & Grain Dishes ───────────────────────────────────────────
  {
    id: "ifct_pulao_jeera_rice",
    label: "Pulao / jeera rice (cooked)",
    source: "IFCT cooked tempered rice / pulao",
    match: /\b(jeera rice|pulao|pulav|pilaf|lemon rice|coconut rice)\b/i,
    default_preparation: "tempered_tadka",
    kcal_per_100g: 158,
    protein_per_100g: 3.1,
    carbs_per_100g: 27.6,
    fat_per_100g: 3.8,
    fiber_per_100g: 1.0,
    natural_fat_per_100g: 0.4,
    oil_included_in_ref: true,
    default_oil_type: "tadka",
  },
  {
    id: "ifct_khichdi_cooked",
    label: "Khichdi (cooked rice + lentils)",
    source: "IFCT cooked moong dal khichdi",
    match: /\bkhichdi\b/i,
    default_preparation: "cooked",
    kcal_per_100g: 122,
    protein_per_100g: 4.6,
    carbs_per_100g: 20.5,
    fat_per_100g: 2.3,
    fiber_per_100g: 2.2,
    natural_fat_per_100g: 0.4,
    oil_included_in_ref: true,
    default_oil_type: "tadka",
  },
  {
    id: "usda_fried_rice_cooked",
    label: "Fried rice (cooked — fallback for mixed rice)",
    source: "Fallback: USDA FDC / IFCT cooked fried rice (verify exact dish)",
    match: /\b(fried rice|schezwan rice)\b/i,
    is_fallback: true,
    default_preparation: "pan_fried",
    kcal_per_100g: 168,
    protein_per_100g: 3.6,
    carbs_per_100g: 27.5,
    fat_per_100g: 4.8,
    fiber_per_100g: 0.9,
    natural_fat_per_100g: 0.4,
    oil_included_in_ref: true,
    default_oil_type: "pan_seared",
  },
  {
    id: "usda_brown_rice_cooked",
    label: "Brown rice (cooked)",
    source: "USDA FDC 169704 (cooked brown rice)",
    match: /\b(brown rice|red rice|black rice|matta rice)\b/i,
    kcal_per_100g: 123,
    protein_per_100g: 2.7,
    carbs_per_100g: 25.6,
    fat_per_100g: 1.0,
    fiber_per_100g: 1.6,
    natural_fat_per_100g: 1.0,
    oil_included_in_ref: false,
    default_oil_per_100g: { default: 0, pan_fried: 4.0, boiled: 0, steamed: 0 },
  },
  {
    id: "usda_white_rice_cooked",
    label: "White rice (cooked)",
    source: "USDA FDC 168878 (steamed white rice)",
    match: /\b(rice|basmati|sona masoori|jasmine rice|steamed rice|boiled rice|plain rice)\b/i,
    exclude: /\b(fried rice|biryani|pulao|rice cake|rice flour|rice noodle|kheer|pudding)\b/i,
    kcal_per_100g: 130,
    protein_per_100g: 2.7,
    carbs_per_100g: 28.2,
    fat_per_100g: 0.3,
    fiber_per_100g: 0.4,
    natural_fat_per_100g: 0.3,
    oil_included_in_ref: false,
    default_oil_type: "none",
    default_oil_per_100g: { default: 0, boiled: 0, steamed: 0, pan_fried: 4.5 },
  },

  // ── Dal, Lentils & Legumes (separates dal base vs tadka oil!) ─────────────
  {
    id: "ifct_dal_tadka_base",
    label: "Yellow dal / lentils (cooked base + tadka)",
    source: "IFCT / USDA FDC cooked split lentils + tadka oil",
    match: /\b(dal|daal|dahl|lentil|sambar|toor|moong|masoor|arhar|chana dal)\b/i,
    exclude: /\b(dal makhani|papad|vada)\b/i,
    kcal_per_100g: 105,
    protein_per_100g: 6.8,
    carbs_per_100g: 18.0,
    fat_per_100g: 0.6,
    fiber_per_100g: 4.2,
    natural_fat_per_100g: 0.6,
    oil_included_in_ref: false,
    default_oil_type: "tadka",
    default_oil_per_100g: {
      boiled: 0,
      steamed: 0,
      cooked: 2.5,
      pan_fried: 3.5,
      roasted: 2.0,
      default: 2.5,
    },
    min_protein_per_100g: 4.5,
  },
  {
    id: "ifct_dal_makhani",
    label: "Dal makhani (cooked in butter/cream)",
    source: "IFCT cooked black lentil makhani",
    match: /\bdal makhani\b/i,
    kcal_per_100g: 156,
    protein_per_100g: 5.8,
    carbs_per_100g: 16.2,
    fat_per_100g: 7.5,
    fiber_per_100g: 4.5,
    natural_fat_per_100g: 0.8,
    oil_included_in_ref: true,
    default_oil_type: "gravy_oil",
  },
  {
    id: "ifct_rajma_chole",
    label: "Rajma / chole curry (cooked)",
    source: "IFCT / USDA FDC cooked bean/chickpea curry",
    match: /\b(rajma|chole|chana masala|chickpea curry|kidney bean curry)\b/i,
    kcal_per_100g: 145,
    protein_per_100g: 7.5,
    carbs_per_100g: 20.0,
    fat_per_100g: 3.8,
    fiber_per_100g: 5.8,
    natural_fat_per_100g: 0.8,
    oil_included_in_ref: true,
    default_oil_type: "gravy_oil",
  },

  // ── Paneer & Tofu ──────────────────────────────────────────────────────────
  {
    id: "ifct_paneer_curry",
    label: "Paneer curry / gravy (cooked)",
    source: "IFCT cooked paneer gravy",
    match: /\b(paneer.*(curry|masala|butter|makhani|kadhai|kadai|palak|shahi|gravy|tikka masala|korma)|(palak|shahi|kadhai|butter|matar)\s+paneer)\b/i,
    kcal_per_100g: 216,
    protein_per_100g: 10.5,
    carbs_per_100g: 6.5,
    fat_per_100g: 16.5,
    fiber_per_100g: 1.5,
    natural_fat_per_100g: 10.5,
    oil_included_in_ref: true,
    default_oil_type: "gravy_oil",
    min_protein_per_100g: 7.0,
    is_protein_food: true,
  },
  {
    id: "ifct_paneer_plain",
    label: "Paneer (cooked)",
    source: "IFCT cottage cheese / paneer",
    match: /\bpaneer\b/i,
    kcal_per_100g: 265,
    protein_per_100g: 18.3,
    carbs_per_100g: 1.2,
    fat_per_100g: 20.8,
    fiber_per_100g: 0,
    natural_fat_per_100g: 20.8,
    oil_included_in_ref: false,
    default_oil_type: "pan_seared",
    default_oil_per_100g: {
      deep_fried: 8.0,
      pan_fried: 4.5,
      air_fried: 1.0,
      grilled: 1.5,
      baked: 1.5,
      boiled: 0,
      steamed: 0,
      default: 2.0,
    },
    min_protein_per_100g: 13.0,
    is_protein_food: true,
  },
  {
    id: "usda_tofu_cooked",
    label: "Tofu (firm, cooked)",
    source: "USDA FDC 172475 (firm tofu)",
    match: /\btofu\b/i,
    kcal_per_100g: 144,
    protein_per_100g: 15.8,
    carbs_per_100g: 2.8,
    fat_per_100g: 8.7,
    fiber_per_100g: 2.3,
    natural_fat_per_100g: 8.7,
    oil_included_in_ref: false,
    default_oil_per_100g: { deep_fried: 9.0, pan_fried: 5.0, air_fried: 1.5, grilled: 1.5, default: 2.0 },
    min_protein_per_100g: 10.0,
    is_protein_food: true,
  },

  // ── Chicken & Meat ─────────────────────────────────────────────────────────
  {
    id: "ifct_chicken_fried_piece",
    label: "Fried chicken / chicken fry (cooked)",
    source: "USDA FDC / IFCT crispy/fried chicken pieces (edible meat + coating)",
    match: /\b(fried chicken|chicken fry|chicken 65|crispy chicken|chicken pakora|chicken lollipop|kfc|broasted chicken|pepper chicken)\b/i,
    exclude: /\b(curry|gravy|biryani)\b/i,
    default_preparation: "deep_fried",
    kcal_per_100g: 248,
    protein_per_100g: 21.5,
    carbs_per_100g: 8.5,
    fat_per_100g: 14.2,
    fiber_per_100g: 0.5,
    natural_fat_per_100g: 5.5,
    oil_included_in_ref: true,
    default_oil_type: "absorbed_frying",
    min_protein_per_100g: 15.0,
    is_protein_food: true,
  },
  {
    id: "ifct_chicken_curry",
    label: "Chicken curry (cooked with gravy)",
    source: "IFCT / USDA FDC cooked chicken curry",
    match: /\b(chicken.*(curry|masala|butter|tikka masala|korma|kadhai|kadai|gravy|stew)|(butter|kadhai|tandoori|tikka)\s+chicken\s+(masala|curry))\b/i,
    default_preparation: "slow_cooked_gravy",
    kcal_per_100g: 165,
    protein_per_100g: 16.0,
    carbs_per_100g: 5.0,
    fat_per_100g: 9.0,
    fiber_per_100g: 1.0,
    natural_fat_per_100g: 4.5,
    oil_included_in_ref: true,
    default_oil_type: "gravy_oil",
    min_protein_per_100g: 11.0,
    is_protein_food: true,
  },
  {
    id: "usda_chicken_breast_cooked",
    label: "Chicken breast / lean chicken (cooked)",
    source: "USDA FDC 171477 (cooked chicken breast)",
    match: /\b(chicken|turkey)\b/i,
    exclude: /\b(curry|gravy|nugget|wing|biryani)\b/i,
    kcal_per_100g: 165,
    protein_per_100g: 31.0,
    carbs_per_100g: 0,
    fat_per_100g: 3.6,
    fiber_per_100g: 0,
    natural_fat_per_100g: 3.6,
    oil_included_in_ref: false,
    coating_carbs_when_fried_per_100g: 3.0,
    default_oil_type: "pan_seared",
    default_oil_per_100g: {
      deep_fried: 9.0,
      pan_fried: 5.0,
      air_fried: 1.5,
      grilled: 1.5,
      baked: 2.0,
      roasted: 2.0,
      boiled: 0,
      steamed: 0,
      default: 1.5,
    },
    min_protein_per_100g: 20.0,
    is_protein_food: true,
  },
  {
    id: "usda_egg_cooked",
    label: "Egg (cooked)",
    source: "USDA FDC 173424 (hard-boiled whole egg)",
    match: /\b(egg|eggs|omelette|omelet|bhurji)\b/i,
    exclude: /\b(eggplant|eggless|noodle)\b/i,
    kcal_per_100g: 155,
    protein_per_100g: 12.6,
    carbs_per_100g: 1.1,
    fat_per_100g: 10.6,
    fiber_per_100g: 0,
    natural_fat_per_100g: 10.6,
    oil_included_in_ref: false,
    default_oil_per_100g: { pan_fried: 4.5, boiled: 0, steamed: 0, default: 2.0 },
    min_protein_per_100g: 9.0,
    is_protein_food: true,
  },
  {
    id: "usda_red_meat_cooked",
    label: "Beef / mutton / lamb (cooked)",
    source: "USDA FDC cooked lean-medium red meat",
    match: /\b(beef|steak|mutton|lamb|goat|pork)\b/i,
    kcal_per_100g: 248,
    protein_per_100g: 26.0,
    carbs_per_100g: 0,
    fat_per_100g: 16.0,
    fiber_per_100g: 0,
    natural_fat_per_100g: 16.0,
    oil_included_in_ref: false,
    default_oil_per_100g: { deep_fried: 8.0, pan_fried: 4.5, grilled: 1.5, roasted: 2.0, boiled: 0, default: 2.0 },
    min_protein_per_100g: 18.0,
    is_protein_food: true,
  },

  // ── Breads, Potatoes, Sides & Dairy ────────────────────────────────────────
  {
    id: "ifct_paratha_naan",
    label: "Paratha / naan (cooked)",
    source: "IFCT cooked flatbread with oil/ghee",
    match: /\b(paratha|parantha|naan|kulcha|bhatura|poori|puri)\b/i,
    default_preparation: "pan_fried",
    kcal_per_100g: 292,
    protein_per_100g: 7.4,
    carbs_per_100g: 44.0,
    fat_per_100g: 9.5,
    fiber_per_100g: 3.6,
    natural_fat_per_100g: 1.5,
    oil_included_in_ref: true,
    default_oil_type: "pan_seared",
  },
  {
    id: "ifct_upma_poha",
    label: "Upma / poha (cooked)",
    source: "IFCT cooked tempered semolina/flattened rice",
    match: /\b(upma|poha|avalakki)\b/i,
    default_preparation: "tempered_tadka",
    kcal_per_100g: 142,
    protein_per_100g: 3.2,
    carbs_per_100g: 24.5,
    fat_per_100g: 3.5,
    fiber_per_100g: 1.8,
    natural_fat_per_100g: 0.5,
    oil_included_in_ref: true,
    default_oil_type: "tadka",
  },
  {
    id: "ifct_roti_chapati",
    label: "Whole wheat roti / chapati",
    source: "IFCT cooked whole wheat chapati",
    match: /\b(roti|chapati|chapathi|phulka)\b/i,
    kcal_per_100g: 297,
    protein_per_100g: 9.2,
    carbs_per_100g: 56.0,
    fat_per_100g: 3.7,
    fiber_per_100g: 6.8,
    natural_fat_per_100g: 1.7,
    oil_included_in_ref: false,
    default_oil_per_100g: { pan_fried: 4.5, default: 0 },
  },
  {
    id: "ifct_dosa_plain",
    label: "Dosa (cooked)",
    source: "IFCT plain dosa",
    match: /\bdosa\b/i,
    kcal_per_100g: 168,
    protein_per_100g: 3.9,
    carbs_per_100g: 29.0,
    fat_per_100g: 3.7,
    fiber_per_100g: 1.2,
    natural_fat_per_100g: 0.7,
    oil_included_in_ref: true,
    default_oil_type: "pan_seared",
  },
  {
    id: "ifct_idli_steamed",
    label: "Idli (steamed)",
    source: "IFCT steamed rice-lentil idli",
    match: /\bidli\b/i,
    kcal_per_100g: 146,
    protein_per_100g: 4.5,
    carbs_per_100g: 30.2,
    fat_per_100g: 0.4,
    fiber_per_100g: 1.1,
    natural_fat_per_100g: 0.4,
    oil_included_in_ref: false,
    default_oil_per_100g: { default: 0 },
  },
  {
    id: "usda_sweet_potato_cooked",
    label: "Sweet potato (cooked)",
    source: "USDA FDC 168483 (baked sweet potato)",
    match: /\bsweet potato\b/i,
    kcal_per_100g: 90,
    protein_per_100g: 2.0,
    carbs_per_100g: 20.7,
    fat_per_100g: 0.2,
    fiber_per_100g: 3.3,
    natural_fat_per_100g: 0.2,
    oil_included_in_ref: false,
    default_oil_per_100g: { roasted: 3.0, baked: 2.5, air_fried: 2.0, pan_fried: 5.0, boiled: 0, default: 0 },
  },
  {
    id: "usda_potato_cooked",
    label: "Potato (boiled/cooked)",
    source: "USDA FDC 170030 (boiled potato)",
    match: /\b(potato|aloo)\b/i,
    exclude: /\b(sweet potato|fries|chip|paratha|samosa)\b/i,
    kcal_per_100g: 87,
    protein_per_100g: 1.9,
    carbs_per_100g: 20.1,
    fat_per_100g: 0.1,
    fiber_per_100g: 1.8,
    natural_fat_per_100g: 0.1,
    oil_included_in_ref: false,
    default_oil_per_100g: {
      deep_fried: 9.0,
      pan_fried: 5.5,
      air_fried: 2.0,
      roasted: 3.0,
      baked: 2.0,
      boiled: 0,
      steamed: 0,
      default: 2.0,
    },
  },
  {
    id: "usda_curd_plain",
    label: "Curd / plain yogurt",
    source: "USDA FDC / IFCT plain whole curd",
    match: /\b(curd|dahi|yogurt|raita)\b/i,
    kcal_per_100g: 61,
    protein_per_100g: 3.5,
    carbs_per_100g: 4.7,
    fat_per_100g: 3.3,
    fiber_per_100g: 0,
    natural_fat_per_100g: 3.3,
    oil_included_in_ref: false,
    default_oil_per_100g: { default: 0 },
  },
];

export function matchCookedFoodReference(
  name: string,
  preparation: PreparationMethod = "unknown"
): CookedFoodRef | null {
  const clean = name.replace(/\s*\((cooked|raw\/dry|raw|dry|ready)\)\s*/gi, " ").trim();
  if (!clean) return null;

  for (const ref of COOKED_FOOD_REFERENCES) {
    if (!ref.match.test(clean)) continue;
    if (ref.exclude && ref.exclude.test(clean)) continue;
    if (ref.preparations && !ref.preparations.includes(preparation)) continue;
    return ref;
  }
  return null;
}

export interface CalculatedItemResult {
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  natural_fat_g: number;
  packaged_fat_g: number;
  preparation: PreparationMethod;
  oil_type: OilType;
  oil_added: "yes" | "no" | "unknown";
  oil_estimated_grams: number;
  embedded_oil_grams: number;
  extra_oil_grams: number;
  oil_included_in_reference: boolean;
  oil_accounting: "included_in_macros" | "added_separately" | "not_applicable";
  is_fallback_match: boolean;
  decomposition?: DecompositionComponent[];
  source_reference: string;
  assumption_note: string;
}

function defaultOilPer100gForPrep(ref: CookedFoodRef, prep: PreparationMethod): number {
  const table = ref.default_oil_per_100g;
  if (!table) return 0;
  return table[prep] ?? table.default ?? 0;
}

/**
 * Computes item calories and macros cleanly from edible cooked weight,
 * separating naturally occurring fat, pre-existing packaged fat, embedded reference oil,
 * and extra absorbed/added oil. Guarantees `oil_type` never contradicts `preparation`.
 */
export function calculateItemFromCookedRef(input: {
  ref: CookedFoodRef;
  grams: number;
  preparation: PreparationMethod;
  explicitOilGrams?: number | null;
  meatToRiceRatio?: number;
  roundKcalTo5?: boolean;
}): CalculatedItemResult {
  const grams = Math.max(0, Math.round(input.grams * 10) / 10);
  const ratio = grams / 100;
  const { ref } = input;
  const effectivePrep: PreparationMethod =
    input.preparation === "unknown" || (input.preparation === "cooked" && ref.default_preparation)
      ? ref.default_preparation ?? input.preparation
      : input.preparation;

  const isFried = effectivePrep === "deep_fried" || effectivePrep === "pan_fried";
  const coatingCarbsG =
    isFried && ref.coating_carbs_when_fried_per_100g ? ref.coating_carbs_when_fried_per_100g * ratio : 0;

  // Dynamic biryani meat-to-rice decomposition if model/user supplies a ratio
  let refKcal = ref.kcal_per_100g;
  let refP = ref.protein_per_100g;
  let refC = ref.carbs_per_100g;
  let refF = ref.fat_per_100g;
  let refFib = ref.fiber_per_100g;
  let refNatFat = ref.natural_fat_per_100g;
  let refSource = ref.source;
  let decompTemplate = ref.decomposition_template;

  if (ref.id.includes("biryani") && input.meatToRiceRatio != null) {
    const variant = ref.id.includes("mutton")
      ? "mutton"
      : ref.id.includes("chicken")
        ? "chicken"
        : ref.id.includes("egg")
          ? "egg"
          : ref.id.includes("fish")
            ? "fish_prawn"
            : ref.id.includes("paneer")
              ? "paneer"
              : "veg";
    const dyn = buildBiryaniDecompositionRef({ variant, meatToRiceRatio: input.meatToRiceRatio });
    refKcal = dyn.kcal_per_100g;
    refP = dyn.protein_per_100g;
    refC = dyn.carbs_per_100g;
    refF = dyn.fat_per_100g;
    refFib = dyn.fiber_per_100g;
    refNatFat = dyn.natural_fat_per_100g;
    refSource = dyn.source;
    decompTemplate = dyn.decomposition_template;
  }

  const baseP = refP * ratio;
  const baseC = refC * ratio + coatingCarbsG;
  const baseF = refF * ratio;
  const baseFib = refFib * ratio;
  const baseKcal = refKcal * ratio + coatingCarbsG * 4;

  const naturalFatG = Math.round(refNatFat * ratio * 10) / 10;
  const packagedFatG = Math.round((ref.packaged_fat_per_100g ?? 0) * ratio * 10) / 10;
  const decomposition = decompTemplate
    ? decompTemplate.map((d) => ({
        ingredient: d.ingredient,
        grams: Math.round(grams * d.share),
        share_pct: Math.round(d.share * 100),
      }))
    : undefined;

  if (ref.oil_included_in_ref) {
    // Reference already carries cooking/absorbed oil; only add extra oil on explicit user override
    const extraOilG =
      input.explicitOilGrams != null ? Math.max(0, Math.round(input.explicitOilGrams * 10) / 10) : 0;
    const embeddedOilG = Math.max(0, Math.round((baseF - naturalFatG - packagedFatG) * 10) / 10);
    const totalOilG = Math.round((embeddedOilG + extraOilG) * 10) / 10;
    const totalFatG = Math.round((baseF + extraOilG) * 10) / 10;
    const rawKcal = baseKcal + extraOilG * 9;
    const kcal = input.roundKcalTo5 ? Math.round(rawKcal / 5) * 5 : Math.round(rawKcal);
    const oilType = resolveConsistentOilType(
      effectivePrep,
      ref.default_oil_type,
      totalOilG,
      packagedFatG > 0
    );

    return {
      grams,
      kcal,
      protein_g: Math.round(baseP * 10) / 10,
      carbs_g: Math.round(baseC * 10) / 10,
      fat_g: totalFatG,
      fiber_g: Math.round(baseFib * 10) / 10,
      natural_fat_g: naturalFatG,
      packaged_fat_g: packagedFatG,
      preparation: effectivePrep,
      oil_type: oilType,
      oil_added: totalOilG > 0 ? "yes" : packagedFatG > 0 ? "unknown" : "no",
      oil_estimated_grams: totalOilG,
      embedded_oil_grams: embeddedOilG,
      extra_oil_grams: extraOilG,
      oil_included_in_reference: true,
      oil_accounting: totalOilG > 0 ? "included_in_macros" : "not_applicable",
      is_fallback_match: Boolean(ref.is_fallback),
      ...(decomposition ? { decomposition } : {}),
      source_reference: refSource,
      assumption_note:
        extraOilG > 0
          ? `${ref.label}: ${embeddedOilG}g embedded oil + ${extraOilG}g extra oil (both included in macros)`
          : `${ref.label}: ~${embeddedOilG}g cooking fat already included in macros (no double-counting)`,
    };
  }

  const per100Oil = defaultOilPer100gForPrep(ref, effectivePrep);
  const addedOilG =
    input.explicitOilGrams != null
      ? Math.max(0, Math.round(input.explicitOilGrams * 10) / 10)
      : Math.round(((per100Oil * grams) / 100) * 10) / 10;

  const oilType = resolveConsistentOilType(effectivePrep, ref.default_oil_type, addedOilG);

  const totalFatG = Math.round((baseF + addedOilG) * 10) / 10;
  const rawKcal = baseKcal + addedOilG * 9;
  const kcal = input.roundKcalTo5 ? Math.round(rawKcal / 5) * 5 : Math.round(rawKcal);

  const prepTag = effectivePrep === "unknown" ? "cooked" : effectivePrep.replace(/_/g, "-");
  return {
    grams,
    kcal,
    protein_g: Math.round(baseP * 10) / 10,
    carbs_g: Math.round(baseC * 10) / 10,
    fat_g: totalFatG,
    fiber_g: Math.round(baseFib * 10) / 10,
    natural_fat_g: naturalFatG,
    packaged_fat_g: packagedFatG,
    preparation: effectivePrep,
    oil_type: oilType,
    oil_added: addedOilG > 0 ? "yes" : "no",
    oil_estimated_grams: addedOilG,
    embedded_oil_grams: 0,
    extra_oil_grams: addedOilG,
    oil_included_in_reference: true,
    oil_accounting: addedOilG > 0 ? "included_in_macros" : "not_applicable",
    is_fallback_match: Boolean(ref.is_fallback),
    ...(decomposition ? { decomposition } : {}),
    source_reference: `${refSource}${addedOilG > 0 ? ` + ${prepTag} oil` : ""}`,
    assumption_note:
      addedOilG > 0
        ? `Base ${naturalFatG}g natural fat + ~${addedOilG}g ${oilType.replace(/_/g, " ")} oil (${Math.round(addedOilG * 9)} kcal, included in macros)`
        : `${prepTag}: no added cooking oil assumed`,
  };
}

export type ReconcilableItem = z.infer<typeof MealItemOutputSchema>;

/**
 * Validates a model-produced item against cooked-food references.
 * Overrides wildly off macros (e.g., vegetable protein values on a fish item)
 * and accounts for per-item oil/tadka without hardcoding meal combinations.
 */
export function reconcileItemWithFoodDb(
  item: ReconcilableItem,
  isLabel: boolean
): { item: ReconcilableItem; adjusted: boolean; note?: string } {
  if (isLabel || item.is_hidden_calorie || item.grams <= 0) {
    return { item, adjusted: false };
  }
  const ref = matchCookedFoodReference(item.name, item.preparation);
  if (!ref) {
    return { item, adjusted: false };
  }

  // Only pass explicit model oil when reference doesn't already include it and model estimated a plausible amount
  const modelOilG =
    !ref.oil_included_in_ref &&
    item.oil_estimated_grams !== null &&
    item.oil_estimated_grams !== undefined &&
    item.oil_estimated_grams >= 0 &&
    item.oil_estimated_grams <= item.grams * 0.25
      ? item.oil_estimated_grams
      : null;

  const calc = calculateItemFromCookedRef({
    ref,
    grams: item.grams,
    preparation: item.preparation,
    explicitOilGrams: modelOilG,
    meatToRiceRatio: item.meat_to_rice_ratio,
    roundKcalTo5: true,
  });

  const safeOilType = resolveConsistentOilType(
    calc.preparation,
    item.oil_type === "unknown" ? calc.oil_type : item.oil_type,
    calc.oil_estimated_grams,
    calc.packaged_fat_g > 0
  );

  const proteinDiff = Math.abs(item.protein_g - calc.protein_g);
  const proteinPct = proteinDiff / Math.max(calc.protein_g, 1);
  const kcalDiff = Math.abs(item.kcal - calc.kcal);
  const kcalPct = kcalDiff / Math.max(calc.kcal, 1);
  const minExpectedProtein = ref.min_protein_per_100g ? (ref.min_protein_per_100g * item.grams) / 100 : 0;

  const suspiciouslyLowProtein = Boolean(minExpectedProtein > 0 && item.protein_g < minExpectedProtein);
  const macroDiverged =
    suspiciouslyLowProtein ||
    (proteinDiff >= 4 && proteinPct >= 0.35) ||
    (kcalDiff >= 45 && kcalPct >= 0.3);

  const shouldGroundOil = !item.oil_included_in_reference && calc.oil_estimated_grams > 0;

  // Always enrich natural_fat_g / oil_type / source_reference cleanly even if macros were already close
  if (!macroDiverged && !shouldGroundOil && item.source_origin === "packaged") {
    return {
      item: {
        ...item,
        preparation: calc.preparation,
        oil_type: safeOilType,
        oil_accounting: calc.oil_accounting,
        embedded_oil_grams: calc.embedded_oil_grams,
        extra_oil_grams: calc.extra_oil_grams,
        is_fallback_match: calc.is_fallback_match,
        natural_fat_g: item.natural_fat_g ?? calc.natural_fat_g,
        packaged_fat_g: item.packaged_fat_g ?? calc.packaged_fat_g,
        source_reference: item.source_reference || "Packaged estimate",
      },
      adjusted: false,
    };
  }

  if (macroDiverged || shouldGroundOil) {
    const assumptions = [...(item.assumptions ?? [])].filter((a) => !/matched cooked-food/i.test(a));
    assumptions.push(calc.assumption_note);
    return {
      item: {
        ...item,
        preparation: calc.preparation,
        kcal: calc.kcal,
        protein_g: calc.protein_g,
        carbs_g: calc.carbs_g,
        fat_g: calc.fat_g,
        fiber_g: calc.fiber_g,
        natural_fat_g: calc.natural_fat_g,
        packaged_fat_g: calc.packaged_fat_g,
        oil_type: calc.oil_type,
        oil_added: calc.oil_added,
        oil_estimated_grams: calc.oil_estimated_grams,
        embedded_oil_grams: calc.embedded_oil_grams,
        extra_oil_grams: calc.extra_oil_grams,
        oil_included_in_reference: true,
        oil_accounting: calc.oil_accounting,
        is_fallback_match: calc.is_fallback_match,
        ...(calc.decomposition ? { decomposition: calc.decomposition } : {}),
        source_reference: calc.source_reference,
        assumptions: assumptions.slice(-4),
      },
      adjusted: true,
      note: suspiciouslyLowProtein
        ? `Corrected "${item.name}" protein from ${item.protein_g}g to ${calc.protein_g}g using ${ref.label} reference.`
        : undefined,
    };
  }

  return {
    item: {
      ...item,
      preparation: calc.preparation,
      natural_fat_g: item.natural_fat_g ?? calc.natural_fat_g,
      packaged_fat_g: item.packaged_fat_g ?? calc.packaged_fat_g,
      oil_type: safeOilType,
      oil_estimated_grams: item.oil_estimated_grams ?? calc.oil_estimated_grams,
      embedded_oil_grams: calc.embedded_oil_grams,
      extra_oil_grams: calc.extra_oil_grams,
      oil_included_in_reference: true,
      oil_accounting: calc.oil_accounting,
      is_fallback_match: calc.is_fallback_match,
      ...(calc.decomposition ? { decomposition: calc.decomposition } : {}),
      source_reference: item.source_reference || calc.source_reference,
    },
    adjusted: false,
  };
}
