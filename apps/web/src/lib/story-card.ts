import type { BadgeStatus } from "@/lib/badges";
import type { ActivityEntry } from "@/types/db";

export type StoryCardStyle = "dark" | "photo" | "transparent";

export interface StoryCardOptions {
  activity: ActivityEntry;
  dateLabel: string; // e.g. "2026-12-29" or "DEC 29, 2026"
  style: StoryCardStyle;
  steps?: number;
  photoDataUrl?: string | null;
}

const WIDTH = 1080;
const HEIGHT = 1920;

function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

function formatDateNice(raw: string): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00`) : new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw.toUpperCase();
  return parsed
    .toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    .toUpperCase();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load background photo."));
    img.src = src;
  });
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = (w - dw) / 2;
  const dy = (h - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

/**
 * Generates a crisp 1080x1920 Strava-style "LOCKED IN" Story PNG (offline, 0 AI quota).
 * Supports OLED dark canvas, custom background photo with editorial scrim, or transparent PNG sticker.
 */
export async function renderLockedInStoryCanvas(opts: StoryCardOptions): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  const { activity, style, steps, photoDataUrl } = opts;
  const isTransparent = style === "transparent";

  ctx.clearRect(0, 0, WIDTH, HEIGHT);

  if (style === "dark") {
    ctx.fillStyle = "#08090B";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle architectural grid lines
    ctx.strokeStyle = "rgba(255,255,255,0.035)";
    ctx.lineWidth = 2;
    for (let x = 108; x < WIDTH; x += 108) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }
    for (let y = 160; y < HEIGHT; y += 160) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }

    // Minimalist emerald edge accent bar (flat, crisp — no heavy rainbow gradients)
    ctx.fillStyle = "#34D399";
    ctx.fillRect(88, 128, 72, 8);
  } else if (style === "photo" && photoDataUrl) {
    try {
      const img = await loadImage(photoDataUrl);
      drawCoverImage(ctx, img, WIDTH, HEIGHT);
      // Editorial top & bottom dark scrim for crisp legibility
      const topGrad = ctx.createLinearGradient(0, 0, 0, 520);
      topGrad.addColorStop(0, "rgba(0,0,0,0.68)");
      topGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, WIDTH, 520);

      const botGrad = ctx.createLinearGradient(0, 760, 0, HEIGHT);
      botGrad.addColorStop(0, "rgba(0,0,0,0)");
      botGrad.addColorStop(0.55, "rgba(0,0,0,0.68)");
      botGrad.addColorStop(1, "rgba(0,0,0,0.88)");
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, 760, WIDTH, HEIGHT - 760);
    } catch {
      ctx.fillStyle = "#08090B";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }
  } else if (style === "photo") {
    ctx.fillStyle = "#111317";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  const fontStack = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif';

  if (isTransparent || style === "photo") {
    ctx.shadowColor = "rgba(0,0,0,0.58)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 4;
  }

  // Top Header: LOCKED IN wordmark + date
  const padX = 88;
  ctx.fillStyle = "#34D399";
  ctx.beginPath();
  ctx.arc(padX + 10, style === "dark" ? 196 : 162, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 34px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("LOCKED IN", padX + 34, style === "dark" ? 208 : 174);

  ctx.fillStyle = "rgba(255,255,255,0.68)";
  ctx.font = `600 28px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText(formatDateNice(opts.dateLabel), WIDTH - padX, style === "dark" ? 208 : 174);

  // Build dynamic ordered hero stats (only real present metrics — zero fake zeros!)
  const stats: Array<{ label: string; value: string; accent?: boolean }> = [];
  if (activity.steps && activity.steps > 0) {
    stats.push({ label: "STEPS", value: Math.round(activity.steps).toLocaleString(), accent: true });
  }
  if (activity.distance_km && activity.distance_km > 0) {
    stats.push({ label: "DISTANCE", value: `${activity.distance_km.toFixed(activity.distance_km >= 10 ? 1 : 2)} km`, accent: stats.length === 0 });
  }
  if (activity.minutes > 0) {
    stats.push({ label: "TIME", value: formatDuration(activity.minutes), accent: stats.length === 0 });
  }
  if (activity.elevation_m && activity.elevation_m > 0) {
    stats.push({ label: "ELEVATION", value: `+${Math.round(activity.elevation_m)} m` });
  }
  if (activity.pace_text && activity.pace_text.trim()) {
    stats.push({ label: "PACE", value: activity.pace_text.trim() });
  }
  if (activity.est_kcal && activity.est_kcal > 0) {
    stats.push({ label: "EST. BURN", value: `~${Math.round(activity.est_kcal)} kcal` });
  }
  if (activity.avg_hr && activity.avg_hr > 0) {
    stats.push({ label: "AVG HR", value: `${Math.round(activity.avg_hr)} bpm` });
  }
  if (steps && steps > 0 && !(activity.steps && activity.steps > 0)) {
    stats.push({ label: "STEPS", value: Math.round(steps).toLocaleString() });
  }
  if (stats.length === 0) {
    stats.push({ label: "ACTIVITY", value: activity.label || "Logged", accent: true });
  }

  // Anchor stat block in lower-middle editorial zone (leaves photo subject visible at top!)
  const topStatsY = style === "photo" ? 980 : 620;
  ctx.textAlign = "left";

  // Activity eyebrow & bold title
  const kindText = activity.source
    ? `${activity.kind.toUpperCase()} · VIA ${activity.source.toUpperCase()}`
    : activity.kind.toUpperCase();
  ctx.fillStyle = "#34D399";
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(kindText, padX, topStatsY - 122);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 68px ${fontStack}`;
  const cleanTitle = (activity.label || "Activity").slice(0, 26);
  ctx.fillText(cleanTitle, padX, topStatsY - 52);

  // Primary stat oversized
  const primary = stats[0];
  ctx.fillStyle = "rgba(255,255,255,0.62)";
  ctx.font = `700 26px ${fontStack}`;
  ctx.fillText(primary.label, padX, topStatsY + 46);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 132px ${fontStack}`;
  ctx.fillText(primary.value, padX, topStatsY + 178);

  // Secondary stats 2-column grid
  const rest = stats.slice(1, 5);
  const colW = (WIDTH - padX * 2) / 2;
  rest.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = padX + col * colW;
    const y = topStatsY + 298 + row * 185;

    ctx.fillStyle = "rgba(255,255,255,0.62)";
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText(st.label, x, y);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 72px ${fontStack}`;
    ctx.fillText(st.value, x, y + 78);
  });

  // Footer rule & brand mark
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const footY = 1750;
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(padX, footY, WIDTH - padX * 2, 2);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `800 32px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("LOCKIN", padX, footY + 62);

  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 24px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText("lockin-pwa.pages.dev", WIDTH - padX, footY + 60);

  return canvas;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not export PNG."));
    }, "image/png");
  });
}

