import type { AiMealItem, OilType, PreparationMethod } from "@/types/ai";

export interface CookedFoodRef {
  id: string;
  label: string;
  source: string;
  match: RegExp;
  exclude?: RegExp;
  preparations?: PreparationMethod[];
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  fiber_per_100g: number;
  natural_fat_per_100g: number;
  packaged_fat_per_100g?: number;
  oil_included_in_ref: boolean;
  coating_carbs_when_fried_per_100g?: number;
  default_oil_type?: OilType;
  default_oil_per_100g?: Partial<Record<PreparationMethod, number>> & { default?: number };
  min_protein_per_100g?: number;
  is_protein_food?: boolean;
}

/**
 * Curated per-100g cooked-food nutritional references grounded in
 * USDA FoodData Central and Indian Food Composition Tables (IFCT).
 * Mirrors `apps/ai-router/src/food-db.ts` for offline client-side recalculations
 * when users switch an individual item's cooking method, weight, or oil grams.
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

export const COOKED_FOOD_REFERENCES: CookedFoodRef[] = [
  {
    id: "ifct_mutton_biryani_dum",
    label: "Mutton / lamb biryani (dum-cooked)",
    source: "IFCT/USDA decomposed mutton biryani (27% mutton · 60% rice · 5.5% ghee/oil)",
    match: /\b(mutton|lamb|goat|gosht)\b.*\bbiryani\b|\bbiryani\b.*\b(mutton|lamb|goat|gosht)\b/i,
    kcal_per_100g: 201.4,
    protein_per_100g: 8.9,
    carbs_per_100g: 17.7,
    fat_per_100g: 10.3,
    fiber_per_100g: 0.4,
    natural_fat_per_100g: 4.8,
    oil_included_in_ref: true,
    default_oil_type: "ghee_layered",
    min_protein_per_100g: 6.5,
  },
  {
    id: "ifct_chicken_biryani_dum",
    label: "Chicken biryani (dum-cooked)",
    source: "IFCT/USDA decomposed chicken biryani (27% chicken · 60% rice · 5% ghee/oil)",
    match: /\b(chicken|murgh)\b.*\bbiryani\b|\bbiryani\b.*\b(chicken|murgh)\b/i,
    kcal_per_100g: 183.3,
    protein_per_100g: 9.3,
    carbs_per_100g: 17.8,
    fat_per_100g: 7.9,
    fiber_per_100g: 0.4,
    natural_fat_per_100g: 2.9,
    oil_included_in_ref: true,
    default_oil_type: "ghee_layered",
    min_protein_per_100g: 7.0,
  },
  {
    id: "ifct_veg_biryani_dum",
    label: "Veg / egg / paneer biryani (dum-cooked)",
    source: "IFCT/USDA decomposed biryani (layered dum with ghee/oil)",
    match: /\b(veg|vegetable|subz|egg|anda|paneer|fish|prawn)\b.*\bbiryani\b|\bbiryani\b/i,
    kcal_per_100g: 162,
    protein_per_100g: 4.5,
    carbs_per_100g: 22.0,
    fat_per_100g: 6.0,
    fiber_per_100g: 1.5,
    natural_fat_per_100g: 1.5,
    oil_included_in_ref: true,
    default_oil_type: "ghee_layered",
  },
  {
    id: "ifct_chicken_fried_piece",
    label: "Fried chicken / chicken fry (cooked)",
    source: "USDA FDC / IFCT crispy/fried chicken pieces",
    match: /\b(fried chicken|chicken fry|chicken 65|crispy chicken|chicken pakora|chicken lollipop|kfc|broasted chicken|pepper chicken)\b/i,
    exclude: /\b(curry|gravy|biryani)\b/i,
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
  {
    id: "ifct_pulao_jeera_rice",
    label: "Pulao / jeera rice (cooked)",
    source: "IFCT cooked tempered rice / pulao",
    match: /\b(jeera rice|pulao|pulav|pilaf|lemon rice|coconut rice)\b/i,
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
    id: "usda_fried_rice_cooked",
    label: "Fried rice (cooked — fallback for mixed rice)",
    source: "Fallback: USDA FDC / IFCT cooked fried rice",
    match: /\b(fried rice|schezwan rice)\b/i,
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
  {
    id: "ifct_chicken_curry",
    label: "Chicken curry (cooked with gravy)",
    source: "IFCT / USDA FDC cooked chicken curry",
    match: /\b(chicken.*(curry|masala|butter|tikka masala|korma|kadhai|kadai|gravy|stew)|(butter|kadhai|tandoori|tikka)\s+chicken\s+(masala|curry))\b/i,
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

export function defaultOilForRefAndPrep(ref: CookedFoodRef, prep: PreparationMethod): number {
  const table = ref.default_oil_per_100g;
  if (!table) return 0;
  return table[prep] ?? table.default ?? 0;
}

export interface BiryaniProteinVariant {
  shortLabel: string;
  name: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fib: number;
  ghee: number;
}

export const BIRYANI_MASALA_SHARE = 0.08;

export const BIRYANI_BALANCE_PRESETS = [
  { id: "mostly_rice", label: "Mostly rice", share: 0.15 },
  { id: "balanced", label: "Balanced", share: 0.27 },
  { id: "extra", label: "Extra", share: 0.4 },
] as const;

export function detectBiryaniProtein(name: string): BiryaniProteinVariant | null {
  const n = name.toLowerCase();
  if (!/\bbiryani\b/.test(n)) return null;
  if (/\b(mutton|lamb|goat|gosht)\b/.test(n)) {
    return { shortLabel: "mutton", name: "Cooked mutton/lamb", kcal: 248, p: 26.0, c: 0, f: 16.0, fib: 0, ghee: 0.055 };
  }
  if (/\b(chicken|murgh)\b/.test(n)) {
    return { shortLabel: "chicken", name: "Cooked chicken (bone-in avg)", kcal: 195, p: 27.5, c: 0, f: 9.0, fib: 0, ghee: 0.05 };
  }
  if (/\b(egg|anda)\b/.test(n)) {
    return { shortLabel: "egg", name: "Boiled egg", kcal: 155, p: 12.6, c: 1.1, f: 10.6, fib: 0, ghee: 0.05 };
  }
  if (/\b(prawn|shrimp)\b/.test(n)) {
    return { shortLabel: "prawns", name: "Cooked fish/prawns", kcal: 126, p: 22.5, c: 0, f: 3.8, fib: 0, ghee: 0.05 };
  }
  if (/\bfish\b/.test(n)) {
    return { shortLabel: "fish", name: "Cooked fish/prawns", kcal: 126, p: 22.5, c: 0, f: 3.8, fib: 0, ghee: 0.05 };
  }
  if (/\bpaneer\b/.test(n)) {
    return { shortLabel: "paneer", name: "Cooked paneer", kcal: 265, p: 18.3, c: 1.2, f: 20.8, fib: 0, ghee: 0.05 };
  }
  return null;
}

export function getBiryaniShareBreakdown(variant: BiryaniProteinVariant, proteinShareInput: number) {
  const proteinShare = Math.max(0.1, Math.min(0.45, proteinShareInput));
  const masalaShare = BIRYANI_MASALA_SHARE;
  const gheeShare = variant.ghee;
  const riceShare = Math.max(0.35, 1 - proteinShare - masalaShare - gheeShare);
  return { proteinShare, riceShare, masalaShare, gheeShare };
}

export function recalculateBiryaniRatio(
  item: AiMealItem,
  meatToRiceRatio: number
): AiMealItem {
  const variant = detectBiryaniProtein(item.name);
  if (!variant) return item;

  const safeG = Math.max(0, Math.round(item.grams * 10) / 10);
  const ratio100 = safeG / 100;
  const { proteinShare, riceShare, masalaShare, gheeShare } = getBiryaniShareBreakdown(
    variant,
    meatToRiceRatio
  );

  const kcal100 = riceShare * 130 + proteinShare * variant.kcal + masalaShare * 95 + gheeShare * 900;
  const p100 = riceShare * 2.7 + proteinShare * variant.p + masalaShare * 3.0;
  const c100 = riceShare * 28.2 + proteinShare * variant.c + masalaShare * 11.5;
  const natFat100 = riceShare * 0.3 + proteinShare * variant.f + masalaShare * 4.0;
  const ghee100 = gheeShare * 100;
  const f100 = natFat100 + ghee100;
  const fib100 = riceShare * 0.4 + proteinShare * variant.fib + masalaShare * 1.8;

  return {
    ...item,
    meat_to_rice_ratio: proteinShare,
    preparation: "dum_cooked",
    oil_type: "ghee_layered",
    oil_accounting: "included_in_macros",
    oil_included_in_reference: true,
    kcal: Math.round(kcal100 * ratio100),
    protein_g: Math.round(p100 * ratio100 * 10) / 10,
    carbs_g: Math.round(c100 * ratio100 * 10) / 10,
    fat_g: Math.round(f100 * ratio100 * 10) / 10,
    fiber_g: Math.round(fib100 * ratio100 * 10) / 10,
    natural_fat_g: Math.round(natFat100 * ratio100 * 10) / 10,
    embedded_oil_grams: Math.round(ghee100 * ratio100 * 10) / 10,
    extra_oil_grams: 0,
    oil_estimated_grams: Math.round(ghee100 * ratio100 * 10) / 10,
    decomposition: [
      { ingredient: "Basmati rice (cooked)", grams: Math.round(safeG * riceShare), share_pct: Math.round(riceShare * 100) },
      { ingredient: variant.name, grams: Math.round(safeG * proteinShare), share_pct: Math.round(proteinShare * 100) },
      { ingredient: "Yogurt & onion masala", grams: Math.round(safeG * masalaShare), share_pct: Math.round(masalaShare * 100) },
      { ingredient: "Ghee / cooking oil", grams: Math.round(safeG * gheeShare), share_pct: Math.round(gheeShare * 100) },
    ],
    source_reference: `Biryani mix (${Math.round(riceShare * 100)}% rice · ${Math.round(proteinShare * 100)}% ${variant.shortLabel} · ${Math.round(gheeShare * 100)}% ghee/oil)`,
  };
}

export type DalThicknessId = "watery" | "homestyle" | "thick";

export const DAL_THICKNESS_PRESETS: ReadonlyArray<{
  id: DalThicknessId;
  label: string;
  desc: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fib: number;
  tadkaG: number;
}> = [
  { id: "watery", label: "Light / watery", desc: "Thin broth, minimal tadka", kcal: 68, p: 3.4, c: 10.2, f: 1.4, fib: 2.2, tadkaG: 1.0 },
  { id: "homestyle", label: "Homestyle", desc: "Everyday bowl consistency", kcal: 104, p: 5.8, c: 14.5, f: 2.6, fib: 3.6, tadkaG: 2.0 },
  { id: "thick", label: "Thick / tadka", desc: "Dense lentils + richer ghee tadka", kcal: 148, p: 7.4, c: 18.4, f: 5.0, fib: 4.8, tadkaG: 4.0 },
];

export function detectDalDish(name: string): { isMakhani: boolean } | null {
  const n = name.toLowerCase();
  if (/\bbiryani\b|\bdal\s+vada\b|\bdal\s+khichdi\b|\bkhichdi\b/.test(n)) return null;
  if (!/\b(dal|daal|dahl|sambar|rasam|lentil)\b/.test(n)) return null;
  return { isMakhani: /\bmakhani|bukhara\b/.test(n) };
}

export function recalculateDalThickness(item: AiMealItem, thickness: DalThicknessId): AiMealItem {
  const dal = detectDalDish(item.name);
  if (!dal) return item;
  const preset = DAL_THICKNESS_PRESETS.find((p) => p.id === thickness) ?? DAL_THICKNESS_PRESETS[1];
  const safeG = Math.max(0, Math.round(item.grams * 10) / 10);
  const ratio = safeG / 100;
  // Dal makhani carries extra cream/butter fat compared with yellow tadka dal
  const extraFat100 = dal.isMakhani ? 4.2 : 0;
  const fat100 = preset.f + extraFat100;
  const kcal100 = preset.kcal + extraFat100 * 9;
  const oilG = Math.round((preset.tadkaG + (dal.isMakhani ? 3.5 : 0)) * ratio * 10) / 10;

  return {
    ...item,
    preparation: dal.isMakhani ? "slow_cooked_gravy" : "tempered_tadka",
    oil_accounting: "included_in_macros",
    oil_included_in_reference: true,
    kcal: Math.round(kcal100 * ratio),
    protein_g: Math.round(preset.p * ratio * 10) / 10,
    carbs_g: Math.round(preset.c * ratio * 10) / 10,
    fat_g: Math.round(fat100 * ratio * 10) / 10,
    fiber_g: Math.round(preset.fib * ratio * 10) / 10,
    embedded_oil_grams: oilG,
    extra_oil_grams: 0,
    oil_estimated_grams: oilG,
    source_reference: `${dal.isMakhani ? "Dal makhani" : "Dal"} · ${preset.label.toLowerCase()}`,
    assumptions: [`Dal consistency set to ${preset.label.toLowerCase()} (${preset.desc.toLowerCase()})`],
  };
}

export interface CurryProteinVariant {
  shortLabel: string;
  pieceName: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fib: number;
  gravyKcal: number;
  gravyP: number;
  gravyC: number;
  gravyF: number;
  gravyOilPer100: number;
}

export const CURRY_BALANCE_PRESETS = [
  { id: "gravy", label: "Mostly gravy", share: 0.22 },
  { id: "balanced", label: "Balanced", share: 0.38 },
  { id: "extra", label: "Extra", share: 0.56 },
] as const;

export function detectCurryDish(name: string): CurryProteinVariant | null {
  const n = name.toLowerCase();
  if (/\bbiryani\b|\bpulao\b|\bkhichdi\b|\bfried\b|\btandoori\b/.test(n)) return null;
  if (!/\b(curry|gravy|masala|korma|kadai|kadhai|makhani|butter chicken|rogan josh|nihari|chole|chana|rajma|palak paneer|paneer butter|egg curry|fish curry)\b/.test(n)) {
    return null;
  }
  if (/\bmakhani\b/.test(n) && /\b(dal|daal)\b/.test(n)) return null;

  if (/\b(mutton|lamb|goat|gosht|rogan josh|nihari)\b/.test(n)) {
    return { shortLabel: "mutton", pieceName: "Cooked mutton pieces", kcal: 248, p: 26, c: 0, f: 16, fib: 0, gravyKcal: 105, gravyP: 2.0, gravyC: 8.5, gravyF: 7.0, gravyOilPer100: 5.5 };
  }
  if (/\b(chicken|murgh)\b/.test(n)) {
    return { shortLabel: "chicken", pieceName: "Cooked chicken pieces", kcal: 175, p: 28, c: 0, f: 6.5, fib: 0, gravyKcal: /\bbutter|makhani|korma\b/.test(n) ? 132 : 95, gravyP: 2.2, gravyC: 8.0, gravyF: /\bbutter|makhani|korma\b/.test(n) ? 9.8 : 6.0, gravyOilPer100: /\bbutter|makhani|korma\b/.test(n) ? 7.5 : 4.8 };
  }
  if (/\bpaneer\b/.test(n)) {
    return { shortLabel: "paneer", pieceName: "Paneer cubes", kcal: 265, p: 18.3, c: 1.2, f: 20.8, fib: 0, gravyKcal: /\bpalak\b/.test(n) ? 78 : 112, gravyP: 2.6, gravyC: 7.5, gravyF: /\bpalak\b/.test(n) ? 4.2 : 7.8, gravyOilPer100: 5.0 };
  }
  if (/\b(prawn|shrimp|fish)\b/.test(n)) {
    return { shortLabel: /\bprawn|shrimp\b/.test(n) ? "prawns" : "fish", pieceName: "Fish / prawn pieces", kcal: 126, p: 22.5, c: 0, f: 3.8, fib: 0, gravyKcal: 92, gravyP: 1.8, gravyC: 7.5, gravyF: 6.0, gravyOilPer100: 4.5 };
  }
  if (/\b(egg|anda)\b/.test(n)) {
    return { shortLabel: "egg", pieceName: "Boiled egg", kcal: 155, p: 12.6, c: 1.1, f: 10.6, fib: 0, gravyKcal: 95, gravyP: 2.0, gravyC: 8.0, gravyF: 6.0, gravyOilPer100: 4.5 };
  }
  if (/\b(chole|chana)\b/.test(n)) {
    return { shortLabel: "chickpeas", pieceName: "Boiled chickpeas", kcal: 164, p: 8.9, c: 27.4, f: 2.6, fib: 7.6, gravyKcal: 92, gravyP: 1.8, gravyC: 9.0, gravyF: 5.2, gravyOilPer100: 4.2 };
  }
  if (/\brajma\b/.test(n)) {
    return { shortLabel: "beans", pieceName: "Boiled rajma", kcal: 127, p: 8.7, c: 22.8, f: 0.5, fib: 6.4, gravyKcal: 90, gravyP: 1.8, gravyC: 8.5, gravyF: 5.0, gravyOilPer100: 4.0 };
  }
  return null;
}

export function recalculateCurryRatio(item: AiMealItem, pieceShareInput: number): AiMealItem {
  const variant = detectCurryDish(item.name);
  if (!variant) return item;
  const safeG = Math.max(0, Math.round(item.grams * 10) / 10);
  const ratio = safeG / 100;
  const pieceShare = Math.max(0.15, Math.min(0.7, pieceShareInput));
  const gravyShare = 1 - pieceShare;

  const kcal100 = pieceShare * variant.kcal + gravyShare * variant.gravyKcal;
  const p100 = pieceShare * variant.p + gravyShare * variant.gravyP;
  const c100 = pieceShare * variant.c + gravyShare * variant.gravyC;
  const f100 = pieceShare * variant.f + gravyShare * variant.gravyF;
  const fib100 = pieceShare * variant.fib + gravyShare * 1.4;
  const oilG = Math.round(variant.gravyOilPer100 * gravyShare * ratio * 10) / 10;

  return {
    ...item,
    meat_to_rice_ratio: pieceShare,
    preparation: "slow_cooked_gravy",
    oil_accounting: "included_in_macros",
    oil_included_in_reference: true,
    kcal: Math.round(kcal100 * ratio),
    protein_g: Math.round(p100 * ratio * 10) / 10,
    carbs_g: Math.round(c100 * ratio * 10) / 10,
    fat_g: Math.round(f100 * ratio * 10) / 10,
    fiber_g: Math.round(fib100 * ratio * 10) / 10,
    embedded_oil_grams: oilG,
    extra_oil_grams: 0,
    oil_estimated_grams: oilG,
    decomposition: [
      { ingredient: variant.pieceName, grams: Math.round(safeG * pieceShare), share_pct: Math.round(pieceShare * 100) },
      { ingredient: "Masala / gravy", grams: Math.round(safeG * gravyShare), share_pct: Math.round(gravyShare * 100) },
    ],
    source_reference: `Curry mix (${Math.round(pieceShare * 100)}% ${variant.shortLabel} · ${Math.round(gravyShare * 100)}% gravy)`,
  };
}

/**
 * Recomputes a single food item when its preparation method or per-item oil grams changes.
 * Uses matched cooked-food references when available so switching e.g. fried fish -> grilled fish
 * or deep-fried fries -> air-fried fries updates calories, fat, and absorbed oil accurately
 * without ever double-counting oil or mutating other items on the plate.
 */
