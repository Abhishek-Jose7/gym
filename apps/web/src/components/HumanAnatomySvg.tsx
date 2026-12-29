"use client";

import { useId, useState } from "react";
import {
  FEMALE_BACK_PARTS,
  FEMALE_BACK_VIEWBOX,
  FEMALE_FRONT_PARTS,
  FEMALE_FRONT_VIEWBOX,
  FEMALE_OUTLINES,
  MALE_BACK_PARTS,
  MALE_BACK_VIEWBOX,
  MALE_FRONT_PARTS,
  MALE_FRONT_VIEWBOX,
  MALE_OUTLINES,
  type AnatomyPart,
} from "@/lib/anatomy-paths";
import { formatMuscleLabel } from "@/lib/muscles";
import type { MuscleGroup } from "@/types/db";

export type AnatomySex = "male" | "female";

export interface AnatomyRegionInfo {
  color: string;
  badgeText: string; // e.g. "S", "A", "C" OR "92%"
  subtitle: string;
  fillOpacity?: number;
}

interface HumanAnatomySvgProps {
  selectedMuscle: MuscleGroup;
  onSelectMuscle: (muscle: MuscleGroup) => void;
  getRegionInfo: (muscle: MuscleGroup) => AnatomyRegionInfo;
  sex?: AnatomySex;
  showCallouts?: boolean;
}

const SIMPLE_SLUG_MAP: Record<string, { muscle: MuscleGroup; label: string } | null> = {
  neck: { muscle: "traps", label: "Neck / Upper Traps" },
  trapezius: { muscle: "traps", label: "Trapezius" },
  biceps: { muscle: "biceps", label: "Biceps Brachii" },
  triceps: { muscle: "triceps", label: "Triceps Brachii" },
  forearm: { muscle: "forearms", label: "Forearms" },
  abs: { muscle: "abs", label: "Rectus Abdominis" },
  obliques: { muscle: "abs", label: "Obliques" },
  "upper-back": { muscle: "upper_back", label: "Upper Back / Lats" },
  "lower-back": { muscle: "lower_back", label: "Erector Spinae" },
  gluteal: { muscle: "glutes", label: "Gluteus Maximus" },
  adductors: { muscle: "adductors", label: "Adductors" },
  quadriceps: { muscle: "quads", label: "Quadriceps" },
  hamstring: { muscle: "hamstrings", label: "Hamstrings" },
  tibialis: { muscle: "calves", label: "Tibialis Anterior" },
  calves: { muscle: "calves", label: "Calves" },
  head: null,
  hair: null,
  hands: null,
  feet: null,
  ankles: null,
  knees: null,
};

const BACK_SLUG_OVERRIDE: Partial<Record<string, { muscle: MuscleGroup; label: string }>> = {
  "upper-back": { muscle: "lats", label: "Latissimus Dorsi" },
};

/**
 * Pixel-exact clip bands slicing the REAL sculpted MIT vector chest & deltoid paths
 * into their distinct anatomical heads:
 *   Chest     -> upper_chest (clavicular) / mid_chest (sternal) / lower_chest (costal)
 *   Deltoids  -> front_delts (anterior) / side_delts (lateral) / rear_delts (posterior)
 */
const SLICE_CONFIG = {
  male: {
    chestY1: 358, // upper -> mid divider
    chestY2: 401, // mid -> lower divider
    frontDeltLeftSplit: 229,  // x < 229 = side_delt (outer), x >= 229 = front_delt (inner)
    frontDeltRightSplit: 497, // x <= 497 = front_delt (inner), x > 497 = side_delt (outer)
    backDeltLeftSplit: 944,   // x < 944 = side_delt (outer), x >= 944 = rear_delt (inner)
    backDeltRightSplit: 1221, // x <= 1221 = rear_delt (inner), x > 1221 = side_delt (outer)
  },
  female: {
    chestY1: 358,
    chestY2: 398,
    frontDeltLeftSplit: 201,
    frontDeltRightSplit: 441,
    backDeltLeftSplit: 1020,
    backDeltRightSplit: 1262,
  },
};

interface CalloutSpec {
  muscle: MuscleGroup;
  label: string;
  anchorX: number;
  anchorY: number;
  labelY: number;
  side: "left" | "right";
}

