import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = "https://raw.githubusercontent.com/soroojshehryar/react-muscle-highlighter/main";
const OUT_TS = path.resolve(__dirname, "../apps/web/src/lib/anatomy-paths.ts");
const OUT_README_SVG = path.resolve(__dirname, "../docs/rank-tiers.svg");

async function fetchText(rel) {
  const res = await fetch(`${BASE}/${rel}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${rel}`);
  return res.text();
}

function parseBodyParts(tsSource) {
  // Convert exported TS array literal cleanly to JSON via Function evaluation (sandboxed pure data)
  const stripped = tsSource
    .replace(/import[\s\S]*?;\s*/g, "")
    .replace(/export\s+const\s+\w+\s*:\s*[^=]+=\s*/, "return ");
  // eslint-disable-next-line no-new-func
  return new Function(stripped)();
}

function extractOutlinePaths(wrapperSource) {
  const frontBlock = wrapperSource.match(/side\s*===\s*"front"\s*&&\s*\(([\s\S]*?)\)\}/);
  const backBlock = wrapperSource.match(/side\s*===\s*"back"\s*&&\s*\(([\s\S]*?)\)\}/);
  const grab = (blk) => {
    if (!blk) return [];
    return [...blk[1].matchAll(/d="([^"]+)"/g)].map((m) => m[1]);
  };
  return { front: grab(frontBlock), back: grab(backBlock) };
}

function renderSvgPathsForStatic(parts, side, colorMap, defaultColor, viewXOffset = 0) {
  const lines = [];
  for (const part of parts) {
    const slug = part.slug;
    const isStructural = slug === "head" || slug === "hair" || slug === "hands" || slug === "feet" || slug === "ankles" || slug === "knees";
    const fill = isStructural ? (slug === "hair" ? "#1E1E24" : "#222228") : (colorMap[slug] || defaultColor);
    const opacity = isStructural ? 0.92 : 0.88;
    const allPaths = [
      ...(part.path?.common || []),
      ...(part.path?.left || []),
      ...(part.path?.right || []),
    ];
    for (const d of allPaths) {
      lines.push(
        `<path d="${d}" fill="${fill}" fill-opacity="${opacity}" stroke="#0A0A0A" stroke-width="2.2" stroke-linejoin="round"/>`
      );
    }
  }
  return lines.join("\n      ");
}

