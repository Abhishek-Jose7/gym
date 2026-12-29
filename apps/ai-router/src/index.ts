import { CredentialsSchema, loginUserInD1, registerUserInD1, verifyAuth } from "./auth";
import { D1CooldownStore } from "./cooldowns";
import { buildCorsHeaders, isOriginAllowed, jsonResponse } from "./cors";
import { pullRecordsFromD1, pushRecordsToD1, SyncPushRequestSchema } from "./d1-sync";
import { getDailyCap, timingSafeEqualStr, type Env } from "./env";
import { sanitizeLabelOcrOutput, sanitizeMealAnalysisOutput } from "./nutrition-math";
import {
  buildCorrectMealPrompt,
  buildFillMacrosPrompt,
  buildMinifiedCoachPrompt,
  COACH_LIVE_SYSTEM_PROMPT,
  CORRECT_MEAL_SYSTEM_PROMPT,
  FILL_MACROS_SYSTEM_PROMPT,
  LABEL_OCR_SYSTEM_PROMPT,
  MACHINE_IDENTIFY_SYSTEM_PROMPT,
  MEAL_VISION_SYSTEM_PROMPT,
  TEXT_MEAL_SYSTEM_PROMPT,
} from "./prompts";
import { buildTextCoachProviders, buildVisionProviders } from "./providers";
import { consumeAuthThrottle, consumeUserDailyCap } from "./rate-limit";
import { AllRoutesExhaustedError, routeWithMultiModelFailover } from "./router";
import {
  AnalyzeMealRequestSchema,
  CoachLiveOutputSchema,
  CoachLiveRequestSchema,
  CorrectMealRequestSchema,
  FillMacrosOutputSchema,
  FillMacrosRequestSchema,
  GenerateVisualRequestSchema,
  IdentifyMachineRequestSchema,
  LabelOcrOutputSchema,
  MachineIdentifyOutputSchema,
  MealAnalysisOutputSchema,
  OcrLabelRequestSchema,
  parseAndValidateJson,
  ParseMealTextRequestSchema,
} from "./schemas";
import { nextMidnightMs } from "./time";

