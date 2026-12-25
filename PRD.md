# Product Requirements Document: LOCKIN (v2.0 — Cross-Platform PWA)

| Field | Specification |
| :--- | :--- |
| **Product Name** | LOCKIN |
| **Document Version** | 2.0 (Offline-First PWA + Multi-Key/Multi-Model AI Gateway) |
| **Target Platforms** | Android & iOS via Installable Progressive Web App (PWA) + Desktop Web |
| **Hosting Budget** | $0/month (100% Free-Tier Infrastructure) |
| **Architecture Pattern** | Local-First IndexedDB (Dexie.js) + Background Supabase Sync + Cloudflare Worker AI Router |

---

## 1. Executive Summary & Problem Statement

Serious lifters currently split their training across disconnected apps: one for logging sets and rest timers (Hevy/Strong), one for hypertrophy volume and fatigue autoregulation (RP Hypertrophy/Fitbod), and one for photo-based food tracking and adaptive TDEE (Cal AI/MacroFactor/MyFitnessPal). Merging these features usually yields cluttered UIs bloated with social feeds and paywalled menus, while shipping a native iOS app to friends incurs Apple's $99/year Developer Program fee.

**LOCKIN** unifies heavy-duty workout logging, real-time AI hypertrophy coaching, and photo-to-macro nutrition tracking into a single, **installable offline-first PWA** that runs identically on Android and iOS at **$0/month**. It uses **Progressive Disclosure** to keep the interface dead-simple at the gym and dinner table, backed by a **Cloudflare Workers Edge AI Router** implementing multi-provider, multi-key, multi-model failover so API secrets never touch the client and free-tier quotas are maximized cleanly.

---

## 2. Goals & Non-Goals

### Goals
* **Cross-Platform at $0:** Instant URL distribution for Android and iPhone users via PWA installation—no App Store fees, no 7-day sideload expirations, and instant push updates.
* **Offline-First Speed:** 100% of workout logging, rest timers, plate math, exercise search, and local fatigue rules execute against on-device IndexedDB with zero network dependency.
* **Zero-Friction Photo Nutrition:** Decomposed calorie, macro, and hidden-oil estimation from a meal photo (plus optional 5-word context note) with 1-tap editing and database grounding.
* **Real-Time Mid-Workout Coaching:** Hybrid local rule engine + sub-second LLM spotter that detects overlap, split drift, and fatigue drop-offs and offers 1-tap equipment-aware swaps.
* **Resilient Multi-Key / Multi-Model AI Routing:** Server-side pool supporting multiple API keys per provider AND multiple models per key, with granular cooldown tracking and automatic waterfall failover.

### Non-Goals (Anti-Clutter Guardrails)
* No social newsfeeds, follower graphs, public leaderboards, or community forums.
* No editorial blogs, paywalled articles, or streaming video classes.
* No opaque, single-number AI calorie black boxes that prevent item-level editing.
* No uploading personal body progress photos to third-party AI APIs or public cloud buckets.

---

## 3. Functional Requirements

### FR-1: Snap-to-Macro Vision & Nutrition Engine
* **FR-1.1 Multi-Modal Capture:** Log meals via camera capture, photo upload, barcode scan (`html5-qrcode` / `BarcodeDetector` polyfill), natural-language text input (*"2 boiled eggs, 150g chicken breast, 2 rotis, 1 bowl dal"*), manual search, or 1-tap **"Copy Previous Meal / Yesterday"**.
* **FR-1.2 Client-Side Compression & Context Hint:** Before upload, resize photos via offscreen `<canvas>` to max `768px` WebP (~40–80 KB). Provide an optional 1-line text hint on the capture confirmation sheet (*"home-cooked, less oil, 2 pieces"*) to resolve visual depth and oil ambiguity.
* **FR-1.3 Decomposed Vision Output:** Enforce strict JSON output containing:
  * Itemized foods (supporting regional/Indian home-cooked dishes, restaurant meals, and packaged goods).
  * Estimated weight (`grams`) or unit count + confidence rating (`high`, `medium`, `low`).
  * Mandatory **Hidden Calorie Check** line item for estimated cooking oil, ghee, butter, or sauces.
  * Per-item Calories, Protein (g), Carbs (g), Fat (g), and Fiber (g).
* **FR-1.4 Human-in-the-Loop Correction:** Provide a portion multiplier slider (`0.5x`–`2.0x`), direct gram/item editing, 1-tap oil modifier chips (**Air-Fried / None**, **Home-Cooked**, **Restaurant / Oily**), and a quick text-correction bar (*"that's paneer, not tofu"*) that recalculates without re-uploading the image.
* **FR-1.5 Database Grounding & Caching:** Cross-verify barcodes and standard foods against local IndexedDB cache, **Open Food Facts**, and **USDA FoodData Central**. Save edited meals as reusable 1-tap staples to cut repeat Vision API calls.
* **FR-1.6 AI "Fill My Macros":** Given remaining daily calories and protein, suggest 3 realistic meal combos tailored to the user's logged eating habits.

### FR-2: Real-Time Mid-Workout AI Spotter
* **FR-2.1 Live Session State:** Maintain a compact JSON state during active workouts: today's split, rolling 7-day **effective sets per muscle** (`primary = 1.0`, `secondary = 0.5`), sets/reps/load/RIR logged in the current session, available gym equipment profile, and logged soreness/injury flags.
* **FR-2.2 Two-Stage Hybrid Engine:**
  * **Stage 1 — Local Deterministic Rule Engine (TypeScript, 0ms, $0):** Runs locally after every completed set or exercise addition. Flags:
    * *Junk Volume Risk:* Effective session sets for a muscle reach 10 or more.
    * *Movement Pattern Redundancy:* Two or more consecutive exercises target the same primary muscle and movement plane (e.g., Flat Barbell Bench -> Flat Machine Chest Press).
    * *Acute Fatigue Drop-Off:* Reps drop by 30% or more across consecutive working sets at identical load (excluding warm-ups and deloads).
    * *Split Drift / Neglect:* Exercise falls outside today's split or a major split muscle has zero sets late in the workout.
  * **Stage 2 — Live LLM Intervention:** Fires only when Stage 1 trips a rule OR when the user manually taps the **"AI Spotter / Swap"** pill. Prompt payload is strictly capped under 1,000 tokens.
