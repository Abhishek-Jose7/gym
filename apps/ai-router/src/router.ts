import type { CooldownStore } from "./cooldowns";
import type { Env } from "./env";
import {
  dispatchProviderCall,
  extractModelText,
  type ProviderSpec,
  type RouterTaskPayload,
} from "./providers";
import { nextMidnightMs } from "./time";

export interface AttemptTrace {
  slotKey: string;
  status: string;
  latencyMs: number;
}

export interface RouteResult<T> {
  data: T;
  provider: string;
  model: string;
  keyIdx: number;
  attempts: AttemptTrace[];
}

export interface RouteOptions {
  endpoint?: string;
  nowMs?: () => number;
  timeoutMs?: number;
  pickStartIndex?: (keysLength: number) => number;
  dispatcher?: (
    env: Env,
    provider: ProviderSpec,
    apiKey: string,
    model: string,
    payload: RouterTaskPayload,
    timeoutMs: number
  ) => Promise<Response>;
}

const DAILY_QUOTA_PATTERN =
  /daily|rpd|tpd|quota|limit exceeded|neuron|per day|requests per day|tokens per day/i;

function secureRandomIndex(len: number): number {
  if (len <= 1) return 0;
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % len;
}

function parseRetryAfterSeconds(headerVal: string | null, nowMs: number): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum) && asNum > 0) return Math.ceil(asNum);

  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate) && asDate > nowMs) {
    return Math.ceil((asDate - nowMs) / 1000);
  }
  return null;
}

export class AllRoutesExhaustedError extends Error {
  constructor(
    message: string,
    public readonly attempts: AttemptTrace[]
  ) {
    super(message);
    this.name = "AllRoutesExhaustedError";
  }
}

/**
 * 2D (Key × Model) Quality-First Tiered Waterfall Router.
 *
 * Traversal order per provider:
 *   For each model in provider.models (highest quality -> fastest fallback):
 *     Pick round-robin starting keyIdx, walk all keys:
 *       Skip if `provider:keyIdx:*` (key-wide cooldown) or `provider:keyIdx:model` (slot cooldown)
 *       Dispatch with strict timeout (8s text, 14s vision)
 *       Validate extracted text through Zod validator (throws -> failover)
 */