async function main() {
  console.log("Fetching MIT-licensed anatomy vectors from soroojshehryar/react-muscle-highlighter...");
  const [mFrontSrc, mBackSrc, mWrapSrc, fFrontSrc, fBackSrc, fWrapSrc] = await Promise.all([
    fetchText("assets/bodyFront.ts"),
    fetchText("assets/bodyBack.ts"),
    fetchText("components/SvgMaleWrapper.tsx"),
    fetchText("assets/bodyFemaleFront.ts"),
    fetchText("assets/bodyFemaleBack.ts"),
    fetchText("components/SvgFemaleWrapper.tsx"),
  ]);

  const maleFront = parseBodyParts(mFrontSrc);
  const maleBack = parseBodyParts(mBackSrc);
  const maleOutlines = extractOutlinePaths(mWrapSrc);

  const femaleFront = parseBodyParts(fFrontSrc);
  const femaleBack = parseBodyParts(fBackSrc);
  const femaleOutlines = extractOutlinePaths(fWrapSrc);

  const tsOutput = `/*
 * Real sculpted human anatomy SVG vectors (anterior & posterior, male & female).
 * Source: soroojshehryar/react-muscle-highlighter (MIT License).
 * Copyright (c) soroojshehryar / react-body-highlighter contributors.
 */

export interface AnatomyPart {
  slug: string;
  color?: string;
  path: {
    common?: string[];
    left?: string[];
    right?: string[];
  };
}

export interface AnatomyOutline {
  front: string[];
  back: string[];
}

export const MALE_FRONT_VIEWBOX = "0 0 724 1448";
export const MALE_BACK_VIEWBOX = "724 0 724 1448";
export const FEMALE_FRONT_VIEWBOX = "0 0 724 1448";
export const FEMALE_BACK_VIEWBOX = "724 0 724 1448";

export const MALE_FRONT_PARTS: AnatomyPart[] = ${JSON.stringify(maleFront)};

export const MALE_BACK_PARTS: AnatomyPart[] = ${JSON.stringify(maleBack)};

export const MALE_OUTLINES: AnatomyOutline = ${JSON.stringify(maleOutlines)};

export const FEMALE_FRONT_PARTS: AnatomyPart[] = ${JSON.stringify(femaleFront)};

export const FEMALE_BACK_PARTS: AnatomyPart[] = ${JSON.stringify(femaleBack)};

export const FEMALE_OUTLINES: AnatomyOutline = ${JSON.stringify(femaleOutlines)};
`;

  fs.mkdirSync(path.dirname(OUT_TS), { recursive: true });
  fs.writeFileSync(OUT_TS, tsOutput, "utf8");
  console.log(`Wrote ${OUT_TS} (${(fs.statSync(OUT_TS).size / 1024).toFixed(1)} KB)`);

  // Also regenerate docs/rank-tiers.svg using the EXACT real sculpted human anatomy paths + callouts!
  const rankColors = {
    neck: "#A855F7",
    trapezius: "#A855F7",
    deltoids: "#F59E0B",
    chest: "#F43F5E",
    biceps: "#A855F7",
    triceps: "#F59E0B",
    forearm: "#38BDF8",
    abs: "#10B981",
    obliques: "#10B981",
    adductors: "#38BDF8",
    quadriceps: "#2DD4BF",
    tibialis: "#38BDF8",
    calves: "#A8A29E",
    "upper-back": "#F59E0B",
    "lower-back": "#A855F7",
    gluteal: "#A855F7",
    hamstring: "#10B981",
  };

    const chestPart = maleFront.find((p) => p.slug === "chest");
  const chestPaths = chestPart ? [...(chestPart.path.left || []), ...(chestPart.path.right || [])] : [];
  const fDelt = maleFront.find((p) => p.slug === "deltoids");
  const fDeltL = fDelt?.path.left || [];
  const fDeltR = fDelt?.path.right || [];
  const bDelt = maleBack.find((p) => p.slug === "deltoids");
  const bDeltL = bDelt?.path.left || [];
  const bDeltR = bDelt?.path.right || [];

  const slicedGroup = (list, clip, fill) =>
    `<g clip-path="url(#${clip})">${list.map((d) => `<path d="${d}" fill="${fill}" fill-opacity="0.9" stroke="#0A0A0A" stroke-width="2" stroke-linejoin="round"/>`).join("")}</g>`;

  const frontSvgInner =
    renderSvgPathsForStatic(maleFront.filter((p) => p.slug !== "chest" && p.slug !== "deltoids"), "front", rankColors, "#52525B") +
    slicedGroup(chestPaths, "rd-cu", "#F59E0B") + // Upper Chest A
    slicedGroup(chestPaths, "rd-cm", "#F43F5E") + // Mid Chest S
    slicedGroup(chestPaths, "rd-cl", "#A855F7") + // Lower Chest B
    `<line x1="240" y1="358" x2="490" y2="358" stroke="#0A0A0A" stroke-width="2.5"/>` +
    `<line x1="240" y1="401" x2="490" y2="401" stroke="#0A0A0A" stroke-width="2.5"/>` +
    slicedGroup(fDeltL, "rd-fdls", "#10B981") + // Side Delt C
    slicedGroup(fDeltL, "rd-fdlf", "#F59E0B") + // Front Delt A
    slicedGroup(fDeltR, "rd-fdrf", "#F59E0B") + // Front Delt A
    slicedGroup(fDeltR, "rd-fdrs", "#10B981") + // Side Delt C
    `<line x1="229" y1="295" x2="229" y2="395" stroke="#0A0A0A" stroke-width="2.5"/>` +
    `<line x1="497" y1="295" x2="497" y2="395" stroke="#0A0A0A" stroke-width="2.5"/>`;

  const backSvgInner =
    renderSvgPathsForStatic(maleBack.filter((p) => p.slug !== "deltoids"), "back", rankColors, "#52525B") +
    slicedGroup(bDeltL, "rd-bdls", "#10B981") + // Side Delt C
    slicedGroup(bDeltL, "rd-bdlr", "#38BDF8") + // Rear Delt D
    slicedGroup(bDeltR, "rd-bdrr", "#38BDF8") + // Rear Delt D
    slicedGroup(bDeltR, "rd-bdrs", "#10B981") + // Side Delt C
    `<line x1="944" y1="305" x2="944" y2="398" stroke="#0A0A0A" stroke-width="2.5"/>` +
    `<line x1="1221" y1="305" x2="1221" y2="398" stroke="#0A0A0A" stroke-width="2.5"/>`;
  const frontOutline = maleOutlines.front.map((d) => `<path d="${d}" fill="none" stroke="#3F3F46" stroke-width="3.2"/>`).join("");
  const backOutline = maleOutlines.back.map((d) => `<path d="${d}" fill="none" stroke="#3F3F46" stroke-width="3.2"/>`).join("");

  const readmeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 540" width="1200" height="540">
  <defs>
    <linearGradient id="tierBar" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#52525B"/>
      <stop offset="16%" stop-color="#A8A29E"/>
      <stop offset="32%" stop-color="#38BDF8"/>
      <stop offset="48%" stop-color="#10B981"/>
      <stop offset="64%" stop-color="#A855F7"/>
      <stop offset="78%" stop-color="#F59E0B"/>
      <stop offset="90%" stop-color="#F43F5E"/>
      <stop offset="100%" stop-color="#2DD4BF"/>
    </linearGradient>
    <radialGradient id="bodyHalo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#10B981" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#0A0A0A" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <rect width="1200" height="540" rx="24" fill="#0A0A0A" stroke="#242428" stroke-width="2"/>
  <text x="44" y="46" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="22" font-weight="800" fill="#F4F4F5">Gamified Human Anatomy Rank Map</text>
  <text x="44" y="70" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="13" fill="#A1A1AA">Real sculpted anterior &amp; posterior anatomy (MIT vector paths) · Every muscle ranked F → S+ via e1RM/BW + Volume XP</text>

  <!-- Anatomy Panel -->
  <rect x="44" y="90" width="540" height="414" rx="18" fill="#111114" stroke="#242428"/>
  <circle cx="314" cy="296" r="190" fill="url(#bodyHalo)"/>

  <text x="192" y="114" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" font-weight="700" letter-spacing="2" fill="#71717A">ANTERIOR (FRONT)</text>
  <text x="440" y="114" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" font-weight="700" letter-spacing="2" fill="#71717A">POSTERIOR (BACK)</text>

  <!-- Real Front Human Anatomy (Upper/Mid/Lower Chest & Front/Side Delts split) -->
  <svg x="102" y="122" width="180" height="360" viewBox="0 0 724 1448">
    <defs>
      <clipPath id="rd-cu"><rect x="0" y="250" width="724" height="108"/></clipPath>
      <clipPath id="rd-cm"><rect x="0" y="358" width="724" height="43"/></clipPath>
      <clipPath id="rd-cl"><rect x="0" y="401" width="724" height="120"/></clipPath>
      <clipPath id="rd-fdls"><rect x="0" y="240" width="229" height="220"/></clipPath>
      <clipPath id="rd-fdlf"><rect x="229" y="240" width="200" height="220"/></clipPath>
      <clipPath id="rd-fdrf"><rect x="350" y="240" width="147" height="220"/></clipPath>
      <clipPath id="rd-fdrs"><rect x="497" y="240" width="250" height="220"/></clipPath>
    </defs>
    ${frontOutline}
    ${frontSvgInner}
  </svg>

  <!-- Real Back Human Anatomy (Side/Rear Delts split) -->
  <svg x="350" y="122" width="180" height="360" viewBox="724 0 724 1448">
    <defs>
      <clipPath id="rd-bdls"><rect x="724" y="240" width="220" height="220"/></clipPath>
      <clipPath id="rd-bdlr"><rect x="944" y="240" width="200" height="220"/></clipPath>
      <clipPath id="rd-bdrr"><rect x="1080" y="240" width="141" height="220"/></clipPath>
      <clipPath id="rd-bdrs"><rect x="1221" y="240" width="280" height="220"/></clipPath>
    </defs>
    ${backOutline}
    ${backSvgInner}
  </svg>

  <!-- Pixel-Exact Anatomical Callout Labels (sub-heads clearly marked) -->
  <g font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="9" font-weight="700">
    <!-- Front left -->
    <line x1="168" y1="196" x2="112" y2="164" stroke="#A855F7" stroke-width="1"/>
    <circle cx="168" cy="196" r="2.4" fill="#A855F7"/>
    <text x="108" y="167" text-anchor="end" fill="#D8B4FE">Traps · B</text>

    <line x1="154" y1="207" x2="112" y2="184" stroke="#10B981" stroke-width="1"/>
    <circle cx="154" cy="207" r="2.4" fill="#10B981"/>
    <text x="108" y="187" text-anchor="end" fill="#6EE7B7">Side Delt · C</text>

    <line x1="164" y1="208" x2="112" y2="204" stroke="#F59E0B" stroke-width="1"/>
    <circle cx="164" cy="208" r="2.4" fill="#F59E0B"/>
    <text x="108" y="207" text-anchor="end" fill="#FCD34D">Front Delt · A</text>

    <line x1="179" y1="206" x2="112" y2="224" stroke="#F59E0B" stroke-width="1"/>
    <circle cx="179" cy="206" r="2.4" fill="#F59E0B"/>
    <text x="108" y="227" text-anchor="end" fill="#FCD34D">Upper Chest · A</text>

    <line x1="179" y1="216" x2="112" y2="244" stroke="#F43F5E" stroke-width="1"/>
    <circle cx="179" cy="216" r="2.4" fill="#F43F5E"/>
    <text x="108" y="247" text-anchor="end" fill="#FDA4AF">Mid Chest · S</text>

    <line x1="179" y1="226" x2="112" y2="264" stroke="#A855F7" stroke-width="1"/>
    <circle cx="179" cy="226" r="2.4" fill="#A855F7"/>
    <text x="108" y="267" text-anchor="end" fill="#D8B4FE">Lower Chest · B</text>

    <line x1="152" y1="234" x2="112" y2="284" stroke="#A855F7" stroke-width="1"/>
    <circle cx="152" cy="234" r="2.4" fill="#A855F7"/>
    <text x="108" y="287" text-anchor="end" fill="#D8B4FE">Biceps · B</text>

    <line x1="179" y1="264" x2="112" y2="306" stroke="#10B981" stroke-width="1"/>
    <circle cx="179" cy="264" r="2.4" fill="#10B981"/>
    <text x="108" y="309" text-anchor="end" fill="#6EE7B7">Abs · C</text>

    <line x1="173" y1="323" x2="112" y2="338" stroke="#2DD4BF" stroke-width="1"/>
    <circle cx="173" cy="323" r="2.4" fill="#2DD4BF"/>
    <text x="108" y="341" text-anchor="end" fill="#5EEAD4">Quads · S+</text>

    <line x1="173" y1="392" x2="112" y2="404" stroke="#A8A29E" stroke-width="1"/>
    <circle cx="173" cy="392" r="2.4" fill="#A8A29E"/>
    <text x="108" y="407" text-anchor="end" fill="#D6D3D1">Calves · E</text>

    <!-- Back right -->
    <line x1="459" y1="196" x2="512" y2="174" stroke="#A855F7" stroke-width="1"/>
    <circle cx="459" cy="196" r="2.4" fill="#A855F7"/>
    <text x="516" y="177" fill="#D8B4FE">Traps · B</text>

    <line x1="479" y1="210" x2="512" y2="196" stroke="#10B981" stroke-width="1"/>
    <circle cx="479" cy="210" r="2.4" fill="#10B981"/>
    <text x="516" y="199" fill="#6EE7B7">Side Delt · C</text>

    <line x1="468" y1="208" x2="512" y2="218" stroke="#38BDF8" stroke-width="1"/>
    <circle cx="468" cy="208" r="2.4" fill="#38BDF8"/>
    <text x="516" y="221" fill="#7DD3FC">Rear Delt · D</text>

    <line x1="456" y1="226" x2="512" y2="240" stroke="#F59E0B" stroke-width="1"/>
    <circle cx="456" cy="226" r="2.4" fill="#F59E0B"/>
    <text x="516" y="243" fill="#FCD34D">Lats · A</text>

    <line x1="478" y1="236" x2="512" y2="262" stroke="#F59E0B" stroke-width="1"/>
    <circle cx="478" cy="236" r="2.4" fill="#F59E0B"/>
    <text x="516" y="265" fill="#FCD34D">Triceps · A</text>

    <line x1="452" y1="264" x2="512" y2="284" stroke="#A855F7" stroke-width="1"/>
    <circle cx="452" cy="264" r="2.4" fill="#A855F7"/>
    <text x="516" y="287" fill="#D8B4FE">Erectors · B</text>

    <line x1="453" y1="296" x2="512" y2="328" stroke="#A855F7" stroke-width="1"/>
    <circle cx="453" cy="296" r="2.4" fill="#A855F7"/>
    <text x="516" y="331" fill="#D8B4FE">Glutes · B</text>

    <line x1="447" y1="339" x2="512" y2="364" stroke="#10B981" stroke-width="1"/>
    <circle cx="447" cy="339" r="2.4" fill="#10B981"/>
    <text x="516" y="367" fill="#6EE7B7">Hamstrings · C</text>

    <line x1="456" y1="403" x2="512" y2="404" stroke="#A8A29E" stroke-width="1"/>
    <circle cx="456" cy="403" r="2.4" fill="#A8A29E"/>
    <text x="516" y="407" fill="#D6D3D1">Calves · E</text>
  </g>

  <!-- Right Side: Rank Tier Legend Cards -->
  <rect x="614" y="90" width="542" height="8" rx="4" fill="url(#tierBar)"/>
  <g transform="translate(614, 114)" font-family="Inter, ui-sans-serif, system-ui, sans-serif">
    <rect x="0" y="0" width="263" height="86" rx="14" fill="#141416" stroke="#52525B"/>
    <text x="18" y="42" font-size="30" font-weight="900" fill="#71717A">F</text>
    <text x="58" y="34" font-size="15" font-weight="700" fill="#F4F4F5">Novice</text>
    <text x="58" y="54" font-size="11" fill="#71717A">Score 0–13 · Baseline</text>

    <rect x="279" y="0" width="263" height="86" rx="14" fill="#141416" stroke="#A8A29E"/>
    <text x="297" y="42" font-size="30" font-weight="900" fill="#D6D3D1">E</text>
    <text x="337" y="34" font-size="15" font-weight="700" fill="#F4F4F5">Beginner</text>
    <text x="337" y="54" font-size="11" fill="#A8A29E">Score 14–27 · 0.55× BW bench</text>

    <rect x="0" y="101" width="263" height="86" rx="14" fill="#141416" stroke="#38BDF8"/>
    <text x="18" y="143" font-size="30" font-weight="900" fill="#38BDF8">D</text>
    <text x="58" y="135" font-size="15" font-weight="700" fill="#F4F4F5">Apprentice</text>
    <text x="58" y="155" font-size="11" fill="#7DD3FC">Score 28–43 · Solid form</text>

    <rect x="279" y="101" width="263" height="86" rx="14" fill="#141416" stroke="#10B981"/>
    <text x="297" y="143" font-size="30" font-weight="900" fill="#10B981">C</text>
    <text x="337" y="135" font-size="15" font-weight="700" fill="#F4F4F5">Intermediate</text>
    <text x="337" y="155" font-size="11" fill="#6EE7B7">Score 44–59 · ~1.0× BW bench</text>

    <rect x="0" y="202" width="263" height="86" rx="14" fill="#141416" stroke="#A855F7"/>
    <text x="18" y="244" font-size="30" font-weight="900" fill="#A855F7">B</text>
    <text x="58" y="236" font-size="15" font-weight="700" fill="#F4F4F5">Proficient</text>
    <text x="58" y="256" font-size="11" fill="#D8B4FE">Score 60–75 · Dedicated lifter</text>

    <rect x="279" y="202" width="263" height="86" rx="14" fill="#141416" stroke="#F59E0B"/>
    <text x="297" y="244" font-size="30" font-weight="900" fill="#F59E0B">A</text>
    <text x="337" y="236" font-size="15" font-weight="700" fill="#F4F4F5">Advanced</text>
    <text x="337" y="256" font-size="11" fill="#FCD34D">Score 76–89 · ~1.45× BW bench</text>

    <rect x="0" y="303" width="263" height="86" rx="14" fill="#141416" stroke="#F43F5E" stroke-width="1.6"/>
    <text x="18" y="345" font-size="30" font-weight="900" fill="#F43F5E">S</text>
    <text x="58" y="337" font-size="15" font-weight="700" fill="#F4F4F5">Elite</text>
    <text x="58" y="357" font-size="11" fill="#FDA4AF">Score 90–99 · Top 1% aesthetic</text>

    <rect x="279" y="303" width="263" height="86" rx="14" fill="#042F2E" stroke="#2DD4BF" stroke-width="2"/>
    <text x="293" y="345" font-size="25" font-weight="900" fill="#2DD4BF">S+</text>
    <text x="339" y="337" font-size="15" font-weight="700" fill="#F4F4F5">Apex</text>
    <text x="339" y="357" font-size="11" fill="#99F6E4">Score 100+ · ~1.85× BW + volume</text>
  </g>
</svg>
`;

  fs.writeFileSync(OUT_README_SVG, readmeSvg, "utf8");
  console.log(`Wrote real-anatomy README visual to ${OUT_README_SVG}`);
  console.log("Male front slugs:", maleFront.map((p) => p.slug).join(", "));
  console.log("Male back slugs:", maleBack.map((p) => p.slug).join(", "));
  console.log("Female front slugs:", femaleFront.map((p) => p.slug).join(", "));
  console.log("Female back slugs:", femaleBack.map((p) => p.slug).join(", "));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
