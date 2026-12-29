-- Migration 003: Scale & Query Optimization Indexes
-- Keeps sync_records at 2 secondary indexes (replaces narrow idx_sync_records_user_updated)

DROP INDEX IF EXISTS idx_sync_records_user_updated;

-- Zero-sort cursor pagination for GET /api/sync/pull
CREATE INDEX IF NOT EXISTS idx_sync_records_user_cursor
  ON sync_records(user_id, updated_at, table_name, id);

-- Push cron 48h lookup covering meal_logs & body_metrics while skipping workout_sets
CREATE INDEX IF NOT EXISTS idx_sync_records_user_table_updated
  ON sync_records(user_id, table_name, updated_at);

-- Fast hourly prune of expired IP auth-throttle windows
CREATE INDEX IF NOT EXISTS idx_auth_attempts_window
  ON auth_attempts(window_end_ms);

-- Partial index for keyset pagination over active push subscribers only
CREATE INDEX IF NOT EXISTS idx_push_subs_active_ep
  ON push_subscriptions(endpoint)
  WHERE meal_reminders_enabled = 1 OR water_reminders_enabled = 1;
