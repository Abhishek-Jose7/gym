"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Cloud,
  Dumbbell,
  PlusSquare,
  Share,
  Smartphone,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  CALIBRATION_LIFTS,
  importBestSetsFromCsv,
  saveCalibrationBaseline,
  type CalibrationLiftInput,
} from "@/lib/calibration";
import {
  isCloudApiConfigured,
  loginCloudAccount,
  registerCloudAccount,
} from "@/lib/cloud-auth";
import { toLogicalDate } from "@/lib/date";
import { db } from "@/lib/db";
import { scoreToRank } from "@/lib/ranks";
import { flushSyncQueue } from "@/lib/sync";
import { calculateInitialTargets } from "@/lib/tdee-engine";
import { displayToKg, estimate1RM } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import type { GoalType, UnitSystem, UserProfile } from "@/types/db";

interface OnboardingModalProps {
  profile: UserProfile;
  onComplete: () => void;
}

const EQUIPMENT_OPTIONS = ["barbell", "dumbbell", "cable", "machine", "bodyweight", "kettlebell", "bands"];
const COMMON_INJURIES = [
  "Left Shoulder Impingement",
  "Right Shoulder",
  "Lower Back",
  "Left Knee",
  "Right Knee",
  "Elbow Tendonitis",
  "Wrist Pain",
];

function detectIosNonStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && "ontouchend" in document);
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return isIos && !isStandalone;
}

