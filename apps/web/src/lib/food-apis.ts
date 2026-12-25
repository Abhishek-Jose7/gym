import { db } from "./db";
import { fetchWithTimeout } from "./fetch-utils";
import type { CachedFoodRecord } from "@/types/db";

const USDA_KEY = process.env.NEXT_PUBLIC_USDA_FDC_API_KEY?.trim() || "DEMO_KEY";

/**
 * Barcode fallback chain (PRD Section 8.3):
 *   1. Local IndexedDB cache (0ms, offline)
 *   2. Open Food Facts public API
 *   3. USDA FoodData Central API
 *   4. Returns `null` so UI triggers Nutrition Facts Label OCR fallback!
 */
export async function lookupBarcodeWithFallback(barcode: string): Promise<CachedFoodRecord | null> {
  const clean = barcode.trim().replace(/\s+/g, "");
  if (!clean) return null;

  // 1. Local cache check
  const cached = await db.food_cache.where("barcode").equals(clean).first();
  if (cached) return cached;

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return null;
  }

  // 2. Open Food Facts
  try {
    const res = await fetchWithTimeout(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json`,
      {},
      8_000
    );
    if (res.ok) {
      const json = (await res.json()) as {
        status?: number;
        product?: {
          product_name?: string;
          brands?: string;
          serving_quantity?: number | string;
          nutriments?: Record<string, number | string | undefined>;
        };
      };
      if (json.status === 1 && json.product?.nutriments) {
        const n = json.product.nutriments;
        const kcal = Number(n["energy-kcal_100g"] ?? n["energy-kcal"] ?? 0);
        const protein = Number(n["proteins_100g"] ?? n["proteins"] ?? 0);
        const carbs = Number(n["carbohydrates_100g"] ?? n["carbohydrates"] ?? 0);
        const fat = Number(n["fat_100g"] ?? n["fat"] ?? 0);
        const fiber = Number(n["fiber_100g"] ?? n["fiber"] ?? 0);

        if (kcal > 0 || protein > 0 || carbs > 0) {
          const rec: CachedFoodRecord = {
            id: `off:${clean}`,
            source: "open_food_facts",
            barcode: clean,
            name: json.product.product_name?.trim() || `Product ${clean}`,
            brand: json.product.brands?.trim() || "",
            serving_size_g: Math.max(1, Number(json.product.serving_quantity) || 100),
            kcal_per_100g: Math.round(kcal * 10) / 10,
            protein_per_100g: Math.round(protein * 10) / 10,
            carbs_per_100g: Math.round(carbs * 10) / 10,
            fat_per_100g: Math.round(fat * 10) / 10,
            fiber_per_100g: Math.round(fiber * 10) / 10,
            cached_at: new Date().toISOString(),
          };
          await db.food_cache.put(rec);
          return rec;
        }
      }
    }
  } catch {
    // Fall through to USDA
  }

  // 3. USDA FoodData Central fallback (GTIN/UPC query)
  try {
    const res = await fetchWithTimeout(
      `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(USDA_KEY)}&query=${encodeURIComponent(clean)}&pageSize=3`,
      {},
      8_000
    );
    if (res.ok) {
      const json = (await res.json()) as {
        foods?: Array<{
          fdcId: number;
          description: string;
          brandOwner?: string;
          servingSize?: number;
          foodNutrients?: Array<{ nutrientName?: string; value?: number }>;
        }>;
      };
      const food = json.foods?.[0];
      if (food) {
        const findVal = (regex: RegExp) =>
          food.foodNutrients?.find((fn) => regex.test(fn.nutrientName ?? ""))?.value ?? 0;
        const rec: CachedFoodRecord = {
          id: `usda:${food.fdcId}`,
          source: "usda",
          barcode: clean,
          name: food.description,
          brand: food.brandOwner ?? "",
          serving_size_g: Math.max(1, food.servingSize || 100),
          kcal_per_100g: Math.round(findVal(/^energy$/i) * 10) / 10,
          protein_per_100g: Math.round(findVal(/protein/i) * 10) / 10,
          carbs_per_100g: Math.round(findVal(/carbohydrate/i) * 10) / 10,
          fat_per_100g: Math.round(findVal(/total lipid|fat/i) * 10) / 10,
          fiber_per_100g: Math.round(findVal(/fiber/i) * 10) / 10,
          cached_at: new Date().toISOString(),
        };
        await db.food_cache.put(rec);
        return rec;
      }
    }
  } catch {
    // Return null -> Label OCR fallback
  }

  return null;
}

/**
 * Search foods offline-first from IndexedDB cache, then augment with USDA FoodData Central online.
 */
export async function searchFoodsGrounded(query: string): Promise<CachedFoodRecord[]> {
  const q = query.trim().toLowerCase();
  if (!q) {
    return db.food_cache.orderBy("cached_at").reverse().limit(15).toArray();
  }

  const localHits = (await db.food_cache.toArray()).filter(
    (f) => f.name.toLowerCase().includes(q) || f.brand.toLowerCase().includes(q)
  );

  if (localHits.length >= 6 || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return localHits.slice(0, 15);
  }

  try {
    const res = await fetchWithTimeout(
      `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(USDA_KEY)}&query=${encodeURIComponent(query)}&pageSize=8`,
      {},
      8_000
    );
    if (res.ok) {
      const json = (await res.json()) as {
        foods?: Array<{
          fdcId: number;
          description: string;
          brandOwner?: string;
          servingSize?: number;
          foodNutrients?: Array<{ nutrientName?: string; value?: number }>;
        }>;
      };
      const remote: CachedFoodRecord[] = (json.foods ?? []).map((food) => {
        const findVal = (regex: RegExp) =>
          food.foodNutrients?.find((fn) => regex.test(fn.nutrientName ?? ""))?.value ?? 0;
        return {
          id: `usda:${food.fdcId}`,
          source: "usda",
          barcode: null,
          name: food.description,
          brand: food.brandOwner ?? "",
          serving_size_g: Math.max(1, food.servingSize || 100),
          kcal_per_100g: Math.round(findVal(/^energy$/i) * 10) / 10,
          protein_per_100g: Math.round(findVal(/protein/i) * 10) / 10,
          carbs_per_100g: Math.round(findVal(/carbohydrate/i) * 10) / 10,
          fat_per_100g: Math.round(findVal(/total lipid|fat/i) * 10) / 10,
          fiber_per_100g: Math.round(findVal(/fiber/i) * 10) / 10,
          cached_at: new Date().toISOString(),
        };
      });
      if (remote.length > 0) await db.food_cache.bulkPut(remote);
      const seen = new Set(localHits.map((x) => x.id));
      return [...localHits, ...remote.filter((x) => !seen.has(x.id))].slice(0, 15);
    }
  } catch {
    // Offline/rate-limited -> return local hits only
  }

  return localHits.slice(0, 15);
}
