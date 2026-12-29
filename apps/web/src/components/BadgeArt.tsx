"use client";

import { useId } from "react";
import type { BadgeTier } from "@/lib/badges";

interface BadgeArtProps {
  badgeId: string;
  tier: BadgeTier;
  unlocked: boolean;
  size?: number;
  className?: string;
}

const TIER_PALETTES: Record<
  BadgeTier,
  {
    rimLight: string;
    rimMid: string;
    rimDark: string;
    coreTop: string;
    coreBot: string;
    glow: string;
    accent: string;
    accentSoft: string;
    ribbon: string;
  }
> = {
  bronze: {
    rimLight: "#FCD34D",
    rimMid: "#D97706",
    rimDark: "#78350F",
    coreTop: "#2A1B10",
    coreBot: "#120B06",
    glow: "#F59E0B",
    accent: "#FBBF24",
    accentSoft: "#FDE68A",
    ribbon: "#B45309",
  },
  silver: {
    rimLight: "#F8FAFC",
    rimMid: "#94A3B8",
    rimDark: "#334155",
    coreTop: "#1E293B",
    coreBot: "#0B1120",
    glow: "#CBD5E1",
    accent: "#E2E8F0",
    accentSoft: "#FFFFFF",
    ribbon: "#475569",
  },
  gold: {
    rimLight: "#FEF08A",
    rimMid: "#EAB308",
    rimDark: "#854D0E",
    coreTop: "#0B2E22",
    coreBot: "#041610",
    glow: "#34D399",
    accent: "#34D399",
    accentSoft: "#A7F3D0",
    ribbon: "#059669",
  },
  platinum: {
    rimLight: "#E0F2FE",
    rimMid: "#38BDF8",
    rimDark: "#0369A1",
    coreTop: "#0A1E35",
    coreBot: "#040B16",
    glow: "#22D3EE",
    accent: "#67E8F9",
    accentSoft: "#ECFEFF",
    ribbon: "#0891B2",
  },
};

