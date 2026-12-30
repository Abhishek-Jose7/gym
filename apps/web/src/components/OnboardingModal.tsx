"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Dumbbell,
  ShieldCheck,
  Trophy,
  Upload,
  WifiOff,
} from "lucide-react";
import {
  CALIBRATION_GROUPS,
  getCalibrationExercisesForGroup,
  importBestSetsFromCsv,
  saveFlexibleCalibration,
  saveQuickSelfEstimate,
  type CalibrationGroupId,
  type CalibrationLiftEntry,
  type SelfEstimateLevel,
} from "@/lib/calibration";
import {
  getStoredUser,
  isCloudApiConfigured,
  loginCloudAccount,
  loginWithGoogleCredential,
  registerCloudAccount,
  type CloudUser,
} from "@/lib/cloud-auth";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { LockinLogo } from "./LockinLogo";
import { toLogicalDate } from "@/lib/date";
import { db } from "@/lib/db";
import { DEFAULT_LOCAL_USER_ID, DEFAULT_MEAL_TIMES } from "@/lib/defaults";
import { formatMuscleLabel, resolvePrimaryMuscle } from "@/lib/muscles";
import { previewRankForLift } from "@/lib/ranks";
import {
  applyDynamicSplit,
  autoNameDayFromMuscles,
  SPLIT_MUSCLE_CHIPS,
  SPLIT_PRESETS,
  type CustomDayDraft,
} from "@/lib/split-builder";
import { flushSyncQueue, pullCloudAccountOnly } from "@/lib/sync";
import { calculateInitialTargets } from "@/lib/tdee-engine";
import { displayToKg, getExerciseLoggingHint } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import type { DietType, Exercise, GoalType, UnitSystem, UserProfile } from "@/types/db";

interface OnboardingModalProps {
  profile: UserProfile;
  cloudUser: CloudUser | null;
  onCloudUserChange: (user: CloudUser | null) => void;
  topBanner?: React.ReactNode;
  onComplete: (message?: string) => void;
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

export function OnboardingModal({
  profile,
  cloudUser,
  onCloudUserChange,
  topBanner,
  onComplete,
}: OnboardingModalProps) {
  // Step 0 = Sign in / Sign up first (skipped if already signed in or API not configured)
  const [step, setStep] = useState<number>(() =>
    !cloudUser && isCloudApiConfigured() ? 0 : 1
  );
  const totalSteps = 5;

  // Step 1: Goal & Identity
  const [goalType, setGoalType] = useState<GoalType>(profile.goal_type);
  const [unit, setUnit] = useState<UnitSystem>(profile.unit_system);
  const [sex, setSex] = useState<"male" | "female">(profile.sex === "female" ? "female" : "male");

  // Step 2: Body & TDEE
  const [age, setAge] = useState(String(profile.age || 25));
  const [heightCm, setHeightCm] = useState(String(profile.height_cm || 176));
  const [weightInput, setWeightInput] = useState(profile.unit_system === "kg" ? "75" : "165");
  const [activity, setActivity] = useState<UserProfile["activity_level"]>(profile.activity_level);
  const [dietPref, setDietPref] = useState(profile.diet_preference || "high-protein balanced");
  const [dietType, setDietType] = useState<DietType>(profile.diet_type ?? "non_veg");
  const [allergiesText, setAllergiesText] = useState((profile.allergies ?? []).join(", "));

  // Step 3: Flexible Strength Calibration (explicit Arms/Biceps/Triceps + 30-40+ real lifts per group!)
  const [experience, setExperience] = useState<"new" | "existing">("existing");
  const [calibTab, setCalibTab] = useState<"lifts" | "estimate" | "csv">("lifts");
  const [calibGroup, setCalibGroup] = useState<CalibrationGroupId>("chest");
  const [calibEqFilter, setCalibEqFilter] = useState<string>("all");
  const [library, setLibrary] = useState<Exercise[]>([]);
  const [liftSearch, setLiftSearch] = useState("");
  const [selectedLifts, setSelectedLifts] = useState<Array<{ ex: Exercise; w: string; r: string }>>([]);
  const [selfLevels, setSelfLevels] = useState<
    Record<"chest" | "back" | "legs" | "shoulders" | "biceps" | "triceps", SelfEstimateLevel>
  >({
    chest: "intermediate",
    back: "intermediate",
    legs: "apprentice",
    shoulders: "intermediate",
    biceps: "intermediate",
    triceps: "intermediate",
  });
  const [autoPopulateSplit, setAutoPopulateSplit] = useState(false);
  const csvRef = useRef<HTMLInputElement>(null);
  const [csvCount, setCsvCount] = useState<number | null>(null);
  const [csvRaw, setCsvRaw] = useState<string | null>(null);

  useEffect(() => {
    void db.exercises.toArray().then(setLibrary);
  }, []);

  // Step 4: Dynamic Split, Equipment & Injuries
  const [equipment, setEquipment] = useState<string[]>(profile.equipment_profile);
  const [injuries, setInjuries] = useState<string[]>(profile.injuries);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("hybrid_6");
  const [customDays, setCustomDays] = useState<CustomDayDraft[]>(() =>
    SPLIT_PRESETS.find((p) => p.id === "hybrid_6")!.days.map((d) => ({
      id: uuidv7(),
      day_name: d.day_name,
      day_of_week: d.day_of_week,
      muscles: [...d.muscles],
    }))
  );

  // Step 5: Meal Times & Gentle Reminders
  const [mealTimes, setMealTimes] = useState(() =>
    (profile.meal_times && profile.meal_times.length > 0 ? profile.meal_times : DEFAULT_MEAL_TIMES).map((m) => ({
      ...m,
    }))
  );
  const [mealRemindersOn, setMealRemindersOn] = useState(Boolean(profile.meal_reminders_enabled));
  const [waterRemindersOn, setWaterRemindersOn] = useState(Boolean(profile.water_reminders_enabled));
  const [waterGoalMl, setWaterGoalMl] = useState(profile.water_goal_ml ?? 3000);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported"
  );