function stripDataUrlPrefix(b64: string): string {
  const idx = b64.indexOf("base64,");
  return idx !== -1 ? b64.slice(idx + 7) : b64;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = buildCorsHeaders(request, env);
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      if (!isOriginAllowed(request, env)) {
        return jsonResponse({ error: "ORIGIN_NOT_ALLOWED" }, 403, cors);
      }
      return new Response(null, { status: 204, headers: cors });
    }

    if (path === "/" || path === "/api/health") {
      return jsonResponse(
        {
          ok: true,
          service: "lockin-api",
          backend: "cloudflare-d1",
          version: "2.1.0",
          ts: new Date().toISOString(),
        },
        200,
        cors
      );
    }

    if (!isOriginAllowed(request, env)) {
      return jsonResponse({ error: "ORIGIN_NOT_ALLOWED" }, 403, cors);
    }

    // Admin diagnostics (cooldowns & 401/403 key alerts)
    if (path === "/api/admin/status" && request.method === "GET") {
      const provided = request.headers.get("X-Admin-Token") ?? "";
      if (!env.ADMIN_TOKEN || !provided || !timingSafeEqualStr(provided, env.ADMIN_TOKEN)) {
        return jsonResponse({ error: "UNAUTHORIZED" }, 401, cors);
      }
      const now = Date.now();
      const cooldowns = await env.DB.prepare(
        "SELECT slot_key, until_ms, reason FROM ai_cooldowns WHERE until_ms > ?1 ORDER BY until_ms DESC LIMIT 100"
      )
        .bind(now)
        .all();
      const alerts = await env.DB.prepare(
        "SELECT slot_key, severity, code, detail, created_at_ms FROM ai_alerts ORDER BY created_at_ms DESC LIMIT 50"
      ).all();
      return jsonResponse({ cooldowns: cooldowns.results, alerts: alerts.results }, 200, cors);
    }

    // Zero-email D1 Auth routes (public, protected by per-IP sliding-window D1 throttle)
    if ((path === "/api/auth/register" || path === "/api/auth/login") && request.method === "POST") {
      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const isReg = path === "/api/auth/register";
      const throttle = await consumeAuthThrottle(
        env.DB,
        `${isReg ? "reg" : "login"}:${clientIp}`,
        isReg ? 10 : 20,
        isReg ? 3_600_000 : 15 * 60_000
      ).catch(() => ({ allowed: true, retryAfterSec: 0 }));
      if (!throttle.allowed) {
        const res = jsonResponse(
          { error: "TOO_MANY_AUTH_ATTEMPTS", message: "Too many attempts. Please wait a bit and try again." },
          429,
          cors
        );
        res.headers.set("Retry-After", String(throttle.retryAfterSec));
        return res;
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "INVALID_JSON_BODY" }, 400, cors);
      }
      const parsed = CredentialsSchema.safeParse(body);
      if (!parsed.success) {
        return jsonResponse(
          { error: "INVALID_CREDENTIALS_FORMAT", message: parsed.error.issues[0]?.message || "Invalid input" },
          400,
          cors
        );
      }
      const out =
        path === "/api/auth/register"
          ? await registerUserInD1(env, parsed.data.username, parsed.data.password)
          : await loginUserInD1(env, parsed.data.username, parsed.data.password);

      if (!out.ok) {
        return jsonResponse({ error: out.error }, out.status, cors);
      }
      return jsonResponse({ token: out.token, user: out.user }, path === "/api/auth/register" ? 201 : 200, cors);
    }

    if (path === "/api/auth/providers" && request.method === "GET") {
      return jsonResponse(
        {
          email: true,
          google: Boolean(env.GOOGLE_CLIENT_ID),
          googleClientId: env.GOOGLE_CLIENT_ID || null,
        },
        200,
        cors
      );
    }

    if (path === "/api/auth/me" && request.method === "GET") {
      const auth = await verifyAuth(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status, cors);
      return jsonResponse({ user: { id: auth.userId, username: auth.username ?? null }, mode: auth.mode }, 200, cors);
    }

    if (path === "/api/auth/me" && request.method === "DELETE") {
      const auth = await verifyAuth(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status, cors);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM sync_records WHERE user_id = ?1").bind(auth.userId),
        env.DB.prepare("DELETE FROM user_daily_usage WHERE user_id = ?1").bind(auth.userId),
        env.DB.prepare("DELETE FROM users WHERE id = ?1").bind(auth.userId),
      ]);
      return jsonResponse({ ok: true, deleted: true }, 200, cors);
    }

    if (path === "/api/auth/reset-data" && request.method === "POST") {
      const auth = await verifyAuth(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status, cors);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM sync_records WHERE user_id = ?1").bind(auth.userId),
        env.DB.prepare("DELETE FROM user_daily_usage WHERE user_id = ?1").bind(auth.userId),
      ]);
      return jsonResponse({ ok: true, reset: true }, 200, cors);
    }

    if (path === "/api/sync/pull" && request.method === "GET") {
      const auth = await verifyAuth(request, env);
      if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status, cors);
      const since = url.searchParams.get("since");
      const out = await pullRecordsFromD1(env.DB, auth.userId, since);
      return jsonResponse(out, 200, cors);
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405, cors);
    }

    // All remaining POST routes require verified Worker JWT
    const auth = await verifyAuth(request, env);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status, cors);
    }

    const store = new D1CooldownStore(env.DB);
    let bodyJson: unknown;
    try {
      bodyJson = await request.json();
    } catch {
      return jsonResponse({ error: "INVALID_JSON_BODY" }, 400, cors);
    }

    try {
      if (path === "/api/sync/push") {
        const parsed = SyncPushRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }
        const res = await pushRecordsToD1(env.DB, auth.userId, parsed.data.records);
        return jsonResponse({ ok: true, ...res, server_time: new Date().toISOString() }, 200, cors);
      }

      if (path === "/api/analyze-meal") {
        const parsed = AnalyzeMealRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_MEAL_SCANS_PER_DAY, 8);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "meal_scan", cap);
        if (!quota.allowed) {
          return jsonResponse(
            {
              error: "429_USER_DAILY_CAP",
              bucket: "meal_scan",
              limit: quota.limit,
              reset_at: quota.resetAtIso,
              message: `Daily meal scan cap (${quota.limit}/day) reached. Resets at ${quota.resetAtIso}.`,
            },
            429,
            cors
          );
        }

        const cleanB64 = stripDataUrlPrefix(parsed.data.image_base64);
        const cleanSecondaryB64 = parsed.data.secondary_image_base64
          ? stripDataUrlPrefix(parsed.data.secondary_image_base64)
          : undefined;
        const multiAngleNote = cleanSecondaryB64
          ? " TWO photos of the SAME meal from different angles are attached — combine both views to estimate food depth, height, bowl/plate volume, piece count, and hidden oil/fillings. Do NOT double-count items that appear in both photos."
          : "";
        const userText = parsed.data.context_hint
          ? `Analyze this meal photo component by component.${multiAngleNote} User hint: "${parsed.data.context_hint}". Return separate items with independent edible weights, cooking methods, and per-item oil estimates.`
          : `Identify every distinct food component on the plate separately (carb base, dal/curry, fish/meat/paneer/egg protein piece, vegetables, sides).${multiAngleNote} Do not classify solely by color/coating; inspect texture and structure. Estimate edible weight, cooking method, and oil independently per item without adding a separate duplicate oil row.`;

        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildVisionProviders(env),
          {
            kind: "vision",
            systemPrompt: MEAL_VISION_SYSTEM_PROMPT,
            userText,
            imageBase64: cleanB64,
            imageMimeType: parsed.data.mime_type,
            secondaryImageBase64: cleanSecondaryB64,
            secondaryImageMimeType: parsed.data.secondary_mime_type ?? parsed.data.mime_type,
            maxTokens: 2400,
            temperature: 0.1,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, MealAnalysisOutputSchema),
          { endpoint: path, timeoutMs: 14_000 }
        );

        ctx.waitUntil(
          store.logRoutingEvent?.({
            endpoint: path,
            provider: result.provider,
            model: result.model,
            keyIdx: result.keyIdx,
            outcome: "OK",
            latencyMs: result.attempts.at(-1)?.latencyMs ?? 0,
            createdAtMs: Date.now(),
          }) ?? Promise.resolve()
        );

        const sanitized = sanitizeMealAnalysisOutput(
          {
            ...result.data,
            views_received: cleanSecondaryB64 ? 2 : 1,
          },
          "No food, nutrition label, or receipt detected in this photo."
        );

        return jsonResponse(
          {
            ...sanitized,
            _meta: { provider: result.provider, model: result.model, quota_used: quota.used, quota_limit: quota.limit },
          },
          200,
          cors
        );
      }

      if (path === "/api/identify-machine") {
        const parsed = IdentifyMachineRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }
        const cap = getDailyCap(env.MAX_MEAL_SCANS_PER_DAY, 8);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "meal_scan", cap);
        if (!quota.allowed) {
          return jsonResponse(
            { error: "429_USER_DAILY_CAP", bucket: "meal_scan", limit: quota.limit, reset_at: quota.resetAtIso },
            429,
            cors
          );
        }
        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildVisionProviders(env),
          {
            kind: "vision",
            systemPrompt: MACHINE_IDENTIFY_SYSTEM_PROMPT,
            userText: "Identify this gym machine or exercise equipment and map it to its primary muscle and movement pattern.",
            imageBase64: stripDataUrlPrefix(parsed.data.image_base64),
            imageMimeType: parsed.data.mime_type,
            maxTokens: 400,
            temperature: 0.1,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, MachineIdentifyOutputSchema),
          { endpoint: path, timeoutMs: 14_000 }
        );
        return jsonResponse(
          { ...result.data, _meta: { provider: result.provider, model: result.model } },
          200,
          cors
        );
      }

      if (path === "/api/ocr-label") {
        const parsed = OcrLabelRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_MEAL_SCANS_PER_DAY, 8);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "meal_scan", cap);
        if (!quota.allowed) {
          return jsonResponse(
            { error: "429_USER_DAILY_CAP", bucket: "meal_scan", limit: quota.limit, reset_at: quota.resetAtIso },
            429,
            cors
          );
        }

        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildVisionProviders(env),
          {
            kind: "vision",
            systemPrompt: LABEL_OCR_SYSTEM_PROMPT,
            userText: "Extract exact Nutrition Facts macros per 100g from this label photo.",
            imageBase64: stripDataUrlPrefix(parsed.data.image_base64),
            imageMimeType: parsed.data.mime_type,
            maxTokens: 500,
            temperature: 0.1,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, LabelOcrOutputSchema),
          { endpoint: path, timeoutMs: 14_000 }
        );

        const sanitizedLabel = sanitizeLabelOcrOutput(result.data);
        return jsonResponse(
          { ...sanitizedLabel, _meta: { provider: result.provider, model: result.model } },
          200,
          cors
        );
      }

      if (path === "/api/parse-meal-text") {
        const parsed = ParseMealTextRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_MEAL_TEXT_PER_DAY, 25);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "meal_text", cap);
        if (!quota.allowed) {
          return jsonResponse(
            {
              error: "429_USER_DAILY_CAP",
              bucket: "meal_text",
              limit: quota.limit,
              reset_at: quota.resetAtIso,
              message: `Daily text meal cap (${quota.limit}/day) reached. Resets at ${quota.resetAtIso}.`,
            },
            429,
            cors
          );
        }

        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildTextCoachProviders(env),
          {
            kind: "text",
            systemPrompt: TEXT_MEAL_SYSTEM_PROMPT,
            userText: parsed.data.text,
            maxTokens: 1100,
            temperature: 0.1,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, MealAnalysisOutputSchema),
          { endpoint: path, timeoutMs: 8_000 }
        );

        const sanitizedText = sanitizeMealAnalysisOutput(
          result.data,
          "No food items recognized in that description."
        );

        return jsonResponse(
          { ...sanitizedText, _meta: { provider: result.provider, model: result.model } },
          200,
          cors
        );
      }

      if (path === "/api/correct-meal") {
        const parsed = CorrectMealRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_COACH_CALLS_PER_DAY, 20);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "coach_live", cap);
        if (!quota.allowed) {
          return jsonResponse(
            { error: "429_USER_DAILY_CAP", bucket: "coach_live", limit: quota.limit, reset_at: quota.resetAtIso },
            429,
            cors
          );
        }

        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildTextCoachProviders(env),
          {
            kind: "text",
            systemPrompt: CORRECT_MEAL_SYSTEM_PROMPT,
            userText: buildCorrectMealPrompt(parsed.data),
            maxTokens: 1200,
            temperature: 0.1,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, MealAnalysisOutputSchema),
          { endpoint: path, timeoutMs: 8_000 }
        );

        const sanitizedText = sanitizeMealAnalysisOutput(
          result.data,
          "No food items recognized in that description."
        );

        return jsonResponse(
          { ...sanitizedText, _meta: { provider: result.provider, model: result.model } },
          200,
          cors
        );
      }

      if (path === "/api/fill-macros") {
        const parsed = FillMacrosRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_COACH_CALLS_PER_DAY, 20);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "coach_live", cap);
        if (!quota.allowed) {
          return jsonResponse(
            { error: "429_USER_DAILY_CAP", bucket: "coach_live", limit: quota.limit, reset_at: quota.resetAtIso },
            429,
            cors
          );
        }

        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildTextCoachProviders(env),
          {
            kind: "text",
            systemPrompt: FILL_MACROS_SYSTEM_PROMPT,
            userText: buildFillMacrosPrompt(parsed.data),
            maxTokens: 850,
            temperature: 0.4,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, FillMacrosOutputSchema),
          { endpoint: path, timeoutMs: 8_000 }
        );

        return jsonResponse(
          { ...result.data, _meta: { provider: result.provider, model: result.model } },
          200,
          cors
        );
      }

      if (path === "/api/coach-live") {
        const parsed = CoachLiveRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_COACH_CALLS_PER_DAY, 20);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "coach_live", cap);
        if (!quota.allowed) {
          return jsonResponse(
            {
              error: "429_USER_DAILY_CAP",
              bucket: "coach_live",
              limit: quota.limit,
              reset_at: quota.resetAtIso,
              message: `Daily AI Spotter cap (${quota.limit}/day) reached.`,
            },
            429,
            cors
          );
        }

        const minifiedPrompt = buildMinifiedCoachPrompt(parsed.data);
        const result = await routeWithMultiModelFailover(
          env,
          store,
          buildTextCoachProviders(env),
          {
            kind: "text",
            systemPrompt: COACH_LIVE_SYSTEM_PROMPT,
            userText: minifiedPrompt,
            maxTokens: 220,
            temperature: 0.2,
            jsonMode: true,
          },
          (raw) => parseAndValidateJson(raw, CoachLiveOutputSchema),
          { endpoint: path, timeoutMs: 8_000 }
        );

        ctx.waitUntil(
          store.logRoutingEvent?.({
            endpoint: path,
            provider: result.provider,
            model: result.model,
            keyIdx: result.keyIdx,
            outcome: "OK",
            latencyMs: result.attempts.at(-1)?.latencyMs ?? 0,
            createdAtMs: Date.now(),
          }) ?? Promise.resolve()
        );

        return jsonResponse(
          {
            ...result.data,
            _meta: { provider: result.provider, model: result.model, quota_used: quota.used, quota_limit: quota.limit },
          },
          200,
          cors
        );
      }

      if (path === "/api/generate-visual") {
        const parsed = GenerateVisualRequestSchema.safeParse(bodyJson);
        if (!parsed.success) {
          return jsonResponse({ error: "INVALID_REQUEST", issues: parsed.error.issues }, 400, cors);
        }

        const cap = getDailyCap(env.MAX_VISUALS_PER_DAY, 3);
        const quota = await consumeUserDailyCap(env.DB, auth.userId, "visual_gen", cap);
        if (!quota.allowed) {
          return jsonResponse(
            {
              error: "429_USER_DAILY_CAP",
              bucket: "visual_gen",
              limit: quota.limit,
              reset_at: quota.resetAtIso,
            },
            429,
            cors
          );
        }

        const cfKeySlot = "cf_ai:0:*";
        if (await store.isCoolingDown(cfKeySlot, Date.now())) {
          return jsonResponse({ error: "AI_NEURONS_EXHAUSTED" }, 503, cors);
        }

        const styledPrompt =
          parsed.data.kind === "exercise_icon"
            ? `minimalist flat vector icon on pure black #050505 background, crisp white and sky blue #38BDF8 clean geometric lines, athletic gym silhouette, no text: ${parsed.data.prompt}`
            : `dark minimalist luxury athletic badge emblem on #050505 black background with crisp white and sky blue #38BDF8 geometric accents, high contrast, no text: ${parsed.data.prompt}`;

        try {
          const out = (await (env.AI.run as (m: string, input: unknown) => Promise<{ image?: string }>)(
            "@cf/black-forest-labs/flux-1-schnell",
            { prompt: styledPrompt, steps: 4 }
          )) as { image?: string };

          if (!out?.image) {
            return jsonResponse({ error: "IMAGE_GENERATION_EMPTY" }, 502, cors);
          }

          return jsonResponse(
            {
              image_data_url: `data:image/png;base64,${out.image}`,
              cache_hash: parsed.data.cache_hash ?? null,
              _meta: { provider: "cf_ai", model: "@cf/black-forest-labs/flux-1-schnell" },
            },
            200,
            cors
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/neuron|quota|daily|429/i.test(msg)) {
            await store.setCooldown({
              slotKey: cfKeySlot,
              untilMs: nextMidnightMs("UTC"),
              reason: "429_NEURONS_EXHAUSTED",
            });
          }
          return jsonResponse({ error: "VISUAL_GENERATION_FAILED", detail: msg.slice(0, 160) }, 503, cors);
        }
      }

      return jsonResponse({ error: "NOT_FOUND" }, 404, cors);
    } catch (err) {
      if (err instanceof AllRoutesExhaustedError) {
        return jsonResponse(
          {
            error: "SCAN_TEMPORARILY_UNAVAILABLE",
            message: "Could not scan right now — try again in a minute or log it by typing.",
          },
          503,
          cors
        );
      }
      const msg = err instanceof Error ? err.message : "INTERNAL_ERROR";
      return jsonResponse({ error: "INTERNAL_ERROR", detail: msg.slice(0, 180) }, 500, cors);
    }
  },
};