function renderBadgeEmblem(badgeId: string, color: string, soft: string, rimLight: string, rimDark: string) {
  switch (badgeId) {
    case "first_workout":
      return (
        <g>
          {/* Classic barbell with bevelled iron plates */}
          <rect x="20" y="38.5" width="40" height="3.2" rx="1.6" fill={soft} />
          <rect x="23" y="30" width="5.5" height="20" rx="2" fill={color} stroke={rimDark} strokeWidth="0.8" />
          <rect x="29.5" y="33" width="3.5" height="14" rx="1.4" fill={rimLight} />
          <rect x="51.5" y="30" width="5.5" height="20" rx="2" fill={color} stroke={rimDark} strokeWidth="0.8" />
          <rect x="47" y="33" width="3.5" height="14" rx="1.4" fill={rimLight} />
          <path d="M40 21l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8z" fill={soft} />
        </g>
      );

    case "five_workouts":
      return (
        <g>
          {/* Rising dual-tone phoenix flame */}
          <path
            d="M40 19c4 7 12 10.5 12 21a12 12 0 1 1-24 0c0-4.2 1.8-7.4 4-9.8-.2 3.3 1.4 5.2 2.8 5.8-.6-6.2 1.6-12.6 5.2-17z"
            fill={color}
          />
          <path
            d="M40.5 31c2.5 4.2 6.2 6.2 6.2 11.4a6.5 6.5 0 0 1-13 0c0-3.2 2.4-6.3 6.8-11.4z"
            fill={soft}
          />
          <ellipse cx="40" cy="46.5" rx="3.2" ry="4" fill="#FFFFFF" fillOpacity="0.8" />
        </g>
      );

    case "twentyfive_workouts":
      return (
        <g>
          {/* Iron padlock crest ("Locked In") */}
          <path
            d="M31.5 36v-6.5a8.5 8.5 0 0 1 17 0V36"
            fill="none"
            stroke={soft}
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <rect x="25.5" y="35" width="29" height="22" rx="5" fill={color} />
          <rect x="27.5" y="37" width="25" height="18" rx="3.6" fill="#0F172A" fillOpacity="0.45" />
          <circle cx="40" cy="44.2" r="3.4" fill={rimLight} />
          <path d="M38.4 46h3.2l1 5.6h-5.2z" fill={rimLight} />
        </g>
      );

    case "fifty_workouts":
      return (
        <g>
          {/* Crossed dumbbells + center laurel star */}
          <g transform="rotate(-38 40 40)">
            <rect x="21" y="38.2" width="38" height="3.6" rx="1.8" fill={soft} />
            <rect x="22.5" y="32.5" width="5.5" height="15" rx="2" fill={color} />
            <rect x="52" y="32.5" width="5.5" height="15" rx="2" fill={color} />
          </g>
          <g transform="rotate(38 40 40)">
            <rect x="21" y="38.2" width="38" height="3.6" rx="1.8" fill={soft} />
            <rect x="22.5" y="32.5" width="5.5" height="15" rx="2" fill={rimLight} />
            <rect x="52" y="32.5" width="5.5" height="15" rx="2" fill={rimLight} />
          </g>
          <circle cx="40" cy="40" r="7.2" fill="#052E16" stroke={rimLight} strokeWidth="2" />
          <path d="M40 34.8l1.6 3.3 3.6.5-2.6 2.5.6 3.6L40 43l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z" fill={soft} />
        </g>
      );

    case "century_workouts":
      return (
        <g>
          {/* Royal "100" crest crowned with gems */}
          <path d="M29 29l4 4.5 7-7.5 7 7.5 4-4.5-2 10H31z" fill={rimLight} />
          <circle cx="40" cy="24.5" r="2" fill={soft} />
          <rect x="22" y="40" width="36" height="15" rx="7.5" fill={color} fillOpacity="0.22" stroke={soft} strokeWidth="1.6" />
          <text
            x="40"
            y="51.5"
            textAnchor="middle"
            fontSize="13.5"
            fontWeight="900"
            letterSpacing="-0.5"
            fill={soft}
          >
            100
          </text>
        </g>
      );

    case "heavy_session":
      return (
        <g>
          {/* Electric bolt splitting a heavy weight plate */}
          <circle cx="40" cy="40" r="16" fill="none" stroke={color} strokeWidth="4.2" />
          <circle cx="40" cy="40" r="9.5" fill={color} fillOpacity="0.22" stroke={soft} strokeWidth="1.2" />
          <path d="M43 20L29.5 42h9L37 60l14-23h-9.2z" fill={rimLight} stroke="#0B1120" strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      );

    case "ten_ton_session":
      return (
        <g>
          {/* Dual-storm lightning plates */}
          <path d="M26 26L40 20l14 6v14c0 9-6 14.5-14 18-8-3.5-14-9-14-18z" fill={color} fillOpacity="0.24" stroke={rimLight} strokeWidth="1.5" />
          <path d="M35 23L25 40h8l-2 15 11-18h-7.5z" fill={soft} />
          <path d="M48 25l-7 13h6.5l-3.5 14 10-16h-6.5z" fill={rimLight} />
        </g>
      );

    case "lifetime_volume":
      return (
        <g>
          {/* Rising steel monument bars + peak diamond */}
          <rect x="23" y="45" width="7.5" height="10" rx="2" fill={color} fillOpacity="0.7" />
          <rect x="33" y="38" width="7.5" height="17" rx="2" fill={color} />
          <rect x="43" y="31" width="7.5" height="24" rx="2" fill={soft} />
          <path d="M22 40l11-8 9 3 13-14" fill="none" stroke={rimLight} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M49 21h6.5v6.5" fill="none" stroke={rimLight} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );

    case "first_pr":
      return (
        <g>
          {/* Gleaming gold/bronze trophy cup */}
          <path d="M29 25h22v11a11 11 0 0 1-22 0z" fill={color} />
          <path d="M29 28h-4a4.5 4.5 0 0 0 4 8" fill="none" stroke={rimLight} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M51 28h4a4.5 4.5 0 0 1-4 8" fill="none" stroke={rimLight} strokeWidth="2.6" strokeLinecap="round" />
          <rect x="37.2" y="46.5" width="5.6" height="5.5" fill={rimLight} />
          <rect x="31" y="51.5" width="18" height="4.5" rx="2" fill={soft} />
          <path d="M35 28.5v7.5" stroke="#FFFFFF" strokeOpacity="0.65" strokeWidth="2" strokeLinecap="round" />
        </g>
      );

    case "ten_prs":
      return (
        <g>
          {/* Twin-starred royal trophy */}
          <path d="M28 26h24v10c0 6.8-5.4 12.2-12 12.2S28 42.8 28 36z" fill={color} />
          <path d="M28 29h-4.5c-.5 5.2 2 8.2 5 8.5" fill="none" stroke={soft} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M52 29h4.5c.5 5.2-2 8.2-5 8.5" fill="none" stroke={soft} strokeWidth="2.4" strokeLinecap="round" />
          <rect x="36.5" y="47.5" width="7" height="5" fill={soft} />
          <rect x="29.5" y="52" width="21" height="4.6" rx="2.2" fill={rimLight} />
          <text x="40" y="40.2" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="#0B1120">
            10
          </text>
        </g>
      );

    case "c_rank_club":
      return (
        <g>
          {/* Precision target struck by arrow */}
          <circle cx="38.5" cy="41.5" r="15" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="3" />
          <circle cx="38.5" cy="41.5" r="8.8" fill="none" stroke={soft} strokeWidth="2.4" />
          <circle cx="38.5" cy="41.5" r="3.2" fill={rimLight} />
          <line x1="56" y1="24" x2="39.5" y2="40.5" stroke={soft} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M52 24l4.5-.5-.5 4.5-2.5 1-2.5-2.5z" fill={rimLight} />
        </g>
      );

    case "balanced_build":
      return (
        <g>
          {/* Symmetrical balance scales */}
          <line x1="40" y1="23" x2="40" y2="54" stroke={rimLight} strokeWidth="2.8" strokeLinecap="round" />
          <rect x="31" y="53" width="18" height="3.6" rx="1.8" fill={soft} />
          <line x1="23" y1="29" x2="57" y2="29" stroke={soft} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M23 29l-5 12h10z" fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M18 41a5 4 0 0 0 10 0z" fill={color} />
          <path d="M57 29l-5 12h10z" fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
          <path d="M52 41a5 4 0 0 0 10 0z" fill={color} />
          <circle cx="40" cy="23" r="3" fill={soft} />
        </g>
      );

    case "a_rank_peak":
      return (
        <g>
          {/* Faceted alpine peak with planted pennant flag */}
          <line x1="40" y1="19" x2="40" y2="33" stroke={soft} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M40 19.5l10 3.6-10 3.6z" fill={color} />
          <polygon points="40,29 59,55 21,55" fill={color} />
          <polygon points="40,29 59,55 40,55" fill={soft} fillOpacity="0.26" />
          <polygon points="40,29 46.5,38 42.5,36.8 40,39.5 37.5,36.8 33.5,38" fill={rimLight} />
        </g>
      );

    case "first_reeval":
      return (
        <g>
          {/* Verified check-in seal */}
          <circle cx="40" cy="40" r="15.5" fill={color} fillOpacity="0.22" stroke={rimLight} strokeWidth="2.4" />
          <path d="M31 40.5l6.2 6.2 12.2-13.2" fill="none" stroke={soft} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M40 19l2 3.2M40 57.8l-2 3.2M19 40l3.2 2M57.8 40l3.2-2" stroke={rimLight} strokeWidth="2" strokeLinecap="round" />
        </g>
      );

    case "streak_2w":
    case "streak_4w":
      return (
        <g>
          {/* Calendar crest with golden week pips */}
          <rect x="23" y="27" width="34" height="27" rx="5" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="2.4" />
          <path d="M23 35h34" stroke={rimLight} strokeWidth="2.2" />
          <rect x="30" y="22.5" width="3.8" height="8" rx="1.9" fill={soft} />
          <rect x="46.2" y="22.5" width="3.8" height="8" rx="1.9" fill={soft} />
          {badgeId === "streak_4w" ? (
            <>
              <circle cx="32.5" cy="42" r="2.8" fill={soft} />
              <circle cx="47.5" cy="42" r="2.8" fill={soft} />
              <circle cx="32.5" cy="49" r="2.8" fill={rimLight} />
              <circle cx="47.5" cy="49" r="2.8" fill={rimLight} />
            </>
          ) : (
            <path d="M32 45l5 5 11-10.5" fill="none" stroke={soft} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </g>
      );

    case "streak_12w":
      return (
        <g>
          {/* Eternal flame ring */}
          <circle cx="40" cy="41.5" r="15" fill="none" stroke={rimLight} strokeWidth="2.4" strokeDasharray="5 3" />
          <path d="M40 20c5 8 11.5 11.5 11.5 21.5a11.5 11.5 0 0 1-23 0c0-4 2-7.5 4.2-9.8 0 3.2 1.8 4.8 3 5.2-.6-6 1.5-12 4.3-16.9z" fill={color} />
          <path d="M40.3 32c2.6 4.2 5.7 6.2 5.7 10.6a5.8 5.8 0 1 1-11.6 0c0-3 2.2-6 5.9-10.6z" fill={soft} />
        </g>
      );

    case "first_meal":
      return (
        <g>
          {/* Ceramic plate with crossed fork & chef knife */}
          <circle cx="40" cy="41" r="14.5" fill={color} fillOpacity="0.22" stroke={soft} strokeWidth="2.4" />
          <circle cx="40" cy="41" r="9.2" fill={color} fillOpacity="0.4" stroke={rimLight} strokeWidth="1.2" />
          <line x1="25" y1="27" x2="25" y2="54" stroke={soft} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M22.2 27v7a2.8 2.8 0 0 0 5.6 0v-7" fill="none" stroke={soft} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M55 26c3 5 3 10.5 0 14.5V54" fill="none" stroke={rimLight} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      );

    case "meal_7d":
      return (
        <g>
          {/* Balanced macro bowl with fresh leaf */}
          <path d="M21 39h38c0 10.2-8.2 17-19 17s-19-6.8-19-17z" fill={color} />
          <ellipse cx="40" cy="39" rx="19" ry="4" fill={rimLight} fillOpacity="0.85" />
          <path d="M40 36c-2-7.5 3-13.5 11.5-14-1 8-5 12.5-11.5 14z" fill={soft} />
          <path d="M35 35c-2.5-4.5-6-7-10.5-7 1.2 4.5 4.8 7 10.5 7z" fill={rimLight} />
        </g>
      );

    case "protein_pro":
      return (
        <g>
          {/* Protein power shield with crisp check */}
          <path d="M40 20l15 5.5v13c0 10-6.5 16.5-15 20-8.5-3.5-15-10-15-20v-13z" fill={color} />
          <path d="M40 24l11.2 4.1v10.2c0 7.5-4.8 12.5-11.2 15.4-6.4-2.9-11.2-7.9-11.2-15.4V28.1z" fill="#052E16" fillOpacity="0.45" />
          <text x="40" y="44.5" textAnchor="middle" fontSize="14.5" fontWeight="900" fill={soft}>
            P+
          </text>
        </g>
      );

    case "hydration_7d":
      return (
        <g>
          {/* Glossy crystalline water droplet */}
          <path
            d="M40 20c9.5 11.8 14.5 18.8 14.5 25.4a14.5 14.5 0 1 1-29 0C25.5 38.8 30.5 31.8 40 20z"
            fill={color}
          />
          <path
            d="M32.5 44.5a8 8 0 0 0 6.5 8"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.8"
          />
          <ellipse cx="34.5" cy="36" rx="2.4" ry="4.5" transform="rotate(24 34.5 36)" fill={soft} fillOpacity="0.7" />
        </g>
      );

    case "weighin_7d":
      return (
        <g>
          {/* Scale dial + rising steady trend */}
          <rect x="22" y="25" width="36" height="32" rx="8" fill={color} fillOpacity="0.22" stroke={soft} strokeWidth="2.2" />
          <path d="M29 37a11 11 0 0 1 22 0z" fill={rimLight} fillOpacity="0.9" />
          <line x1="40" y1="36.5" x2="45.5" y2="29.5" stroke="#0B1120" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M28 50l7-4.5 6 2.5 11-7" fill="none" stroke={soft} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );

    default:
      return (
        <g>
          <circle cx="40" cy="40" r="13" fill={color} />
          <path d="M40 30l3 6.2 6.8 1-4.9 4.8 1.2 6.8-6.1-3.2-6.1 3.2 1.2-6.8-4.9-4.8 6.8-1z" fill={soft} />
        </g>
      );
  }
}

export function BadgeArt({ badgeId, tier, unlocked, size = 64, className = "" }: BadgeArtProps) {
  const rawId = useId();
  const uid = rawId.replace(/[:]/g, "");
  const pal = TIER_PALETTES[tier];

  const rimGrad = `rim-${uid}`;
  const coreGrad = `core-${uid}`;
  const sheenGrad = `sheen-${uid}`;

  const rimLight = unlocked ? pal.rimLight : "#64748B";
  const rimMid = unlocked ? pal.rimMid : "#334155";
  const rimDark = unlocked ? pal.rimDark : "#0F172A";
  const coreTop = unlocked ? pal.coreTop : "#1E2025";
  const coreBot = unlocked ? pal.coreBot : "#101114";
  const emblemColor = unlocked ? pal.accent : "#52525B";
  const emblemSoft = unlocked ? pal.accentSoft : "#71717A";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      className={className}
      aria-hidden="true"
      style={{
        filter: unlocked ? `drop-shadow(0 6px 14px ${pal.glow}42)` : "none",
      }}
    >
      <defs>
        <linearGradient id={rimGrad} x1="12" y1="8" x2="68" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={rimLight} />
          <stop offset="48%" stopColor={rimMid} />
          <stop offset="100%" stopColor={rimDark} />
        </linearGradient>
        <radialGradient id={coreGrad} cx="40%" cy="32%" r="65%">
          <stop offset="0%" stopColor={coreTop} />
          <stop offset="100%" stopColor={coreBot} />
        </radialGradient>
        <linearGradient id={sheenGrad} x1="14" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={unlocked ? 0.34 : 0.08} />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Platinum wings */}
      {tier === "platinum" && (
        <g opacity={unlocked ? 0.95 : 0.3}>
          <path d="M16 32L4 24l4 10-4 6 12 4z" fill={`url(#${rimGrad})`} />
          <path d="M64 32l12-8-4 10 4 6-12 4z" fill={`url(#${rimGrad})`} />
        </g>
      )}

      {/* Gold laurel branches */}
      {tier === "gold" && (
        <g opacity={unlocked ? 0.92 : 0.28} fill={`url(#${rimGrad})`}>
          <ellipse cx="11" cy="40" rx="3.2" ry="6.2" transform="rotate(-24 11 40)" />
          <ellipse cx="13" cy="51" rx="3.2" ry="5.8" transform="rotate(-48 13 51)" />
          <ellipse cx="11.5" cy="29.5" rx="3" ry="5.4" transform="rotate(14 11.5 29.5)" />
          <ellipse cx="69" cy="40" rx="3.2" ry="6.2" transform="rotate(24 69 40)" />
          <ellipse cx="67" cy="51" rx="3.2" ry="5.8" transform="rotate(48 67 51)" />
          <ellipse cx="68.5" cy="29.5" rx="3" ry="5.4" transform="rotate(-14 68.5 29.5)" />
        </g>
      )}

      {/* Outer silhouette per tier */}
      {tier === "bronze" && (
        <>
          <polygon points="26,8 54,8 72,26 72,54 54,72 26,72 8,54 8,26" fill={`url(#${rimGrad})`} />
          <polygon points="28,13 52,13 67,28 67,52 52,67 28,67 13,52 13,28" fill={`url(#${coreGrad})`} stroke={rimLight} strokeWidth="0.9" strokeOpacity="0.45" />
        </>
      )}

      {tier === "silver" && (
        <>
          <polygon points="40,6 70,22 70,56 40,74 10,56 10,22" fill={`url(#${rimGrad})`} />
          <polygon points="40,12 65,25 65,53 40,68 15,53 15,25" fill={`url(#${coreGrad})`} stroke={rimLight} strokeWidth="1" strokeOpacity="0.55" />
          <circle cx="17" cy="27" r="1.4" fill={rimLight} opacity="0.7" />
          <circle cx="63" cy="27" r="1.4" fill={rimLight} opacity="0.7" />
        </>
      )}

      {tier === "gold" && (
        <>
          <path d="M40 6l26 8v23c0 17-11.5 28.5-26 36C25.5 65.5 14 54 14 37V14z" fill={`url(#${rimGrad})`} />
          <path d="M40 12l21 6.4v18.8c0 13.8-9.2 23.4-21 29.8-11.8-6.4-21-16-21-29.8V18.4z" fill={`url(#${coreGrad})`} stroke={rimLight} strokeWidth="1.1" strokeOpacity="0.6" />
        </>
      )}

      {tier === "platinum" && (
        <>
          <path d="M40 5l27 12 3 23c0 16-12 27.5-30 35C22 67.5 10 56 10 40l3-23z" fill={`url(#${rimGrad})`} />
          <path d="M40 11l22 9.8 2.4 19c0 13-9.8 22.5-24.4 29-14.6-6.5-24.4-16-24.4-29L18 20.8z" fill={`url(#${coreGrad})`} stroke={rimLight} strokeWidth="1.2" strokeOpacity="0.75" />
          {unlocked && (
            <>
              <path d="M21 15l1 2.4 2.4 1-2.4 1-1 2.4-1-2.4-2.4-1 2.4-1z" fill="#ECFEFF" />
              <path d="M61 17l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="#ECFEFF" />
            </>
          )}
        </>
      )}

      {/* Subtle sunburst rays behind unlocked emblem */}
      {unlocked && (
        <g stroke={pal.glow} strokeOpacity="0.18" strokeWidth="1.5" strokeLinecap="round">
          <line x1="40" y1="16" x2="40" y2="22" />
          <line x1="40" y1="58" x2="40" y2="64" />
          <line x1="18" y1="40" x2="23" y2="40" />
          <line x1="57" y1="40" x2="62" y2="40" />
          <line x1="25" y1="25" x2="28.5" y2="28.5" />
          <line x1="55" y1="25" x2="51.5" y2="28.5" />
        </g>
      )}

      {/* Bespoke badge artwork */}
      <g opacity={unlocked ? 1 : 0.42}>
        {renderBadgeEmblem(badgeId, emblemColor, emblemSoft, rimLight, rimDark)}
      </g>

      {/* Glass specular sheen */}
      <path d="M18 18C28 12 46 11 58 17L24 54C16 44 15 28 18 18z" fill={`url(#${sheenGrad})`} />
    </svg>
  );
}