export function recalculateItemForPreparation(
  item: AiMealItem,
  nextPrep: PreparationMethod,
  explicitOilGrams?: number | null
): AiMealItem {
  const safeG = Math.max(0, Math.round(item.grams * 10) / 10);
  const ratio = safeG / 100;
  const ref = matchCookedFoodReference(item.name, nextPrep);

  if (ref) {
    const isFried = nextPrep === "deep_fried" || nextPrep === "pan_fried";
    const coatingCarbsG =
      isFried && ref.coating_carbs_when_fried_per_100g ? ref.coating_carbs_when_fried_per_100g * ratio : 0;

    const baseP = ref.protein_per_100g * ratio;
    const baseC = ref.carbs_per_100g * ratio + coatingCarbsG;
    const baseF = ref.fat_per_100g * ratio;
    const baseFib = ref.fiber_per_100g * ratio;
    const baseKcal = ref.kcal_per_100g * ratio + coatingCarbsG * 4;
    const naturalFatG = Math.round(ref.natural_fat_per_100g * ratio * 10) / 10;
    const packagedFatG = Math.round((ref.packaged_fat_per_100g ?? 0) * ratio * 10) / 10;

    if (ref.oil_included_in_ref) {
      const extraOilG =
        explicitOilGrams != null ? Math.max(0, Math.round(explicitOilGrams * 10) / 10) : 0;
      const embeddedOilG = Math.max(0, Math.round((baseF - naturalFatG - packagedFatG) * 10) / 10);
      const totalFatG = Math.round((baseF + extraOilG) * 10) / 10;
      const totalOilG = Math.round((embeddedOilG + extraOilG) * 10) / 10;
      return {
        ...item,
        preparation: nextPrep,
        preparation_confidence: "high",
        kcal: Math.max(0, Math.round(baseKcal + extraOilG * 9)),
        protein_g: Math.round(baseP * 10) / 10,
        carbs_g: Math.round(baseC * 10) / 10,
        fat_g: totalFatG,
        fiber_g: Math.round(baseFib * 10) / 10,
        natural_fat_g: naturalFatG,
        packaged_fat_g: packagedFatG,
        oil_type: resolveConsistentOilType(nextPrep, ref.default_oil_type, totalOilG, packagedFatG > 0),
        oil_added: totalOilG > 0 ? "yes" : packagedFatG > 0 ? "unknown" : "no",
        oil_estimated_grams: totalOilG,
        embedded_oil_grams: embeddedOilG,
        extra_oil_grams: extraOilG,
        oil_included_in_reference: true,
        oil_accounting: totalOilG > 0 ? "included_in_macros" : "not_applicable",
        source_reference: ref.source,
        assumptions: [
          extraOilG > 0
            ? `${ref.label}: ${embeddedOilG}g embedded oil + ${extraOilG}g extra oil (both included in macros)`
            : `${ref.label}: ~${embeddedOilG}g cooking fat already included in macros (no double-counting)`,
        ],
      };
    }

    const oilG =
      explicitOilGrams != null
        ? Math.max(0, Math.round(explicitOilGrams * 10) / 10)
        : Math.round(((defaultOilForRefAndPrep(ref, nextPrep) * safeG) / 100) * 10) / 10;
    const oilType = resolveConsistentOilType(nextPrep, ref.default_oil_type, oilG);

    const prepTag = nextPrep === "unknown" ? "cooked" : nextPrep.replace(/_/g, "-");
    return {
      ...item,
      preparation: nextPrep,
      preparation_confidence: "high",
      kcal: Math.max(0, Math.round(baseKcal + oilG * 9)),
      protein_g: Math.round(baseP * 10) / 10,
      carbs_g: Math.round(baseC * 10) / 10,
      fat_g: Math.round((baseF + oilG) * 10) / 10,
      fiber_g: Math.round(baseFib * 10) / 10,
      natural_fat_g: naturalFatG,
      packaged_fat_g: packagedFatG,
      oil_type: oilType,
      oil_added: oilG > 0 ? "yes" : "no",
      oil_estimated_grams: oilG,
      embedded_oil_grams: 0,
      extra_oil_grams: oilG,
      oil_included_in_reference: true,
      oil_accounting: oilG > 0 ? "included_in_macros" : "not_applicable",
      source_reference: `${ref.source}${oilG > 0 ? ` + ${prepTag} oil` : ""}`,
      assumptions: [
        oilG > 0
          ? `Base ${naturalFatG}g natural fat + ${oilG}g ${oilType.replace("_", " ")} oil (${Math.round(oilG * 9)} kcal)`
          : `${prepTag}: no added cooking oil assumed`,
      ],
    };
  }

  // Fallback for unmatched custom items: delta-adjust oil only so no double-counting
  const prevOilG = Math.max(0, item.oil_estimated_grams ?? 0);
  const per100Default: Record<PreparationMethod, number> = {
    air_fried: 2,
    deep_fried: 9,
    pan_fried: 6,
    baked: 3,
    roasted: 3,
    grilled: 2,
    boiled: 0,
    steamed: 0,
    dum_cooked: 5,
    layered_dum: 5,
    slow_cooked_gravy: 4.5,
    tempered_tadka: 2.5,
    braised: 3.5,
    raw: 0,
    cooked: 1.5,
    unknown: 0,
  };
  const nextOilG =
    explicitOilGrams != null
      ? Math.max(0, Math.round(explicitOilGrams * 10) / 10)
      : Math.round(((per100Default[nextPrep] * safeG) / 100) * 10) / 10;
  const diffG = nextOilG - prevOilG;

  return {
    ...item,
    preparation: nextPrep,
    preparation_confidence: "high",
    kcal: Math.max(0, Math.round(item.kcal + diffG * 9)),
    fat_g: Math.max(0, Math.round((item.fat_g + diffG) * 10) / 10),
    oil_added: nextOilG > 0 ? "yes" : "no",
    oil_type: resolveConsistentOilType(nextPrep, item.oil_type, nextOilG),
    oil_estimated_grams: nextOilG,
    oil_included_in_reference: true,
    oil_accounting: nextOilG > 0 ? "included_in_macros" : "not_applicable",
    source_reference: item.source_reference || "Adjusted estimate",
    assumptions: [
      nextOilG > 0
        ? `Adjusted for ${nextPrep.replace("_", "-")} (~${nextOilG}g oil, ${Math.round(nextOilG * 9)} kcal)`
        : `${nextPrep.replace("_", "-")}: no added cooking oil`,
    ],
  };
}
