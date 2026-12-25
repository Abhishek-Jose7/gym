"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertCircle } from "lucide-react";
import { analyzeMealPhoto } from "@/lib/ai-client";
import { getStoredUser, type CloudUser } from "@/lib/cloud-auth";
import { toLogicalDate, yesterdayLogicalDate } from "@/lib/date";
import { db, ensureDatabaseSeeded } from "@/lib/db";
import { computeMuscleRecovery } from "@/lib/recovery";
import { attachSyncListeners, countPendingSyncRows } from "@/lib/sync";
import { displayToKg } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import { ActiveWorkoutSheet } from "./ActiveWorkoutSheet";
import { BottomNav, type AppTab } from "./BottomNav";
import { FabActionSheet } from "./FabActionSheet";
import { FillMacrosModal } from "./FillMacrosModal";
import { MealCaptureModal, type CaptureInitialMode } from "./MealCaptureModal";
import { MealReviewSheet, type MealDraft } from "./MealReviewSheet";
import { OnboardingModal } from "./OnboardingModal";
import { ProgressTab } from "./ProgressTab";
import { RanksTab } from "./RanksTab";
import { SettingsDrawer } from "./SettingsDrawer";
import { TodayTab } from "./TodayTab";
import { TrainTab } from "./TrainTab";
import type { AiMacroSuggestion, AiMealItem } from "@/types/ai";
import type { MealLog, MuscleGroup, OilMode, Routine } from "@/types/db";