* **FR-2.3 1-Tap Actionable Swap:** Renders a dismissible banner with a 2-sentence explanation and a **[Swap Exercise]** button that replaces the upcoming movement, preserves set count, and estimates starting weight based on exercise history or movement-ratio heuristics.

### FR-3: Active Workout & Hypertrophy Logger
* **FR-3.1 High-Speed Set Grid:** Previous-session ghost placeholders (`Last: 60kg × 10`), swipe-to-delete sets, 1-tap completion checkboxes, and instant local write to IndexedDB.
* **FR-3.2 Set Tagging & Autoregulation:** Support Warm-up (`W`), Working (`N`), Drop Set (`D`), Failure (`F`), Myo-Rep (`M`), plus optional **RIR** / **RPE** selector. Warm-up sets are excluded from effective hypertrophy volume and PR checks.
* **FR-3.3 Drift-Free Smart Rest Timer:** Per-exercise defaults (180s compounds, 90s isolations) with `+15s / -15s` controls. Anchored to an absolute timestamp (`restEndTime = Date.now() + durationMs`) so timers remain exact even when the phone screen is locked. Requests Screen Wake Lock during active sessions (supported on Android and iOS 18.4+ Home Screen web apps).
* **FR-3.4 Split & Mesocycle Planning:** Templates (PPL, Upper/Lower, Arnold, Full Body, Custom) plus 4–8 week mesocycle tracking and scheduled deload weeks.
* **FR-3.5 Built-In Utilities:** Barbell plate calculator (kg/lb toggle), Superset / Giant-set grouping, Estimated 1RM (Epley formula), and automatic Weight/Rep/Volume PR detection.
* **FR-3.6 Offline Exercise Library:** 800+ open-source ExerciseDB records bundled into static app assets and seeded into IndexedDB on first load with muscle weights, movement patterns, equipment tags, and cues.

### FR-4: Body Metrics, Recovery & Adaptive TDEE
* **FR-4.1 Interactive Muscle Heatmap:** Front/back anatomical SVG displaying per-muscle recovery readiness (0–100% based on effective volume + elapsed recovery hours) and weekly sets vs. hypertrophy target bands (10–20 sets/week).
* **FR-4.2 Weekly Adaptive Expenditure Engine:** Calculates initial TDEE/macros at onboarding (Cut / Lean Bulk / Recomp / Maintain). Every Sunday, compares 7-day Exponential Moving Average (EMA) body weight against 7-day average calorie intake to recommend a ±50 to ±150 kcal target adjustment.
* **FR-4.3 Private On-Device Progress Vault:** Logs morning weight, measurements, and **local-only encrypted progress photos** (AES-GCM via Web Crypto API stored solely in IndexedDB/OPFS, never synced to cloud or AI) with a before/after comparison slider and optional user-initiated local export.

### FR-5: Lock-In & Consistency Systems
* **FR-5.1 Daily Micro-Habits:** 1-tap header chips for Water (`+250ml`), Creatine taken, and Morning Weigh-in.
* **FR-5.2 Adherence Grid:** Combined workout + protein-hit streak counter and GitHub-style annual consistency heatmap.
* **FR-5.3 Cached AI Visuals:** On-demand generation of missing custom exercise icons and shareable dark-mode PR milestone cards via Cloudflare Workers AI (`flux-1-schnell`), hashed and cached locally so identical visuals are never generated twice.

---

## 4. Technical Architecture & 100% Free-Tier PWA Stack

| Layer | Technology | Free-Tier Limits & Rationale |
| :--- | :--- | :--- |
| **PWA Frontend** | **Next.js (App Router)** or **Vite + React 19** + TypeScript + Tailwind CSS + **Serwist** (Service Worker) | Zero-cost static/edge hosting on **Cloudflare Pages** or **Vercel Hobby**. Full offline precaching and standalone install manifest. |
| **Local Offline DB** | **Dexie.js** (IndexedDB wrapper) + `useLiveQuery()` | Sub-5ms local queries, reactive React hooks, schema versioning, and `navigator.storage.persist()` durability request. |
| **Cloud Sync & Auth** | **Supabase** (Postgres + Auth + RLS) | 500 MB Postgres, 50K MAU, 5 GB egress free. Acts as encrypted cross-device backup mirror and source of truth against browser storage eviction. |
| **AI Edge Proxy & Router** | **Cloudflare Workers** | **100,000 requests/day** and 10ms CPU time per invocation free (network I/O wait time for upstream LLM fetches does not count toward CPU time). Holds all secret API keys. |
| **Router Cooldown State** | **Cloudflare D1** (Primary) + Worker isolate memory cache | Free tier gives **5 million rows read/day** and **100,000 rows written/day**—dramatically safer than Workers KV's **1,000 writes/day** free cap. |
| **Food & Barcode APIs** | **Open Food Facts** + **USDA FoodData Central** | Free public APIs (USDA FDC: 1,000 req/hr) cached in IndexedDB after first lookup. |
| **Charts & Visuals** | **Recharts** / **Chart.js** + custom inline SVG muscle map | Crisp dark-mode performance charts and interactive anatomical map. |