export function OnboardingModal({ profile, onComplete }: OnboardingModalProps) {
  const [iosGate, setIosGate] = useState(false);
  const [step, setStep] = useState(1); // 1..5
  const totalSteps = 5;

  // Step 1: Goal & Identity
  const [goalType, setGoalType] = useState<GoalType>(profile.goal_type);
  const [unit, setUnit] = useState<UnitSystem>(profile.unit_system);
  const [sex, setSex] = useState<"male" | "female" | "other">(profile.sex);

  // Step 2: Body & TDEE
  const [age, setAge] = useState(String(profile.age || 25));
  const [heightCm, setHeightCm] = useState(String(profile.height_cm || 176));
  const [weightInput, setWeightInput] = useState(profile.unit_system === "kg" ? "75" : "165");
  const [activity, setActivity] = useState<UserProfile["activity_level"]>(profile.activity_level);
  const [dietPref, setDietPref] = useState(profile.diet_preference || "high-protein balanced");

  // Step 3: Existing Lifter Strength Calibration
  const [experience, setExperience] = useState<"new" | "beginner" | "intermediate" | "advanced">("intermediate");
  const [calib, setCalib] = useState<Record<CalibrationLiftInput["key"], { w: string; r: string }>>({
    bench: { w: "", r: "5" },
    squat: { w: "", r: "5" },
    deadlift: { w: "", r: "5" },
    pulldown: { w: "", r: "8" },
    ohp: { w: "", r: "8" },
    curl: { w: "", r: "10" },
  });
  const csvRef = useRef<HTMLInputElement>(null);
  const [csvCount, setCsvCount] = useState<number | null>(null);
  const [csvRaw, setCsvRaw] = useState<string | null>(null);

  // Step 4: Equipment, Injuries & Starting Split
  const [equipment, setEquipment] = useState<string[]>(profile.equipment_profile);
  const [injuries, setInjuries] = useState<string[]>(profile.injuries);
  const [preferredSplit, setPreferredSplit] = useState<"PPL" | "Upper/Lower" | "Full Body">("PPL");

  // Step 5: Optional Zero-Email Cloudflare D1 Cloud Sync
  const [authMode, setAuthMode] = useState<"register" | "login">("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (detectIosNonStandalone()) setIosGate(true);
  }, []);

  const toggleArr = (arr: string[], val: string, setter: (next: string[]) => void) => {
    setter(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const weightKg = Math.max(35, displayToKg(Number(weightInput) || 75, unit));
  const previewTargets = useMemo(
    () =>
      calculateInitialTargets({
        sex,
        age: Number(age) || 25,
        height_cm: Number(heightCm) || 176,
        weight_kg: weightKg,
        activity_level: activity,
        goal_type: goalType,
      }),
    [sex, age, heightCm, weightKg, activity, goalType]
  );

  // Instant Rank Badge preview right inside Step 3!
  const benchPreviewRank = useMemo(() => {
    const w = Number(calib.bench.w);
    const r = Number(calib.bench.r);
    if (!w || !r) return null;
    const e1rm = estimate1RM(displayToKg(w, unit), r);
    const ratio = e1rm / weightKg;
    // Map chest ratio roughly to score preview
    const score =
      ratio < 0.55
        ? (ratio / 0.55) * 18
        : ratio < 1.0
          ? 18 + ((ratio - 0.55) / 0.45) * 28
          : ratio < 1.45
            ? 46 + ((ratio - 1.0) / 0.45) * 32
            : 78 + ((ratio - 1.45) / 0.4) * 22;
    return scoreToRank(Math.round(score * 0.92)).meta;
  }, [calib.bench, unit, weightKg]);

  const handleCsvPicked = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCsvRaw(text);
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    setCsvCount(Math.max(0, lines.length - 1));
  };

  const finishOnboarding = async (connectCloud: boolean) => {
    setSaving(true);
    setAuthErr(null);

    try {
      if (connectCloud && username.trim() && password) {
        if (authMode === "register") {
          await registerCloudAccount(username.trim(), password);
        } else {
          await loginCloudAccount(username.trim(), password);
        }
      }

      const now = new Date().toISOString();
      const routines = await db.routines.toArray();
      const chosenRoutine = routines.find((r) => r.split_name === preferredSplit) ?? routines[0];

      await db.users_profile.update(profile.id, {
        goal_type: goalType,
        unit_system: unit,
        sex,
        age: Number(age) || 25,
        height_cm: Number(heightCm) || 176,
        activity_level: activity,
        kcal_target: previewTargets.kcal_target,
        protein_g: previewTargets.protein_g,
        carbs_g: previewTargets.carbs_g,
        fat_g: previewTargets.fat_g,
        active_split_id: chosenRoutine?.id ?? null,
        equipment_profile: equipment.length ? equipment : ["bodyweight"],
        injuries,
        bar_weight_kg: unit === "kg" ? 20 : 20.412,
        diet_preference: dietPref,
        onboarding_complete: true,
        sync_status: "pending",
        updated_at: now,
      });

      // Baseline morning weigh-in
      const today = toLogicalDate();
      const existing = await db.body_metrics.where("logical_date").equals(today).first();
      if (!existing && weightKg > 25) {
        await db.body_metrics.put({
          id: uuidv7(),
          user_id: profile.id,
          logical_date: today,
          weight_kg: weightKg,
          ema_weight_kg: weightKg,
          water_ml: 0,
          creatine_taken: false,
          sleep_hrs: null,
          waist_cm: null,
          chest_cm: null,
          arm_cm: null,
          thigh_cm: null,
          encrypted_photo_key: null,
          notes: "",
          sync_status: "pending",
          updated_at: now,
          deleted_at: null,
        });
      }

      // Apply experienced lifter baseline calibration or CSV history import!
      if (csvRaw) {
        await importBestSetsFromCsv(profile.id, csvRaw, unit);
      } else if (experience !== "new") {
        const lifts = (Object.entries(calib) as Array<[CalibrationLiftInput["key"], { w: string; r: string }]>)
          .map(([key, val]) => ({
            key,
            weightDisplay: Number(val.w) || 0,
            reps: Number(val.r) || 0,
          }))
          .filter((l) => l.weightDisplay > 0 && l.reps > 0);
        if (lifts.length > 0) {
          await saveCalibrationBaseline({ userId: profile.id, unit, lifts });
        }
      }

      if (connectCloud) {
        void flushSyncQueue();
      }
      onComplete();
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : "Could not complete setup.");
    } finally {
      setSaving(false);
    }
  };

  if (iosGate) {
    return (
      <div className="fixed inset-0 z-50 bg-[#0A0A0A] flex flex-col justify-between p-6 pt-safe pb-safe max-w-lg mx-auto">
        <div>
          <div className="w-12 h-12 rounded-2xl bg-[#10B981]/15 border border-[#10B981]/30 flex items-center justify-center mb-6">
            <Smartphone className="w-6 h-6 text-[#10B981]" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight mb-2">Install to Home Screen First</h1>
          <p className="text-sm text-[#A1A1AA] leading-relaxed mb-6">
            iOS Safari isolates storage between browser tabs and installed Home Screen PWAs. Installing first keeps your ranks, workouts, and encrypted vault unified.
          </p>
          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] flex items-center gap-3.5">
              <Share className="w-5 h-5 text-[#10B981] shrink-0" />
              <span className="text-sm"><strong>1. Tap Share</strong> in Safari&apos;s toolbar.</span>
            </div>
            <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] flex items-center gap-3.5">
              <PlusSquare className="w-5 h-5 text-[#10B981] shrink-0" />
              <span className="text-sm"><strong>2. Add to Home Screen</strong>, then launch LOCKIN from there.</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIosGate(false)}
          className="w-full py-3.5 rounded-2xl bg-[#141416] border border-[#242428] text-sm font-medium text-[#A1A1AA]"
        >
          Continue in Browser Tab Instead
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0A0A] flex flex-col">
      {/* Top Step Progress Header */}
      <div className="px-5 pt-safe pb-3 max-w-lg w-full mx-auto">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#10B981]">
            Step {step} of {totalSteps}
          </span>
          <span className="text-[11px] text-[#71717A]">LOCKIN Setup</span>
        </div>
        <div className="h-1.5 rounded-full bg-[#141416] overflow-hidden">
          <div
            className="h-full rounded-full bg-[#10B981] transition-all duration-300"
            style={{ width: `${(step / totalSteps) * 100}%` }}
          />
        </div>
      </div>

      {/* Step Body */}
      <div className="flex-1 overflow-y-auto px-5 py-3 max-w-lg w-full mx-auto space-y-5">
        {step === 1 && (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">What are we locking in?</h1>
              <p className="text-xs text-[#A1A1AA] mt-1">
                Sets your initial calorie pace, display units, and anatomical body map.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ["cut", "Cut", "Lean out (~−0.6%/wk)"],
                  ["recomp", "Recomp", "Build & tighten"],
                  ["lean_bulk", "Lean Bulk", "Add size (+0.25%/wk)"],
                  ["maintain", "Maintain", "Peak performance"],
                ] as const
              ).map(([g, title, desc]) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGoalType(g)}
                  className={`p-4 rounded-2xl border text-left transition ${
                    goalType === g
                      ? "bg-[#10B981]/15 border-[#10B981]"
                      : "bg-[#141416] border-[#242428]"
                  }`}
                >
                  <div className={`text-sm font-bold ${goalType === g ? "text-[#10B981]" : ""}`}>
                    {title}
                  </div>
                  <div className="text-[11px] text-[#A1A1AA] mt-0.5">{desc}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1.5">Units</label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#141416] border border-[#242428]">
                  {(["kg", "lb"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        if (u !== unit) {
                          const v = Number(weightInput) || 75;
                          setWeightInput(u === "lb" ? String(Math.round(v * 2.20462)) : String(Math.round(v / 2.20462)));
                          setUnit(u);
                        }
                      }}
                      className={`py-2 rounded-lg text-xs font-bold uppercase ${
                        unit === u ? "bg-[#10B981] text-[#0A0A0A]" : "text-[#A1A1AA]"
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs text-[#A1A1AA] mb-1.5">Anatomy Model</label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#141416] border border-[#242428]">
                  {(["male", "female"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSex(s)}
                      className={`py-2 rounded-lg text-xs font-bold capitalize ${
                        sex === s ? "bg-[#10B981] text-[#0A0A0A]" : "text-[#A1A1AA]"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Body stats &amp; starting macros</h1>
              <p className="text-xs text-[#A1A1AA] mt-1">
                Every Sunday, the adaptive TDEE engine nudges these ±50–150 kcal based on your real EMA weight trend.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#A1A1AA] mb-1">Weight ({unit})</label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#141416] border border-[#242428] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A1A1AA] mb-1">Height (cm)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#141416] border border-[#242428] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#A1A1AA] mb-1">Age</label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#141416] border border-[#242428] text-sm font-bold tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Weekly Activity</label>
              <select
                value={activity}
                onChange={(e) => setActivity(e.target.value as UserProfile["activity_level"])}
                className="w-full px-3 py-2.5 rounded-xl bg-[#141416] border border-[#242428] text-xs font-medium"
              >
                <option value="sedentary">Sedentary (desk + light lifting)</option>
                <option value="light">Light (3×/wk lifting)</option>
                <option value="moderate">Moderate (4–5×/wk lifting)</option>
                <option value="active">Active (6×/wk + high steps)</option>
                <option value="athlete">Athlete (2×/day or physical job)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-1.5">Diet Preference (Fill My Macros)</label>
              <input
                type="text"
                value={dietPref}
                onChange={(e) => setDietPref(e.target.value)}
                placeholder="e.g. Indian vegetarian high-protein, eggetarian, omnivore"
                className="w-full px-3 py-2.5 rounded-xl bg-[#141416] border border-[#242428] text-xs"
              />
            </div>

            <div className="p-4 rounded-2xl bg-[#141416] border border-[#10B981]/35">
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-xs text-[#A1A1AA]">Daily Target</span>
                <span className="text-2xl font-black text-[#10B981] tabular-nums">
                  {previewTargets.kcal_target} kcal
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="py-2 rounded-xl bg-[#0A0A0A]">
                  <div className="text-sm font-bold text-[#10B981]">{previewTargets.protein_g}g</div>
                  <div className="text-[10px] text-[#71717A]">Protein</div>
                </div>
                <div className="py-2 rounded-xl bg-[#0A0A0A]">
                  <div className="text-sm font-bold">{previewTargets.carbs_g}g</div>
                  <div className="text-[10px] text-[#71717A]">Carbs</div>
                </div>
                <div className="py-2 rounded-xl bg-[#0A0A0A]">
                  <div className="text-sm font-bold">{previewTargets.fat_g}g</div>
                  <div className="text-[10px] text-[#71717A]">Fat</div>
                </div>
              </div>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#A855F7]/20 text-purple-300 mb-2">
                <Sparkles className="w-3 h-3" /> Already lift? Calibrate Day 1 Ranks!
              </div>
              <h1 className="text-2xl font-bold tracking-tight">Strength Baseline</h1>
              <p className="text-xs text-[#A1A1AA] mt-1">
                Enter a few current working sets so you don&apos;t start at Rank F — or import your Hevy / Strong CSV.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["new", "Brand New", "Start fresh at Rank F"],
                  ["beginner", "6–18 mo", "Enter a lift or two"],
                  ["intermediate", "1.5–3 yrs", "Calibrate core lifts"],
                  ["advanced", "3+ yrs", "Calibrate or import CSV"],
                ] as const
              ).map(([id, label, sub]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setExperience(id)}
                  className={`p-3 rounded-xl border text-left ${
                    experience === id
                      ? "bg-[#10B981]/15 border-[#10B981] text-[#10B981]"
                      : "bg-[#141416] border-[#242428] text-[#A1A1AA]"
                  }`}
                >
                  <div className="text-xs font-bold">{label}</div>
                  <div className="text-[10px] opacity-80">{sub}</div>
                </button>
              ))}
            </div>

            {experience !== "new" && (
              <div className="space-y-3">
                <div className="space-y-2">
                  {CALIBRATION_LIFTS.slice(0, 5).map((lift) => (
                    <div
                      key={lift.key}
                      className="p-2.5 rounded-xl bg-[#141416] border border-[#242428] flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-medium flex-1 truncate">{lift.label}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        placeholder={unit}
                        value={calib[lift.key].w}
                        onChange={(e) =>
                          setCalib((prev) => ({
                            ...prev,
                            [lift.key]: { ...prev[lift.key], w: e.target.value },
                          }))
                        }
                        className="w-16 px-2 py-1.5 rounded-lg bg-[#0A0A0A] border border-[#242428] text-xs text-center font-bold tabular-nums"
                      />
                      <span className="text-[#71717A] text-xs">×</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        placeholder="reps"
                        value={calib[lift.key].r}
                        onChange={(e) =>
                          setCalib((prev) => ({
                            ...prev,
                            [lift.key]: { ...prev[lift.key], r: e.target.value },
                          }))
                        }
                        className="w-12 px-2 py-1.5 rounded-lg bg-[#0A0A0A] border border-[#242428] text-xs text-center font-bold tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                {benchPreviewRank && (
                  <div
                    className="p-3 rounded-xl bg-[#141416] border flex items-center justify-between"
                    style={{ borderColor: `${benchPreviewRank.color}66` }}
                  >
                    <span className="text-xs text-[#A1A1AA]">Estimated Starting Chest Rank</span>
                    <span className="text-sm font-black" style={{ color: benchPreviewRank.color }}>
                      Rank {benchPreviewRank.tier} · {benchPreviewRank.label}
                    </span>
                  </div>
                )}

                <input
                  ref={csvRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => void handleCsvPicked(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => csvRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-[#141416] border border-dashed border-[#242428] text-xs font-semibold text-[#38BDF8] flex items-center justify-center gap-2"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {csvCount !== null
                    ? `CSV Loaded (${csvCount} rows ready to import)`
                    : "Or Import Hevy / Strong Workout CSV"}
                </button>
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Gym setup &amp; safety</h1>
              <p className="text-xs text-[#A1A1AA] mt-1">
                Powers equipment-aware swaps and filters movements that bother sore joints.
              </p>
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-2">Starting Split</label>
              <div className="grid grid-cols-3 gap-2">
                {(["PPL", "Upper/Lower", "Full Body"] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setPreferredSplit(sp)}
                    className={`py-2.5 px-2 rounded-xl border text-xs font-semibold ${
                      preferredSplit === sp
                        ? "bg-[#10B981]/15 border-[#10B981] text-[#10B981]"
                        : "bg-[#141416] border-[#242428] text-[#A1A1AA]"
                    }`}
                  >
                    <Dumbbell className="w-3.5 h-3.5 mx-auto mb-1" />
                    {sp}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-2">Available Equipment</label>
              <div className="flex flex-wrap gap-1.5">
                {EQUIPMENT_OPTIONS.map((eq) => {
                  const active = equipment.includes(eq);
                  return (
                    <button
                      key={eq}
                      type="button"
                      onClick={() => toggleArr(equipment, eq, setEquipment)}
                      className={`px-3 py-1.5 rounded-full text-xs capitalize border flex items-center gap-1 ${
                        active
                          ? "bg-[#10B981]/15 border-[#10B981]/60 text-[#10B981]"
                          : "bg-[#141416] border-[#242428] text-[#71717A]"
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      {eq}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#A1A1AA] mb-2">Soreness / Injury Guardrails (optional)</label>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_INJURIES.map((inj) => {
                  const active = injuries.includes(inj);
                  return (
                    <button
                      key={inj}
                      type="button"
                      onClick={() => toggleArr(injuries, inj, setInjuries)}
                      className={`px-2.5 py-1.5 rounded-full text-[11px] border ${
                        active
                          ? "bg-[#F59E0B]/15 border-[#F59E0B]/60 text-[#F59E0B]"
                          : "bg-[#141416] border-[#242428] text-[#71717A]"
                      }`}
                    >
                      {inj}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {step === 5 && (
          <>
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] mb-2">
                <Cloud className="w-3 h-3" /> Zero-Pause Cloudflare D1 · Zero Emails
              </div>
              <h1 className="text-2xl font-bold tracking-tight">Backup &amp; Sync (Optional)</h1>
              <p className="text-xs text-[#A1A1AA] mt-1">
                Create a simple username + password on your Cloudflare D1 database to sync across devices — no email required. Progress photos always stay local-only.
              </p>
            </div>

            {isCloudApiConfigured() ? (
              <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0A0A0A] border border-[#242428]">
                  {(["register", "login"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAuthMode(m)}
                      className={`py-1.5 rounded-lg text-xs font-semibold ${
                        authMode === m ? "bg-[#141416] text-[#10B981]" : "text-[#71717A]"
                      }`}
                    >
                      {m === "register" ? "Create Account" : "Sign In"}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username (3–32 chars)"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (8+ chars)"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
                />
                {authErr && <p className="text-xs text-red-400">{authErr}</p>}
                <button
                  type="button"
                  disabled={saving || username.trim().length < 3 || password.length < 8}
                  onClick={() => void finishOnboarding(true)}
                  className="w-full py-3 rounded-xl bg-[#10B981] text-[#0A0A0A] text-sm font-bold disabled:opacity-45"
                >
                  {saving ? "Locking In…" : authMode === "register" ? "Create D1 Account & Start" : "Sign In & Start"}
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] text-xs text-[#A1A1AA]">
                No Cloudflare Worker URL configured yet — you&apos;ll start in <strong>100% offline local-only mode</strong> and can connect D1 sync anytime in Settings.
              </div>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={() => void finishOnboarding(false)}
              className="w-full py-3.5 rounded-2xl bg-[#141416] border border-[#242428] text-sm font-semibold text-[#F4F4F5] hover:border-[#10B981]/50"
            >
              {saving ? "Starting…" : "Stay Local-Only (Offline First)"}
            </button>
          </>
        )}
      </div>

      {/* Bottom Navigation Buttons */}
      <div className="px-5 py-3 pb-safe border-t border-[#242428] max-w-lg w-full mx-auto flex gap-2.5">
        {step > 1 && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="px-4 py-3.5 rounded-2xl bg-[#141416] border border-[#242428] text-sm font-semibold flex items-center gap-1"
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>
        )}
        {step < totalSteps && (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(totalSteps, s + 1))}
            className="flex-1 py-3.5 rounded-2xl bg-[#10B981] text-[#0A0A0A] text-sm font-bold flex items-center justify-center gap-1.5"
          >
            {step === 3 && experience === "new" ? "Skip Calibration" : "Continue"}
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