export function AppShell() {
  const [seeded, setSeeded] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>("today");
  const [focusMuscle, setFocusMuscle] = useState<MuscleGroup | null>(null);
  const [fabOpen, setFabOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureInitialMode>("photo");
  const [fillMacrosOpen, setFillMacrosOpen] = useState(false);
  const [mealDraft, setMealDraft] = useState<MealDraft | null>(null);
  const [workoutMinimized, setWorkoutMinimized] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);

  // Service worker safe update state (PRD Section 8.2: never auto-reload mid-workout!)
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const waitingSwRef = useRef<ServiceWorker | null>(null);

  const today = toLogicalDate();

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3600);
  };

  useEffect(() => {
    setOnline(navigator.onLine);
    setCloudUser(getStoredUser());
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    void ensureDatabaseSeeded().then(() => setSeeded(true));

    // Attach iOS-safe D1 sync listeners (boot + online + visibilitychange)
    const detachSync = attachSyncListeners(() => {
      void countPendingSyncRows().then(setPendingSyncCount);
    });

    // Register Serwist Service Worker manually so we control update timing strictly
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          if (reg.waiting) {
            waitingSwRef.current = reg.waiting;
            setSwUpdateReady(true);
          }
          reg.addEventListener("updatefound", () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                waitingSwRef.current = installing;
                setSwUpdateReady(true);
              }
            });
          });
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      detachSync();
    };
  }, []);

  // Reactive Dexie.js live queries (sub-5ms local UI updates!)
  const profile = useLiveQuery(() => db.users_profile.toCollection().first(), []);
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? [];
  const routines = useLiveQuery(() => db.routines.filter((r) => !r.deleted_at).toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.workout_sessions.filter((s) => !s.deleted_at).toArray(), []) ?? [];
  const allSets = useLiveQuery(() => db.workout_sets.filter((s) => !s.deleted_at).toArray(), []) ?? [];
  const mealLogs = useLiveQuery(() => db.meal_logs.filter((m) => !m.deleted_at).toArray(), []) ?? [];
  const bodyMetrics = useLiveQuery(() => db.body_metrics.filter((b) => !b.deleted_at).toArray(), []) ?? [];
  const encryptedPhotos = useLiveQuery(() => db.encrypted_photos.toArray(), []) ?? [];

  useEffect(() => {
    void countPendingSyncRows().then(setPendingSyncCount);
  }, [profile, routines.length, sessions.length, allSets.length, mealLogs.length, bodyMetrics.length]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === "active"),
    [sessions]
  );

  const activeSessionSets = useMemo(
    () => (activeSession ? allSets.filter((s) => s.session_id === activeSession.id) : []),
    [allSets, activeSession]
  );

  const todayMeals = useMemo(
    () =>
      mealLogs
        .filter((m) => m.logical_date === today)
        .sort((a, b) => a.logged_at.localeCompare(b.logged_at)),
    [mealLogs, today]
  );

  const savedStaples = useMemo(
    () => mealLogs.filter((m) => m.is_saved_staple),
    [mealLogs]
  );

  const todayMetric = useMemo(
    () => bodyMetrics.find((b) => b.logical_date === today),
    [bodyMetrics, today]
  );

  const latestBodyWeightKg = useMemo(() => {
    const withW = bodyMetrics
      .filter((b) => b.weight_kg !== null && b.weight_kg > 20)
      .sort((a, b) => b.logical_date.localeCompare(a.logical_date));
    return withW[0]?.weight_kg ?? 75;
  }, [bodyMetrics]);

  const todayRoutine = useMemo(() => {
    const dow = new Date().getDay();
    return routines.find((r) => r.day_of_week === dow) ?? routines[0];
  }, [routines]);

  const recovery = useMemo(
    () => computeMuscleRecovery(allSets, exercises),
    [allSets, exercises]
  );

  const recentFoods = useMemo(
    () => Array.from(new Set(mealLogs.slice(-25).map((m) => m.title))).slice(0, 15),
    [mealLogs]
  );

  // Guard loading OLED splash
  if (!seeded || !profile) {
    return (
      <main className="min-h-screen bg-[#0A0A0A] flex flex-col items-center justify-center">
        <div className="w-12 h-12 rounded-2xl bg-[#141416] border border-[#242428] flex items-center justify-center mb-3">
          <span className="text-[#10B981] font-bold text-lg">L</span>
        </div>
        <span className="text-xs tracking-[0.25em] text-[#71717A] uppercase">LOCKIN</span>
      </main>
    );
  }

  // First-run onboarding (also catches iOS non-standalone Safari storage isolation!)
  if (!profile.onboarding_complete) {
    return <OnboardingModal profile={profile} onComplete={() => showToast("Targets locked in!")} />;
  }

  const ensureTodayMetric = async () => {
    const existing = await db.body_metrics.where("logical_date").equals(today).first();
    if (existing) return existing;
    const now = new Date().toISOString();
    const fresh = {
      id: uuidv7(),
      user_id: profile.id,
      logical_date: today,
      weight_kg: null,
      ema_weight_kg: null,
      water_ml: 0,
      creatine_taken: false,
      sleep_hrs: null,
      waist_cm: null,
      chest_cm: null,
      arm_cm: null,
      thigh_cm: null,
      encrypted_photo_key: null,
      notes: "",
      sync_status: "pending" as const,
      updated_at: now,
      deleted_at: null,
    };
    await db.body_metrics.put(fresh);
    return fresh;
  };

  const handleAddWater = async () => {
    const m = await ensureTodayMetric();
    await db.body_metrics.update(m.id, {
      water_ml: (m.water_ml ?? 0) + 250,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleToggleCreatine = async () => {
    const m = await ensureTodayMetric();
    await db.body_metrics.update(m.id, {
      creatine_taken: !m.creatine_taken,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleQuickWeighIn = async (displayWeight: number) => {
    const m = await ensureTodayMetric();
    const kg = displayToKg(displayWeight, profile.unit_system);
    await db.body_metrics.update(m.id, {
      weight_kg: kg,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    showToast(`Logged ${displayWeight} ${profile.unit_system}.`);
  };

  const handleStartRoutine = async (routine?: Routine) => {
    if (activeSession) {
      setWorkoutMinimized(false);
      return;
    }
    const exMap = new Map(exercises.map((e) => [e.id, e]));
    const now = new Date().toISOString();
    const sessionId = uuidv7();

    const sessionExercises = (routine?.exercise_order ?? [])
      .map((item) => {
        const ex = exMap.get(item.exercise_id);
        if (!ex) return null;
        return {
          exercise_id: ex.id,
          exercise_name: ex.name,
          superset_group_id: item.superset_group_id ?? null,
          rest_sec: item.default_rest_sec || 120,
          load_type: ex.load_type,
          is_unilateral: ex.is_unilateral,
          primary_muscle: ex.primary_muscle,
          movement_pattern: ex.movement_pattern,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    await db.workout_sessions.put({
      id: sessionId,
      user_id: profile.id,
      routine_id: routine?.id ?? null,
      split_day_name: routine?.day_name ?? "Freestyle Workout",
      status: "active",
      deload_mode: routine?.deload_mode ?? false,
      target_muscles: routine?.target_muscles ?? [],
      session_exercises: sessionExercises,
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: now,
      ended_at: null,
      notes: "",
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });

    // Seed empty set rows prefilled from last session ghost weights
    const pastSets = allSets
      .filter((s) => s.completed_at && !s.deleted_at)
      .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));

    for (const item of routine?.exercise_order ?? []) {
      const ex = exMap.get(item.exercise_id);
      if (!ex) continue;
      const lastForEx = pastSets.find((ps) => ps.exercise_id === ex.id);
      for (let i = 0; i < (item.target_sets || 3); i++) {
        await db.workout_sets.put({
          id: uuidv7(),
          user_id: profile.id,
          session_id: sessionId,
          exercise_id: ex.id,
          exercise_name: ex.name,
          superset_group_id: item.superset_group_id ?? null,
          set_order: i + 1,
          weight_kg: lastForEx?.weight_kg ?? 0,
          added_weight_kg: lastForEx?.added_weight_kg ?? 0,
          reps: lastForEx?.reps ?? 0,
          rir: 1,
          rpe: null,
          set_type: "N",
          is_pr: false,
          pr_types: [],
          completed_at: null,
          sync_status: "pending",
          updated_at: now,
          deleted_at: null,
        });
      }
    }
    setWorkoutMinimized(false);
  };

  const handleSaveReviewedMeal = async (payload: {
    draft: MealDraft;
    items: AiMealItem[];
    oilMode: OilMode;
    multiplier: number;
    saveAsStaple: boolean;
    updateSourceStaple: boolean;
  }) => {
    const now = new Date().toISOString();
    const mealId = uuidv7();
    let thumbKey: string | null = null;

    if (payload.draft.thumbDataUrl) {
      thumbKey = `meal-thumb-${mealId}`;
      await db.local_blobs.put({
        key: thumbKey,
        mime_type: "image/webp",
        data_url: payload.draft.thumbDataUrl,
        created_at: now,
      });
    }

    const totals = payload.items.reduce(
      (acc, i) => ({
        kcal: acc.kcal + i.kcal,
        p: acc.p + i.protein_g,
        c: acc.c + i.carbs_g,
        f: acc.f + i.fat_g,
        fib: acc.fib + (i.fiber_g ?? 0),
      }),
      { kcal: 0, p: 0, c: 0, f: 0, fib: 0 }
    );

    const mealItemRows = payload.items.map((it) => ({
      id: uuidv7(),
      user_id: profile.id,
      meal_log_id: mealId,
      name: it.name,
      grams: it.grams,
      unit_label: it.unit_label ?? "",
      kcal: it.kcal,
      protein_g: it.protein_g,
      carbs_g: it.carbs_g,
      fat_g: it.fat_g,
      fiber_g: it.fiber_g ?? 0,
      confidence: it.confidence ?? "medium",
      is_hidden_calorie: Boolean(it.is_hidden_calorie),
      external_food_id: null,
      sync_status: "pending" as const,
      updated_at: now,
      deleted_at: null,
    }));

    await Promise.all([
      db.meal_logs.put({
        id: mealId,
        user_id: profile.id,
        logical_date: payload.draft.logicalDate,
        logged_at: now,
        meal_slot: payload.draft.meal_slot,
        source: payload.draft.source,
        title: payload.draft.title,
        local_thumb_blob_key: thumbKey,
        total_kcal: Math.round(totals.kcal),
        protein_g: Math.round(totals.p * 10) / 10,
        carbs_g: Math.round(totals.c * 10) / 10,
        fat_g: Math.round(totals.f * 10) / 10,
        fiber_g: Math.round(totals.fib * 10) / 10,
        ai_confidence: payload.draft.ai_confidence,
        oil_mode: payload.oilMode,
        is_saved_staple: payload.saveAsStaple,
        sync_status: "pending",
        updated_at: now,
        deleted_at: null,
      }),
      db.meal_items.bulkPut(mealItemRows),
    ]);

    // Optional explicit staple template update (never mutates historical logged days!)
    if (payload.updateSourceStaple && payload.draft.editingStapleId) {
      await db.meal_logs.update(payload.draft.editingStapleId, {
        title: payload.draft.title,
        total_kcal: Math.round(totals.kcal),
        protein_g: Math.round(totals.p * 10) / 10,
        carbs_g: Math.round(totals.c * 10) / 10,
        fat_g: Math.round(totals.f * 10) / 10,
        updated_at: now,
      });
    }

    setMealDraft(null);
    showToast(`Logged ${payload.draft.title} (${Math.round(totals.kcal)} kcal).`);
  };

  // PRD Section 8.3: Deep-copy staple meals into today's log so edits never alter historical days
  const handleRelogStaple = async (staple: MealLog, logicalDate: string = today) => {
    const srcItems = await db.meal_items
      .where("meal_log_id")
      .equals(staple.id)
      .filter((i) => !i.deleted_at)
      .toArray();
    const now = new Date().toISOString();
    const newId = uuidv7();
    await db.meal_logs.put({
      ...staple,
      id: newId,
      logical_date: logicalDate,
      logged_at: now,
      source: "staple",
      is_saved_staple: false,
      local_thumb_blob_key: null,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });
    if (srcItems.length > 0) {
      await db.meal_items.bulkPut(
        srcItems.map((it) => ({
          ...it,
          id: uuidv7(),
          meal_log_id: newId,
          sync_status: "pending",
          updated_at: now,
          deleted_at: null,
        }))
      );
    }
    showToast(`Logged staple: ${staple.title}`);
  };

  const handleCopyYesterday = async (targetDate: string) => {
    const yDate = yesterdayLogicalDate();
    const yMeals = mealLogs.filter((m) => m.logical_date === yDate && m.source !== "pending_ai");
    if (yMeals.length === 0) {
      showToast("No meals logged yesterday to copy.");
      return;
    }
    for (const ym of yMeals) {
      await handleRelogStaple(ym, targetDate);
    }
    showToast(`Copied ${yMeals.length} meals from yesterday.`);
  };

  const handleRetryPendingMeal = async (meal: MealLog) => {
    if (!meal.local_thumb_blob_key) return;
    const blob = await db.local_blobs.get(meal.local_thumb_blob_key);
    if (!blob) {
      showToast("Local photo missing.");
      return;
    }
    try {
      const base64 = blob.data_url.split(",")[1] ?? "";
      const res = await analyzeMealPhoto({
        imageBase64: base64,
        mimeType: (blob.mime_type as "image/webp" | "image/jpeg") || "image/webp",
        contextHint: meal.pending_context_hint ?? "",
      });
      await db.meal_logs.update(meal.id, { deleted_at: new Date().toISOString(), sync_status: "pending" });
      setMealDraft({
        title: res.title || "Scanned Meal",
        meal_slot: meal.meal_slot,
        source: "photo",
        ai_confidence: res.overall_confidence ?? "medium",
        items: res.items,
        thumbDataUrl: blob.data_url,
        logicalDate: meal.logical_date,
      });
    } catch (err) {
      showToast(`Still unable to scan: ${err instanceof Error ? err.message : "offline"}`);
    }
  };

  const handleDeleteMeal = async (mealId: string) => {
    const now = new Date().toISOString();
    await db.meal_logs.update(mealId, { deleted_at: now, sync_status: "pending", updated_at: now });
  };

  const handlePickMacroSuggestion = async (s: AiMacroSuggestion) => {
    setMealDraft({
      title: s.title,
      meal_slot: "snack",
      source: "manual",
      ai_confidence: "medium",
      logicalDate: today,
      items: s.items.map((it) => ({
        name: it.name,
        grams: it.grams,
        kcal: it.kcal,
        protein_g: it.protein_g,
        carbs_g: it.carbs_g,
        fat_g: it.fat_g,
        fiber_g: 0,
        confidence: "medium",
        is_hidden_calorie: false,
      })),
    });
  };

  const handleReloadSw = () => {
    if (activeSession) {
      showToast("Finish your active workout before reloading.");
      return;
    }
    const waiting = waitingSwRef.current;
    if (waiting) {
      waiting.postMessage({ type: "SKIP_WAITING" });
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        window.location.reload();
      });
    } else {
      window.location.reload();
    }
  };

  const totalsToday = todayMeals.reduce(
    (acc, m) =>
      m.source === "pending_ai"
        ? acc
        : {
            kcal: acc.kcal + m.total_kcal,
            p: acc.p + m.protein_g,
            c: acc.c + m.carbs_g,
            f: acc.f + m.fat_g,
          },
    { kcal: 0, p: 0, c: 0, f: 0 }
  );

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F4F4F5]">
      {activeTab === "today" && (
        <TodayTab
          profile={profile}
          todayMetric={todayMetric}
          todayMeals={todayMeals}
          savedStaples={savedStaples}
          todayRoutine={todayRoutine}
          activeSession={activeSession}
          swUpdateReady={swUpdateReady}
          onReloadSw={handleReloadSw}
          onOpenSettings={() => setSettingsOpen(true)}
          onAddWater={() => void handleAddWater()}
          onToggleCreatine={() => void handleToggleCreatine()}
          onQuickWeighIn={(w) => void handleQuickWeighIn(w)}
          onStartRoutine={(r) => void handleStartRoutine(r)}
          onResumeWorkout={() => setWorkoutMinimized(false)}
          onOpenCapture={(m) => {
            setCaptureMode(m);
            setCaptureOpen(true);
          }}
          onOpenFillMacros={() => setFillMacrosOpen(true)}
          onRetryPendingMeal={handleRetryPendingMeal}
          onDeleteMeal={handleDeleteMeal}
          onRelogStaple={(st) => handleRelogStaple(st, today)}
          latestBodyWeightKg={latestBodyWeightKg}
          online={online}
          pendingSyncCount={pendingSyncCount}
        />
      )}

      {activeTab === "train" && (
        <TrainTab
          userId={profile.id}
          routines={routines}
          exercises={exercises}
          allSets={allSets}
          recovery={recovery}
          initialMuscleFilter={focusMuscle}
          onClearInitialFilter={() => setFocusMuscle(null)}
          onStartRoutine={(r) => void handleStartRoutine(r)}
          onStatusMessage={showToast}
        />
      )}

      {activeTab === "ranks" && (
        <RanksTab
          sets={allSets}
          exercises={exercises}
          recovery={recovery}
          bodyWeightKg={latestBodyWeightKg}
          unit={profile.unit_system}
          anatomySex={profile.sex === "female" ? "female" : "male"}
          onTrainMuscle={(m) => {
            setFocusMuscle(m);
            setActiveTab("train");
          }}
        />
      )}

      {activeTab === "progress" && (
        <ProgressTab
          profile={profile}
          sessions={sessions}
          sets={allSets}
          exercises={exercises}
          mealLogs={mealLogs}
          bodyMetrics={bodyMetrics}
          encryptedPhotos={encryptedPhotos}
          recovery={recovery}
          latestBodyWeightKg={latestBodyWeightKg}
          onQuickWeighIn={(w) => void handleQuickWeighIn(w)}
          onStatusMessage={showToast}
        />
      )}

      {/* Minimizable Active Workout Sheet / Mini-Bar */}
      {activeSession && (
        <ActiveWorkoutSheet
          session={activeSession}
          sessionSets={activeSessionSets}
          allHistoricalSets={allSets}
          exercises={exercises}
          profile={profile}
          recovery={recovery}
          latestBodyWeightKg={latestBodyWeightKg}
          minimized={workoutMinimized}
          onMinimize={() => setWorkoutMinimized(true)}
          onExpand={() => setWorkoutMinimized(false)}
          onFinished={(s) => showToast(`Saved ${s.name}: ${s.completedSets} sets, ${s.prs} PRs!`)}
          onStatusMessage={showToast}
        />
      )}

      {/* Primary 3-Tab + Center FAB Nav */}
      <BottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onOpenFab={() => setFabOpen(true)}
      />

      <FabActionSheet
        open={fabOpen}
        onClose={() => setFabOpen(false)}
        onSnapMeal={() => {
          setCaptureMode("photo");
          setCaptureOpen(true);
        }}
        onScanBarcodeOrText={() => {
          setCaptureMode("barcode");
          setCaptureOpen(true);
        }}
        onStartWorkout={() => void handleStartRoutine(todayRoutine)}
      />

      <MealCaptureModal
        open={captureOpen}
        initialMode={captureMode}
        userId={profile.id}
        onClose={() => setCaptureOpen(false)}
        onDraftReady={setMealDraft}
        onPendingSaved={showToast}
        savedStaples={savedStaples}
        onRelogStaple={handleRelogStaple}
        onCopyYesterday={handleCopyYesterday}
      />

      {mealDraft && (
        <MealReviewSheet
          draft={mealDraft}
          onCancel={() => setMealDraft(null)}
          onSave={handleSaveReviewedMeal}
        />
      )}

      <FillMacrosModal
        open={fillMacrosOpen}
        onClose={() => setFillMacrosOpen(false)}
        profile={profile}
        remainingKcal={profile.kcal_target - totalsToday.kcal}
        remainingProtein={profile.protein_g - totalsToday.p}
        remainingCarbs={profile.carbs_g - totalsToday.c}
        remainingFat={profile.fat_g - totalsToday.f}
        recentFoods={recentFoods}
        onPickSuggestion={(s) => void handlePickMacroSuggestion(s)}
      />

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        profile={profile}
        cloudUser={cloudUser}
        onCloudUserChange={setCloudUser}
        pendingSyncCount={pendingSyncCount}
        onStatusMessage={showToast}
      />

      {/* Non-intrusive toast */}
      {toast && (
        <div
          className="fixed inset-x-4 z-50 flex justify-center pointer-events-none"
          style={{ top: "max(16px, env(safe-area-inset-top, 16px))" }}
        >
          <div className="px-4 py-2.5 rounded-2xl bg-[#141416] border border-[#10B981]/50 shadow-2xl text-xs font-medium flex items-center gap-2 max-w-sm">
            <AlertCircle className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
            <span>{toast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