---

## 5. Multi-Provider, Multi-Key & Multi-Model AI Router Specification

All third-party API keys live exclusively in **Cloudflare Worker Encrypted Secrets** (`wrangler secret put`). The PWA client authenticates every AI request with its Supabase JWT (`Authorization: Bearer <jwt>`), which the Worker verifies via Supabase's JWKS endpoint before routing.

### 5.1 Provider Pool Matrix

| Provider | Best Role in LOCKIN | Configured Model Ladder (Per Key) | Free-Tier Limits (No Card) | Operational Notes & Constraints |
| :--- | :--- | :--- | :--- | :--- |
| **Google AI Studio** | **Primary Meal Vision** & Secondary Text | `gemini-3.8-flash` -> `gemini-3.6-flash` -> `gemini-3.5-flash-lite` | Per-project / per-model RPD; resets **midnight PT** | Strongest vision + strict JSON schema. **Privacy rule:** Free-tier prompts/images may be used for training—strictly food photos and anonymized workout JSON only, never body progress photos. Avoid burner multi-account abuse (Google actively issues `403` ToS bans). |
| **Groq** | **Primary Ultra-Fast Live Workout Swaps** & Vision Fallback | Text: `gpt-oss-20b` -> `qwen3.8-27b`<br>Vision fallback: `llama-4-maverick-17b-128e-instruct` -> `llama-4-scout-17b-16e-instruct` | **10 RPM, 100 RPD, 8K TPM, 200K TPD** | Sub-second latency for gym swaps. **Strict rule:** Keep prompts under ~1,000 tokens so single bursts never clip the 8K TPM ceiling. |
| **NVIDIA NIM** | **High-Speed Vision & Text Backup** | Vision: `nvidia/nemotron-3.5-super-vl-120b-a12b`<br>Text: `nemotron-3.5-lightning-30b-a3b` -> `deepseek-v4.1-flash` | Flat **~40 RPM** free developer tier | OpenAI-compatible endpoint. Great prototyping/friends-beta vision & reasoning tier; monitor for stricter commercial ToS if scaling publicly. |
| **Vaaya** | **High-Quota Text Backup** (Coaching & Macro Filler) | `gpt-oss-120b` -> `deepseek-v4.1-flash` -> `gemma-4-26b` | **30 RPM, 200K tokens/day**; resets **midnight IST** | 1 free key per GitHub account (90+ days old); zero training on user data. High reliability backup when Groq throttles. |
| **Cloudflare Workers AI** | **Image Generation** + Zero-Latency Text Fallback | Image: `@cf/black-forest-labs/flux-1-schnell`<br>Text: `qwen3.8-27b` | **10,000 Neurons/day**; resets **00:00 UTC** | Native binding (`env.AI`) inside the Cloudflare Worker—zero external HTTP hop latency. ~170 4-step images/day. |
| **OpenRouter (`:free`)** | **Universal Multi-Model Fallback** (Vision & Text) | Vision: `nvidia/nemotron-3.5-super-vl:free` -> `google/gemma-4-31b-it:free` -> `google/gemma-4-26b-a4b-it:free`<br>Text: `openrouter/free` | **20 RPM, 50 RPD** per key (1,000 RPD if account holds $10 credit) | OpenAI-compatible schema across free upstream models. Treat as tail fallback due to peak-hour upstream `429` spikes. |

### 5.2 2D `Key × Model` Matrix Architecture & Cooldown Scoping