const FRONT_CALLOUTS: CalloutSpec[] = [
  { muscle: "traps", label: "Traps", anchorX: 280, anchorY: 298, labelY: 252, side: "left" },
  { muscle: "side_delts", label: "Side Delt", anchorX: 208, anchorY: 344, labelY: 326, side: "left" },
  { muscle: "front_delts", label: "Front Delt", anchorX: 252, anchorY: 348, labelY: 398, side: "left" },
  { muscle: "biceps", label: "Biceps", anchorX: 202, anchorY: 450, labelY: 472, side: "left" },
  { muscle: "forearms", label: "Forearms", anchorX: 164, anchorY: 592, labelY: 586, side: "left" },
  { muscle: "quads", label: "Quads", anchorX: 282, anchorY: 810, labelY: 810, side: "left" },
  { muscle: "calves", label: "Calves", anchorX: 282, anchorY: 1090, labelY: 1086, side: "left" },

  { muscle: "upper_chest", label: "Upper Chest", anchorX: 422, anchorY: 338, labelY: 278, side: "right" },
  { muscle: "mid_chest", label: "Mid Chest", anchorX: 426, anchorY: 380, labelY: 356, side: "right" },
  { muscle: "lower_chest", label: "Lower Chest", anchorX: 422, anchorY: 418, labelY: 432, side: "right" },
  { muscle: "triceps", label: "Triceps", anchorX: 504, anchorY: 454, labelY: 508, side: "right" },
  { muscle: "abs", label: "Abs / Obliques", anchorX: 396, anchorY: 562, labelY: 596, side: "right" },
  { muscle: "adductors", label: "Adductors", anchorX: 388, anchorY: 774, labelY: 774, side: "right" },
];

const BACK_CALLOUTS: CalloutSpec[] = [
  { muscle: "traps", label: "Traps", anchorX: 1052, anchorY: 304, labelY: 256, side: "left" },
  { muscle: "side_delts", label: "Side Delt", anchorX: 926, anchorY: 352, labelY: 334, side: "left" },
  { muscle: "rear_delts", label: "Rear Delt", anchorX: 966, anchorY: 344, labelY: 406, side: "left" },
  { muscle: "lats", label: "Lats / Upper", anchorX: 1004, anchorY: 462, labelY: 482, side: "left" },
  { muscle: "lower_back", label: "Lower Back", anchorX: 1054, anchorY: 585, labelY: 586, side: "left" },
  { muscle: "glutes", label: "Glutes", anchorX: 1010, anchorY: 702, labelY: 702, side: "left" },
  { muscle: "hamstrings", label: "Hamstrings", anchorX: 1008, anchorY: 874, labelY: 874, side: "left" },
  { muscle: "calves", label: "Calves", anchorX: 1007, anchorY: 1126, labelY: 1124, side: "left" },

  { muscle: "side_delts", label: "Side Delt", anchorX: 1242, anchorY: 354, labelY: 350, side: "right" },
  { muscle: "triceps", label: "Triceps", anchorX: 1236, anchorY: 456, labelY: 456, side: "right" },
  { muscle: "forearms", label: "Forearms", anchorX: 1278, anchorY: 586, labelY: 586, side: "right" },
];

