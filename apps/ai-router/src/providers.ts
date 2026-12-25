import { parseKeyPool, type Env } from "./env";
import type { ResetTz } from "./time";

export type ProviderId = "google" | "groq" | "nvidia" | "vaaya" | "cf_ai" | "openrouter";
export type ProviderAdapter = "openai" | "gemini" | "cf_binding";

export interface ProviderSpec {
  id: ProviderId;
  baseUrl: string;
  keys: string[];
  models: string[]; // Ordered highest-quality -> fastest/fallback per key
  resetTz: ResetTz;
  dailyScope: "model" | "key"; // Whether daily quota hits one model or the whole key
  adapter: ProviderAdapter;
  extraHeaders?: Record<string, string>;
}

export interface RouterTaskPayload {
  kind: "vision" | "text";
  systemPrompt: string;
  userText: string;
  imageBase64?: string;
  imageMimeType?: string;
  maxTokens: number;
  temperature?: number;
  jsonMode?: boolean;
}

export function buildVisionProviders(env: Env): ProviderSpec[] {
  return [
    {
      id: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      keys: parseKeyPool(env.GEMINI_KEYS),
      models: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
      resetTz: "PT",
      dailyScope: "model",
      adapter: "gemini",
    },
    {
      id: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      keys: parseKeyPool(env.NVIDIA_KEYS),
      models: ["nvidia/nemotron-3.5-super-vl-120b-a12b"],
      resetTz: "UTC",
      dailyScope: "model",
      adapter: "openai",
    },
    {
      id: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      keys: parseKeyPool(env.OPENROUTER_KEYS),
      models: [
        "nvidia/nemotron-3.5-super-vl:free",
        "google/gemma-4-31b-it:free",
        "google/gemma-4-26b-a4b-it:free",
      ],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "openai",
      extraHeaders: {
        "HTTP-Referer": "https://lockin-pwa.pages.dev",
        "X-Title": "LOCKIN PWA",
      },
    },
    {
      id: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      keys: parseKeyPool(env.GROQ_KEYS),
      models: [
        "llama-4-maverick-17b-128e-instruct",
        "llama-4-scout-17b-16e-instruct",
      ],
      resetTz: "UTC",
      dailyScope: "model",
      adapter: "openai",
    },
  ];
}

export function buildTextCoachProviders(env: Env): ProviderSpec[] {
  return [
    {
      id: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      keys: parseKeyPool(env.GROQ_KEYS),
      models: ["gpt-oss-20b", "qwen3.8-27b"],
      resetTz: "UTC",
      dailyScope: "model",
      adapter: "openai",
    },
    {
      id: "vaaya",
      baseUrl: "https://api.vaaya.ai/v1",
      keys: parseKeyPool(env.VAAYA_KEYS),
      models: ["gpt-oss-120b", "deepseek-v4.1-flash", "gemma-4-26b"],
      resetTz: "IST",
      dailyScope: "key",
      adapter: "openai",
    },
    {
      id: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      keys: parseKeyPool(env.NVIDIA_KEYS),
      models: ["nemotron-3.5-lightning-30b-a3b", "deepseek-v4.1-flash"],
      resetTz: "UTC",
      dailyScope: "model",
      adapter: "openai",
    },
    {
      id: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      keys: parseKeyPool(env.GEMINI_KEYS),
      models: ["gemini-3.5-flash-lite"],
      resetTz: "PT",
      dailyScope: "model",
      adapter: "gemini",
    },
    {
      id: "cf_ai",
      baseUrl: "",
      keys: env.AI ? ["__cf_binding__"] : [],
      models: ["qwen3.8-27b"],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "cf_binding",
    },
    {
      id: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      keys: parseKeyPool(env.OPENROUTER_KEYS),
      models: ["openrouter/free"],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "openai",
      extraHeaders: {
        "HTTP-Referer": "https://lockin-pwa.pages.dev",
        "X-Title": "LOCKIN PWA",
      },
    },
  ];
}

export async function dispatchProviderCall(
  env: Env,
  provider: ProviderSpec,
  apiKey: string,
  model: string,
  payload: RouterTaskPayload,
  timeoutMs: number
): Promise<Response> {
  if (provider.adapter === "cf_binding") {
    try {
      const cfModel =
        model === "qwen3.8-27b" ? "@cf/qwen/qwen3.8-27b" : model;
      const messages = [
        { role: "system", content: payload.systemPrompt },
        { role: "user", content: payload.userText },
      ];
      // Cast model string safely for Cloudflare Workers AI binding
      const result = await (env.AI.run as (m: string, input: unknown) => Promise<unknown>)(
        cfModel,
        {
          messages,
          max_tokens: payload.maxTokens,
          temperature: payload.temperature ?? 0.2,
        }
      );
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isQuota = /neuron|quota|daily|429/i.test(msg);
      return new Response(msg, { status: isQuota ? 429 : 502 });
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (provider.adapter === "gemini") {
      const url = `${provider.baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const parts: Array<Record<string, unknown>> = [{ text: payload.userText }];
      if (payload.kind === "vision" && payload.imageBase64) {
        parts.unshift({
          inline_data: {
            mime_type: payload.imageMimeType || "image/webp",
            data: payload.imageBase64,
          },
        });
      }

      const body = {
        system_instruction: { parts: [{ text: payload.systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: payload.temperature ?? 0.2,
          maxOutputTokens: payload.maxTokens,
          ...(payload.jsonMode !== false ? { responseMimeType: "application/json" } : {}),
        },
      };

      return await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    }

    // OpenAI-compatible adapter (Groq, NVIDIA NIM, Vaaya, OpenRouter)
    const userContent: string | Array<Record<string, unknown>> =
      payload.kind === "vision" && payload.imageBase64
        ? [
            { type: "text", text: payload.userText },
            {
              type: "image_url",
              image_url: {
                url: `data:${payload.imageMimeType || "image/webp"};base64,${payload.imageBase64}`,
              },
            },
          ]
        : payload.userText;

    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: payload.systemPrompt },
        { role: "user", content: userContent },
      ],
      max_tokens: payload.maxTokens,
      temperature: payload.temperature ?? 0.2,
    };

    if (payload.jsonMode !== false && provider.id !== "openrouter") {
      body.response_format = { type: "json_object" };
    }

    return await fetch(`${provider.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(provider.extraHeaders ?? {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function extractModelText(
  adapter: ProviderAdapter,
  res: Response
): Promise<string> {
  const json = (await res.json()) as Record<string, unknown>;

  if (adapter === "gemini") {
    const candidates = json.candidates as Array<{
      content?: { parts?: Array<{ text?: string }> };
    }> | undefined;
    const text = candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text.trim()) throw new Error("EMPTY_GEMINI_CANDIDATE");
    return text;
  }

  if (adapter === "cf_binding") {
    if (typeof json.response === "string") return json.response;
    const choices = json.choices as Array<{ message?: { content?: string } }> | undefined;
    const choiceText = choices?.[0]?.message?.content;
    if (typeof choiceText === "string") return choiceText;
    throw new Error("EMPTY_CF_AI_RESPONSE");
  }

  // OpenAI-compatible
  const choices = json.choices as Array<{
    message?: { content?: string | Array<{ text?: string }> };
  }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((c) => c.text ?? "").join("");
  }
  throw new Error("EMPTY_OPENAI_CHOICE");
}