A single API key often unlocks **multiple independent model quotas** (for example, hitting the RPD cap on `gemini-3.8-flash` on Key #1 does **not** prevent Key #1 from immediately calling `gemini-3.6-flash` or `gemini-3.5-flash-lite`). The router therefore models every attempt as a **3-tuple slot**: `(providerId, keyIndex, modelId)`.

#### Secret Storage Format
Each provider secret stores a JSON array (or comma-separated list) of keys inside Cloudflare Worker Secrets:
* `GEMINI_KEYS=["key_a", "key_b"]`
* `GROQ_KEYS=["gsk_a", "gsk_b"]`
* `NVIDIA_KEYS=["nvapi_a", "nvapi_b"]`
* `VAAYA_KEYS=["vk_a"]`
* `OPENROUTER_KEYS=["sk-or-a", "sk-or-b"]`

#### Two-Level Cooldown Scopes (Critical Distinction)
The router tracks cooldowns at **two distinct granularities** in D1 + isolate memory:
1. **Model-Key Slot Cooldown (`provider:keyIdx:modelId`):** Triggered when a single model hits its per-model RPM, TPM, or per-model RPD limit (e.g., Gemini `3.8-flash` RPD exhausted, Groq `gpt-oss-20b` RPM hit, or OpenRouter upstream model `429`). **Other models on the exact same key remain active.**
2. **Key-Wide Cooldown (`provider:keyIdx:*`):** Triggered when an account-wide daily budget is exhausted (e.g., Vaaya 200K tokens/day, OpenRouter 50 RPD account cap, Cloudflare 10,000 Neurons/day) OR on HTTP `401`/`403` (revoked/suspended key). **All models on that key are bypassed immediately.**

#### Traversal Strategy: Quality-First Tiered Waterfall with Round-Robin Key Distribution
For any task (`vision_meal`, `coach_live`, `macro_filler`, `image_gen`), the router evaluates an ordered list of **Model Tiers**. Within each tier:
1. Select the starting `keyIndex` using a round-robin offset (`Date.now() % keys.length` or D1 least-recently-used) to spread RPM load evenly across keys instead of hammering Key 0 until it breaks.
2. For each key in that provider:
   * Skip if `provider:keyIdx:*` is cooling down.
   * Skip if `provider:keyIdx:modelId` is cooling down.
   * Send request with strict per-attempt timeout (`8s` text, `14s` vision).
3. If **all keys** for `model_0` are busy or cooling down, **stay on the same provider and drop down to `model_1` across those same keys** before moving to the next provider in the waterfall.
4. Classify errors precisely:
   * **Transient RPM / TPM `429`:** Parse `Retry-After` header (fallback: `65s` with jitter) -> set `provider:keyIdx:modelId` cooldown.
   * **Daily Quota `429` (RPD / TPD / Neurons):** Inspect error body for daily/quota strings (`quota`, `RPD`, `daily`, `limit exceeded`, `neurons`) -> set cooldown until the provider's exact reset timestamp (**midnight PT** for Google, **midnight IST** for Vaaya, **00:00 UTC** for Groq/Cloudflare/OpenRouter).
   * **`401` / `403` (Invalid / Suspended Key):** Quarantine `provider:keyIdx:*` for `24 hours` and log an alert row in D1 so the admin knows to replace the key.
   * **`5xx` / Timeout / Invalid JSON:** Apply a short `30s` circuit-breaker cooldown to `provider:keyIdx:modelId` and fail over seamlessly.

### 5.3 Task-Specific Routing Waterfalls

| Endpoint | Routing Priority (Model Tier -> Key Pool) | Strict Budget & Guardrails |
| :--- | :--- | :--- |
| **`POST /api/analyze-meal`** | 1. Google AI Studio (`gemini-3.8-flash` -> `3.6-flash` -> `3.5-flash-lite`)<br>2. NVIDIA NIM (`nemotron-3.5-super-vl-120b-a12b`)<br>3. OpenRouter (`nemotron-3.5-super-vl:free` -> `gemma-4-31b-it:free` -> `gemma-4-26b-a4b-it:free`)<br>4. Groq (`llama-4-maverick` -> `llama-4-scout`) | Max image payload `200 KB` base64 WebP. Zod schema validation on response before returning to client. |
| **`POST /api/coach-live`** | 1. Groq (`gpt-oss-20b` -> `qwen3.8-27b`)<br>2. Vaaya (`gpt-oss-120b` -> `deepseek-v4.1-flash` -> `gemma-4-26b`)<br>3. NVIDIA NIM (`nemotron-3.5-lightning-30b-a3b` -> `deepseek-v4.1-flash`)<br>4. Google AI Studio (`gemini-3.5-flash-lite`)<br>5. Cloudflare Workers AI (`qwen3.8-27b`)<br>6. OpenRouter (`openrouter/free`) | Input prompt minified under `1,000 tokens`. Max output `220 tokens`. Target latency under `1.5s`. |
| **`POST /api/generate-visual`** | 1. Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell`, 4 steps) | Content-addressed cache key; hard daily cap per user (e.g., 5 visuals/day) to protect the 10K Neurons pool. |

### 5.4 Reference Multi-Key / Multi-Model Edge Router (Cloudflare Worker TypeScript)

```typescript
type ResetTz = "UTC" | "PT" | "IST";

interface ProviderSpec {
  id: "google" | "groq" | "nvidia" | "vaaya" | "cf_ai" | "openrouter";
  baseUrl: string;
  keys: string[];
  models: string[]; // Ordered highest-quality -> fastest/fallback per key
  resetTz: ResetTz;
  dailyScope: "model" | "key"; // Whether daily quota hits one model or the whole key
  adapter: "openai" | "gemini" | "cf_binding";
}

interface CooldownRecord {
  slotKey: string;   // "provider:keyIdx:model" OR "provider:keyIdx:*"
  untilMs: number;
  reason: string;
}

const memCooldowns = new Map<string, number>();

function nextMidnightMs(tz: ResetTz): number {
  const now = new Date();
  // Offset minutes from UTC: IST = +330, PT = -480 (conservative standard offset + 5m buffer)
  const offsetMin = tz === "IST" ? 330 : tz === "PT" ? -480 : 0;
  const shifted = new Date(now.getTime() + offsetMin * 60_000);
  shifted.setUTCHours(24, 5, 0, 0); // Next midnight + 5 min safety buffer
  return shifted.getTime() - offsetMin * 60_000;
}

async function isCoolingDown(db: D1Database, slotKey: string, now: number): Promise<boolean> {
  const memUntil = memCooldowns.get(slotKey);
  if (memUntil && memUntil > now) return true;

  const row = await db
    .prepare("SELECT until_ms FROM ai_cooldowns WHERE slot_key = ?1")
    .bind(slotKey)
    .first<{ until_ms: number }>();

  if (row && row.until_ms > now) {
    memCooldowns.set(slotKey, row.until_ms);
    return true;
  }
  return false;
}

async function setCooldown(db: D1Database, rec: CooldownRecord): Promise<void> {
  memCooldowns.set(rec.slotKey, rec.untilMs);
  // Only writes to D1 on error/throttle events (well inside D1's 100K writes/day free limit)
  await db
    .prepare(
      `INSERT INTO ai_cooldowns (slot_key, until_ms, reason)
       VALUES (?1, ?2, ?3)
       ON CONFLICT(slot_key) DO UPDATE SET until_ms = excluded.until_ms, reason = excluded.reason`
    )
    .bind(rec.slotKey, rec.untilMs, rec.reason)
    .run();
}

export async function routeWithMultiModelFailover<T>(
  env: Env,
  providers: ProviderSpec[],
  payload: unknown,
  validateJson: (raw: string) => T
): Promise<{ data: T; provider: string; model: string }> {
  const now = Date.now();
  const errors: string[] = [];

  for (const provider of providers) {
    if (!provider.keys.length) continue;

    // Quality-first per provider: try model[0] across all keys, then model[1] across those same keys
    for (const model of provider.models) {
      const startIdx = Math.floor(Math.random() * provider.keys.length);

      for (let offset = 0; offset < provider.keys.length; offset++) {
        const keyIdx = (startIdx + offset) % provider.keys.length;
        const apiKey = provider.keys[keyIdx];
        const keyWideSlot = `${provider.id}:${keyIdx}:*`;
        const modelSlot = `${provider.id}:${keyIdx}:${model}`;

        if (await isCoolingDown(env.DB, keyWideSlot, now)) continue;
        if (await isCoolingDown(env.DB, modelSlot, now)) continue;

        try {
          const res = await dispatchProviderCall(env, provider, apiKey, model, payload);

          if (res.ok) {
            const rawText = await extractModelText(provider.adapter, res);
            const parsed = validateJson(rawText); // Throws if malformed JSON -> falls through
            return { data: parsed, provider: provider.id, model };
          }

          const bodyText = (await res.text()).toLowerCase();

          if (res.status === 401 || res.status === 403) {
            await setCooldown(env.DB, {
              slotKey: keyWideSlot,
              untilMs: now + 86_400_000,
              reason: `HTTP_${res.status}_AUTH_OR_TOS`,
            });
            errors.push(`${modelSlot}: ${res.status}`);
            continue;
          }

          if (res.status === 429) {
            const isDaily =
              bodyText.includes("daily") ||
              bodyText.includes("rpd") ||
              bodyText.includes("tpd") ||
              bodyText.includes("quota") ||
              bodyText.includes("neuron");

            const retryAfterHeader = Number(res.headers.get("retry-after"));
            const untilMs = isDaily
              ? nextMidnightMs(provider.resetTz)
              : now + ((retryAfterHeader > 0 ? retryAfterHeader : 65) * 1000);

            const targetSlot = isDaily && provider.dailyScope === "key" ? keyWideSlot : modelSlot;
            await setCooldown(env.DB, {
              slotKey: targetSlot,
              untilMs,
              reason: isDaily ? "429_DAILY_QUOTA" : "429_RPM_TPM",
            });
            errors.push(`${targetSlot}: 429`);
            continue;
          }

          // 5xx or 400 model-specific error -> short slot cooldown and try next model/key
          await setCooldown(env.DB, {
            slotKey: modelSlot,
            untilMs: now + 30_000,
            reason: `HTTP_${res.status}`,
          });
          errors.push(`${modelSlot}: ${res.status}`);
        } catch (err) {
          await setCooldown(env.DB, {
            slotKey: modelSlot,
            untilMs: now + 20_000,
            reason: "TIMEOUT_OR_PARSE_ERROR",
          });
          errors.push(`${modelSlot}: ${(err as Error).message}`);
        }
      }
    }
  }

  throw new Error(`ALL_AI_ROUTES_EXHAUSTED: ${errors.join(" | ")}`);
}
```

### 5.5 Why Cloudflare D1 Beats Workers KV for Cooldown State
Workers KV's free tier is capped at **1,000 writes/day** and **1 write/second per key**. Using KV for round-robin pointers or per-request counters exhausts the daily quota quickly. By storing cooldowns and per-user rate limits in **Cloudflare D1** (**5M reads/day, 100K writes/day free**) and only writing on actual throttle/error events while caching hot reads in isolate memory, router overhead stays near zero and never trips free-tier ceilings.

---

## 6. Data Model & Offline-First Sync Specification

All UI components subscribe reactively to **Dexie.js (IndexedDB)** via `useLiveQuery()`. Every mutation writes locally first with a client-generated **UUIDv7**, sets `sync_status = 'pending'` and `updated_at = ISO_UTC`, and triggers an asynchronous `SyncManager` flush when online. Deletions use soft-delete tombstones (`deleted_at`) so offline deletes propagate cleanly across devices.

### Core Tables (Dexie.js <-> Supabase Postgres with RLS)

| Table | Core Columns | Sync & Storage Policy |
| :--- | :--- | :--- |
| `users_profile` | `id`, `goal_type`, `unit_system` (`kg`/`lb`), `kcal_target`, `protein_g`, `carbs_g`, `fat_g`, `active_split_id`, `equipment_profile (JSON)`, `injuries (JSON)`, `updated_at` | Synced to Supabase; RLS `auth.uid() = id`. |
| `exercises` | `id`, `name`, `primary_muscle`, `secondary_muscles (JSON)`, `movement_pattern`, `load_type` (`barbell`/`dumbbell`/`cable`/`bodyweight`/`weighted_bw`/`assisted`), `is_unilateral`, `equipment`, `local_icon_blob_key`, `is_custom` | Pre-seeded locally; only custom exercises sync to Supabase. |
| `routines` | `id`, `user_id`, `split_name`, `day_name`, `target_muscles (JSON)`, `exercise_order (JSON)`, `deload_mode`, `updated_at`, `deleted_at` | Bidirectional LWW sync. |
| `workout_sessions` | `id`, `user_id`, `routine_id`, `split_day_name`, `status` (`active`/`completed`/`abandoned`), `started_at`, `ended_at`, `notes`, `sync_status`, `updated_at`, `deleted_at` | Active session persisted continuously to prevent crash loss. |
| `workout_sets` | `id`, `session_id (FK)`, `exercise_id`, `superset_group_id`, `set_order`, `weight_kg` (always stored normalized in kg), `added_weight_kg`, `reps`, `rir`, `set_type`, `is_pr`, `completed_at`, `sync_status`, `deleted_at` | Always stored in canonical `kg` internally; UI converts display to `lb` dynamically. |
| `meal_logs` | `id`, `user_id`, `logical_date` (YYYY-MM-DD), `logged_at`, `meal_slot`, `source`, `local_thumb_blob_key`, `total_kcal`, `protein_g`, `carbs_g`, `fat_g`, `ai_confidence`, `is_saved_staple`, `sync_status`, `deleted_at` | Thumbnail stays local in IndexedDB; structured macros sync to Supabase. |
| `meal_items` | `id`, `meal_log_id (FK)`, `name`, `grams`, `kcal`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`, `is_hidden_calorie`, `external_food_id`, `deleted_at` | Snapshot copied on staple re-log so edits never mutate historical days. |
| `body_metrics` | `id`, `user_id`, `logical_date (UNIQUE)`, `weight_kg`, `ema_weight_kg`, `water_ml`, `creatine_taken`, `sleep_hrs`, `encrypted_photo_key`, `sync_status`, `updated_at` | `encrypted_photo_key` never leaves local device. |

---

## 7. Information Architecture & Cross-Platform PWA UX Specification

### Visual Design System
* **Theme:** OLED-first dark mode (`#0A0A0A` canvas, `#141416` elevated cards, `1px` `#242428` borders, `#10B981` emerald accent for completed sets & protein goals, `#F59E0B` amber for AI Spotter alerts).
* **Typography:** Geometric sans-serif with CSS `font-variant-numeric: tabular-nums` enforced on all timers, set grids, and macro counters.
* **PWA Safe Areas:** Enforce `viewport-fit=cover`, `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` padding for iOS Dynamic Island and Home Indicator, explicit `apple-touch-icon` meta tags (which take precedence over manifest icons on iOS), and `touch-action: manipulation` to kill 300ms double-tap zoom delays.

### Navigation Hierarchy (3 Tabs + Center Quick-Action FAB)
1. **Tab 1 — Today (Command Center):** Slim calorie ring + protein bar + 1-tap habit chips (`Water`, `Creatine`, `Weigh-in`), Today's Scheduled Split hero card with **[Start Workout]** CTA, and today's chronological meal cards.
2. **Center FAB (`+`):** Opens a bottom sheet with 3 thumb-reachable actions: **Snap Meal Photo** | **Scan Barcode / Quick Text** | **Start Workout**.
3. **Tab 2 — Train:** Segmented toggle between **Routines**, **Muscle Recovery Heatmap** (interactive SVG), and **Exercise Library**. Active workouts open in a full-screen sheet minimizable to a sticky mini-bar (showing live rest countdown) so users can log a protein shake mid-session without leaving their workout.
4. **Tab 3 — Progress:** Segmented toggle between **Strength** (1RM curves & weekly muscle sets vs. 10–20 target band), **Body & TDEE** (EMA weight curve + Sunday adaptive check-in), and **Consistency** (streaks, annual heatmap, private encrypted progress photo slider).

---

## 8. Comprehensive Edge Cases & Failure-Mode Matrix

### 8.1 AI Gateway, Key Rotation & Model Routing Edge Cases

| Edge Case | Risk / Failure Mode | Required Handling in LOCKIN |
| :--- | :--- | :--- |
| **Single Model Exhausted on a Multi-Model Key** | Marking the entire key dead wastes remaining daily quotas on other models under the same key. | Track cooldowns at `provider:keyIdx:modelId` for per-model limits; step down to `model[i+1]` on the same key before abandoning the key. |
| **RPM Burst vs. Daily Quota `429`** | Treating a 60-second RPM limit as a 24-hour ban kills usable capacity; treating a daily RPD ban as a 60-second retry loops dead requests all day. | Parse HTTP `Retry-After` and error body keywords (`daily`, `RPD`, `TPD`, `quota`, `neurons`) to assign either a ~65s cooldown or a timezone-accurate next-midnight cooldown (`PT`, `IST`, `UTC`). |
| **Provider `403` Suspension / ToS Ban** | A revoked or banned key fails repeatedly across every model tier. | Quarantine `provider:keyIdx:*` for 24 hours immediately and write a diagnostic row to D1 `ai_alerts` table. |
| **Groq 8K TPM Clipping** | Sending full 30-day workout history to Groq triggers instant `413`/`429` TPM errors. | Strictly compress `/coach-live` prompts to minified JSON under `1,000 tokens` (today's sets + pre-aggregated 7-day set counts per muscle only). |
| **Malformed / Markdown-Wrapped JSON from Free Models** | Smaller fallback models (`gemma-4`, `llama-4-scout`, `qwen3.8`) occasionally wrap JSON in ```` ```json ```` fences or emit partial fields. | Strip markdown fences, parse with a tolerant extractor, validate strictly via **Zod**; if validation fails, treat the attempt as an error and advance to the next model in the waterfall. |
| **Cloudflare Worker 10ms CPU Cap** | Heavy image processing or huge JSON parsing inside the Worker hits the free 10ms CPU limit. | Perform 100% of image resizing, WebP encoding, and base64 conversion on the client device; Worker only validates JWT, forwards JSON, and runs lightweight Zod checks. |
| **Cloudflare KV 1,000 Writes/Day Ceiling** | Storing rate limits or rotation cursors in KV fails mid-day once 1,000 writes are hit. | Use **Cloudflare D1** (100K writes/day free) + in-memory isolate cache; persist only on throttle/error events and per-user rate-limit increments. |
| **Total AI Outage / Offline Gym** | All providers return `429`/`5xx`, or user has zero signal in a basement gym. | **Zero crash.** For workouts, Stage 1 local rules still alert on overlap/fatigue and offer deterministic same-muscle swaps from local ExerciseDB. For meals, save the photo locally as `"Pending AI Scan"` in Dexie and show an auto-retry chip once back online (or allow immediate manual/barcode entry). |
| **Friend / User Spams Shared Free Pool** | One friend scans 40 random photos in 10 minutes, draining everyone's daily Vision quota. | Enforce per-user daily caps in D1 inside the Worker (e.g., `12 meal scans/day`, `20 live coach calls/day`, `3 generated visuals/day`), returning a clear `429_USER_DAILY_CAP` message with reset time. |

### 8.2 PWA, Offline & Cross-Platform (Android vs. iOS Safari) Edge Cases

| Edge Case | Risk / Failure Mode | Required Handling in LOCKIN |
| :--- | :--- | :--- |
| **iOS Safari Isolated Storage (Tab vs. Home Screen)** | User logs in via Safari browser tab, then taps *Add to Home Screen*—the installed PWA opens with empty storage and looks logged out. | Detect non-standalone iOS Safari (`!window.matchMedia('(display-mode: standalone)').matches`) and show a clean 1-step **"Install to Home Screen First"** sheet with visual Share-button guide before onboarding completes. |
| **iOS Storage Eviction Under Low Disk** | WebKit can evict IndexedDB/cache under storage pressure or prolonged non-use. | Call `navigator.storage.persist()` on launch AND treat Supabase Postgres as durable backup. If local Dexie launches empty for an authenticated user, automatically hydrate full history from Supabase. |
| **No Background Sync on iOS Safari** | Queued offline workouts never sync while the app is closed because iOS lacks Background Sync API. | Trigger `SyncManager.flush()` on app boot, `window` `online` event, and `document.visibilitychange` (`visibilityState === 'visible'`). |
| **Rest Timer Drift When Screen Locks** | `setInterval` pauses or throttles when phone locks or switches apps. | Store absolute `restEndTimeMs` in Dexie; compute `remaining = Math.max(0, restEndTimeMs - Date.now())` on every tick and on `visibilitychange`. Acquire `navigator.wakeLock.request('screen')` during active workouts (supported on Android and iOS 18.4+ Home Screen PWAs) and re-acquire on tab return. |
| **iOS Web Push Strictness** | Calling `Notification.requestPermission()` on page load fails, and sending silent push payloads causes Safari to revoke permission permanently. | Only prompt notification permission inside an explicit user tap handler ("Enable Rest Timer Alerts") after verifying standalone mode; every push payload must invoke `registration.showNotification()` visibly. |
| **iOS Lack of Vibration API** | Calling `navigator.vibrate()` throws or silently does nothing on iPhone. | Feature-detect `'vibrate' in navigator`; on iOS, fall back to crisp visual micro-animations and an optional muteable Web Audio click/chime on set completion and timer end. |
| **Virtual Keyboard Crushing Set Input** | Mobile numeric keyboard covers the active set row or sticky bottom bar. | Use `inputMode="decimal"` (weight) and `inputMode="numeric"` (reps), apply `interactive-widget=resizes-content` in viewport meta, and `scrollIntoView({ block: 'center' })` on input focus. |
| **Service Worker Update Mid-Workout** | Auto-reloading a new Service Worker wipes unsaved UI state during a heavy set. | Never force `skipWaiting()` + reload during an active workout session; show a non-intrusive `"Update ready — reload"` banner only on the Today tab when no workout is active. |

### 8.3 Vision & Nutrition Tracking Edge Cases

| Edge Case | Risk / Failure Mode | Required Handling in LOCKIN |
| :--- | :--- | :--- |
| **Hidden Oils, Ghee & Gravies (Indian / Restaurant Food)** | 2D image cannot see 2 tbsp of hidden oil/butter (~240 kcal error). | Vision prompt explicitly requires a separate `is_hidden_calorie: true` line item; UI surfaces 1-tap toggle pills (**Air-Fried / None** -> 0g oil, **Home-Cooked** -> ~5g, **Restaurant** -> ~15g) to snap macros immediately. |
| **Blurry, Dark, or Non-Food Photo** | User uploads a blurry gym floor photo or pitch-black meal shot. | Prompt instructs model to return `{ "is_food": false, "error_reason": "..." }` or `overall_confidence: "low"` with a clear prompt to retake photo or add a quick text description instead of hallucinating calories. |
| **Shared Table / Multi-Person Platter** | Photo shows a whole family dinner table or shared pizza. | Context hint box lets user write *"only ate 2 slices"* AND the review screen includes a prominent `Portion Multiplier` (`0.25x` – `2.0x`) slider before saving. |
| **Barcode Not Found in Open Food Facts** | Local regional snacks or new protein bars return 404 from Open Food Facts. | Fallback chain: Open Food Facts -> USDA FDC -> prompt user to snap a photo of the **Nutrition Facts Label** back-of-pack, which Gemini Vision OCRs into exact per-100g/per-serving macros and caches locally. |
| **Late-Night Meal Logging (12:30 AM)** | User eats a post-dinner snack at 12:30 AM and accidentally logs it onto tomorrow's calorie budget. | Between `00:00` and `03:59` local time, default `logical_date` prompts a 1-tap pill: *"Log to Yesterday (Fri) or Today (Sat)?"* |
| **Editing a Saved Staple Meal** | User edits chicken weight on today's instance of *"Daily Bowl"* and accidentally alters macros from 2 weeks ago. | Logging a saved staple performs a **deep copy** into `meal_logs` + `meal_items`; offer an explicit toggle *"Also update saved staple template?"* |
| **Overeating / Negative Remaining Macros** | User exceeds daily calorie cap; progress ring breaks or shows ugly negative numbers. | Cap ring fill cleanly at 100%, switch accent gently to neutral amber (`+180 kcal over`), and keep coaching adherence-neutral (zero guilt-tripping popups). |

### 8.4 Workout, Hypertrophy & Real-Time Coach Edge Cases

| Edge Case | Risk / Failure Mode | Required Handling in LOCKIN |
| :--- | :--- | :--- |
| **Bodyweight, Weighted Bodyweight & Assisted Exercises** | Logging "0 kg" on Pull-ups breaks 1RM/volume math; Assisted Dip weight works *inversely* (less counterweight = stronger). | Tag exercises with `load_type`: `bodyweight` (uses latest logged body weight), `weighted_bw` (`bodyweight + added_kg`), and `assisted` (`bodyweight - assist_kg`) so volume and PR math stay accurate. |
| **Unilateral (Single-Arm / Single-Leg) Movements** | User logs dumbbell weight per hand vs. total combined load inconsistently. | Display a clear `Per Hand` / `Per Side` badge on unilateral exercises (`is_unilateral = true`) and keep ghost history consistent per exercise definition. |
| **Unit Switching (`kg` <-> `lb`) Mid-Program** | Switching units corrupts historical PRs or produces weird `132.277 lb` decimals. | Store all weights internally in canonical `kg`; convert at the UI layer with gym-friendly rounding (`0.5 kg` / `1.0 lb` display increments) and adjust the plate calculator inventory (`20kg` bar + metric plates vs. `45lb` bar + imperial plates). |
| **App Crash / Phone Battery Dies Mid-Workout** | User loses 45 minutes of logged sets when browser tab gets reclaimed by OS memory manager. | Persist every set keystroke/check immediately to Dexie under `status = 'active'`. On app reopen, detect open active session and offer **[Resume Workout]** or **[Finish & Save]**. |
| **Freestyle / Unscheduled Workout** | User walks in on Rest Day and starts an empty workout without picking a split. | Stage 1 & Stage 2 AI infer the de-facto target muscles dynamically from the first 1–2 logged exercises instead of throwing false "Split Drift" warnings. |
| **Deload Week & Injury Flags** | Intentional low-RPE deloads trigger false "regression/fatigue" alerts; injured shoulder still gets recommended Overhead Press. | Support a `Deload Mode` toggle (suppresses overload/drop-off alarms) and persistent `Active Soreness / Injury Tags` (e.g., *Left Shoulder Impingement*) injected into every `/coach-live` payload so the AI filters contraindicated patterns. |
| **First-Ever Workout (Cold Start)** | No previous session exists for ghost values or 7-day rolling volume. | Render clean empty placeholders (`kg` / `reps`), skip fatigue drop-off comparisons against missing history, and evaluate Stage 1 rules purely on intra-session volume and movement redundancy. |
| **Superset / Giant-Set Rest Timers** | Completing Exercise A in a superset shouldn't fire a full 3-minute rest timer before Exercise B. | Group linked exercises under `superset_group_id`; suppress auto-rest until the **final exercise** in the round is checked off. |

### 8.5 Sync, Concurrency & Free-Tier Lifecycle Edge Cases

| Edge Case | Risk / Failure Mode | Required Handling in LOCKIN |
| :--- | :--- | :--- |
| **Multi-Device Offline Edits** | User edits a routine on desktop while logging a workout offline on phone. | Use UUIDv7 primary keys, row-level `updated_at` LWW reconciliation, and immutable append-only `workout_sets` rows (with `deleted_at` tombstones) so sets never overwrite each other. |
| **Foreign-Key Sync Ordering** | Offline queue pushes `workout_sets` before its parent `workout_sessions` row exists in Postgres, causing FK constraint failures. | Execute `SyncManager` in strict topological table order: `users_profile` -> `routines` -> `workout_sessions` -> `workout_sets` -> `meal_logs` -> `meal_items` -> `body_metrics`. |
| **Flaky Gym Reception Duplicate Submissions** | Mobile network drops mid-POST after server commits, causing retry duplicates. | All Supabase upserts use client-generated UUIDv7 primary keys (`ON CONFLICT (id) DO UPDATE`), making every retry 100% idempotent. |
| **Supabase 7-Day Free-Tier Pause** | Project auto-pauses after 7 days of zero traffic during an off-week. | Configure a free **Cloudflare Worker Cron Trigger** (every 4 days) to hit a lightweight Supabase RPC health check (`SELECT 1`) so the Postgres instance never hibernates. |
| **Adaptive TDEE Skew from Missing Weigh-Ins** | User skips weighing in for 5 days or forgets to log dinner for 2 days, causing wild calorie swings. | Weekly Sunday TDEE adjustment **only executes** when the trailing 7-day window contains at least `4 weigh-ins` AND `5 complete nutrition days` (days with at least 60% of target calories logged); otherwise holds targets steady and explains why. |

---

## 9. Non-Functional Requirements, Security & Privacy Guardrails

* **Performance:** Local set logging, exercise filtering, and Stage 1 fatigue detection under `50ms`. PWA cold open from Home Screen (cached shell) under `1.0s`.
* **AI Latency Targets:** `/coach-live` under `2.0s` (via Groq/Vaaya primary); `/analyze-meal` under `5.5s` (via Gemini/NVIDIA Vision).
* **Zero Client Secrets:** No LLM, NVIDIA, Groq, Vaaya, OpenRouter, or Cloudflare keys ever exist in frontend source, build bundles, or public env vars (`NEXT_PUBLIC_*` / `VITE_*`).
* **Strict Auth & CORS:** Cloudflare Worker validates Supabase JWT signatures (`exp`, `aud`, `sub`) on every request and enforces an explicit `Origin` allowlist matching the deployed PWA domain.
* **Privacy Boundary:** Personal body progress photos are encrypted client-side and never transmitted to Supabase Storage or any AI API. Free-tier AI payloads (especially Google AI Studio) contain strictly food photos, user-provided meal captions, and anonymized exercise/set JSON with zero PII (no user name, email, or account ID).