const BADGE_TIER_COLORS: Record<BadgeStatus["tier"], { ring: string; glow: string; label: string }> = {
  bronze: { ring: "#F59E0B", glow: "rgba(245,158,11,0.28)", label: "BRONZE" },
  silver: { ring: "#CBD5E1", glow: "rgba(203,213,225,0.28)", label: "SILVER" },
  gold: { ring: "#34D399", glow: "rgba(52,211,153,0.32)", label: "GOLD" },
  platinum: { ring: "#38BDF8", glow: "rgba(56,189,248,0.35)", label: "PLATINUM" },
};

/**
 * Generates a crisp 1080x1920 "LOCKED IN" Badge Share Card PNG completely offline.
 */
export async function renderBadgeStoryCanvas(badge: BadgeStatus, dateLabel: string): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable.");

  const tier = BADGE_TIER_COLORS[badge.tier];
  const fontStack = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif';

  ctx.fillStyle = "#08090B";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Subtle radial tier glow behind centerpiece
  const rad = ctx.createRadialGradient(WIDTH / 2, 810, 40, WIDTH / 2, 810, 440);
  rad.addColorStop(0, tier.glow);
  rad.addColorStop(1, "rgba(8,9,11,0)");
  ctx.fillStyle = rad;
  ctx.fillRect(0, 320, WIDTH, 980);

  // Subtle architectural grid
  ctx.strokeStyle = "rgba(255,255,255,0.03)";
  ctx.lineWidth = 2;
  for (let x = 108; x < WIDTH; x += 108) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEIGHT);
    ctx.stroke();
  }

  // Header
  ctx.fillStyle = "#34D399";
  ctx.beginPath();
  ctx.arc(98, 162, 10, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 34px ${fontStack}`;
  ctx.textAlign = "left";
  ctx.fillText("LOCKED IN", 122, 174);

  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = `600 28px ${fontStack}`;
  ctx.textAlign = "right";
  ctx.fillText(formatDateNice(dateLabel), WIDTH - 88, 174);

  // Centerpiece crest emblem
  ctx.textAlign = "center";
  ctx.fillStyle = tier.ring;
  ctx.font = `800 28px ${fontStack}`;
  ctx.fillText("BADGE UNLOCKED", WIDTH / 2, 470);

  ctx.save();
  ctx.translate(WIDTH / 2, 810);
  ctx.strokeStyle = tier.ring;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(0, 0, 210, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.05)";
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.arc(0, 0, 176, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = tier.ring;
  ctx.font = `900 54px ${fontStack}`;
  ctx.fillText(tier.label, 0, -14);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 34px ${fontStack}`;
  ctx.fillText(badge.progressTarget.toLocaleString(), 0, 48);
  ctx.restore();

  // Title & description
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `900 76px ${fontStack}`;
  ctx.fillText(badge.title, WIDTH / 2, 1185);

  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = `500 36px ${fontStack}`;
  const words = badge.desc.split(" ");
  let line = "";
  let y = 1275;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 820) {
      ctx.fillText(line, WIDTH / 2, y);
      line = w;
      y += 50;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, WIDTH / 2, y);

  // Pill milestone
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.beginPath();
  ctx.roundRect(WIDTH / 2 - 210, 1430, 420, 74, 37);
  ctx.fill();
  ctx.fillStyle = tier.ring;
  ctx.font = `700 30px ${fontStack}`;
  ctx.fillText(badge.progressLabel.replace("✓", "EARNED"), WIDTH / 2, 1478);

  // Footer
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(88, 1750, WIDTH - 176, 2);
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `800 32px ${fontStack}`;
  ctx.fillText("LOCKIN", 88, 1812);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 24px ${fontStack}`;
  ctx.fillText("lockin-pwa.pages.dev", WIDTH - 88, 1810);

  return canvas;
}