export function HumanAnatomySvg({
  selectedMuscle,
  onSelectMuscle,
  getRegionInfo,
  sex = "male",
  showCallouts = true,
}: HumanAnatomySvgProps) {
  const uid = useId().replace(/:/g, "");
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [view, setView] = useState<"both" | "front" | "back">("both");

  const cfg = SLICE_CONFIG[sex];
  const frontParts = sex === "female" ? FEMALE_FRONT_PARTS : MALE_FRONT_PARTS;
  const backParts = sex === "female" ? FEMALE_BACK_PARTS : MALE_BACK_PARTS;
  const outlines = sex === "female" ? FEMALE_OUTLINES : MALE_OUTLINES;
  const frontVb = sex === "female" ? FEMALE_FRONT_VIEWBOX : MALE_FRONT_VIEWBOX;
  const backVb = sex === "female" ? FEMALE_BACK_VIEWBOX : MALE_BACK_VIEWBOX;

  const renderSlicedPaths = (
    paths: string[],
    slices: Array<{ muscle: MuscleGroup; clipId: string; key: string }>
  ) => (
    <g key={slices.map((s) => s.key).join("-")}>
      {slices.map((sl) => {
        const info = getRegionInfo(sl.muscle);
        const isSel = selectedMuscle === sl.muscle;
        return (
          <g
            key={sl.key}
            clipPath={`url(#${sl.clipId})`}
            onClick={() => onSelectMuscle(sl.muscle)}
            onMouseEnter={() => setHoveredLabel(`${formatMuscleLabel(sl.muscle)} · ${info.badgeText}`)}
            onMouseLeave={() => setHoveredLabel(null)}
            className="cursor-pointer transition-opacity duration-150"
          >
            {paths.map((d, idx) => (
              <path
                key={idx}
                d={d}
                fill={info.color}
                fillOpacity={isSel ? 0.96 : (info.fillOpacity ?? 0.78)}
                stroke={isSel ? "#FFFFFF" : "#0A0A0A"}
                strokeWidth={isSel ? 4.2 : 1.8}
                strokeLinejoin="round"
                style={isSel ? { filter: `drop-shadow(0 0 10px ${info.color})` } : undefined}
              />
            ))}
          </g>
        );
      })}
    </g>
  );

  const renderPanel = (
    parts: AnatomyPart[],
    outlinePaths: string[],
    rawVb: string,
    side: "front" | "back",
    callouts: CalloutSpec[]
  ) => {
    const [vx, vy, vw, vh] = rawVb.split(" ").map(Number);
    const padX = showCallouts && view !== "both" ? 235 : 12;
    const vb = `${vx - padX} ${vy + 110} ${vw + padX * 2} ${vh - 210}`;

    return (
      <div className="flex flex-col items-center w-full">
        <span className="text-[10px] font-bold tracking-[0.18em] uppercase text-[var(--ink-3)] mb-1">
          {side === "front" ? "Anterior (Front)" : "Posterior (Back)"}
        </span>
        <svg
          viewBox={vb}
          className="w-full h-auto select-none"
          role="img"
          aria-label={`Human anatomy ${side} view`}
        >
          <defs>
            {/* Chest 3-head horizontal fiber bands (Upper / Mid / Lower) */}
            <clipPath id={`${uid}-chest-upper`}>
              <rect x="0" y="250" width="724" height={cfg.chestY1 - 250} />
            </clipPath>
            <clipPath id={`${uid}-chest-mid`}>
              <rect x="0" y={cfg.chestY1} width="724" height={cfg.chestY2 - cfg.chestY1} />
            </clipPath>
            <clipPath id={`${uid}-chest-lower`}>
              <rect x="0" y={cfg.chestY2} width="724" height="120" />
            </clipPath>

            {/* Front Deltoid split: outer Side Delt vs inner Front Delt */}
            <clipPath id={`${uid}-fd-l-side`}>
              <rect x="0" y="240" width={cfg.frontDeltLeftSplit} height="220" />
            </clipPath>
            <clipPath id={`${uid}-fd-l-front`}>
              <rect x={cfg.frontDeltLeftSplit} y="240" width="200" height="220" />
            </clipPath>
            <clipPath id={`${uid}-fd-r-front`}>
              <rect x="350" y="240" width={cfg.frontDeltRightSplit - 350} height="220" />
            </clipPath>
            <clipPath id={`${uid}-fd-r-side`}>
              <rect x={cfg.frontDeltRightSplit} y="240" width="250" height="220" />
            </clipPath>

            {/* Back Deltoid split: outer Side Delt vs inner Rear Delt */}
            <clipPath id={`${uid}-bd-l-side`}>
              <rect x="724" y="240" width={cfg.backDeltLeftSplit - 724} height="220" />
            </clipPath>
            <clipPath id={`${uid}-bd-l-rear`}>
              <rect x={cfg.backDeltLeftSplit} y="240" width="200" height="220" />
            </clipPath>
            <clipPath id={`${uid}-bd-r-rear`}>
              <rect x="1080" y="240" width={cfg.backDeltRightSplit - 1080} height="220" />
            </clipPath>
            <clipPath id={`${uid}-bd-r-side`}>
              <rect x={cfg.backDeltRightSplit} y="240" width="280" height="220" />
            </clipPath>
          </defs>

          {/* Real sculpted outer silhouette */}
          {outlinePaths.map((d, idx) => (
            <path
              key={`ol-${idx}`}
              d={d}
              fill="#121216"
              stroke="#3F3F46"
              strokeWidth={3.4}
              strokeLinejoin="round"
            />
          ))}

          {/* Sculpted muscle regions */}
          {parts.map((part) => {
            const leftPaths = part.path.left ?? [];
            const rightPaths = part.path.right ?? [];
            const allPaths = [...(part.path.common ?? []), ...leftPaths, ...rightPaths];

            // CHEST -> 3 anatomical heads: Upper (Clavicular) / Mid (Sternal) / Lower (Costal)
            if (part.slug === "chest" && side === "front") {
              return (
                <g key="chest-heads">
                  {renderSlicedPaths(allPaths, [
                    { muscle: "upper_chest", clipId: `${uid}-chest-upper`, key: "cu" },
                    { muscle: "mid_chest", clipId: `${uid}-chest-mid`, key: "cm" },
                    { muscle: "lower_chest", clipId: `${uid}-chest-lower`, key: "cl" },
                  ])}
                  {/* Hairline anatomical divider guides between pec heads */}
                  <line
                    x1="240" y1={cfg.chestY1} x2="490" y2={cfg.chestY1}
                    stroke="#0A0A0A" strokeWidth="2.4" strokeOpacity="0.85" pointerEvents="none"
                  />
                  <line
                    x1="240" y1={cfg.chestY2} x2="490" y2={cfg.chestY2}
                    stroke="#0A0A0A" strokeWidth="2.4" strokeOpacity="0.85" pointerEvents="none"
                  />
                </g>
              );
            }

            // DELTOIDS (FRONT) -> Side Delt (outer cap) + Front Delt (anterior inner)
            if (part.slug === "deltoids" && side === "front") {
              return (
                <g key="front-delts-split">
                  {renderSlicedPaths(leftPaths, [
                    { muscle: "side_delts", clipId: `${uid}-fd-l-side`, key: "fdls" },
                    { muscle: "front_delts", clipId: `${uid}-fd-l-front`, key: "fdlf" },
                  ])}
                  {renderSlicedPaths(rightPaths, [
                    { muscle: "front_delts", clipId: `${uid}-fd-r-front`, key: "fdrf" },
                    { muscle: "side_delts", clipId: `${uid}-fd-r-side`, key: "fdrs" },
                  ])}
                  <line x1={cfg.frontDeltLeftSplit} y1="295" x2={cfg.frontDeltLeftSplit} y2="395" stroke="#0A0A0A" strokeWidth="2.2" pointerEvents="none" />
                  <line x1={cfg.frontDeltRightSplit} y1="295" x2={cfg.frontDeltRightSplit} y2="395" stroke="#0A0A0A" strokeWidth="2.2" pointerEvents="none" />
                </g>
              );
            }

            // DELTOIDS (BACK) -> Side Delt (outer cap) + Rear Delt (posterior inner)
            if (part.slug === "deltoids" && side === "back") {
              return (
                <g key="back-delts-split">
                  {renderSlicedPaths(leftPaths, [
                    { muscle: "side_delts", clipId: `${uid}-bd-l-side`, key: "bdls" },
                    { muscle: "rear_delts", clipId: `${uid}-bd-l-rear`, key: "bdlr" },
                  ])}
                  {renderSlicedPaths(rightPaths, [
                    { muscle: "rear_delts", clipId: `${uid}-bd-r-rear`, key: "bdrr" },
                    { muscle: "side_delts", clipId: `${uid}-bd-r-side`, key: "bdrs" },
                  ])}
                  <line x1={cfg.backDeltLeftSplit} y1="305" x2={cfg.backDeltLeftSplit} y2="398" stroke="#0A0A0A" strokeWidth="2.2" pointerEvents="none" />
                  <line x1={cfg.backDeltRightSplit} y1="305" x2={cfg.backDeltRightSplit} y2="398" stroke="#0A0A0A" strokeWidth="2.2" pointerEvents="none" />
                </g>
              );
            }

            const mapped =
              (side === "back" ? BACK_SLUG_OVERRIDE[part.slug] : undefined) ??
              SIMPLE_SLUG_MAP[part.slug];

            if (!mapped) {
              return (
                <g key={part.slug}>
                  {allPaths.map((d, idx) => (
                    <path
                      key={idx}
                      d={d}
                      fill={part.slug === "hair" ? "#1E1E24" : "#222228"}
                      stroke="#0A0A0A"
                      strokeWidth={1.8}
                      strokeLinejoin="round"
                    />
                  ))}
                </g>
              );
            }

            const info = getRegionInfo(mapped.muscle);
            const isSel = selectedMuscle === mapped.muscle;

            return (
              <g
                key={part.slug}
                onClick={() => onSelectMuscle(mapped.muscle)}
                onMouseEnter={() => setHoveredLabel(`${mapped.label} · ${info.badgeText}`)}
                onMouseLeave={() => setHoveredLabel(null)}
                className="cursor-pointer transition-opacity duration-150"
              >
                {allPaths.map((d, idx) => (
                  <path
                    key={idx}
                    d={d}
                    fill={info.color}
                    fillOpacity={isSel ? 0.96 : (info.fillOpacity ?? 0.72)}
                    stroke={isSel ? "#FFFFFF" : "#0A0A0A"}
                    strokeWidth={isSel ? 4.2 : 1.9}
                    strokeLinejoin="round"
                    style={isSel ? { filter: `drop-shadow(0 0 12px ${info.color})` } : undefined}
                  />
                ))}
              </g>
            );
          })}

          {/* Clean outer-margin anatomical callouts (shown in Front+Labels / Back+Labels) */}
          {showCallouts &&
            view !== "both" &&
            callouts.map((c, idx) => {
              const info = getRegionInfo(c.muscle);
              const isSel = selectedMuscle === c.muscle;
              const edgeX = c.side === "left" ? vx - 18 : vx + vw + 18;
              const textX = c.side === "left" ? vx - 26 : vx + vw + 26;
              return (
                <g
                  key={`${side}-${idx}-${c.muscle}`}
                  onClick={() => onSelectMuscle(c.muscle)}
                  className="cursor-pointer"
                >
                  <polyline
                    points={`${c.anchorX},${c.anchorY} ${edgeX},${c.labelY}`}
                    fill="none"
                    stroke={isSel ? "#FFFFFF" : info.color}
                    strokeWidth={isSel ? 3 : 2}
                    strokeOpacity={isSel ? 1 : 0.78}
                  />
                  <circle
                    cx={c.anchorX}
                    cy={c.anchorY}
                    r={isSel ? 7.5 : 5.5}
                    fill={info.color}
                    stroke="#0A0A0A"
                    strokeWidth={2}
                  />
                  <text
                    x={textX}
                    y={c.labelY + 7}
                    textAnchor={c.side === "left" ? "end" : "start"}
                    fontSize="26"
                    fontWeight="700"
                    fill={isSel ? "#FFFFFF" : "#D4D4D8"}
                  >
                    {c.label}
                  </text>
                  <text
                    x={textX}
                    y={c.labelY + 32}
                    textAnchor={c.side === "left" ? "end" : "start"}
                    fontSize="23"
                    fontWeight="900"
                    fill={info.color}
                  >
                    {info.badgeText}
                  </text>
                </g>
              );
            })}
        </svg>
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[10px] font-semibold">
          {(
            [
              ["both", "Front & Back"],
              ["front", "Front + Labels"],
              ["back", "Back + Labels"],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`px-2.5 py-1 rounded-md transition ${
                view === id ? "glass-card-surface text-[#10B981]" : "text-[var(--ink-3)]"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        {hoveredLabel && (
          <span className="text-[10px] text-[var(--ink)] font-medium truncate">
            {hoveredLabel}
          </span>
        )}
      </div>

      <div className="p-3 rounded-2xl glass-card-surface border border-[var(--border)]">
        {view === "both" ? (
          <div className="grid grid-cols-2 gap-1.5 items-start">
            {renderPanel(frontParts, outlines.front, frontVb, "front", FRONT_CALLOUTS)}
            {renderPanel(backParts, outlines.back, backVb, "back", BACK_CALLOUTS)}
          </div>
        ) : view === "front" ? (
          <div className="max-w-sm mx-auto">
            {renderPanel(frontParts, outlines.front, frontVb, "front", FRONT_CALLOUTS)}
          </div>
        ) : (
          <div className="max-w-sm mx-auto">
            {renderPanel(backParts, outlines.back, backVb, "back", BACK_CALLOUTS)}
          </div>
        )}

        {/* Quick head switcher chips for Chest & Shoulders */}
        <div className="flex flex-wrap justify-center gap-1 mt-2.5 pt-2.5 border-t border-[var(--border)]">
          {(
            [
              ["upper_chest", "Upper Chest"],
              ["mid_chest", "Mid Chest"],
              ["lower_chest", "Lower Chest"],
              ["front_delts", "Front Delt"],
              ["side_delts", "Side Delt"],
              ["rear_delts", "Rear Delt"],
            ] as Array<[MuscleGroup, string]>
          ).map(([m, label]) => {
            const info = getRegionInfo(m);
            const active = selectedMuscle === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => onSelectMuscle(m)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition flex items-center gap-1 ${
                  active ? "text-[var(--ink)]" : "text-[var(--ink-2)] bg-[var(--surface-2)] border-[var(--border)]"
                }`}
                style={active ? { borderColor: info.color, backgroundColor: `${info.color}22` } : undefined}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: info.color }} />
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
