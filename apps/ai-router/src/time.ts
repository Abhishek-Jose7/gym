export type ResetTz = "UTC" | "PT" | "IST";

const IANA_MAP: Record<ResetTz, string> = {
  UTC: "UTC",
  PT: "America/Los_Angeles",
  IST: "Asia/Kolkata",
};

const FALLBACK_OFFSET_MIN: Record<ResetTz, number> = {
  UTC: 0,
  PT: -480, // Conservative PST standard offset
  IST: 330,
};

/**
 * Returns the UTC offset in minutes for the given IANA zone at timestamp `ms`.
 * Uses Intl.DateTimeFormat to handle DST cleanly (e.g. America/Los_Angeles PDT vs PST).
 */
function getZoneOffsetMinutes(ms: number, tz: ResetTz): number {
  if (tz === "UTC") return 0;
  if (tz === "IST") return 330; // India does not observe DST

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: IANA_MAP[tz],
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(ms));
    const map: Record<string, number> = {};
    for (const part of parts) {
      if (part.type !== "literal") map[part.type] = Number(part.value);
    }
    const hour = map.hour === 24 ? 0 : map.hour;
    const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
    return Math.round((asUtc - ms) / 60_000);
  } catch {
    return FALLBACK_OFFSET_MIN[tz];
  }
}

/**
 * Computes the next midnight timestamp (UTC epoch ms) in the provider's reset timezone
 * plus a safety buffer (default 5 minutes) to avoid clock-skew retries against exhausted quotas.
 */
export function nextMidnightMs(
  tz: ResetTz,
  nowMs: number = Date.now(),
  bufferMinutes: number = 5
): number {
  const offsetMin = getZoneOffsetMinutes(nowMs, tz);
  const shifted = new Date(nowMs + offsetMin * 60_000);
  // Start of next local day in shifted UTC representation
  const nextLocalMidnightShifted = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() + 1,
    0,
    0,
    0,
    0
  );

  // Convert back using the offset active at the candidate midnight (handles DST transitions accurately)
  const roughUtc = nextLocalMidnightShifted - offsetMin * 60_000;
  const endOffsetMin = getZoneOffsetMinutes(roughUtc, tz);
  const exactUtc = nextLocalMidnightShifted - endOffsetMin * 60_000;
  return exactUtc + bufferMinutes * 60_000;
}

/**
 * Returns YYYY-MM-DD in UTC for per-user daily rate limit buckets.
 */
export function utcDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}
