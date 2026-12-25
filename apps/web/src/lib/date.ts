/**
 * Formats a Date into local YYYY-MM-DD logical date string (never UTC-shifted inadvertently).
 */
export function toLogicalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseLogicalDate(logicalDate: string): Date {
  const [y, m, d] = logicalDate.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(logicalDate: string, deltaDays: number): string {
  const d = parseLogicalDate(logicalDate);
  d.setDate(d.getDate() + deltaDays);
  return toLogicalDate(d);
}

export function yesterdayLogicalDate(now: Date = new Date()): string {
  return addDays(toLogicalDate(now), -1);
}

/**
 * PRD Section 8.3: Between 00:00 and 03:59 local time, prompt user whether a late-night
 * snack belongs to Yesterday or Today.
 */
export function isLateNightWindow(now: Date = new Date()): boolean {
  const hour = now.getHours();
  return hour >= 0 && hour < 4;
}

export function isSunday(now: Date = new Date()): boolean {
  return now.getDay() === 0;
}

export function formatShortWeekday(logicalDate: string): string {
  return parseLogicalDate(logicalDate).toLocaleDateString("en-US", { weekday: "short" });
}

export function formatShortDate(logicalDate: string): string {
  return parseLogicalDate(logicalDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function rollingDates(endLogicalDate: string, days: number): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(addDays(endLogicalDate, -i));
  }
  return out;
}
