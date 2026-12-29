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

CREATE TABLE IF NOT EXISTS push_sent_log (
  dedup_key TEXT PRIMARY KEY,
  sent_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_sent_at ON push_sent_log(sent_at_ms);