export async function routeWithMultiModelFailover<T>(
  env: Env,
  store: CooldownStore,
  providers: ProviderSpec[],
  payload: RouterTaskPayload,
  validateJson: (raw: string) => T,
  options: RouteOptions = {}
): Promise<RouteResult<T>> {
  const getNow = options.nowMs ?? (() => Date.now());
  const timeoutMs = options.timeoutMs ?? (payload.kind === "vision" ? 14_000 : 8_000);
  const pickStart = options.pickStartIndex ?? secureRandomIndex;
  const dispatch = options.dispatcher ?? dispatchProviderCall;
  const attempts: AttemptTrace[] = [];
  const errors: string[] = [];

  for (const provider of providers) {
    if (!provider.keys.length) continue;

    // Quality-first per provider: try model[0] across all keys, then model[1] across those same keys
    for (const model of provider.models) {
      const startIdx = pickStart(provider.keys.length);

      for (let offset = 0; offset < provider.keys.length; offset++) {
        const keyIdx = (startIdx + offset) % provider.keys.length;
        const apiKey = provider.keys[keyIdx];
        const keyWideSlot = `${provider.id}:${keyIdx}:*`;
        const modelSlot = `${provider.id}:${keyIdx}:${model}`;
        const now = getNow();

        if (await store.isCoolingDown(keyWideSlot, now)) {
          attempts.push({ slotKey: modelSlot, status: "SKIP_KEY_COOLDOWN", latencyMs: 0 });
          continue;
        }
        if (await store.isCoolingDown(modelSlot, now)) {
          attempts.push({ slotKey: modelSlot, status: "SKIP_MODEL_COOLDOWN", latencyMs: 0 });
          continue;
        }

        const t0 = getNow();
        try {
          const res = await dispatch(env, provider, apiKey, model, payload, timeoutMs);
          const latencyMs = Math.max(0, getNow() - t0);

          if (res.ok) {
            const rawText = await extractModelText(provider.adapter, res);
            const parsed = validateJson(rawText); // Throws on malformed JSON / Zod failure -> falls through
            attempts.push({ slotKey: modelSlot, status: "OK", latencyMs });
            return { data: parsed, provider: provider.id, model, keyIdx, attempts };
          }

          const bodyText = await res.text();
          const lowered = bodyText.toLowerCase();

          if (res.status === 401 || res.status === 403) {
            await store.setCooldown({
              slotKey: keyWideSlot,
              untilMs: now + 86_400_000, // 24-hour key-wide quarantine
              reason: `HTTP_${res.status}_AUTH_OR_TOS`,
            });
            await store.logAlert({
              slotKey: keyWideSlot,
              severity: "critical",
              code: `HTTP_${res.status}_AUTH_OR_TOS`,
              detail: bodyText.slice(0, 300),
              createdAtMs: now,
            });
            attempts.push({ slotKey: modelSlot, status: `QUARANTINED_${res.status}`, latencyMs });
            errors.push(`${keyWideSlot}: ${res.status}`);
            continue;
          }

          if (res.status === 429) {
            const isDaily = DAILY_QUOTA_PATTERN.test(lowered);
            const retryAfterSec = parseRetryAfterSeconds(res.headers.get("retry-after"), now);
            const untilMs = isDaily
              ? nextMidnightMs(provider.resetTz, now)
              : now + (retryAfterSec ?? 65) * 1000;

            const targetSlot =
              isDaily && provider.dailyScope === "key" ? keyWideSlot : modelSlot;
            const reason = isDaily ? "429_DAILY_QUOTA" : "429_RPM_TPM";

            await store.setCooldown({
              slotKey: targetSlot,
              untilMs,
              reason,
            });
            attempts.push({ slotKey: targetSlot, status: reason, latencyMs });
            errors.push(`${targetSlot}: ${reason}`);
            continue;
          }

          // 5xx or 400 model-specific error -> short 30s slot cooldown
          await store.setCooldown({
            slotKey: modelSlot,
            untilMs: now + 30_000,
            reason: `HTTP_${res.status}`,
          });
          attempts.push({ slotKey: modelSlot, status: `HTTP_${res.status}`, latencyMs });
          errors.push(`${modelSlot}: HTTP_${res.status}`);
        } catch (err) {
          const latencyMs = Math.max(0, getNow() - t0);
          const message = err instanceof Error ? err.message : "UNKNOWN_ERROR";
          const isParseOrZod = /JSON|ZOD|EMPTY_/i.test(message);
          if (isParseOrZod) {
            await store.logAlert({
              slotKey: modelSlot,
              severity: "warn",
              code: "PARSE_OR_ZOD_ERROR",
              detail: `${options.endpoint ?? "unknown"}: ${message.slice(0, 260)}`,
              createdAtMs: now,
            });
          }
          await store.setCooldown({
            slotKey: modelSlot,
            untilMs: now + (isParseOrZod ? 5_000 : 25_000),
            reason: isParseOrZod ? "PARSE_OR_ZOD_ERROR" : "TIMEOUT_OR_NETWORK",
          });
          attempts.push({
            slotKey: modelSlot,
            status: isParseOrZod ? "PARSE_OR_ZOD_ERROR" : "TIMEOUT_OR_NETWORK",
            latencyMs,
          });
          errors.push(`${modelSlot}: ${message.slice(0, 120)}`);
        }
      }
    }
  }

  throw new AllRoutesExhaustedError(
    `ALL_AI_ROUTES_EXHAUSTED: ${errors.length ? errors.join(" | ") : "NO_KEYS_CONFIGURED"}`,
    attempts
  );
}