  // Step 0: Sign in / Create account first
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authErr, setAuthErr] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleStep0Auth = async () => {
    setAuthBusy(true);
    setAuthErr(null);
    try {
      const res =
        authMode === "login"
          ? await loginCloudAccount(username.trim(), password)
          : await registerCloudAccount(username.trim(), password);
      onCloudUserChange(res.user);
      setPassword("");

      if (authMode === "login") {
        const pull = await pullCloudAccountOnly();
        if (pull.hasCompletedProfile) {
          onComplete(`Welcome back, ${res.user.username}!`);
          return;
        }
      }

      // Bind a local profile row to the real signed-in user id so onboarding updates the right row
      const existing = await db.users_profile.get(res.user.id);
      if (!existing) {
        await db.users_profile.put({
          ...profile,
          id: res.user.id,
          sync_status: "pending",
          updated_at: new Date().toISOString(),
        });
        if (profile.id === DEFAULT_LOCAL_USER_ID && profile.id !== res.user.id) {
          await db.users_profile.delete(DEFAULT_LOCAL_USER_ID).catch(() => {});
        }
      }
      setStep(1);
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStep0Google = async (credential: string) => {
    setAuthBusy(true);
    setAuthErr(null);
    try {
      const res = await loginWithGoogleCredential(credential);
      onCloudUserChange(res.user);

      if (!res.isNewUser) {
        const pull = await pullCloudAccountOnly();
        if (pull.hasCompletedProfile) {
          onComplete(`Welcome back, ${res.user.username}!`);
          return;
        }
      }

      const existing = await db.users_profile.get(res.user.id);
      if (!existing) {
        await db.users_profile.put({
          ...profile,
          id: res.user.id,
          sync_status: "pending",
          updated_at: new Date().toISOString(),
        });
        if (profile.id === DEFAULT_LOCAL_USER_ID && profile.id !== res.user.id) {
          await db.users_profile.delete(DEFAULT_LOCAL_USER_ID).catch(() => {});
        }
      }
      setStep(1);
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : "Could not sign in with Google.");
    } finally {
      setAuthBusy(false);
    }
  };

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

  const quickPickSuggestions = useMemo(() => {
    if (library.length === 0) return [];
    return getCalibrationExercisesForGroup(calibGroup, library, {
      equipmentFilter: calibEqFilter,
      search: liftSearch,
      limit: 36,
    });
  }, [calibGroup, calibEqFilter, liftSearch, library]);

  const searchHits = useMemo(() => {
    const q = liftSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    const picked = new Set(selectedLifts.map((s) => s.ex.id));
    return library
      .filter((e) => !picked.has(e.id) && e.name.toLowerCase().includes(q))
      .slice(0, 6);
  }, [liftSearch, library, selectedLifts]);

  const addLiftToCalib = (ex: Exercise) => {
    setSelectedLifts((prev) =>
      prev.some((p) => p.ex.id === ex.id) ? prev : [...prev, { ex, w: "", r: "8" }]
    );
    setLiftSearch("");
  };

  const handleCsvPicked = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCsvRaw(text);
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    setCsvCount(Math.max(0, lines.length - 1));
  };

  const finishOnboarding = async (skipAll = false) => {
    setSaving(true);
    setAuthErr(null);

    try {
      const activeUser = getStoredUser() ?? cloudUser;
      const targetUserId = activeUser?.id ?? profile.id;
      const now = new Date().toISOString();
      const parsedAllergies = allergiesText
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);

      const patch = {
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
        equipment_profile: equipment.length ? equipment : ["barbell", "dumbbell", "cable", "machine", "bodyweight"],
        injuries,
        bar_weight_kg: unit === "kg" ? 20 : 20.412,
        diet_preference: dietPref,
        diet_type: dietType,
        allergies: parsedAllergies,
        meal_times: mealTimes,
        meal_reminders_enabled: skipAll ? false : mealRemindersOn,
        water_reminders_enabled: skipAll ? false : waterRemindersOn,
        water_goal_ml: Math.max(1500, Math.min(8000, waterGoalMl)),
        onboarding_complete: true,
        sync_status: "pending" as const,
        updated_at: now,
      };

      const existingTarget = await db.users_profile.get(targetUserId);
      if (existingTarget) {
        await db.users_profile.update(targetUserId, patch);
      } else {
        await db.users_profile.put({ ...profile, ...patch, id: targetUserId });
        if (profile.id === DEFAULT_LOCAL_USER_ID && profile.id !== targetUserId) {
          await db.users_profile.delete(DEFAULT_LOCAL_USER_ID).catch(() => {});
        }
      }

      // Build chosen dynamic split (defaults to BLANK exercise lists so users enter lifts themselves!)
      const activePreset = SPLIT_PRESETS.find((p) => p.id === selectedPresetId);
      const validCustom = customDays.filter((d) => d.muscles.length > 0);
      if (validCustom.length > 0) {
        await applyDynamicSplit({
          userId: targetUserId,
          splitName: selectedPresetId === "custom" ? "Custom Split" : activePreset?.name ?? "Custom",
          days: validCustom,
          equipmentProfile: equipment.length ? equipment : ["bodyweight"],
          injuries,
          replaceExisting: true,
          autoPopulate: skipAll ? false : autoPopulateSplit,
        });
      }

      // Baseline morning weigh-in
      const today = toLogicalDate();
      const existing = await db.body_metrics.where("logical_date").equals(today).first();
      if (!existing && !skipAll && weightKg > 25) {
        await db.body_metrics.put({
          id: uuidv7(),
          user_id: targetUserId,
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

      // Apply flexible calibration, self-estimate, or CSV import!
      if (!skipAll && experience !== "new") {
        if (calibTab === "csv" && csvRaw) {
          await importBestSetsFromCsv(targetUserId, csvRaw, unit);
        } else if (calibTab === "estimate") {
          await saveQuickSelfEstimate({
            userId: targetUserId,
            bodyWeightKg: weightKg,
            levels: selfLevels,
          });
        } else {
          const entries: CalibrationLiftEntry[] = selectedLifts
            .map((item) => ({
              exerciseId: item.ex.id,
              weightDisplay: Number(item.w) || 0,
              reps: Number(item.r) || 0,
            }))
            .filter((e) => e.reps > 0);
          if (entries.length > 0) {
            await saveFlexibleCalibration({ userId: targetUserId, unit, entries });
          }
        }
      }

      if (activeUser) {
        void flushSyncQueue();
      }
      onComplete("Targets saved!");
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : "Could not complete setup.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex flex-col">
      {topBanner}
      {/* Top Step Progress Header (hidden on Sign in screen) */}
      {step > 0 && (
        <div className="px-5 pt-safe pb-3 max-w-lg w-full mx-auto">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--ink-2)]">
              Step {step} of {totalSteps}
            </span>
            <span className="text-[11px] text-[var(--ink-3)]">
              {cloudUser ? cloudUser.username : "Setup"}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--ink)] transition-all duration-300"
              style={{ width: `${(step / totalSteps) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Step Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 max-w-lg w-full mx-auto space-y-5">
        {step === 0 && (
          <div className="pt-safe pb-8">
            <div className="w-full max-w-sm mx-auto space-y-6 py-5">
              <div className="text-center space-y-2.5">
                <div className="mx-auto w-14 h-14 rounded-[18px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center">
                  <LockinLogo size={34} className="text-[var(--ink)]" />
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold tracking-[0.28em] uppercase text-[var(--ink-3)]">
                    LOCKIN
                  </p>
                  <h1 className="text-[24px] font-bold tracking-tight">
                    Offline gym log &amp; meal scanner
                  </h1>
                  <p className="text-xs text-[var(--ink-2)] leading-relaxed max-w-[280px] mx-auto">
                    Track workouts, Indian &amp; everyday meals, and 19-muscle strength ranks. Free, zero ads.
                  </p>
                </div>
              </div>

              <div className="p-5 rounded-[24px] ui-card space-y-3.5">
                <GoogleSignInButton disabled={authBusy} onCredential={(c) => void handleStep0Google(c)} />
                <div className="flex items-center gap-3 text-[11px] text-[var(--ink-3)]">
                  <span className="h-px flex-1 bg-[var(--border)]" />
                  <span>or</span>
                  <span className="h-px flex-1 bg-[var(--border)]" />
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[var(--surface-2)]">
                  {(["login", "register"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setAuthMode(m);
                        setAuthErr(null);
                      }}
                      className={`py-2 rounded-full text-xs font-semibold transition ${
                        authMode === m
                          ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                          : "text-[var(--ink-3)]"
                      }`}
                    >
                      {m === "login" ? "Sign in" : "Create account"}
                    </button>
                  ))}
                </div>
                <div className="space-y-2.5">
                  <input
                    type="email"
                    autoCapitalize="none"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Email address (or username)"
                    className="w-full px-3.5 py-3 rounded-xl ui-input text-sm"
                  />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (8+ characters)"
                    className="w-full px-3.5 py-3 rounded-xl ui-input text-sm"
                  />
                </div>
                {authErr && (
                  <p className="text-xs text-[var(--red)] bg-[var(--red-bg)] px-3 py-2 rounded-xl">
                    {authErr}
                  </p>
                )}
                <button
                  type="button"
                  disabled={authBusy || username.trim().length < 3 || password.length < 8}
                  onClick={() => void handleStep0Auth()}
                  className="w-full py-3.5 rounded-full btn-electric text-sm font-semibold disabled:opacity-40 active:scale-[0.99] transition"
                >
                  {authBusy
                    ? authMode === "login"
                      ? "Signing in…"
                      : "Creating account…"
                    : authMode === "login"
                      ? "Sign in"
                      : "Create account"}
                </button>
              </div>

              <p className="text-center text-[11px] text-[var(--ink-3)]">
                Progress photos stay encrypted on your device only.{" "}
                <a href="/privacy" className="underline underline-offset-2 hover:text-[var(--ink-2)]">
                  Privacy
                </a>{" "}
                ·{" "}
                <a href="/terms" className="underline underline-offset-2 hover:text-[var(--ink-2)]">
                  Terms
                </a>
              </p>

              {/* Visual Showcase Strip for cold visitors (below sign-in card) */}
              <div className="pt-4 space-y-3 border-t border-[var(--border)]">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-3)]">
                    What&apos;s inside
                  </span>
                  <span className="text-[10px] text-[var(--ink-3)]">Preview</span>
                </div>

                {/* Strength Ranks mini showcase */}
                <div className="p-4 rounded-[22px] ui-card space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-full ui-subtle flex items-center justify-center text-[var(--accent)] shrink-0">
                        <Dumbbell className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">19-Muscle Strength Ranks</div>
                        <div className="text-[10px] text-[var(--ink-3)] truncate">
                          Updates automatically from your real lifts
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full ui-subtle text-[var(--ink-2)] shrink-0">
                      F → S+
                    </span>
                  </div>
                  <div className="grid grid-cols-8 gap-1 text-center text-[10px] font-bold tabular-nums">
                    {(
                      [
                        ["F", "#6B7280"],
                        ["E", "#8B5CF6"],
                        ["D", "#3B82F6"],
                        ["C", "#06B6D4"],
                        ["B", "#10B981"],
                        ["A", "#84CC16"],
                        ["S", "#F59E0B"],
                        ["S+", "#EF4444"],
                      ] as const
                    ).map(([tier, color]) => (
                      <div
                        key={tier}
                        className="py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]"
                        style={{ color }}
                      >
                        {tier}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] text-[var(--ink-2)]">
                    <span className="px-2 py-0.5 rounded-full ui-subtle">Upper / Mid / Lower Chest</span>
                    <span className="px-2 py-0.5 rounded-full ui-subtle">Front / Side / Rear Delts</span>
                    <span className="px-2 py-0.5 rounded-full ui-subtle">Measured vs Est.</span>
                  </div>
                </div>

                {/* 2-column compact cards: Photo-to-Macros + Offline Logger */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3.5 rounded-[20px] ui-card space-y-2">
                    <span className="w-7 h-7 rounded-full ui-subtle flex items-center justify-center text-[var(--amber)]">
                      <Camera className="w-3.5 h-3.5" />
                    </span>
                    <div className="space-y-1">
                      <div className="text-xs font-semibold leading-tight">Plate-to-Macros</div>
                      <p className="text-[11px] text-[var(--ink-3)] leading-snug">
                        Snap 1–2 angles, barcode, or type meals. Built for dal, biryani, oil &amp; everyday food.
                      </p>
                    </div>
                    <div className="text-[10px] text-[var(--ink-2)] pt-0.5 border-t border-[var(--border)]">
                      All values labeled estimated
                    </div>
                  </div>

                  <div className="p-3.5 rounded-[20px] ui-card space-y-2">
                    <span className="w-7 h-7 rounded-full ui-subtle flex items-center justify-center text-[var(--blue)]">
                      <WifiOff className="w-3.5 h-3.5" />
                    </span>
                    <div className="space-y-1">
                      <div className="text-xs font-semibold leading-tight">Offline Gym Log</div>
                      <p className="text-[11px] text-[var(--ink-3)] leading-snug">
                        Works with zero signal in basement gyms. PR tracking, rest timers &amp; rest/away days.
                      </p>
                    </div>
                    <div className="text-[10px] text-[var(--ink-2)] pt-0.5 border-t border-[var(--border)]">
                      Syncs when back online
                    </div>
                  </div>
                </div>

                {/* Badges & Share Cards + Private Photos */}
                <div className="p-3.5 rounded-[20px] ui-card flex items-start gap-3">
                  <span className="w-7 h-7 rounded-full ui-subtle flex items-center justify-center text-[var(--amber)] shrink-0 mt-0.5">
                    <Trophy className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold">Badges &amp; &ldquo;LOCKED IN&rdquo; Story Cards</div>
                    <p className="text-[11px] text-[var(--ink-3)] leading-snug">
                      Log steps, distance, treks, or import Strava screenshots and share clean 9:16 cards.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-[20px] ui-card flex items-start gap-3">
                  <span className="w-7 h-7 rounded-full ui-subtle flex items-center justify-center text-[var(--accent)] shrink-0 mt-0.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold">Private &amp; Installable</div>
                    <p className="text-[11px] text-[var(--ink-3)] leading-snug">
                      Progress photos stay encrypted on your own phone only. Zero ads. Install on Android or iOS.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        {step === 1 && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">What are we locking in?</h1>
                <p className="text-xs text-[var(--ink-2)] mt-1">
                  Sets your initial calorie pace, display units, and anatomical body map.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void finishOnboarding(true)}
                className="shrink-0 px-3 py-1.5 rounded-full glass-pill text-[11px] font-bold text-[var(--ink)] border border-[var(--blue)]/35"
              >
                Skip Setup
              </button>
            </div>
            <p className="text-[11px] text-[var(--ink-2)]">
              At the gym door? Tap <strong className="text-[var(--ink)]">Skip Setup</strong> to start logging immediately with sensible defaults — adjust anytime in Profile.
            </p>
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
                  className={`p-4 rounded-2xl border text-left transition ${goalType === g
                    ? "bg-[var(--accent-bg)] border-[var(--accent)]"
                    : "bg-[var(--surface)] border-[var(--border)]"
                    }`}
                >
                  <div className={`text-sm font-bold ${goalType === g ? "text-[var(--accent)]" : ""}`}>
                    {title}
                  </div>
                  <div className="text-[11px] text-[var(--ink-2)] mt-0.5">{desc}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[var(--ink-2)] mb-1.5">Units</label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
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
                      className={`py-2 rounded-lg text-xs font-bold uppercase ${unit === u ? "bg-[var(--accent)] text-[var(--cta-ink)]" : "text-[var(--ink-2)]"
                        }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--ink-2)] mb-1.5">
                  Sex <span className="text-[var(--ink-3)]">(used for strength ranks)</span>
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-lg ui-subtle">
                  {(["male", "female"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSex(s)}
                      className={`py-2 rounded-md text-xs font-semibold capitalize ${sex === s ? "btn-electric" : "text-[var(--ink-2)]"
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
              <h1 className="text-2xl font-bold tracking-tight">Body stats &amp; estimated targets</h1>
              <p className="text-xs text-[var(--ink-2)] mt-1">
                All targets are estimates. Every Sunday, the adaptive check-in nudges them ±50–150 kcal based on your real weight trend.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-[var(--ink-2)] mb-1">Weight ({unit})</label>
                <input
                  type="number"
                  inputMode="decimal"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--ink-2)] mb-1">Height (cm)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--ink-2)] mb-1">Age</label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm font-bold tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-[var(--ink-2)] mb-1.5">Weekly Activity</label>
              <select
                value={activity}
                onChange={(e) => setActivity(e.target.value as UserProfile["activity_level"])}
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-medium"
              >
                <option value="sedentary">Sedentary (desk + light lifting)</option>
                <option value="light">Light (3×/wk lifting)</option>
                <option value="moderate">Moderate (4–5×/wk lifting)</option>
                <option value="active">Active (6×/wk + high steps)</option>
                <option value="athlete">Athlete (2×/day or physical job)</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="block text-xs text-[var(--ink-2)]">Diet Type</label>
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    ["non_veg", "Non-Veg"],
                    ["eggetarian", "Egg"],
                    ["veg", "Veg"],
                    ["vegan", "Vegan"],
                  ] as Array<[DietType, string]>
                ).map(([dt, lbl]) => (
                  <button
                    key={dt}
                    type="button"
                    onClick={() => setDietType(dt)}
                    className={`py-2 rounded-xl text-[11px] font-bold border ${dietType === dt ? "btn-accent border-transparent" : "glass-pill text-[var(--ink-2)]"
                      }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs text-[var(--ink-2)] mb-1.5">Allergies / Avoid (comma-separated)</label>
              <input
                type="text"
                value={allergiesText}
                onChange={(e) => setAllergiesText(e.target.value)}
                placeholder="e.g. peanuts, lactose, shellfish"
                className="w-full px-3 py-2.5 rounded-xl glass-card-surface border border-[var(--border)] text-xs mb-2"
              />
              <label className="block text-xs text-[var(--ink-2)] mb-1.5">Cuisine Style (Fill My Macros)</label>
              <input
                type="text"
                value={dietPref}
                onChange={(e) => setDietPref(e.target.value)}
                placeholder="e.g. Indian home-cooked high-protein, quick meals"
                className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
              />
            </div>

            <div className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--accent)]/35">
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-xs text-[var(--ink-2)]">Daily Target</span>
                <span className="text-2xl font-black text-[var(--accent)] tabular-nums">
                  {previewTargets.kcal_target} kcal
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="py-2 rounded-xl bg-[var(--bg)]">
                  <div className="text-sm font-bold text-[var(--accent)]">{previewTargets.protein_g}g</div>
                  <div className="text-[10px] text-[var(--ink-3)]">Protein</div>
                </div>
                <div className="py-2 rounded-xl bg-[var(--bg)]">
                  <div className="text-sm font-bold">{previewTargets.carbs_g}g</div>
                  <div className="text-[10px] text-[var(--ink-3)]">Carbs</div>
                </div>
                <div className="py-2 rounded-xl bg-[var(--bg)]">
                  <div className="text-sm font-bold">{previewTargets.fat_g}g</div>
                  <div className="text-[10px] text-[var(--ink-3)]">Fat</div>
                </div>
              </div>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div>
              <div className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[var(--surface-2)] text-[var(--ink-2)] mb-2">
                Pick any lifts you actually do
              </div>
              <h1 className="text-2xl font-bold tracking-tight">Your Strength Baseline</h1>
              <p className="text-xs text-[var(--ink-2)] mt-1">
                Don&apos;t bench or deadlift? No problem — pick any lifts you actually do (machines, dumbbells, cables, bodyweight), self-estimate in 5 seconds, or import a CSV.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setExperience("existing")}
                className={`p-3 rounded-xl border text-left ${experience === "existing"
                  ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                  : "bg-[var(--surface)] border-[var(--border)] text-[var(--ink-2)]"
                  }`}
              >
                <div className="text-xs font-bold">I Already Lift</div>
                <div className="text-[10px] opacity-80">Set accurate Day 1 ranks</div>
              </button>
              <button
                type="button"
                onClick={() => setExperience("new")}
                className={`p-3 rounded-xl border text-left ${experience === "new"
                  ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                  : "bg-[var(--surface)] border-[var(--border)] text-[var(--ink-2)]"
                  }`}
              >
                <div className="text-xs font-bold">Brand New</div>
                <div className="text-[10px] opacity-80">Start fresh at Rank F</div>
              </button>
            </div>

            {experience === "existing" && (
              <div className="space-y-3">
                {/* 3 Flexible Calibration Modes */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] font-semibold">
                  {(
                    [
                      ["lifts", "My Lifts"],
                      ["estimate", "Quick Level"],
                      ["csv", "Import CSV"],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCalibTab(id)}
                      className={`py-1.5 rounded-lg transition ${calibTab === id ? "bg-[var(--bg)] text-[var(--accent)] border border-[var(--border)]" : "text-[var(--ink-3)]"
                        }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {/* MODE A: Pick ANY of the 910 exercises */}
                {calibTab === "lifts" && (
                  <div className="space-y-2.5">
                    {/* Search any lift */}
                    <div className="relative">
                      <input
                        type="text"
                        value={liftSearch}
                        onChange={(e) => setLiftSearch(e.target.value)}
                        placeholder="Search any of 910 lifts (e.g. Hack Squat, Cable Fly)…"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
                      />
                      {searchHits.length > 0 && (
                        <div className="mt-1 rounded-xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]">
                          {searchHits.map((ex) => (
                            <button
                              key={ex.id}
                              type="button"
                              onClick={() => addLiftToCalib(ex)}
                              className="w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--surface-2)]"
                            >
                              <span className="truncate">{ex.name}</span>
                              <span className="text-[10px] text-[var(--accent)] font-semibold shrink-0 ml-2">
                                + Add
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Equipment filter chips so users find exact gym lifts fast */}
                    <div className="flex gap-1 overflow-x-auto pb-0.5">
                      {["all", "machine", "cable", "dumbbell", "barbell", "bodyweight"].map((eq) => (
                        <button
                          key={eq}
                          type="button"
                          onClick={() => setCalibEqFilter(eq)}
                          className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-semibold capitalize border ${calibEqFilter === eq
                            ? "btn-accent border-transparent"
                            : "glass-pill text-[var(--ink-2)]"
                            }`}
                        >
                          {eq === "all" ? "All Gear" : eq}
                        </button>
                      ))}
                    </div>

                    {/* Full muscle group list (explicit Biceps, Triceps, Shoulders, Chest, Back, Legs, Core) */}
                    <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                      {CALIBRATION_GROUPS.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setCalibGroup(g.id)}
                          className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold border ${calibGroup === g.id
                            ? "btn-electric border-transparent"
                            : "glass-pill text-[var(--ink-2)]"
                            }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>

                    {/* Scrollable list showing 30-40 real matching lifts for selected muscle */}
                    <div className="text-[10px] text-[var(--ink-2)]">
                      Showing {quickPickSuggestions.length} {CALIBRATION_GROUPS.find((g) => g.id === calibGroup)?.label} exercises — tap any you do:
                    </div>
                    <div className="max-h-48 overflow-y-auto flex flex-wrap gap-1.5 pr-1">
                      {quickPickSuggestions.map((ex) => {
                        const already = selectedLifts.some((s) => s.ex.id === ex.id);
                        return (
                          <button
                            key={ex.id}
                            type="button"
                            onClick={() => addLiftToCalib(ex)}
                            className={`px-2.5 py-1.5 rounded-xl text-[11px] border transition text-left ${already
                              ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                              : "glass-pill text-[var(--ink)] hover:border-[var(--border-strong)]"
                              }`}
                          >
                            {already ? "✓ " : "+ "}
                            {ex.name}
                          </button>
                        );
                      })}
                    </div>

                    {/* Entered working sets with live per-lift Rank preview */}
                    {selectedLifts.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {selectedLifts.map((item) => {
                          const wNum = Number(item.w) || 0;
                          const rNum = Number(item.r) || 0;
                          const rankPrev =
                            rNum > 0 && (wNum > 0 || item.ex.load_type === "bodyweight")
                              ? previewRankForLift({
                                exercise: item.ex,
                                weightKg: displayToKg(wNum, unit),
                                reps: rNum,
                                bodyWeightKg: weightKg,
                              })
                              : null;

                          const liftHint = getExerciseLoggingHint(item.ex, unit);
                          const loadHint = liftHint.weightPlaceholder;

                          return (
                            <div
                              key={item.ex.id}
                              className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">{item.ex.name}</div>
                                  <div className="text-[10px] text-[var(--ink-3)] flex items-center gap-1.5">
                                    <span>{formatMuscleLabel(resolvePrimaryMuscle(item.ex))}</span>
                                    {rankPrev && (
                                      <span
                                        className="font-black"
                                        style={{ color: rankPrev.meta.color }}
                                      >
                                        · Rank {rankPrev.meta.tier} ({rankPrev.meta.label})
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedLifts((prev) => prev.filter((p) => p.ex.id !== item.ex.id))
                                  }
                                  className="text-[10px] text-[var(--ink-3)] hover:text-red-400 px-1.5"
                                >
                                  Remove
                                </button>
                              </div>
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  disabled={item.ex.load_type === "bodyweight"}
                                  placeholder={item.ex.load_type === "bodyweight" ? "BW" : loadHint}
                                  value={item.w}
                                  onChange={(e) =>
                                    setSelectedLifts((prev) =>
                                      prev.map((p) => (p.ex.id === item.ex.id ? { ...p, w: e.target.value } : p))
                                    )
                                  }
                                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs font-bold text-center tabular-nums disabled:opacity-50"
                                />
                                <span className="text-[var(--ink-3)] text-xs">×</span>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  placeholder={liftHint.repsHeader}
                                  value={item.r}
                                  onChange={(e) =>
                                    setSelectedLifts((prev) =>
                                      prev.map((p) => (p.ex.id === item.ex.id ? { ...p, r: e.target.value } : p))
                                    )
                                  }
                                  className="w-16 px-2 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs font-bold text-center tabular-nums"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <p className="text-[10px] text-[var(--ink-3)]">
                      DB compound presses/rows automatically normalize for per-hand load, and Leg Press adjusts for sled angle so your Ranks stay fair.
                    </p>
                  </div>
                )}

                {/* MODE B: 5-second Self-Estimate (no exact weights needed!) */}
                {calibTab === "estimate" && (
                  <div className="space-y-2.5">
                    {(
                      [
                        ["chest", "Chest"],
                        ["back", "Back"],
                        ["shoulders", "Shoulders"],
                        ["biceps", "Arms · Biceps"],
                        ["triceps", "Arms · Triceps"],
                        ["legs", "Legs"],
                      ] as const
                    ).map(([zone, title]) => (
                      <div key={zone} className="p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-2">
                        <div className="text-xs font-semibold">{title}</div>
                        <div className="grid grid-cols-4 gap-1">
                          {(["beginner", "apprentice", "intermediate", "advanced"] as const).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setSelfLevels((prev) => ({ ...prev, [zone]: lvl }))}
                              className={`py-1.5 rounded-lg text-[10px] font-semibold capitalize border ${selfLevels[zone] === lvl
                                ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                                : "bg-[var(--bg)] border-[var(--border)] text-[var(--ink-3)]"
                                }`}
                            >
                              {lvl === "beginner" ? "E · Beg" : lvl === "apprentice" ? "D · Appr" : lvl === "intermediate" ? "C · Int" : "A · Adv"}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    <p className="text-[10px] text-[var(--ink-3)]">
                      Estimates auto-replace with real e1RM data as soon as you log workouts.
                    </p>
                  </div>
                )}

                {/* MODE C: Hevy / Strong CSV Import */}
                {calibTab === "csv" && (
                  <div className="space-y-2.5">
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
                      className="w-full py-6 rounded-2xl bg-[var(--surface)] border-2 border-dashed border-[var(--border)] text-xs font-semibold text-[var(--ink)] flex flex-col items-center justify-center gap-2 hover:border-[var(--border-strong)]"
                    >
                      <Upload className="w-5 h-5" />
                      {csvCount !== null
                        ? `CSV Loaded (${csvCount} rows ready to import)`
                        : "Upload Hevy or Strong Workout Export (.csv)"}
                    </button>
                    <p className="text-[10px] text-[var(--ink-3)] text-center">
                      Parses locally on your phone — never uploaded anywhere until you sign into sync.
                    </p>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Your Split &amp; Gym Setup</h1>
              <p className="text-xs text-[var(--ink-2)] mt-1">
                Pick your days and target muscles. Days start blank by default so you add only the exact lifts or machine photos you do on the gym floor.
              </p>
            </div>
            <label className="flex items-center gap-2.5 p-3 rounded-xl glass-pill text-xs text-[var(--ink-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={autoPopulateSplit}
                onChange={(e) => setAutoPopulateSplit(e.target.checked)}
                className="accent-[var(--ink)] w-4 h-4"
              />
              Auto-fill starter exercises for me (off = blank days to fill yourself)
            </label>
            <div className="space-y-2">
              <label className="block text-xs text-[var(--ink-2)]">Training Split</label>
              <div className="grid grid-cols-2 gap-1.5">
                {SPLIT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedPresetId(p.id);
                      setCustomDays(
                        p.days.map((d) => ({
                          id: uuidv7(),
                          day_name: d.day_name,
                          day_of_week: d.day_of_week,
                          muscles: [...d.muscles],
                        }))
                      );
                    }}
                    className={`p-2.5 rounded-xl border text-left transition ${selectedPresetId === p.id
                      ? "bg-[var(--accent-bg)] border-[var(--accent)]"
                      : "bg-[var(--surface)] border-[var(--border)]"
                      }`}
                  >
                    <div className={`text-xs font-bold ${selectedPresetId === p.id ? "text-[var(--accent)]" : ""}`}>
                      {p.name}
                    </div>
                    <div className="text-[9px] text-[var(--ink-3)] leading-tight mt-0.5 line-clamp-2">{p.subtitle}</div>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedPresetId("custom")}
                  className={`p-2.5 rounded-xl border text-left transition ${selectedPresetId === "custom"
                    ? "bg-[var(--accent-bg)] border-[var(--accent)]"
                    : "bg-[var(--surface)] border-dashed border-[var(--border)]"
                    }`}
                >
                  <div className={`text-xs font-bold ${selectedPresetId === "custom" ? "text-[var(--accent)]" : ""}`}>
                    + Build Custom
                  </div>
                  <div className="text-[9px] text-[var(--ink-3)] mt-0.5">Edit any day &amp; muscle combo</div>
                </button>
              </div>

              {/* Compact preview / live editor of each day */}
              <div className="space-y-1.5 pt-1">
                {customDays.map((day, idx) => (
                  <div key={day.id} className="p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-[var(--accent)]">Day {idx + 1}</span>
                      <input
                        type="text"
                        value={day.day_name}
                        onChange={(e) =>
                          setCustomDays((prev) =>
                            prev.map((d) => (d.id === day.id ? { ...d, day_name: e.target.value } : d))
                          )
                        }
                        className="flex-1 bg-transparent text-xs font-semibold focus:outline-none"
                      />
                      {selectedPresetId === "custom" && customDays.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setCustomDays((prev) => prev.filter((d) => d.id !== day.id))}
                          className="text-[10px] text-[var(--ink-3)] hover:text-red-400"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {selectedPresetId === "custom" ? (
                      <div className="flex flex-wrap gap-1">
                        {SPLIT_MUSCLE_CHIPS.map((c) => {
                          const on = day.muscles.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() =>
                                setCustomDays((prev) =>
                                  prev.map((d) => {
                                    if (d.id !== day.id) return d;
                                    const next = on
                                      ? d.muscles.filter((m) => m !== c.id)
                                      : [...d.muscles, c.id];
                                    return { ...d, muscles: next, day_name: autoNameDayFromMuscles(next) };
                                  })
                                )
                              }
                              className={`px-2 py-0.5 rounded-full text-[9px] border ${on
                                ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                                : "bg-[var(--bg)] border-[var(--border)] text-[var(--ink-3)]"
                                }`}
                            >
                              {c.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[10px] text-[var(--ink-3)] capitalize">
                        {day.muscles.map((m) => m.replace("_", " ")).join(" · ")}
                      </p>
                    )}
                  </div>
                ))}
                {selectedPresetId === "custom" && customDays.length < 7 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCustomDays((prev) => [
                        ...prev,
                        { id: uuidv7(), day_name: "Custom Day", day_of_week: (prev.length + 1) % 7, muscles: [] },
                      ])
                    }
                    className="w-full py-2 rounded-xl bg-[var(--surface)] border border-dashed border-[var(--border)] text-xs font-semibold text-[var(--accent)]"
                  >
                    + Add Day
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs text-[var(--ink-2)] mb-2">Available Equipment</label>
              <div className="flex flex-wrap gap-1.5">
                {EQUIPMENT_OPTIONS.map((eq) => {
                  const active = equipment.includes(eq);
                  return (
                    <button
                      key={eq}
                      type="button"
                      onClick={() => toggleArr(equipment, eq, setEquipment)}
                      className={`px-3 py-1.5 rounded-full text-xs capitalize border flex items-center gap-1 ${active
                        ? "bg-[var(--accent-bg)] border-[var(--accent)]/45 text-[var(--accent)]"
                        : "bg-[var(--surface)] border-[var(--border)] text-[var(--ink-3)]"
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
              <label className="block text-xs text-[var(--ink-2)] mb-2">Soreness / Injury Guardrails (optional)</label>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_INJURIES.map((inj) => {
                  const active = injuries.includes(inj);
                  return (
                    <button
                      key={inj}
                      type="button"
                      onClick={() => toggleArr(injuries, inj, setInjuries)}
                      className={`px-2.5 py-1.5 rounded-full text-[11px] border ${active
                        ? "bg-[var(--amber-bg)] border-[var(--amber)]/45 text-[var(--amber)]"
                        : "bg-[var(--surface)] border-[var(--border)] text-[var(--ink-3)]"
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
              <h1 className="text-2xl font-bold tracking-tight">Meal times &amp; gentle reminders</h1>
              <p className="text-xs text-[var(--ink-2)] mt-1">
                Tell us when you usually eat so we can nudge you to eat or snap a photo — plus a few light water reminders (max 4/day, never spammy).
              </p>
            </div>

            <div className="space-y-2">
              {mealTimes.map((slot, idx) => (
                <div
                  key={slot.id}
                  className="p-3 rounded-xl ui-card flex items-center justify-between gap-2.5"
                >
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={slot.enabled}
                      onChange={(e) =>
                        setMealTimes((prev) =>
                          prev.map((m, i) => (i === idx ? { ...m, enabled: e.target.checked } : m))
                        )
                      }
                      className="accent-[var(--accent)] w-4 h-4 shrink-0"
                    />
                    <span className="text-sm font-medium truncate">{slot.label}</span>
                  </label>
                  <input
                    type="time"
                    value={slot.time}
                    disabled={!slot.enabled}
                    onChange={(e) =>
                      setMealTimes((prev) =>
                        prev.map((m, i) => (i === idx ? { ...m, time: e.target.value } : m))
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg ui-input text-xs font-semibold tabular-nums disabled:opacity-40"
                  />
                </div>
              ))}
              {!mealTimes.some((m) => m.id === "snack") && (
                <button
                  type="button"
                  onClick={() =>
                    setMealTimes((prev) => [
                      ...prev,
                      { id: "snack", label: "Evening Snack", time: "17:00", enabled: true },
                    ])
                  }
                  className="w-full py-2 rounded-xl ui-subtle text-xs font-semibold text-[var(--ink-2)]"
                >
                  + Add Snack Time
                </button>
              )}
            </div>

            <div className="p-4 rounded-xl ui-card space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">Meal reminders</div>
                  <p className="text-[11px] text-[var(--ink-3)]">
                    Skips automatically if you already logged that meal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMealRemindersOn((v) => !v)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    mealRemindersOn ? "bg-[var(--accent-bg)] text-[var(--accent)]" : "ui-subtle text-[var(--ink-2)]"
                  }`}
                >
                  {mealRemindersOn ? "On" : "Off"}
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
                <div>
                  <div className="text-sm font-medium">Light water nudges</div>
                  <p className="text-[11px] text-[var(--ink-3)]">
                    Max 4/day · pauses once you hit your goal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWaterRemindersOn((v) => !v)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    waterRemindersOn ? "bg-[var(--accent-bg)] text-[var(--accent)]" : "ui-subtle text-[var(--ink-2)]"
                  }`}
                >
                  {waterRemindersOn ? "On" : "Off"}
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
                <span className="text-xs text-[var(--ink-2)]">Daily water goal</span>
                <div className="flex items-center gap-1.5">
                  {[2000, 2500, 3000, 3500].map((ml) => (
                    <button
                      key={ml}
                      type="button"
                      onClick={() => setWaterGoalMl(ml)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold tabular-nums ${
                        waterGoalMl === ml ? "btn-electric" : "ui-subtle text-[var(--ink-2)]"
                      }`}
                    >
                      {(ml / 1000).toFixed(1)}L
                    </button>
                  ))}
                </div>
              </div>
              {(mealRemindersOn || waterRemindersOn) && notifPerm !== "granted" && notifPerm !== "unsupported" && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const p = await Notification.requestPermission();
                      setNotifPerm(p);
                    } catch {
                      setNotifPerm("denied");
                    }
                  }}
                  className="w-full py-2.5 rounded-xl btn-electric text-xs font-semibold"
                >
                  Allow notifications
                </button>
              )}
              <p className="text-[10px] text-[var(--ink-3)]">
                Reminders fire while LOCKIN is open or in the background (you can adjust these anytime in Settings).
              </p>
            </div>
          </>
        )}

      </div>

      {/* Bottom Navigation Buttons (hidden on Sign in screen) */}
      {step > 0 && (
        <div className="px-5 py-3 pb-safe border-t border-[var(--border)] max-w-lg w-full mx-auto flex gap-2.5">
          {step > 1 && (
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              className="px-4 py-3 rounded-xl ui-card text-sm font-medium flex items-center gap-1"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
          )}
          {step < totalSteps ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(totalSteps, s + 1))}
              className="flex-1 py-3 rounded-xl btn-electric text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              {step === 3 && experience === "new" ? "Skip" : "Continue"}
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void finishOnboarding(false)}
              className="flex-1 py-3 rounded-xl btn-electric text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
            >
              {saving ? "Saving…" : "Finish & start"}
              <Check className="w-4 h-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
