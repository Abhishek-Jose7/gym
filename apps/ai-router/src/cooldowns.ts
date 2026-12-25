export interface CooldownRecord {
  slotKey: string; // "provider:keyIdx:modelId" OR "provider:keyIdx:*"
  untilMs: number;
  reason: string;
}

export interface AlertRecord {
  slotKey: string;
  severity: "warn" | "critical";
  code: string;
  detail: string;
  createdAtMs: number;
}

export interface CooldownStore {
  isCoolingDown(slotKey: string, nowMs: number): Promise<boolean>;
  setCooldown(rec: CooldownRecord): Promise<void>;
  logAlert(alert: AlertRecord): Promise<void>;
  logRoutingEvent?(evt: {
    endpoint: string;
    provider: string;
    model: string;
    keyIdx: number;
    outcome: string;
    latencyMs: number;
    createdAtMs: number;
  }): Promise<void>;
}

/**
 * Isolate memory cache paired with Cloudflare D1.
 * Avoids hitting D1 on hot reads and only writes to D1 on throttle/error events
 * (keeping far under D1's 100K writes/day free cap).
 */
export class D1CooldownStore implements CooldownStore {
  private readonly memCooldowns = new Map<string, number>();

  constructor(private readonly db: D1Database) {}

  async isCoolingDown(slotKey: string, nowMs: number): Promise<boolean> {
    const memUntil = this.memCooldowns.get(slotKey);
    if (memUntil !== undefined) {
      if (memUntil > nowMs) return true;
      this.memCooldowns.delete(slotKey);
    }

    const row = await this.db
      .prepare("SELECT until_ms FROM ai_cooldowns WHERE slot_key = ?1")
      .bind(slotKey)
      .first<{ until_ms: number }>();

    if (row && row.until_ms > nowMs) {
      this.memCooldowns.set(slotKey, row.until_ms);
      return true;
    }
    return false;
  }

  async setCooldown(rec: CooldownRecord): Promise<void> {
    this.memCooldowns.set(rec.slotKey, rec.untilMs);
    await this.db
      .prepare(
        `INSERT INTO ai_cooldowns (slot_key, until_ms, reason, updated_at_ms)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(slot_key) DO UPDATE SET
           until_ms = excluded.until_ms,
           reason = excluded.reason,
           updated_at_ms = excluded.updated_at_ms`
      )
      .bind(rec.slotKey, rec.untilMs, rec.reason, Date.now())
      .run();
  }

  async logAlert(alert: AlertRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO ai_alerts (slot_key, severity, code, detail, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5)`
      )
      .bind(alert.slotKey, alert.severity, alert.code, alert.detail.slice(0, 500), alert.createdAtMs)
      .run();
  }

  async logRoutingEvent(evt: {
    endpoint: string;
    provider: string;
    model: string;
    keyIdx: number;
    outcome: string;
    latencyMs: number;
    createdAtMs: number;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO routing_events (endpoint, provider, model, key_idx, outcome, latency_ms, created_at_ms)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
      )
      .bind(
        evt.endpoint,
        evt.provider,
        evt.model,
        evt.keyIdx,
        evt.outcome,
        evt.latencyMs,
        evt.createdAtMs
      )
      .run();
  }
}

export function clearMemCooldownsForTests(): void {
  // No-op helper; D1CooldownStore keeps per-instance cache to avoid cross-request mutable state.
}
