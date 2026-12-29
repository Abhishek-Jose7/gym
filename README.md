<div align="center">

<img src="./docs/hero-banner.svg" alt="LOCKIN v2.0 — Offline-First Hypertrophy, AI Spotter & Snap-to-Macro PWA" width="100%" />

<br />

[![Live App](https://img.shields.io/badge/Live_PWA-lockin--pwa.pages.dev-10B981?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://lockin-pwa.pages.dev)
[![Hosting](https://img.shields.io/badge/Hosting-%240%2Fmonth-10B981?style=for-the-badge&logo=cloudflare&logoColor=white)](./apps/ai-router/wrangler.toml)
[![Next.js](https://img.shields.io/badge/Next.js-16-0A0A0A?style=for-the-badge&logo=nextdotjs&logoColor=white)](./apps/web)
[![Cloudflare D1](https://img.shields.io/badge/Cloudflare_D1-Zero_Pause-38BDF8?style=for-the-badge&logo=cloudflare&logoColor=white)](./apps/ai-router/schema.sql)
[![Offline First](https://img.shields.io/badge/Dexie.js-IndexedDB_UUIDv7-A855F7?style=for-the-badge)](./apps/web/src/lib/db.ts)
[![Privacy](https://img.shields.io/badge/Vault-AES--GCM_Local_Only-F43F5E?style=for-the-badge)](./apps/web/src/lib/crypto-vault.ts)
[![Tests](https://img.shields.io/badge/Tests-91%2F91_Passing-10B981?style=for-the-badge&logo=vitest&logoColor=white)](./apps)

<br />

**Serious lifting meets multi-view AI nutrition meets RPG muscle ranks — shipped as an installable Android & iOS PWA at \$0/month.**

[Live App](https://lockin-pwa.pages.dev) · [Muscle Ranks](#-gamified-physique-ranks) · [AI Router](#-2d-key--model-ai-router) · [Multi-View Nutrition](#-multi-view-nutrition--regional-dish-engine) · [Safeguards](#-built-in-gym--real-life-safeguards) · [Deploy Free](#-0month-deployment)

</div>

---

## 🎮 Gamified Physique Ranks

<img src="./docs/rank-tiers.svg" alt="LOCKIN Gamified Muscle Rank System — F to S+ tiers" width="100%" />

Dedicated **Ranks** tab featuring an interactive **Male / Female real-anatomy Front & Back SVG** tracking **19 distinct muscle groups** — including **Upper / Mid / Lower Chest**, **Front / Side / Rear Delts**, **Lats / Upper / Lower Back / Traps**, **Biceps / Triceps / Forearms**, **Quads / Hamstrings / Glutes / Adductors / Calves**, and **Abs**.

- **Bodyweight-Normalized Tiers (`F → S+`):** Scores each muscle using sex- and bodyweight-adjusted estimated 1RM plus hypertrophy volume, separating measured performance from estimated/limited data.
- **Dual Mode Body Map:** Switch between **Rank Tiers (`F → S+`)** and **Recovery Readiness (`0–100%`)**.
- **Monthly 19-Muscle Re-Evaluation:** Unlocks dynamically when your recent sessions meet your pace (`weekly_goal_workouts × 4`, clamped `8–24`). Covers all **19 muscles** across 3 practical days (**Day A** Push & Core `7` · **Day B** Pull & Arms `6` · **Day C** Legs & Lower Back `6`) with live `X / 19 tested` tracking.
- **Editable Lifts & Transparent Methodology:** Adjust starting calibration lifts directly, see symmetry/balance scores (`0–100`) and weak-link spotlights, and unlock **22 deterministic pre-defined badges** (earned strictly from real logs — zero fake unlocks, zero AI-generated emblems).

---

## 🏗️ \$0/Month Edge Architecture

<img src="./docs/architecture.svg" alt="LOCKIN Architecture Diagram" width="100%" />

### Live Endpoints
| Service | URL | Stack |
| :--- | :--- | :--- |
| **Web PWA** | https://lockin-pwa.pages.dev | Cloudflare Pages · Next.js 16 static export + Serwist `/sw.js` |
| **API & AI Router** | https://lockin-api.spect3rum.workers.dev | Cloudflare Worker · D1 · Workers AI (`GET /api/health`) |

### Navigation — 5 Tabs + Contextual Quick-Action Button
| Slot | Screen | Highlights |
| :--- | :--- | :--- |
| **Today** | Command Center | Interactive calorie ring & macro summary, **Goal Focus** modal (6 multi-selectable goals with dynamic workouts), **`+250ml` Water** & Creatine controls, weekly activity indicators (completed / away / missed), **Trophy `X/22` badges**, meal history with 1-tap **slot switching** & `100%/75%/50%` scaling, Calendar jump picker, Pending AI retry queue |
| **Train** | Gym Floor | Dynamic split builder (supports custom splits like *Arms · Chest/Shoulders · Back/Rear Delts · Legs*), session **plan analysis**, **Recovery Heatmap**, **910+ ExerciseDB Library**, previous-session lift history |
| **Ranks** | RPG Body Map | Interactive 19-muscle Front/Back anatomy SVG (`F → S+` tiers & recovery readiness), weak links, editable rank calibration, monthly re-evaluation |
| **Progress** | Analytics & Vault | Empty-state-safe charts (won't fake a curve from 1 point), strength & bodyweight trends, weekly sets/volume, **Sunday Adaptive TDEE**, outlier weigh-in toggles, **AES-GCM encrypted `.lockin` photo vault** |
| **Profile** | Account & Settings | Height/age/activity/goal rate, dietary preferences (`non-veg / eggetarian / veg / vegan` + allergies), **dark/light theme toggle**, **Hide Exact Calories** mode, **meal-time & water reminder controls**, CSV/JSON export, **Delete Account / Reset Data**, PWA install steps |
| **FAB** | Quick Action | Contextual button: **Start workout** on Train; **Add** (`Photo Scan`, `Quick Text`, `Barcode / Label`, `Search`, `Staples`, `Start Workout`) elsewhere |

---

## 🧭 Sign-In & Onboarding Flow

1. **Account First (Zero-Email D1 Auth):** Sign in or create a simple **username + password** backed by Cloudflare D1 (salted PBKDF2-SHA256 + HS256 JWT). If offline mid-workout with an expired token, Dexie keeps logging locally without kicking you out.
2. **Goal, Sex & Identity:** Select sex (for anatomy vector & strength benchmarks), units (`kg`/`lb`), goal, and goal rate — or **Skip Setup — Start Logging** right on screen one.
3. **Body Stats & Targets:** Weight, height, age, activity level → live Mifflin-St Jeor TDEE & macro targets.
4. **Custom Split & Calibration:** Pick or build your own split, choose equipment & injuries, and calibrate lifts you actually perform (no forced bench/deadlift assumptions) or import **Hevy / Strong CSV** best sets.
5. **Meal Times & Reminders:** Set your usual meal times to power **dynamic meal-slot inference**, missed-meal reminders, and 4 evenly spaced hydration nudges across your waking meal window.

---

## ⚡ Pure Cloudflare Stack (Zero Supabase, Zero Auto-Pause)

- **Cloudflare Pages:** Static offline-first Next.js 16 + Serwist PWA (`apps/web/out`).
- **Cloudflare Workers:** Unified API hosting Auth (`/api/auth/*`), 8-table LWW D1 Sync (`/api/sync/*`), and the 2D `Key × Model` AI Router (`/api/*`).
- **Cloudflare D1:** `users_profile`, `exercises`, `routines`, `workout_sessions`, `workout_sets`, `meal_logs`, `meal_items`, and `body_metrics` synced seamlessly alongside cooldowns, per-user daily caps, and auth IP throttling — **~1–5ms latency, never pauses**.
- **Cloudflare Workers AI:** Built-in fallback for vision (`@cf/meta/llama-3.2-11b-vision-instruct`) and text (`@cf/meta/llama-3.1-8b-instruct`).
- **Production API Fallback:** `apps/web` defaults production builds to `https://lockin-api.spect3rum.workers.dev` (overridable via `NEXT_PUBLIC_AI_ROUTER_URL` or `localStorage`), preventing silent `API_NOT_CONFIGURED` regressions if `.env.production` is omitted.

---

## 🔀 2D `Key × Model` AI Router (Gemini Primary)

Every request traverses a **3-tuple slot `(providerId, keyIdx, modelId)`** with **two-level cooldown scoping** (model-level `429` RPD vs. 24h key-level `401/403` quarantine) and **split vision vs. text quotas** so photo scans never starve quick text logging.

```mermaid
sequenceDiagram
    autonumber
    participant App as PWA Client
    participant GW as Cloudflare Worker
    participant D1 as D1 Cooldowns
    participant P1 as Primary (Google Gemini)
    participant P2 as Next Model / Provider

    App->>GW: POST /api/analyze-meal (Bearer JWT, 1 or 2 WebP views)
    GW->>GW: Verify JWT (exp/aud/sub/iss) + Atomic Daily Cap
    GW->>D1: Check key-wide (p:k:*) & slot (p:k:m) cooldowns
    GW->>P1: Try model[0] round-robin keyIdx
    alt 429 Daily RPD (model-scoped)
        P1-->>GW: Quota hit
        GW->>D1: Cooldown p:k:model[0] until next midnight (PT/IST/UTC)
        GW->>P2: Step down to model[1] on SAME key
    else 401 / 403 Auth Failure
        P1-->>GW: Revoked key
        GW->>D1: Quarantine p:k:* for 24h + log ai_alerts row
        GW->>P2: Skip key k -> next key/provider
    else 200 OK
        P1-->>GW: Structured JSON
        GW->>GW: Strip fences + Zod validate + Nutrition math & multi-view fusion
        GW-->>App: Itemized foods, prep methods, oil accounting & ranges
    end
```

### Provider Waterfall & Daily Caps
| Route Bucket | Priority Order | Per-User Cap |
| :--- | :--- | :---: |
| **Vision** (`/api/analyze-meal`, `/api/identify-machine`, `/api/ocr-label`) | **Google Gemini** (`gemini-3.5-flash-lite → 3.1-flash-lite → 3.8-flash`, PT) → **Groq** (`qwen/qwen3.8-27b`, UTC) → **NVIDIA NIM** (`nvidia/nemotron-3.5-super-vl-120b-a12b`, UTC) → **OpenRouter** (`nvidia/nemotron-3.5-super-vl:free → openrouter/free`, UTC) → **Workers AI** (`@cf/meta/llama-3.2-11b-vision-instruct`, UTC) | `8 / day` *(2 angles = 1 request)* |
| **Quick Meal Text** (`/api/parse-meal-text`) | Shared text ladder below (separate bucket from photos!) | `25 / day` |
| **Coach / Corrections** (`/api/coach-live`, `/api/correct-meal`, `/api/fill-macros`) | **Google Gemini** (`gemini-3.5-flash-lite → 3.1-flash-lite → 3.8-flash`, PT) → **Groq** (`qwen/qwen3.8-27b → openai/gpt-oss-120b → openai/gpt-oss-20b`, UTC) → **NVIDIA NIM** (`nvidia/nemotron-3.5-lightning-30b-a3b → qwen/qwen4-35b-a3b`, UTC) → **Vaaya** (`gpt-oss-120b → deepseek-v4.1-flash → gemma-4-26b`, IST) → **OpenRouter** (`openrouter/free`, UTC) → **Workers AI** (`@cf/meta/llama-3.1-8b-instruct`, UTC) | `20 / day` |
| **Visuals** (`/api/generate-visual`) | Workers AI (`flux-1-schnell`) with SHA-256 local cache | `3 / day` |

### Auth & Security Hardening
- **Timing-safe login:** Unknown usernames execute a dummy 100k-iteration PBKDF2 hash (`DUMMY_PASSWORD_SALT_B64` / `DUMMY_PASSWORD_HASH_B64`) so response timing doesn't leak whether an account exists.
- **Per-IP D1 throttling:** Sliding-window limits on `/api/auth/register` (`10/hr`) and `/api/auth/login` (`20/15m`) returning `429` + `Retry-After`.
- **Atomic daily caps:** Single upsert check prevents concurrent burst races from bypassing daily AI quotas.
- **JWT checks:** Signature, `exp`, `aud`, `iss`, and `sub` verified on every protected route.

---

## 🍽️ Multi-View Nutrition & Regional Dish Engine

- **Dual-Image Reconciliation ([`multi-view.ts`](./apps/ai-router/src/multi-view.ts)):** Send up to **2 angles of the same meal in 1 request**. Matches identical items across angles using synonym-safe matching (without merging distinct proteins), checks `is_same_plate`, tracks `source_views`, preserves user-confirmed weights, and merges overlapping weights via **inverse-variance fusion** — never double-counting two photos of one plate.
- **Item-Specific Prep & Oil Accounting ([`food-db.ts`](./apps/ai-router/src/food-db.ts), [`nutrition-math.ts`](./apps/ai-router/src/nutrition-math.ts)):** Supports `boiled`, `steamed`, `air_fried`, `deep_fried`, `pan_fried`, `grilled`, `roasted`, `baked`, `dum_cooked`, `layered_dum`, `tempered_tadka`, and `slow_cooked_gravy` per individual item — with contradiction guards (never pairs `boiled`/`steamed` with `absorbed_frying`), separate natural/packaged/absorbed oil tracking, and explicit fallback flags.
- **Regional Indian Dishes & Biryani Eyeball Presets:** Decomposes mutton, chicken, egg, fish/prawns, and paneer biryani instead of mapping to generic fried rice. In [MealReviewSheet](./apps/web/src/components/MealReviewSheet.tsx), adjust plate balance with eyeball pills (**Mostly rice · Balanced · Extra \<protein\>**) that swap rice for protein inside the same plate size, plus an optional **Fine-tune** slider.
- **Smart Meal-Slot Inference ([`reminders.ts`](./apps/web/src/lib/reminders.ts)):** Picks the default slot (`breakfast / lunch / dinner / snack / pre_workout / post_workout`) dynamically from your configured `meal_times` and already-logged meals (e.g., logging at 3:50 PM without lunch yet defaults to **Lunch**, not Snack). Reassign any meal slot in 1 tap both during review and inside expanded meal cards on **Today**.
- **Separate Camera & Library Pickers + 3 Image Modes:** Auto-detects `plate_photo`, `nutrition_label`, and `order_screenshot`, gracefully rejects non-food photos (`is_food: false`), adds opaque-drink disambiguation chips, explicit `(cooked)` / `(raw/dry)` toggles, leftover scaling (`100% / 75% / 50%`), barcode lookup (`html5-qrcode` → Open Food Facts → USDA FDC → Label OCR), and a **Discard** button.

---

## 🛡️ Built-In Gym & Real-Life Safeguards

- **Dynamic Training Engines (Zero Static Picking):**
  - **Goal-based workouts ([`training-goals.ts`](./apps/web/src/lib/training-goals.ts)):** Scores lifts by real user frequency, equipment preference, compound/unilateral biomechanics, live muscle readiness, and weakest ranked muscles — ordering days freshest-first.
  - **Goal-adaptive progression ([`progression.ts`](./apps/web/src/lib/progression.ts)):** Dynamic rep ceilings from active goals, smaller jumps (`1.25 kg` / `2.5 lb`) for isolation lifts vs. compounds (`2.5 kg` / `5 lb`), and 2-session plateau detection.
  - **Hydration engine ([`reminders.ts`](./apps/web/src/lib/reminders.ts)):** Default target from bodyweight & activity (`~35 ml/kg + bonus`) with 4 reminders spaced across your own meal window.
- **Gym-Floor Reality:** Forgotten active session prompt (>2h idle, releases Wake Lock), sanity checks (`>500 kg`, `>100 reps`, `>2.5×` previous best), dynamic PR recomputation on edit/delete, 4 exercise metric schemas (`weight_reps`, `reps_only`, `duration_sec`, `weight_duration`), mid-exercise **Swap Remaining Sets**, editable workout timestamps, 0-rep / Spotted logging, `per hand / per arm / per leg` cues, pinned pulley/machine notes, 10/15/20 kg bar toggle, plain-English **RIR/RPE** & **Volume** `?` tooltips, tap **`Finish`** confirmation with newly unlocked badges, and 5-second **Undo** on set/exercise deletes.
- **Consistency & Psychology:** Weekly Goal Streaks (with **Pause / Sick / Away Mode**), outlier/creatine/high-sodium weigh-in tags excluded from the 7-day EMA, automatic adaptive window reset when changing goals, `<60%` incomplete-day / Fasting Day protection, duplicate-meal 5-minute guard, adherence-neutral copy, and optional **Hide Exact Calories** mode.
- **Device & Privacy Guards:** Incognito/private browsing warning, `BroadcastChannel` multi-tab sync + `visibilitychange` delta pulls, local logical-date stamping across timezones, **AES-GCM encrypted local-only progress photos** with **`.lockin` vault export/restore** (monthly reminder), JSON + workouts CSV export, and 1-tap Delete Account / Wipe Data.

---

## 🎨 Glassmorphic Theme Tokens

OLED dark default with a crisp light-mode toggle inside **Settings** (no muddy gradients; subtle translucent glass cards with crisp hairline borders):

| Token | Dark (Default) | Light | Role |
| :--- | :---: | :---: | :--- |
| Canvas | `#000000` | `#eef0f5` | Pure OLED black / clean slate canvas |
| Glass Surface | `rgba(24,24,28,0.56)` | `rgba(255,255,255,0.66)` | Translucent cards & sheets |
| Emerald Accent | `#34d399` | `#059669` | Completed sets, protein, Rank C |
| Blue | `#60a5fa` | `#2563eb` | Water, carbs, recovery highlights |
| Amber | `#fbbf24` | `#d97706` | Warnings, over-target, fat, Rank A |
| Red | `#f87171` | `#dc2626` | Destructive actions & alerts |

---

## 🗺️ Current Gaps & Roadmap

Being transparent about what isn't built yet:
- [ ] **Closed-app Web Push:** `sw.ts` already handles `push` / `notificationclick`, and foreground alerts work while open — adding VAPID keys + `pushManager.subscribe` + Cloudflare Cron will enable reminders when the app is closed.
- [ ] **Account recovery & silent JWT refresh:** Password change, forgot-password flow, optional OAuth, and silent token refresh (tokens currently expire after `30d`).
- [ ] **Deeper post-log editing:** Reopen saved meals to edit items/grams/macros, 5-second Undo on meal removal, edit/delete completed past workouts, and `-250ml` water adjustment.
- [ ] **Offline JSON restore & E2E tests:** Re-import exported JSON backups on a new device without signing in, plus Playwright browser smoke tests (camera/library pickers, install banner, offline reload).
- [ ] **Preview-origin CORS:** `ALLOWED_ORIGINS` currently allowlists `https://lockin-pwa.pages.dev` and `http://localhost:3000` only.

---

## 🚀 Quick Start & Verification

```bash
pnpm install

# Run all 91 unit tests (53 web across 12 files + 38 AI router across 7 files)
pnpm test

# Typecheck both packages
pnpm typecheck

# Build static offline-first PWA bundle (apps/web/out + Serwist /sw.js)
pnpm build:web
```

<details>
<summary><b>📦 Full \$0/Month Production Deployment Steps</b></summary>

### 1. Cloudflare Worker + D1 (Auth + Sync + 2D AI Router)
> Note: Wrangler 4.x requires **Node.js `>= 22.19.0`**. Always pass `--config apps/ai-router/wrangler.toml` when running from the repo root.

```bash
npx wrangler d1 create lockin-db
# Paste returned database_id into apps/ai-router/wrangler.toml
npx wrangler d1 execute lockin-db --remote --file=./apps/ai-router/schema.sql --config apps/ai-router/wrangler.toml

# Set required Worker secrets (never commit keys!)
npx wrangler secret put JWT_SECRET --config apps/ai-router/wrangler.toml
npx wrangler secret put GEMINI_KEYS --config apps/ai-router/wrangler.toml
npx wrangler secret put GROQ_KEYS --config apps/ai-router/wrangler.toml
npx wrangler secret put NVIDIA_KEYS --config apps/ai-router/wrangler.toml
npx wrangler secret put VAAYA_KEYS --config apps/ai-router/wrangler.toml
npx wrangler secret put OPENROUTER_KEYS --config apps/ai-router/wrangler.toml
npx wrangler secret put ADMIN_TOKEN --config apps/ai-router/wrangler.toml

npx wrangler deploy --config apps/ai-router/wrangler.toml
```

### 2. Frontend PWA on Cloudflare Pages
```bash
pnpm build:web
npx wrangler pages deploy apps/web/out --project-name=lockin-pwa --branch=main
```
- **Public env vars (zero secrets!):**
  - `NEXT_PUBLIC_AI_ROUTER_URL` *(defaults in production builds to `https://lockin-api.spect3rum.workers.dev`)*
  - `NEXT_PUBLIC_USDA_FDC_API_KEY` *(optional, defaults to `DEMO_KEY`)*

</details>
