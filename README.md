<div align="center">

<img src="./docs/hero-banner.svg" alt="LOCKIN v2.0 — Offline-First Hypertrophy, AI Spotter & Snap-to-Macro PWA" width="100%" />

<br />

[![Hosting](https://img.shields.io/badge/Hosting-%240%2Fmonth-10B981?style=for-the-badge&logo=cloudflare&logoColor=white)](./apps/ai-router/wrangler.toml)
[![Next.js](https://img.shields.io/badge/Next.js-16-0A0A0A?style=for-the-badge&logo=nextdotjs&logoColor=white)](./apps/web)
[![Cloudflare D1](https://img.shields.io/badge/Cloudflare_D1-Zero_Pause-38BDF8?style=for-the-badge&logo=cloudflare&logoColor=white)](./apps/ai-router/schema.sql)
[![Offline First](https://img.shields.io/badge/Dexie.js-IndexedDB_UUIDv7-A855F7?style=for-the-badge)](./apps/web/src/lib/db.ts)
[![Privacy](https://img.shields.io/badge/Vault-AES--GCM_Local_Only-F43F5E?style=for-the-badge)](./apps/web/src/lib/crypto-vault.ts)
[![Tests](https://img.shields.io/badge/Tests-Vitest_Passing-10B981?style=for-the-badge&logo=vitest&logoColor=white)](./apps)

<br />

**Serious lifting meets zero-friction AI macros meets RPG muscle ranks — shipped as an installable Android & iOS PWA at \$0/month.**

[Features](#-core-features) · [Muscle Ranks](#-gamified-physique-ranks) · [Onboarding & Calibration](#-onboarding--existing-lifter-calibration) · [AI Router](#-2d-key--model-ai-router) · [Deploy Free](#-0month-deployment)

</div>

---

## 🎮 Gamified Physique Ranks

<img src="./docs/rank-tiers.svg" alt="LOCKIN Gamified Muscle Rank System — F to S+ tiers" width="100%" />

Dedicated **Ranks** tab featuring an interactive **Front & Back Human Body SVG** that levels up all **17 muscle groups** individually from **`F` (Novice)** through **`S+` (Apex)** using **bodyweight-normalized Estimated 1RM** + **effective hypertrophy volume XP**.

- **Dual Mode Body Map:** Toggle between **Rank Tiers (`F → S+`)** and **Recovery Readiness (`0–100%`)**.
- **RPG Stat Card:** Tap any muscle to see your best lift, `e1RM / BW` ratio, exact target weight needed for the next letter rank, weekly sets, and a 1-tap **`Train →`** filter into the Exercise Library.
- **Symmetry & Weak Links:** Live Symmetry Score (`0–100`), Push/Pull & Upper/Lower balance ratios, Strongest vs. Weak-Link spotlight, and unlockable badges (*C-Rank Club*, *No Weak Links*, *Golden Ratio*, *S-Rank Aura*, *Apex Physique*).
- **Cold-Start Preview:** Hit **`Preview`** in the Ranks header to inspect a full sample physique across `E → S+` tiers without touching your real local data.

---

## 🏗️ \$0/Month Edge Architecture

<img src="./docs/architecture.svg" alt="LOCKIN Architecture Diagram" width="100%" />

### Navigation — Symmetrical 4 Tabs + Center Quick-Action FAB

| Slot | Screen | Highlights |
| :--- | :--- | :--- |
| **Today** | Command Center | 100%-capped calorie ring (turns neutral amber on overage), protein bar, 1-tap Water / Creatine / Weigh-in chips, Today's Split hero CTA, Saved Staples strip, Pending AI Scan retry chips |
| **Train** | Gym Floor | **Routines** (PPL, Upper/Lower, Full Body, mesocycle week tracker, deload toggle) · **Recovery Heatmap** · **910+ ExerciseDB Library** with cached `flux-1-schnell` AI icons |
| **`+` FAB** | Quick Action | Thumb-reachable sheet: **Snap Meal Photo** · **Scan Barcode / Quick Text** · **Start Workout** |
| **Ranks** | RPG Body Map | Interactive Front/Back Human Body showing **`F → S+`** ranks, symmetry score, weak-link spotlight, badges |
| **Progress** | Analytics & Vault | Recharts e1RM curves, weekly sets vs. **10–20 target band**, 7-day EMA weight curve, Sunday Adaptive TDEE check-in, 52-week streak heatmap, **AES-GCM local-only Progress Vault** |

---

## 🧭 Onboarding & Existing-Lifter Calibration

5-step OLED onboarding wizard (with iOS Safari *Install to Home Screen* gate when opened in a browser tab):
1. **Goal & Identity:** Cut / Recomp / Lean Bulk / Maintain, `kg`/`lb`, and **Male/Female** real human anatomy vector selection.
2. **Body Stats & Targets:** Weight, height, age, activity level → live Mifflin-St Jeor TDEE & macro preview.
3. **Strength Calibration (Skip or Enter):** Already go to the gym? Enter working `Weight × Reps` for Bench, Squat, Deadlift/RDL, Lat Pulldown, and OHP (with live starting Rank preview) **or import your Hevy / Strong CSV** so your Ranks tab lights up with your real `D → S+` tiers on Day 1.
4. **Gym Setup & Safety:** Starting split (`PPL` / `Upper/Lower` / `Full Body`), equipment profile, and soreness/injury tags.
5. **Cloud Sync (Optional, Zero Emails):** Create a simple **username + password** on **Cloudflare D1** (salted PBKDF2-SHA256 + HS256 JWT) — or stay 100% local-only offline.

---

## ⚡ Pure Cloudflare Stack (Zero Supabase, Zero Auto-Pause)

Everything runs inside **one Cloudflare account** at **\$0/month**:
- **Cloudflare Pages:** Static offline-first Next.js 16 + Serwist PWA (`apps/web/out`).
- **Cloudflare Workers:** Unified API hosting Auth (`/api/auth/*`), LWW Sync (`/api/sync/*`), and the 2D Key × Model AI Router (`/api/*`).
- **Cloudflare D1:** **5 GB storage · 5M reads/day · 100K writes/day · ~1–5ms latency · never pauses**.
- **Cloudflare Workers AI:** `@cf/black-forest-labs/flux-1-schnell` + `qwen3.8-27b` fallback (`10K neurons/day` free).
- **Local Rest Timer Alerts only:** No email servers, no remote push backend — just optional browser notification alerts when your rest timer completes.

---

## 🔀 2D `Key × Model` AI Router

Every request traverses a **3-tuple slot `(providerId, keyIdx, modelId)`** with **two-level cooldown scoping** so exhausting one model's daily cap never kills healthy sibling models on the same key:

```mermaid
sequenceDiagram
    autonumber
    participant App as PWA Client
    participant GW as Cloudflare Worker
    participant D1 as D1 Cooldowns
    participant P1 as Primary (e.g. Google / Groq)
    participant P2 as Next Model / Provider

    App->>GW: POST /api/analyze-meal (Bearer JWT, ≤80KB WebP)
    GW->>GW: Verify JWT (exp/aud/sub) + Per-User Daily Cap
    GW->>D1: Check key-wide (p:k:*) & slot (p:k:m) cooldowns
    GW->>P1: Try model[0] with round-robin keyIdx (timeout 14s)
    alt 429 Daily RPD (model-scoped)
        P1-->>GW: Daily quota hit
        GW->>D1: Cooldown p:k:model[0] until next midnight (PT/IST/UTC)
        GW->>P2: Step down to model[1] on SAME key!
    else 401 / 403 Auth or ToS Ban
        P1-->>GW: Revoked key
        GW->>D1: Quarantine p:k:* for 24h + write ai_alerts row
        GW->>P2: Skip all models on key k -> next key/provider
    else 200 OK (fenced or raw JSON)
        P1-->>GW: Meal JSON
        GW->>GW: Strip markdown fences + Zod validate
        GW-->>App: Decomposed macros + hidden-oil line item
    end
```

### Provider Waterfall Matrix

| Endpoint | Routing Priority | Guardrails |
| :--- | :--- | :--- |
| **`POST /api/analyze-meal`** | Google AI Studio (`gemini-3.8-flash → 3.6-flash → 3.5-flash-lite`, **PT**) → NVIDIA NIM (`nemotron-3.5-super-vl-120b-a12b`) → OpenRouter (`:free` VL ladder) → Groq (`llama-4-maverick → scout`) | ≤200 KB base64 WebP · Zod strict · `12/day` per user |
| **`POST /api/coach-live`** | Groq (`gpt-oss-20b → qwen3.8-27b`, **UTC**) → Vaaya (`gpt-oss-120b → deepseek-v4.1-flash → gemma-4-26b`, **IST**) → NVIDIA NIM → Google (`3.5-flash-lite`) → Workers AI (`qwen3.8-27b`) → OpenRouter (`openrouter/free`) | Prompt `<1,000 tokens` · max `220` output tokens · `20/day` per user |
| **`POST /api/generate-visual`** | Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell`, 4 steps) | SHA-256 local cache · `3/day` per user |

---

## ✨ Core Features

- **Offline-First Workout Logger:** Minimizable full-screen active workout sheet → sticky mini-bar with live countdown; ghost rows (`Last: 60kg × 10`), `W/N/D/F/M` tags, RIR, superset auto-rest suppression, `Per Hand` unilateral badge, `bodyweight`/`weighted_bw`/inverse `assisted` math, metric/imperial plate calculator, and timestamp-anchored rest timers + Screen Wake Lock + Web Audio chime fallback for iOS.
- **Two-Stage Real-Time AI Spotter:** Stage 1 runs locally in **0ms / \$0** (Junk Volume ≥ 10 sets, Redundant Movement Plane, ≥30% Acute Fatigue Drop-off, Split Drift/Neglect with Freestyle inference, Deload suppression, Injury caution) and hooks seamlessly into Stage 2 LLM swaps with 1-tap **`[Swap Exercise]`**.
- **Snap-to-Macro Vision & Grounded Nutrition:** Offscreen canvas WebP compression (`≤768px`, ~40–80 KB), context hints, mandatory **Hidden Calorie Check** with 1-tap chips (*Air-Fried / None*, *Home-Cooked*, *Restaurant / Oily*), `0.25×–2.0×` portion slider, text-correction bar, `00:00–03:59` late-night date prompt, barcode scanner (`html5-qrcode`) → Open Food Facts → USDA FDC → Nutrition Facts Label OCR fallback, deep-copy saved staples, and offline `"Pending AI Scan"` queue.
- **Sunday Adaptive TDEE Engine:** Compares 7-day EMA weight (`α = 0.25`) vs. 7-day calorie intake for `±50..±150 kcal` nudges — guarded strictly by **≥4 weigh-ins AND ≥5 complete nutrition days (≥60% target)**.
- **Private Encrypted Progress Vault:** Body progress photos are encrypted client-side with **Web Crypto AES-GCM** and stored solely in IndexedDB — never synced to D1/Supabase or sent to any AI API.

---

## 🎨 OLED Design Tokens

| Token | Value | Role |
| :--- | :---: | :--- |
| Canvas | `![#0A0A0A](https://placehold.co/14x14/0A0A0A/0A0A0A.png) #0A0A0A` | Pure OLED black background |
| Elevated Card | `![#141416](https://placehold.co/14x14/141416/141416.png) #141416` | Primary surface & sheets |
| Hairline Border | `![#242428](https://placehold.co/14x14/242428/242428.png) #242428` | `1px` crisp dividers |
| Emerald Accent | `![#10B981](https://placehold.co/14x14/10B981/10B981.png) #10B981` | Completed sets, protein, Rank C |
| Amber Alert | `![#F59E0B](https://placehold.co/14x14/F59E0B/F59E0B.png) #F59E0B` | AI Spotter alerts, over-kcal, Rank A |
| Crimson Elite | `![#F43F5E](https://placehold.co/14x14/F43F5E/F43F5E.png) #F43F5E` | Rank S (Elite) glow & private vault lock |

---

## 🚀 Quick Start & Verification

```bash
pnpm install

# Run all unit tests (AI router + D1 sync + fatigue + ranks + TDEE + vault)
pnpm test

# Typecheck both packages
pnpm typecheck

# Build static offline-first PWA bundle (apps/web/out + Serwist /sw.js)
pnpm build:web
```

<details>
<summary><b>📦 Full \$0/Month Production Deployment Steps</b></summary>

### 1. Cloudflare Worker + D1 (Auth + Sync + 2D AI Router)
> Note: Wrangler 4.x requires **Node.js `>= 22.19.0`**.

```bash
cd apps/ai-router
npx wrangler d1 create lockin-db
# Paste returned database_id into apps/ai-router/wrangler.toml
npx wrangler d1 execute lockin-db --remote --file=./schema.sql

# Set required Worker secrets
npx wrangler secret put JWT_SECRET       # Random 32+ char secret for HS256 JWTs
npx wrangler secret put GEMINI_KEYS      # JSON array or comma-separated keys
npx wrangler secret put GROQ_KEYS
npx wrangler secret put NVIDIA_KEYS
npx wrangler secret put VAAYA_KEYS
npx wrangler secret put OPENROUTER_KEYS
npx wrangler secret put ADMIN_TOKEN

npx wrangler deploy
```

### 2. Frontend PWA on Cloudflare Pages (or Vercel Hobby)
- **Build command:** `pnpm build:web`
- **Output directory:** `apps/web/out`
- **Public env vars (zero secrets!):**
  - `NEXT_PUBLIC_AI_ROUTER_URL` *(your deployed `https://lockin-api.<subdomain>.workers.dev` URL)*
  - `NEXT_PUBLIC_USDA_FDC_API_KEY` *(optional, defaults to `DEMO_KEY`)*

</details>
