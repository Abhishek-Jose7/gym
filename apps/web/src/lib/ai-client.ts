import { getApiBaseUrl, getStoredToken } from "./cloud-auth";
import type {
  AiActivityParseResponse,
  AiCoachLiveResponse,
  AiFillMacrosResponse,
  AiLabelOcrResponse,
  AiMachineIdentifyResponse,
  AiMealAnalysisResponse,
  AiMealItem,
} from "@/types/ai";

export { getApiBaseUrl as getAiRouterUrl, setCustomApiBaseUrl as setCustomAiRouterUrl } from "./cloud-auth";

async function postToRouter<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new Error("API_NOT_CONFIGURED");
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error("OFFLINE");
  }

  const token = getStoredToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg =
        (data as { message?: string; error?: string }).message ||
        (data as { error?: string }).error ||
        `HTTP_${res.status}`;
      throw new Error(errMsg);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export function analyzeMealPhoto(input: {
  imageBase64: string;
  mimeType?: "image/webp" | "image/jpeg" | "image/png";
  secondaryImageBase64?: string;
  secondaryMimeType?: "image/webp" | "image/jpeg" | "image/png";
  contextHint?: string;
}): Promise<AiMealAnalysisResponse> {
  return postToRouter<AiMealAnalysisResponse>(
    "/api/analyze-meal",
    {
      image_base64: input.imageBase64,
      mime_type: input.mimeType ?? "image/webp",
      ...(input.secondaryImageBase64
        ? {
            secondary_image_base64: input.secondaryImageBase64,
            secondary_mime_type: input.secondaryMimeType ?? input.mimeType ?? "image/webp",
          }
        : {}),
      context_hint: input.contextHint ?? "",
    },
    38_000
  );
}

export function identifyMachinePhoto(input: {
  imageBase64: string;
  mimeType?: "image/webp" | "image/jpeg" | "image/png";
}): Promise<AiMachineIdentifyResponse> {
  return postToRouter<AiMachineIdentifyResponse>(
    "/api/identify-machine",
    {
      image_base64: input.imageBase64,
      mime_type: input.mimeType ?? "image/webp",
    },
    18_000
  );
}

export function ocrNutritionLabel(input: {
  imageBase64: string;
  mimeType?: "image/webp" | "image/jpeg" | "image/png";
}): Promise<AiLabelOcrResponse> {
  return postToRouter<AiLabelOcrResponse>(
    "/api/ocr-label",
    {
      image_base64: input.imageBase64,
      mime_type: input.mimeType ?? "image/webp",
    },
    18_000
  );
}

export function parseMealText(text: string): Promise<AiMealAnalysisResponse> {
  return postToRouter<AiMealAnalysisResponse>("/api/parse-meal-text", { text }, 22_000);
}

export function parseActivityScreenshot(input: {
  imageBase64: string;
  mimeType?: "image/webp" | "image/jpeg" | "image/png";
}): Promise<AiActivityParseResponse> {
  return postToRouter<AiActivityParseResponse>(
    "/api/parse-activity",
    {
      image_base64: input.imageBase64,
      mime_type: input.mimeType ?? "image/webp",
    },
    38_000
  );
}

export function correctMealItems(
  currentItems: AiMealItem[],
  correction: string
): Promise<AiMealAnalysisResponse> {
  return postToRouter<AiMealAnalysisResponse>(
    "/api/correct-meal",
    { current_items: currentItems, correction },
    12_000
  );
}

export function requestFillMyMacros(input: {
  remaining_kcal: number;
  remaining_protein_g: number;
  remaining_carbs_g: number;
  remaining_fat_g: number;
  recent_foods: string[];
  diet_preference: string;
}): Promise<AiFillMacrosResponse> {
  return postToRouter<AiFillMacrosResponse>("/api/fill-macros", input, 12_000);
}

export function requestLiveCoachSpotter(input: {
  split_day: string;
  deload_mode: boolean;
  triggered_rules: string[];
  equipment_profile: string[];
  injuries: string[];
  rolling_7d_sets: Record<string, number>;
  session_exercises: Array<{
    name: string;
    primary: string;
    pattern: string;
    sets: Array<{ w: number; r: number; t: "W" | "N" | "D" | "F" | "M"; rir?: number | null }>;
  }>;
  candidate_swaps: string[];
}): Promise<AiCoachLiveResponse> {
  return postToRouter<AiCoachLiveResponse>("/api/coach-live", input, 10_000);
}

export function requestGeneratedVisual(input: {
  kind: "exercise_icon" | "pr_card";
  prompt: string;
  cache_hash: string;
}): Promise<{ image_data_url: string; cache_hash: string | null }> {
  return postToRouter("/api/generate-visual", input, 20_000);
}

export async function resetCloudAccountData(): Promise<void> {
  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  if (!baseUrl || !token) return;
  const res = await fetch(`${baseUrl}/api/auth/reset-data`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`RESET_HTTP_${res.status}`);
  }
}

export async function deleteCloudAccount(): Promise<void> {
  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  if (!baseUrl || !token) return;
  const res = await fetch(`${baseUrl}/api/auth/me`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`DELETE_ACCOUNT_HTTP_${res.status}`);
  }
}
