import { parseKeyPool, type Env } from "./env";
import type { ResetTz } from "./time";

export type ProviderId = "google" | "groq" | "nvidia" | "vaaya" | "cf_ai" | "openrouter";
export type ProviderAdapter = "openai" | "gemini" | "cf_binding";

export interface ProviderSpec {
  id: ProviderId;
  baseUrl: string;
  keys: string[];
  models: string[];
  resetTz: ResetTz;
  dailyScope: "model" | "key";
  adapter: ProviderAdapter;
  extraHeaders?: Record<string, string>;
}

export interface RouterTaskPayload {
  kind: "vision" | "text";
  systemPrompt: string;
  userText: string;
  imageBase64?: string;
  imageMimeType?: string;
  secondaryImageBase64?: string;
  secondaryImageMimeType?: string;
  maxTokens: number;
  temperature?: number;
  jsonMode?: boolean;
}

function base64ToByteArray(b64: string): number[] {
  const bin = atob(b64);
  const out = new Array<number>(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function buildVisionProviders(env: Env): ProviderSpec[] {
  return [
    {
      id: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      keys: parseKeyPool(env.GEMINI_KEYS),
      models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"],
      resetTz: "PT",
      dailyScope: "model",
      adapter: "gemini",
    },
    {
      id: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      keys: parseKeyPool(env.GROQ_KEYS),
      models: ["qwen/qwen3.8-27b"],
      resetTz: "UTC",
      dailyScope: "model",
      adapter: "openai",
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
      models: ["nvidia/nemotron-3.5-super-vl:free", "openrouter/free"],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "openai",
      extraHeaders: {
        "HTTP-Referer": "https://lockin-pwa.pages.dev",
        "X-Title": "LOCKIN",
      },
    },
    {
      id: "cf_ai",
      baseUrl: "",
      keys: env.AI ? ["__cf_binding__"] : [],
      models: ["@cf/meta/llama-3.2-11b-vision-instruct"],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "cf_binding",
    },
  ];
}

export function buildTextCoachProviders(env: Env): ProviderSpec[] {
  return [
    {
      id: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      keys: parseKeyPool(env.GEMINI_KEYS),
      models: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash"],
      resetTz: "PT",
      dailyScope: "model",
      adapter: "gemini",
    },
    {
      id: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      keys: parseKeyPool(env.GROQ_KEYS),
      models: [
        "qwen/qwen3.8-27b",
        "openai/gpt-oss-120b",
        "openai/gpt-oss-20b",
      ],
      resetTz: "UTC",
      dailyScope: "model",
      adapter: "openai",
    },
    {
      id: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      keys: parseKeyPool(env.NVIDIA_KEYS),
      models: ["nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b"],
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
      id: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      keys: parseKeyPool(env.OPENROUTER_KEYS),
      models: ["openrouter/free"],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "openai",
      extraHeaders: {
        "HTTP-Referer": "https://lockin-pwa.pages.dev",
        "X-Title": "LOCKIN",
      },
    },
    {
      id: "cf_ai",
      baseUrl: "",
      keys: env.AI ? ["__cf_binding__"] : [],
      models: ["@cf/meta/llama-3.1-8b-instruct"],
      resetTz: "UTC",
      dailyScope: "key",
      adapter: "cf_binding",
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
      const messages =
        payload.kind === "vision" && payload.imageBase64
          ? [
            { role: "system", content: payload.systemPrompt },
            {
              role: "user",
              content: payload.userText,
              image: base64ToByteArray(payload.imageBase64),
            },
          ]
          : [
            { role: "system", content: payload.systemPrompt },
            { role: "user", content: payload.userText },
          ];
      const result = await (env.AI.run as (m: string, input: unknown) => Promise<unknown>)(model, {
        messages,
        max_tokens: payload.maxTokens,
        temperature: payload.temperature ?? 0.2,
      });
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
      // Use x-goog-api-key header (required/preferred for AQ.* auth keys and avoids keys in URLs)
      const url = `${provider.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
      const parts: Array<Record<string, unknown>> = [{ text: payload.userText }];
      if (payload.kind === "vision" && payload.imageBase64) {
        const imgParts: Array<Record<string, unknown>> = [
          {
            inline_data: {
              mime_type: payload.imageMimeType || "image/webp",
              data: payload.imageBase64,
            },
          },
        ];
        if (payload.secondaryImageBase64) {
          imgParts.push({
            inline_data: {
              mime_type: payload.secondaryImageMimeType || payload.imageMimeType || "image/webp",
              data: payload.secondaryImageBase64,
            },
          });
        }
        parts.unshift(...imgParts);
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
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    }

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
          ...(payload.secondaryImageBase64
            ? [
              {
                type: "image_url",
                image_url: {
                  url: `data:${payload.secondaryImageMimeType || payload.imageMimeType || "image/webp"};base64,${payload.secondaryImageBase64}`,
                },
              },
            ]
            : []),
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

    if (
      payload.jsonMode !== false &&
      provider.id !== "openrouter" &&
      provider.id !== "nvidia" &&
      !model.startsWith("openai/gpt-oss")
    ) {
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
    const candidates = json.candidates as
      | Array<{ content?: { parts?: Array<{ text?: string }> } }>
      | undefined;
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

  const choices = json.choices as
    | Array<{ message?: { content?: string | Array<{ text?: string }> } }>
    | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((c) => c.text ?? "").join("");
  }
  throw new Error("EMPTY_OPENAI_CHOICE");
}
