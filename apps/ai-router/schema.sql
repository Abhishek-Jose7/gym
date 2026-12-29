-- LOCKIN Unified Cloudflare D1 Schema (Zero Supabase, Zero Auto-Pause!)
-- Free tier: 5M reads/day, 100K writes/day, 5 GB storage, ~1-5ms edge latency.
-- Apply with: wrangler d1 execute lockin-ai-state --remote --file=./schema.sql

-- ============================================================================
-- 1. ACCOUNTS (Zero-email Username + Salted PBKDF2-SHA256 Password Auth)
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

-- ============================================================================
-- 2. ZERO-PAUSE USER DATA SYNC (All 8 Tables, Server-Side LWW)
-- Encrypted progress photos & meal photo blobs NEVER leave the user's device.
-- ============================================================================
CREATE TABLE IF NOT EXISTS sync_records (
  user_id TEXT NOT NULL,
  table_name TEXT NOT NULL CHECK (
    table_name IN (
      'users_profile',
      'exercises',
      'routines',
      'workout_sessions',
      'workout_sets',
      'meal_logs',
      'meal_items',
      'body_metrics'
    )
  ),
  id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (user_id, table_name, id)
);

CREATE INDEX IF NOT EXISTS idx_sync_records_user_cursor
  ON sync_records(user_id, updated_at, table_name, id);

CREATE INDEX IF NOT EXISTS idx_sync_records_user_table_updated
  ON sync_records(user_id, table_name, updated_at);

-- ============================================================================
-- 3. 2D AI ROUTER COOLDOWNS, ALERTS & PER-USER RATE LIMITS
-- ============================================================================
CREATE TABLE IF NOT EXISTS ai_cooldowns (
  slot_key TEXT PRIMARY KEY,
  until_ms INTEGER NOT NULL,
  reason TEXT NOT NULL,
  updated_at_ms INTEGER NOT NULL DEFAULT (CAST(unixepoch('subsec') * 1000 AS INTEGER))
);

CREATE INDEX IF NOT EXISTS idx_ai_cooldowns_until ON ai_cooldowns(until_ms);

CREATE TABLE IF NOT EXISTS ai_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slot_key TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('warn', 'critical')),
  code TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_alerts_created ON ai_alerts(created_at_ms DESC);

CREATE TABLE IF NOT EXISTS user_daily_usage (
  user_id TEXT NOT NULL,
  logical_date TEXT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('meal_scan', 'meal_text', 'coach_live', 'visual_gen')),
  count INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (user_id, logical_date, bucket)
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_end_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_attempts_window
  ON auth_attempts(window_end_ms);

CREATE TABLE IF NOT EXISTS routing_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  key_idx INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_routing_events_created ON routing_events(created_at_ms DESC);

-- ============================================================================
-- 4. CLOSED-APP WEB PUSH SUBSCRIPTIONS & DEDUP LOG (VAPID + 15-min Cron)
-- ============================================================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  tz_offset_min INTEGER NOT NULL DEFAULT 0,
  meal_times_json TEXT NOT NULL DEFAULT '[]',
  meal_reminders_enabled INTEGER NOT NULL DEFAULT 0,
  water_reminders_enabled INTEGER NOT NULL DEFAULT 0,
  water_goal_ml INTEGER NOT NULL DEFAULT 3000,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);

CREATE INDEX IF NOT EXISTS idx_push_subs_active_ep
  ON push_subscriptions(endpoint)
  WHERE meal_reminders_enabled = 1 OR water_reminders_enabled = 1;

CREATE TABLE IF NOT EXISTS push_sent_log (
  dedup_key TEXT PRIMARY KEY,
  sent_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_sent_at ON push_sent_log(sent_at_ms);
