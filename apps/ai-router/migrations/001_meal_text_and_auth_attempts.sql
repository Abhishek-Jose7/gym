-- Non-destructive migration: add 'meal_text' bucket + auth_attempts table
CREATE TABLE IF NOT EXISTS user_daily_usage_new (
  user_id TEXT NOT NULL,
  logical_date TEXT NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('meal_scan', 'meal_text', 'coach_live', 'visual_gen')),
  count INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (user_id, logical_date, bucket)
);

INSERT OR IGNORE INTO user_daily_usage_new (user_id, logical_date, bucket, count, updated_at_ms)
SELECT user_id, logical_date, bucket, count, updated_at_ms FROM user_daily_usage;

DROP TABLE user_daily_usage;
ALTER TABLE user_daily_usage_new RENAME TO user_daily_usage;

CREATE TABLE IF NOT EXISTS auth_attempts (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_end_ms INTEGER NOT NULL
);
