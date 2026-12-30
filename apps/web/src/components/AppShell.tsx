"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertCircle, Undo2 } from "lucide-react";
import { analyzeMealPhoto } from "@/lib/ai-client";
import { computeAllBadges, type BadgeStatus } from "@/lib/badges";
import { getStoredUser, type CloudUser } from "@/lib/cloud-auth";
import { addDays, toLogicalDate, yesterdayLogicalDate } from "@/lib/date";
import { db, ensureDatabaseSeeded } from "@/lib/db";
import {
  broadcastDataChange,
  detectIncognitoBrowsing,
  subscribeMultiTabChanges,
} from "@/lib/device-guards";
import { clampMealTotals, findRecentDuplicateMeal, scaleMealFinishedPct } from "@/lib/food-utils";
import { computeConsistencySummary } from "@/lib/habits";
import { getExistingPushSubscription } from "@/lib/push-client";
import {
  dismissInstallPromptForSession,
  isInstallPromptDismissed,
  isStandalonePwa,
  type BeforeInstallPromptEvent,
} from "@/lib/pwa-install";
import { computePhysiqueRanks } from "@/lib/ranks";
import { computeMuscleRecovery } from "@/lib/recovery";
import { evaluateMonthlyReeval, REEVAL_GROUPS, type ReevalGroupKey } from "@/lib/reevaluation";
import type { SuggestedGoalWorkout, TrainingGoalId } from "@/lib/training-goals";
import {
  dispatchLocalNotification,
  evaluateDueReminder,
  getSentReminderKeys,
  inferDefaultMealSlot,
  markReminderSent,
  recordWaterLoggedNow,
} from "@/lib/reminders";
import { attachSyncListeners, countPendingSyncRows } from "@/lib/sync";
import { displayToKg, effectiveLoadKg, kgToDisplay } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import { ActiveWorkoutSheet } from "./ActiveWorkoutSheet";
import { BadgeUnlockModal } from "./BadgeUnlockModal";
import { BottomNav, type AppTab } from "./BottomNav";
import { FabActionSheet } from "./FabActionSheet";
import { FillMacrosModal } from "./FillMacrosModal";
import { InstallPwaPrompt } from "./InstallPwaPrompt";
import { InstallTopBanner } from "./InstallTopBanner";
import { LockinLogo } from "./LockinLogo";
import { MealCaptureModal, type CaptureInitialMode } from "./MealCaptureModal";
import { MealReviewSheet, type MealDraft } from "./MealReviewSheet";
import { OnboardingModal } from "./OnboardingModal";
import { ProfileTab } from "./ProfileTab";
import { ProgressTab } from "./ProgressTab";
import { RanksTab } from "./RanksTab";
import { SettingsDrawer } from "./SettingsDrawer";
import { TodayTab, type DailyHistoryRow } from "./TodayTab";
import { TrainTab } from "./TrainTab";
import type { AiMacroSuggestion, AiMealItem } from "@/types/ai";
import type {
  ActivityEntry,
  BodyMetric,
  MealItem,
  MealLog,
  MealSlot,
  MuscleGroup,
  OilMode,
  Routine,
  WorkoutSession,
} from "@/types/db";

export function AppShell() {
  const [seeded, setSeeded] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>("today");
  const [focusMuscle, setFocusMuscle] = useState<MuscleGroup | null>(null);
  const [fabOpen, setFabOpen] = useState(false);
  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureInitialMode>("photo");
  const [fillMacrosOpen, setFillMacrosOpen] = useState(false);
  const [mealDraft, setMealDraft] = useState<MealDraft | null>(null);
  const [workoutMinimized, setWorkoutMinimized] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [badgeQueue, setBadgeQueue] = useState<BadgeStatus[]>([]);
  const seenBadgesInitRef = useRef(false);
  const [toast, setToast] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState<{ label: string; onUndo: () => Promise<void> } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const [online, setOnline] = useState(true);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [isIncognito, setIsIncognito] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const mealSaveInFlightRef = useRef(false);

  // Service worker safe update state (PRD Section 8.2: never auto-reload mid-workout!)
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const waitingSwRef = useRef<ServiceWorker | null>(null);

  // Cross-platform PWA install state (lets browser show native popup automatically!)
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isBrowserMode, setIsBrowserMode] = useState(false);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [showInstallPrompt, setShowInstallPrompt] = useState(false);

  const today = toLogicalDate();
  const [selectedDate, setSelectedDate] = useState<string>(today);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3600);
  };

  const showUndoBanner = (label: string, onUndo: () => Promise<void>) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoBanner({ label, onUndo });
    undoTimerRef.current = window.setTimeout(() => setUndoBanner(null), 5000);
  };

  useEffect(() => {
    setOnline(navigator.onLine);
    setCloudUser(getStoredUser());
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    void ensureDatabaseSeeded().then(() => setSeeded(true));
    void detectIncognitoBrowsing().then(setIsIncognito);

    // Show install popup EVERY time the app is opened in a browser tab (not standalone)
    const standalone = isStandalonePwa();
    setIsBrowserMode(!standalone);
    if (!standalone) {
      setShowInstallBanner(true);
    }

    const onBeforeInstall = (e: Event) => {
      // Capture event so our guaranteed Install popup's button triggers Chrome's 1-tap dialog reliably
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsBrowserMode(false);
      setShowInstallBanner(false);
      setShowInstallPrompt(false);
      dismissInstallPromptForSession();
      showToast("LOCKIN saved to your Home Screen!");
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    // Attach iOS-safe pull-before-push D1 sync listeners (tolerates offline/expired JWT!)
    const detachSync = attachSyncListeners((res) => {
      if (res.authExpired) setAuthExpired(true);
      else if (!res.error) setAuthExpired(false);
      void countPendingSyncRows().then(setPendingSyncCount);
    });

    // Multi-tab BroadcastChannel listener so same-device tabs stay synchronized
    const unsubTabs = subscribeMultiTabChanges(() => {
      void countPendingSyncRows().then(setPendingSyncCount);
    });

    // Register Serwist Service Worker manually so we control update timing strictly
    let swReg: ServiceWorkerRegistration | null = null;
    const onSwCheckVisibility = () => {
      if (document.visibilityState === "visible" && swReg) {
        void swReg.update().catch(() => { });
      }
    };
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          swReg = reg;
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
        .catch(() => { });
      document.addEventListener("visibilitychange", onSwCheckVisibility);
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
      document.removeEventListener("visibilitychange", onSwCheckVisibility);
      detachSync();
      unsubTabs();
    };
  }, []);

  // Reactive Dexie.js live queries (prefer signed-in account profile over blank placeholder)
  const profile = useLiveQuery(async () => {
    const stored = getStoredUser();
    if (stored) {
      const byId = await db.users_profile.get(stored.id);
      if (byId) return byId;
    }
    return db.users_profile.toCollection().first();
  }, [cloudUser?.id]);
  const exercises = useLiveQuery(() => db.exercises.toArray(), []) ?? [];
  const routines = useLiveQuery(() => db.routines.filter((r) => !r.deleted_at).toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.workout_sessions.filter((s) => !s.deleted_at).toArray(), []) ?? [];
  const allSets = useLiveQuery(() => db.workout_sets.filter((s) => !s.deleted_at).toArray(), []) ?? [];
  const mealLogs = useLiveQuery(() => db.meal_logs.filter((m) => !m.deleted_at).toArray(), []) ?? [];
  const allMealItems = useLiveQuery(() => db.meal_items.filter((i) => !i.deleted_at).toArray(), []) ?? [];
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

  const selectedMeals = useMemo(
    () =>
      mealLogs
        .filter((m) => m.logical_date === selectedDate)
        .sort((a, b) => a.logged_at.localeCompare(b.logged_at)),
    [mealLogs, selectedDate]
  );

  const mealItemsByLogId = useMemo(() => {
    const map = new Map<string, MealItem[]>();
    for (const item of allMealItems) {
      const list = map.get(item.meal_log_id) ?? [];
      list.push(item);
      map.set(item.meal_log_id, list);
    }
    return map;
  }, [allMealItems]);

  const savedStaples = useMemo(
    () => mealLogs.filter((m) => m.is_saved_staple),
    [mealLogs]
  );

  const selectedMetric = useMemo(
    () => bodyMetrics.find((b) => b.logical_date === selectedDate),
    [bodyMetrics, selectedDate]
  );

  const selectedWorkouts = useMemo(
    () =>
      sessions
        .filter(
          (s) =>
            s.status === "completed" &&
            toLogicalDate(new Date(s.ended_at ?? s.started_at)) === selectedDate
        )
        .sort((a, b) => (b.ended_at ?? b.started_at).localeCompare(a.ended_at ?? a.started_at)),
    [sessions, selectedDate]
  );

  const dayHistory = useMemo<DailyHistoryRow[]>(() => {
    const kcalTarget = Math.max(100, profile?.kcal_target ?? 2300);
    const setsBySession = new Map<string, number>();
    for (const st of allSets) {
      if (st.deleted_at || !st.completed_at || st.set_type === "W") continue;
      setsBySession.set(st.session_id, (setsBySession.get(st.session_id) ?? 0) + 1);
    }

    const byDate = new Map<string, DailyHistoryRow>();
    const touch = (date: string) => {
      let row = byDate.get(date);
      if (!row) {
        row = {
          date,
          mealCount: 0,
          totalKcal: 0,
          totalProtein: 0,
          workoutCount: 0,
          totalSets: 0,
          workoutNames: [],
          waterMl: 0,
          weightKg: null,
          isFastingDay: false,
          isRestDay: false,
          isIncomplete: false,
        };
        byDate.set(date, row);
      }
      return row;
    };
    for (const m of mealLogs) {
      if (m.source === "pending_ai") continue;
      const row = touch(m.logical_date);
      row.mealCount++;
      row.totalKcal += m.total_kcal;
      row.totalProtein += m.protein_g;
      if (m.is_fasting_day) row.isFastingDay = true;
    }
    for (const s of sessions) {
      if (s.status !== "completed") continue;
      const d = toLogicalDate(new Date(s.ended_at ?? s.started_at));
      const row = touch(d);
      row.workoutCount++;
      row.totalSets += setsBySession.get(s.id) ?? 0;
      if (s.split_day_name && !row.workoutNames.includes(s.split_day_name)) {
        row.workoutNames.push(s.split_day_name);
      }
    }
    for (const bm of bodyMetrics) {
      const hasInfo =
        bm.is_fasting_day ||
        bm.is_rest_day ||
        (bm.water_ml ?? 0) > 0 ||
        (bm.weight_kg !== null && bm.weight_kg > 20);
      if (!hasInfo) continue;
      const row = touch(bm.logical_date);
      if (bm.is_fasting_day) row.isFastingDay = true;
      if (bm.is_rest_day) row.isRestDay = true;
      row.waterMl = Math.max(row.waterMl, bm.water_ml ?? 0);
      if (bm.weight_kg !== null && bm.weight_kg > 20) row.weightKg = bm.weight_kg;
    }
    return Array.from(byDate.values())
      .map((r) => ({
        ...r,
        isIncomplete: r.totalKcal > 0 && r.totalKcal < kcalTarget * 0.6,
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 14);
  }, [mealLogs, sessions, allSets, bodyMetrics, profile?.kcal_target]);

  const loggedWeights = useMemo(
    () =>
      bodyMetrics
        .filter((b) => b.weight_kg !== null && b.weight_kg > 20)
        .sort((a, b) => b.logical_date.localeCompare(a.logical_date)),
    [bodyMetrics]
  );

  const mealDates = useMemo(
    () => new Set(mealLogs.filter((m) => m.source !== "pending_ai").map((m) => m.logical_date)),
    [mealLogs]
  );

  const workoutDates = useMemo(
    () =>
      new Set(
        sessions
          .filter((s) => s.status === "completed")
          .map((s) => toLogicalDate(new Date(s.ended_at ?? s.started_at)))
      ),
    [sessions]
  );

  const restDates = useMemo(
    () => new Set(bodyMetrics.filter((b) => !b.deleted_at && b.is_rest_day).map((b) => b.logical_date)),
    [bodyMetrics]
  );

  const weeklyTrainingInsights = useMemo(() => {
    const nowDate = new Date();
    const offsetToMon = (nowDate.getDay() + 6) % 7;
    const thisMonday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - offsetToMon);
    thisMonday.setHours(0, 0, 0, 0);
    const lastMonday = new Date(thisMonday.getTime() - 7 * 86_400_000);
    const exLookup = new Map(exercises.map((e) => [e.id, e]));
    const unit = profile?.unit_system ?? "kg";
    const bwKg = loggedWeights[0]?.weight_kg ?? 75;

    let thisVolKg = 0;
    let lastVolKg = 0;
    let thisSets = 0;
    let thisPrs = 0;
    for (const s of allSets) {
      if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
      const ms = Date.parse(s.completed_at);
      if (!Number.isFinite(ms)) continue;
      const ex = exLookup.get(s.exercise_id);
      const vol = s.reps > 0 ? effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, bwKg) * s.reps : 0;
      if (ms >= thisMonday.getTime()) {
        thisVolKg += vol;
        thisSets++;
        if (s.is_pr && !s.is_spotted) thisPrs++;
      } else if (ms >= lastMonday.getTime() && ms < thisMonday.getTime()) {
        lastVolKg += vol;
      }
    }
    const deltaPct = lastVolKg > 0 ? Math.round(((thisVolKg - lastVolKg) / lastVolKg) * 100) : null;
    return {
      volumeDisplay: Math.round(kgToDisplay(thisVolKg, unit)),
      setsThisWeek: thisSets,
      prsThisWeek: thisPrs,
      deltaPct,
    };
  }, [allSets, exercises, profile?.unit_system, loggedWeights]);

  const hasLoggedWeight = loggedWeights.length > 0;
  const latestBodyWeightKg = loggedWeights[0]?.weight_kg ?? 75;

  // Hard safeguard against 36-hour unclosed sessions: auto-close any active session idle > 6 hours
  const autoClosedIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const checkStaleSessions = async () => {
      const now = Date.now();
      const HARD_IDLE_MS = 6 * 3_600_000;
      const activeList = sessions.filter((s) => s.status === "active" && !s.deleted_at);
      for (const sess of activeList) {
        if (autoClosedIdsRef.current.has(sess.id)) continue;
        const completedSets = allSets.filter(
          (st) => st.session_id === sess.id && !st.deleted_at && Boolean(st.completed_at)
        );
        const setTimes = completedSets.map((st) => Date.parse(st.completed_at!)).filter(Number.isFinite);
        const lastMs = Math.max(
          Date.parse(sess.started_at) || 0,
          sess.last_activity_at ? Date.parse(sess.last_activity_at) || 0 : 0,
          setTimes.length > 0 ? Math.max(...setTimes) : 0
        );
        if (lastMs > 0 && now - lastMs > HARD_IDLE_MS) {
          autoClosedIdsRef.current.add(sess.id);
          const endIso = new Date(lastMs).toISOString();
          const stamp = new Date().toISOString();
          if (completedSets.length > 0) {
            await db.workout_sessions.update(sess.id, {
              status: "completed",
              ended_at: endIso,
              rest_end_time_ms: null,
              sync_status: "pending",
              updated_at: stamp,
            });
            showToast(
              `Auto-ended "${sess.split_day_name}" at ${new Date(lastMs).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })} (${completedSets.length} sets saved).`
            );
          } else {
            await db.workout_sessions.update(sess.id, {
              status: "abandoned",
              ended_at: endIso,
              rest_end_time_ms: null,
              deleted_at: stamp,
              sync_status: "pending",
              updated_at: stamp,
            });
          }
        }
      }
    };
    void checkStaleSessions();
    const onVis = () => {
      if (document.visibilityState === "visible") void checkStaleSessions();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [sessions, allSets]);

  const recovery = useMemo(
    () => computeMuscleRecovery(allSets, exercises, Date.now(), sessions),
    [allSets, exercises, sessions]
  );

  const consistency = useMemo(
    () =>
      computeConsistencySummary({
        sessions,
        mealLogs,
        proteinTargetG: profile?.protein_g ?? 160,
        weeklyGoalTarget: profile?.weekly_goal_workouts ?? 4,
        pauseMode: profile?.pause_mode ?? false,
      }),
    [sessions, mealLogs, profile?.protein_g, profile?.weekly_goal_workouts, profile?.pause_mode]
  );

  const physiqueSummary = useMemo(
    () =>
      computePhysiqueRanks({
        sets: allSets,
        sessions,
        exercises,
        bodyWeightKg: latestBodyWeightKg,
        sex: profile?.sex === "female" ? "female" : "male",
        recovery,
      }),
    [allSets, sessions, exercises, latestBodyWeightKg, profile?.sex, recovery]
  );

  const allBadges = useMemo(() => {
    const majorValues = Object.values(physiqueSummary.muscles);
    const musclesAtCPlus = majorValues.filter((m) => m.score >= 44).length;
    const musclesAtAPlus = majorValues.filter((m) => m.score >= 76).length;
    return computeAllBadges({
      sessions,
      sets: allSets,
      exercises,
      mealLogs,
      bodyMetrics,
      proteinTargetG: profile?.protein_g ?? 160,
      waterGoalMl: profile?.water_goal_ml ?? 3000,
      weeklyGoalStreak: consistency.weeklyGoalStreak,
      overallScore: physiqueSummary.overallScore,
      symmetryScore: physiqueSummary.symmetryScore,
      musclesAtCPlus,
      musclesAtAPlus,
      unit: profile?.unit_system ?? "kg",
      bodyWeightKg: latestBodyWeightKg,
    });
  }, [
    sessions,
    allSets,
    exercises,
    mealLogs,
    bodyMetrics,
    profile?.protein_g,
    profile?.water_goal_ml,
    profile?.unit_system,
    consistency.weeklyGoalStreak,
    physiqueSummary,
    latestBodyWeightKg,
  ]);

  // Detect newly unlocked badges and pop them onto the screen with Share!
  useEffect(() => {
    if (!seeded || !profile) return;
    const key = `lockin_seen_badges_${profile.id}`;
    const unlocked = allBadges.filter((b) => b.unlocked);
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        if (!seenBadgesInitRef.current) {
          seenBadgesInitRef.current = true;
          window.localStorage.setItem(key, JSON.stringify(unlocked.map((b) => b.id)));
        }
        return;
      }
      seenBadgesInitRef.current = true;
      const seen = new Set<string>(JSON.parse(raw) as string[]);
      const fresh = unlocked.filter((b) => !seen.has(b.id));
      if (fresh.length > 0) {
        for (const b of fresh) seen.add(b.id);
        window.localStorage.setItem(key, JSON.stringify(Array.from(seen)));
        setBadgeQueue((prev) => [...prev, ...fresh]);
      }
    } catch {
      // ignore storage errors
    }
  }, [seeded, profile, allBadges]);

  // Android/iOS swipe-back history guard: closes modals -> minimizes workout -> returns to Today instead of closing PWA
  const hasOverlayOpen = Boolean(
    badgeQueue.length > 0 ||
      mealDraft ||
      captureOpen ||
      settingsOpen ||
      fillMacrosOpen ||
      fabOpen ||
      dayPickerOpen ||
      editingSessionId
  );
  const workoutExpanded = Boolean(activeSession && !workoutMinimized);
  const backHandlerRef = useRef<() => boolean>(() => false);
  backHandlerRef.current = () => {
    if (badgeQueue.length > 0) {
      setBadgeQueue((q) => q.slice(1));
      return true;
    }
    if (mealDraft) {
      setMealDraft(null);
      return true;
    }
    if (editingSessionId) {
      setEditingSessionId(null);
      return true;
    }
    if (captureOpen) {
      setCaptureOpen(false);
      return true;
    }
    if (fillMacrosOpen) {
      setFillMacrosOpen(false);
      return true;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return true;
    }
    if (dayPickerOpen) {
      setDayPickerOpen(false);
      return true;
    }
    if (fabOpen) {
      setFabOpen(false);
      return true;
    }
    if (workoutExpanded) {
      setWorkoutMinimized(true);
      return true;
    }
    if (activeTab !== "today") {
      setActiveTab("today");
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.history.replaceState({ lockinBase: true }, "");
    window.history.pushState({ lockinGuard: true }, "");
    const onPopState = () => {
      const handled = backHandlerRef.current();
      if (handled) {
        window.history.pushState({ lockinGuard: true }, "");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ((hasOverlayOpen || workoutExpanded || activeTab !== "today") && !window.history.state?.lockinGuard) {
      window.history.pushState({ lockinGuard: true }, "");
    }
  }, [hasOverlayOpen, workoutExpanded, activeTab]);

  const reevalStatus = useMemo(
    () =>
      evaluateMonthlyReeval({
        sessions,
        sets: allSets,
        exercises,
        equipmentProfile: profile?.equipment_profile ?? [],
        weeklyGoalWorkouts: profile?.weekly_goal_workouts ?? 3,
        lastReevalDate: profile?.last_reeval_date ?? null,
        snoozeUntil: profile?.reeval_snooze_until ?? null,
        unit: profile?.unit_system ?? "kg",
      }),
    [
      sessions,
      allSets,
      exercises,
      profile?.equipment_profile,
      profile?.weekly_goal_workouts,
      profile?.last_reeval_date,
      profile?.reeval_snooze_until,
      profile?.unit_system,
    ]
  );

  const muscleScoresMap = useMemo(() => {
    const out: Partial<Record<MuscleGroup, number>> = {};
    for (const [m, detail] of Object.entries(physiqueSummary.muscles)) {
      out[m as MuscleGroup] = detail.score;
    }
    return out;
  }, [physiqueSummary.muscles]);

  // Foreground gentle meal & water reminder loop (never spammy; deduplicated per slot/day)
  const todayWaterMl = useMemo(
    () => bodyMetrics.find((b) => b.logical_date === today)?.water_ml ?? 0,
    [bodyMetrics, today]
  );
  useEffect(() => {
    if (!profile?.onboarding_complete) return;
    if (!profile.meal_reminders_enabled && !profile.water_reminders_enabled) return;
    let cancelled = false;
    let checking = false;
    const runCheck = async () => {
      if (checking || cancelled) return;
      checking = true;
      try {
        // When Web Push is subscribed on this device, the server Cron is the single sender.
        const activePush = await getExistingPushSubscription();
        if (cancelled || activePush) return;

        const dateKey = toLogicalDate();
        const due = evaluateDueReminder({
          profile,
          todayMeals,
          todayWaterMl,
          sentKeys: getSentReminderKeys(dateKey),
          bodyWeightKg: latestBodyWeightKg,
        });
        if (!due || cancelled) return;
        markReminderSent(dateKey, due.key);
        const sentMode = await dispatchLocalNotification(due.title, due.body, due.tag);
        if (sentMode === "fallback") {
          showToast(`${due.title} — ${due.body}`);
        }
      } finally {
        checking = false;
      }
    };
    void runCheck();
    const timer = window.setInterval(() => void runCheck(), 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") void runCheck();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [profile, todayMeals, todayWaterMl, latestBodyWeightKg]);

  const recentFoods = useMemo(
    () => Array.from(new Set(mealLogs.slice(-25).map((m) => m.title))).slice(0, 15),
    [mealLogs]
  );

  // Sleek OLED preloading screen
  if (!seeded || !profile) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center bg-[var(--bg)] text-[var(--ink)] px-6">
        <div className="flex flex-col items-center gap-5">
          <div className="w-16 h-16 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center shadow-[0_12px_32px_-12px_rgba(0,0,0,0.65)]">
            <LockinLogo size={38} className="text-[var(--ink)]" />
          </div>
          <div className="text-xs font-semibold tracking-[0.32em] uppercase text-[var(--ink-2)]">LOCKIN</div>
          <div className="w-28 h-[3px] bg-[var(--surface-2)] rounded-full overflow-hidden">
            <div className="h-full w-1/2 bg-[var(--ink)] rounded-full animate-load-bar" />
          </div>
        </div>
      </main>
    );
  }

  const handleInstallAction = async () => {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        setDeferredInstallPrompt(null);
        if (choice.outcome === "accepted") {
          setIsBrowserMode(false);
          setShowInstallBanner(false);
          dismissInstallPromptForSession();
          showToast("LOCKIN saved to your Home Screen!");
          return;
        }
      } catch {
        setDeferredInstallPrompt(null);
      }
    }
    setShowInstallPrompt(true);
  };

  const installModalEl = showInstallPrompt ? (
    <InstallPwaPrompt
      deferredPrompt={deferredInstallPrompt}
      onPromptConsumed={() => setDeferredInstallPrompt(null)}
      onInstalled={() => {
        setIsBrowserMode(false);
        setShowInstallBanner(false);
        setShowInstallPrompt(false);
        dismissInstallPromptForSession();
        showToast("LOCKIN saved to your Home Screen!");
      }}
      onContinueInBrowser={() => setShowInstallPrompt(false)}
      variant="modal"
    />
  ) : null;

  const topInstallBannerEl = showInstallBanner ? (
    <InstallTopBanner
      hasNativePrompt={Boolean(deferredInstallPrompt)}
      onInstallClick={() => void handleInstallAction()}
      onDismiss={() => setShowInstallBanner(false)}
    />
  ) : null;

  // First-run auth & onboarding (Sign in / Sign up first, then 4-step setup)
  if (!profile.onboarding_complete) {
    return (
      <>
        <OnboardingModal
          profile={profile}
          cloudUser={cloudUser}
          onCloudUserChange={setCloudUser}
          topBanner={topInstallBannerEl}
          onComplete={(msg) => showToast(msg || "All set!")}
        />
        {installModalEl}
      </>
    );
  }

  const ensureMetricForDate = async (logicalDate: string = today): Promise<BodyMetric> => {
    const existing = await db.body_metrics.where("logical_date").equals(logicalDate).first();
    if (existing) return existing;
    const now = new Date().toISOString();
    const fresh: BodyMetric = {
      id: uuidv7(),
      user_id: profile.id,
      logical_date: logicalDate,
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
      is_outlier: false,
      is_fasting_day: false,
      is_rest_day: false,
      notes: "",
      sync_status: "pending" as const,
      updated_at: now,
      deleted_at: null,
    };
    await db.body_metrics.put(fresh);
    return fresh;
  };

  const handleAddWater = async (logicalDate: string = today, deltaMl: number = 250) => {
    const m = await ensureMetricForDate(logicalDate);
    const nextMl = Math.max(0, (m.water_ml ?? 0) + deltaMl);
    await db.body_metrics.update(m.id, {
      water_ml: nextMl,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    if (deltaMl > 0 && logicalDate === today) recordWaterLoggedNow();
    if (deltaMl < 0) showToast(`Removed ${Math.abs(deltaMl)} ml water.`);
  };

  const handleToggleCreatine = async (logicalDate: string = today) => {
    const m = await ensureMetricForDate(logicalDate);
    await db.body_metrics.update(m.id, {
      creatine_taken: !m.creatine_taken,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleQuickWeighIn = async (displayWeight: number, logicalDate: string = today) => {
    const m = await ensureMetricForDate(logicalDate);
    const kg = displayToKg(displayWeight, profile.unit_system);
    await db.body_metrics.update(m.id, {
      weight_kg: kg,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    showToast(`Logged ${displayWeight} ${profile.unit_system}.`);
  };

  const handleUpdateSteps = async (logicalDate: string, steps: number) => {
    const m = await ensureMetricForDate(logicalDate);
    const safeSteps = Math.max(0, Math.min(150_000, Math.round(steps)));
    await db.body_metrics.update(m.id, {
      steps: safeSteps,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleAddActivity = async (logicalDate: string, entry: Omit<ActivityEntry, "id">) => {
    const m = await ensureMetricForDate(logicalDate);
    const nextLog: ActivityEntry[] = [...(m.activity_log ?? []), { ...entry, id: uuidv7() }];
    await db.body_metrics.update(m.id, {
      activity_log: nextLog,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    showToast(`Logged ${entry.label} (${entry.minutes} min).`);
  };

  const handleDeleteActivity = async (logicalDate: string, entryId: string) => {
    const m = await ensureMetricForDate(logicalDate);
    const nextLog = (m.activity_log ?? []).filter((a) => a.id !== entryId);
    await db.body_metrics.update(m.id, {
      activity_log: nextLog,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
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
          rir: null,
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

  const handleSaveTrainingGoals = async (goalIds: TrainingGoalId[]) => {
    await db.users_profile.update(profile.id, {
      training_goals: goalIds,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    showToast(goalIds.length > 0 ? "Goals saved — suggestions updated." : "Goals cleared.");
  };

  const handleStartSuggestedWorkout = async (workout: SuggestedGoalWorkout) => {
    if (activeSession) {
      setWorkoutMinimized(false);
      return;
    }
    const now = new Date().toISOString();
    const sessionId = uuidv7();
    const sessionExercises = workout.exercises.map((ex) => ({
      exercise_id: ex.id,
      exercise_name: ex.name,
      superset_group_id: null,
      rest_sec: workout.restSec,
      load_type: ex.load_type,
      metric_schema: ex.metric_schema ?? "weight_reps",
      is_unilateral: ex.is_unilateral,
      primary_muscle: ex.primary_muscle,
      movement_pattern: ex.movement_pattern,
    }));

    await db.workout_sessions.put({
      id: sessionId,
      user_id: profile.id,
      routine_id: null,
      split_day_name: workout.title,
      status: "active",
      deload_mode: false,
      target_muscles: workout.targetMuscles,
      session_exercises: sessionExercises,
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: now,
      last_activity_at: now,
      ended_at: null,
      notes: `Goal suggestion · ${workout.repRange}`,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });

    const pastSets = allSets
      .filter((s) => s.completed_at && !s.deleted_at)
      .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));

    for (const ex of workout.exercises) {
      const lastForEx = pastSets.find((ps) => ps.exercise_id === ex.id);
      for (let i = 0; i < 3; i++) {
        await db.workout_sets.put({
          id: uuidv7(),
          user_id: profile.id,
          session_id: sessionId,
          exercise_id: ex.id,
          exercise_name: ex.name,
          superset_group_id: null,
          set_order: i + 1,
          weight_kg: lastForEx?.weight_kg ?? 0,
          added_weight_kg: lastForEx?.added_weight_kg ?? 0,
          reps: lastForEx?.reps ?? 0,
          rir: null,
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
    setActiveTab("train");
    showToast(`Started ${workout.title} (${workout.repRange}).`);
  };

  const handleStartReeval = async (groupKey?: ReevalGroupKey) => {
    if (activeSession) {
      setWorkoutMinimized(false);
      return;
    }
    const targetKey: ReevalGroupKey =
      groupKey ??
      REEVAL_GROUPS.find((g) =>
        reevalStatus.suggestedLifts.some((l) => l.group === g.key && !l.evaluatedThisCycle)
      )?.key ??
      "push_core";
    const picks = reevalStatus.suggestedLifts.filter((l) => l.group === targetKey);
    const groupTitle = REEVAL_GROUPS.find((g) => g.key === targetKey)?.title ?? "Strength Check-In";
    if (picks.length === 0) {
      showToast("No exercises matched for that check-in day.");
      return;
    }
    const now = new Date().toISOString();
    const sessionId = `reeval-${uuidv7()}`;
    const sessionExercises = picks.map((l) => ({
      exercise_id: l.exercise.id,
      exercise_name: l.exercise.name,
      superset_group_id: null,
      rest_sec: 150,
      load_type: l.exercise.load_type,
      metric_schema: l.exercise.metric_schema ?? "weight_reps",
      is_unilateral: l.exercise.is_unilateral,
      primary_muscle: l.muscle,
      movement_pattern: l.exercise.movement_pattern,
    }));

    await db.workout_sessions.put({
      id: sessionId,
      user_id: profile.id,
      routine_id: null,
      split_day_name: `Check-In · ${groupTitle.split(" · ")[1] ?? groupTitle}`,
      status: "active",
      deload_mode: false,
      target_muscles: picks.map((l) => l.muscle),
      session_exercises: sessionExercises,
      rest_end_time_ms: null,
      rest_duration_sec: null,
      started_at: now,
      last_activity_at: now,
      ended_at: null,
      notes: "2 light warm-ups + 1 clean top set per muscle group (stop if form breaks).",
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });

    for (const l of picks) {
      const warmupKg = l.suggestedWeightKg > 0 ? Math.round(l.suggestedWeightKg * 0.5 * 2) / 2 : 0;
      const rows = [
        { set_order: 1, set_type: "W" as const, w: warmupKg, reps: 8 },
        { set_order: 2, set_type: "W" as const, w: Math.round(l.suggestedWeightKg * 0.75 * 2) / 2, reps: 4 },
        { set_order: 3, set_type: "N" as const, w: l.suggestedWeightKg, reps: 0 },
      ];
      for (const r of rows) {
        await db.workout_sets.put({
          id: uuidv7(),
          user_id: profile.id,
          session_id: sessionId,
          exercise_id: l.exercise.id,
          exercise_name: l.exercise.name,
          superset_group_id: null,
          set_order: r.set_order,
          weight_kg: l.exercise.load_type === "weighted_bw" ? 0 : r.w,
          added_weight_kg: l.exercise.load_type === "weighted_bw" ? r.w : 0,
          reps: r.reps,
          rir: null,
          rpe: null,
          set_type: r.set_type,
          is_spotted: false,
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
    setActiveTab("train");
    showToast(`${groupTitle}: ${picks.length} muscles loaded (2 warm-ups + 1 top set each).`);
  };

  const handleSaveReviewedMeal = async (payload: {
    draft: MealDraft;
    items: AiMealItem[];
    oilMode: OilMode;
    multiplier: number;
    saveAsStaple: boolean;
    updateSourceStaple: boolean;
  }) => {
    // In-flight idempotency guard (slow Wi-Fi double-tap protection!)
    if (mealSaveInFlightRef.current) return;
    mealSaveInFlightRef.current = true;
    try {
      const now = new Date().toISOString();
      const isEditing = Boolean(payload.draft.editingMealId);
      const mealId = payload.draft.editingMealId ?? uuidv7();
      let thumbKey: string | null = payload.draft.existingThumbKey ?? null;

      if (!isEditing && payload.draft.thumbDataUrl) {
        thumbKey = `meal-thumb-${mealId}`;
        await db.local_blobs.put({
          key: thumbKey,
          mime_type: "image/webp",
          data_url: payload.draft.thumbDataUrl,
          created_at: now,
        });
      }

      const sum = payload.items.reduce(
        (acc, i) => ({
          kcal: acc.kcal + i.kcal,
          p: acc.p + i.protein_g,
          c: acc.c + i.carbs_g,
          f: acc.f + i.fat_g,
          fib: acc.fib + (i.fiber_g ?? 0),
        }),
        { kcal: 0, p: 0, c: 0, f: 0, fib: 0 }
      );
      const clamped = clampMealTotals({
        kcal: sum.kcal,
        protein_g: sum.p,
        carbs_g: sum.c,
        fat_g: sum.f,
        fiber_g: sum.fib,
      });

      const dup = isEditing
        ? null
        : findRecentDuplicateMeal(mealLogs, {
          total_kcal: clamped.total_kcal,
          protein_g: clamped.protein_g,
          title: payload.draft.title,
        });

      if (isEditing) {
        const oldItems = await db.meal_items
          .where("meal_log_id")
          .equals(mealId)
          .filter((i) => !i.deleted_at)
          .toArray();
        if (oldItems.length > 0) {
          await db.meal_items.bulkPut(
            oldItems.map((old) => ({
              ...old,
              deleted_at: now,
              sync_status: "pending" as const,
              updated_at: now,
            }))
          );
        }
      }

      const mealItemRows = payload.items.map((it) => ({
        id: uuidv7(),
        user_id: profile.id,
        meal_log_id: mealId,
        name: it.name,
        grams: Math.max(0, it.grams),
        unit_label: it.unit_label ?? "",
        kcal: Math.max(0, it.kcal),
        protein_g: Math.max(0, it.protein_g),
        carbs_g: Math.max(0, it.carbs_g),
        fat_g: Math.max(0, it.fat_g),
        fiber_g: Math.max(0, it.fiber_g ?? 0),
        confidence: it.confidence ?? "medium",
        prep_state: it.prep_state ?? "cooked",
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
          logged_at: isEditing && payload.draft.existingLoggedAt ? payload.draft.existingLoggedAt : now,
          meal_slot: payload.draft.meal_slot,
          source: payload.draft.source,
          title: payload.draft.title,
          local_thumb_blob_key: thumbKey,
          total_kcal: clamped.total_kcal,
          protein_g: clamped.protein_g,
          carbs_g: clamped.carbs_g,
          fat_g: clamped.fat_g,
          fiber_g: clamped.fiber_g,
          ai_confidence: payload.draft.ai_confidence,
          oil_mode: payload.oilMode,
          finished_pct: 100,
          detected_image_type: payload.draft.imageType ?? null,
          client_request_id: mealId,
          is_saved_staple: payload.saveAsStaple,
          sync_status: "pending",
          updated_at: now,
          deleted_at: null,
        }),
        db.meal_items.bulkPut(mealItemRows),
      ]);

      if (payload.updateSourceStaple && payload.draft.editingStapleId) {
        await db.meal_logs.update(payload.draft.editingStapleId, {
          title: payload.draft.title,
          total_kcal: clamped.total_kcal,
          protein_g: clamped.protein_g,
          carbs_g: clamped.carbs_g,
          fat_g: clamped.fat_g,
          updated_at: now,
        });
      }

      broadcastDataChange("meal_saved");
      setMealDraft(null);
      showToast(
        isEditing
          ? `Updated ${payload.draft.title} (${clamped.total_kcal} kcal).`
          : dup
            ? `Logged ${payload.draft.title} (heads up: identical-macro meal logged <5m ago — remove if accidental).`
            : `Logged ${payload.draft.title} (${clamped.total_kcal} kcal).`
      );
    } finally {
      mealSaveInFlightRef.current = false;
    }
  };

  const handleScaleMealFinished = async (meal: MealLog, pct: 50 | 75 | 100) => {
    const prevRatio = (meal.finished_pct ?? 100) / 100;
    const factor = (prevRatio > 0 ? 1 / prevRatio : 1) * (pct / 100);
    const scaled = scaleMealFinishedPct(meal, pct);
    const now = new Date().toISOString();

    await db.meal_logs.update(meal.id, {
      ...scaled,
      sync_status: "pending",
      updated_at: now,
    });

    // Scale child meal_items rows in sync with the meal log totals
    const childItems = await db.meal_items
      .where("meal_log_id")
      .equals(meal.id)
      .filter((i) => !i.deleted_at)
      .toArray();
    if (childItems.length > 0) {
      await db.meal_items.bulkPut(
        childItems.map((it) => ({
          ...it,
          grams: Math.round(it.grams * factor * 10) / 10,
          kcal: Math.round(it.kcal * factor),
          protein_g: Math.round(it.protein_g * factor * 10) / 10,
          carbs_g: Math.round(it.carbs_g * factor * 10) / 10,
          fat_g: Math.round(it.fat_g * factor * 10) / 10,
          fiber_g: Math.round((it.fiber_g ?? 0) * factor * 10) / 10,
          sync_status: "pending" as const,
          updated_at: now,
        }))
      );
    }

    broadcastDataChange("meal_scaled");
    showToast(`Scaled ${meal.title} to ${pct}% (${scaled.total_kcal} kcal).`);
  };

  const handleToggleFastingDay = async (logicalDate: string = today) => {
    const m = await ensureMetricForDate(logicalDate);
    const next = !m.is_fasting_day;
    await db.body_metrics.update(m.id, {
      is_fasting_day: next,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    showToast(next ? "Marked as Fasting Day." : "Removed Fasting Day flag.");
  };

  const handleToggleRestDay = async (logicalDate: string = today) => {
    const m = await ensureMetricForDate(logicalDate);
    const next = !m.is_rest_day;
    await db.body_metrics.update(m.id, {
      is_rest_day: next,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    showToast(next ? "Marked as Rest / Away Day — no missed mark." : "Removed Rest / Away flag.");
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
      const realItems = (res.items ?? []).filter((it) => !it.is_hidden_calorie);
      if (!res.is_food || res.items.length === 0 || realItems.length === 0) {
        await db.meal_logs.update(meal.id, { deleted_at: new Date().toISOString(), sync_status: "pending" });
        showToast(res.error_reason || "No food detected in that photo.");
        return;
      }
      await db.meal_logs.update(meal.id, { deleted_at: new Date().toISOString(), sync_status: "pending" });
      setMealDraft({
        title: res.title || "Scanned Meal",
        meal_slot: meal.meal_slot,
        source: "photo",
        ai_confidence: res.overall_confidence ?? "medium",
        imageType: res.image_type,
        sanityWarning: res.sanity_warning,
        requiresClarification: res.requires_clarification,
        clarificationQuestion: res.clarification_question,
        detectedDrinkContainer: res.detected_drink_container,
        items: res.items,
        thumbDataUrl: blob.data_url,
        logicalDate: meal.logical_date,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "offline";
      if (/MISSING_BEARER_TOKEN|INVALID_TOKEN|INVALID_JWT|JWT_EXPIRED|UNAUTHORIZED/i.test(msg)) {
        showToast("Please sign in again from Settings to scan saved meals.");
      } else if (msg === "API_NOT_CONFIGURED") {
        showToast("Meal scanning service isn't reachable in this build. Please refresh the app.");
      } else if (msg === "OFFLINE") {
        showToast("You're offline — reconnect and tap Retry.");
      } else {
        showToast(`Still unable to scan: ${msg}`);
      }
    }
  };

  const handleDeleteMeal = async (mealId: string) => {
    const existing = mealLogs.find((m) => m.id === mealId);
    const now = new Date().toISOString();
    await db.meal_logs.update(mealId, { deleted_at: now, sync_status: "pending", updated_at: now });
    showUndoBanner(`Removed ${existing?.title || "meal"}`, async () => {
      await db.meal_logs.update(mealId, {
        deleted_at: null,
        sync_status: "pending",
        updated_at: new Date().toISOString(),
      });
      broadcastDataChange("meal_saved");
    });
  };

  const handleEditMeal = async (meal: MealLog) => {
    const rows = await db.meal_items
      .where("meal_log_id")
      .equals(meal.id)
      .filter((i) => !i.deleted_at)
      .toArray();
    const thumbBlob = meal.local_thumb_blob_key
      ? await db.local_blobs.get(meal.local_thumb_blob_key)
      : undefined;
    const draftItems: AiMealItem[] =
      rows.length > 0
        ? rows.map((r) => ({
          name: r.name,
          grams: r.grams,
          unit_label: r.unit_label || `${Math.round(r.grams)}g`,
          kcal: r.kcal,
          protein_g: r.protein_g,
          carbs_g: r.carbs_g,
          fat_g: r.fat_g,
          fiber_g: r.fiber_g ?? 0,
          confidence: r.confidence ?? "medium",
          prep_state: r.prep_state ?? "cooked",
          is_hidden_calorie: r.is_hidden_calorie,
        }))
        : [
          {
            name: meal.title,
            grams: 100,
            unit_label: "1 serving",
            kcal: meal.total_kcal,
            protein_g: meal.protein_g,
            carbs_g: meal.carbs_g,
            fat_g: meal.fat_g,
            fiber_g: meal.fiber_g ?? 0,
            confidence: meal.ai_confidence ?? "medium",
            prep_state: "cooked",
            is_hidden_calorie: false,
          },
        ];
    setMealDraft({
      title: meal.title,
      meal_slot: meal.meal_slot,
      source: meal.source === "pending_ai" ? "manual" : meal.source,
      ai_confidence: meal.ai_confidence,
      imageType: meal.detected_image_type ?? undefined,
      items: draftItems,
      thumbDataUrl: thumbBlob?.data_url ?? null,
      logicalDate: meal.logical_date,
      editingMealId: meal.id,
      existingThumbKey: meal.local_thumb_blob_key,
      existingLoggedAt: meal.logged_at,
    });
  };

  const handleDeleteWorkout = async (sess: WorkoutSession) => {
    const now = new Date().toISOString();
    const sessSets = await db.workout_sets
      .where("session_id")
      .equals(sess.id)
      .filter((s) => !s.deleted_at)
      .toArray();
    await Promise.all([
      db.workout_sessions.update(sess.id, { deleted_at: now, sync_status: "pending", updated_at: now }),
      sessSets.length > 0
        ? db.workout_sets.bulkPut(
          sessSets.map((s) => ({ ...s, deleted_at: now, sync_status: "pending" as const, updated_at: now }))
        )
        : Promise.resolve(),
    ]);
    const setIds = sessSets.map((s) => s.id);
    showUndoBanner(`Removed ${sess.split_day_name}`, async () => {
      const undoNow = new Date().toISOString();
      await db.workout_sessions.update(sess.id, { deleted_at: null, sync_status: "pending", updated_at: undoNow });
      if (setIds.length > 0) {
        await Promise.all(
          setIds.map((id) =>
            db.workout_sets.update(id, { deleted_at: null, sync_status: "pending", updated_at: undoNow })
          )
        );
      }
      broadcastDataChange("workout_saved");
    });
  };

  const handleUpdateMealSlot = async (meal: MealLog, nextSlot: MealSlot) => {
    if (meal.meal_slot === nextSlot) return;
    const now = new Date().toISOString();
    await db.meal_logs.update(meal.id, { meal_slot: nextSlot, sync_status: "pending", updated_at: now });
    showToast(`Moved to ${nextSlot.replace("_", " ")}.`);
  };

  const handlePickMacroSuggestion = async (s: AiMacroSuggestion) => {
    setMealDraft({
      title: s.title,
      meal_slot: inferDefaultMealSlot({ profile, todayMeals }),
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
    <div className="min-h-screen text-[var(--ink)] bg-[var(--bg)]">
      {topInstallBannerEl}
      {isIncognito && (
        <div className="px-4 pt-safe max-w-lg mx-auto">
          <div className="p-2.5 rounded-xl bg-[var(--amber-bg)] text-[11px] text-[var(--amber)] flex items-center justify-between gap-2">
            <span>
              Private browsing detected — sign in &amp; save to your Home Screen so your logs aren&apos;t cleared on close.
            </span>
            <button type="button" onClick={() => setIsIncognito(false)} className="font-semibold shrink-0">
              OK
            </button>
          </div>
        </div>
      )}

      {activeTab === "today" && (
        <TodayTab
          profile={profile}
          todayLogicalDate={today}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          selectedMetric={selectedMetric}
          selectedMeals={selectedMeals}
          mealItemsByLogId={mealItemsByLogId}
          selectedWorkouts={selectedWorkouts}
          allSets={allSets}
          dayHistory={dayHistory}
          mealDates={mealDates}
          workoutDates={workoutDates}
          restDates={restDates}
          routines={routines}
          weeklyTrainingInsights={weeklyTrainingInsights}
          savedStaples={savedStaples}
          activeSession={activeSession}
          swUpdateReady={swUpdateReady}
          onReloadSw={handleReloadSw}
          onOpenSettings={() => setSettingsOpen(true)}
          onAddWater={(d, delta) => void handleAddWater(d, delta)}
          onToggleCreatine={(d) => void handleToggleCreatine(d)}
          onQuickWeighIn={(w, d) => void handleQuickWeighIn(w, d)}
          onUpdateSteps={(d, s) => void handleUpdateSteps(d, s)}
          onAddActivity={handleAddActivity}
          onDeleteActivity={handleDeleteActivity}
          onStatusMessage={showToast}
          onStartWorkoutPicker={() => {
            if (activeSession) setWorkoutMinimized(false);
            else setDayPickerOpen(true);
          }}
          onResumeWorkout={() => setWorkoutMinimized(false)}
          onOpenCapture={(m) => {
            setCaptureMode(m);
            setCaptureOpen(true);
          }}
          onOpenFillMacros={() => setFillMacrosOpen(true)}
          onRetryPendingMeal={handleRetryPendingMeal}
          onDeleteMeal={handleDeleteMeal}
          onEditMeal={handleEditMeal}
          onUpdateMealSlot={handleUpdateMealSlot}
          onScaleMealFinished={handleScaleMealFinished}
          onEditWorkout={(sess) => setEditingSessionId(sess.id)}
          onDeleteWorkout={handleDeleteWorkout}
          onToggleFastingDay={handleToggleFastingDay}
          onToggleRestDay={handleToggleRestDay}
          onRelogStaple={(st) => handleRelogStaple(st, selectedDate)}
          hasLoggedWeight={hasLoggedWeight}
          latestBodyWeightKg={latestBodyWeightKg}
          online={online}
          weeklyWorkoutsDone={consistency.workoutsThisWeek}
          weeklyGoalStreak={consistency.weeklyGoalStreak}
          badges={allBadges}
          exercises={exercises}
          sessions={sessions}
          recovery={recovery}
          muscleScores={muscleScoresMap}
          onSaveGoals={handleSaveTrainingGoals}
          onStartSuggestedWorkout={handleStartSuggestedWorkout}
          reevalStatus={reevalStatus}
          onStartReeval={() => void handleStartReeval()}
          onSnoozeReeval={() => {
            void db.users_profile.update(profile.id, {
              reeval_snooze_until: addDays(today, 7),
              sync_status: "pending",
              updated_at: new Date().toISOString(),
            });
            showToast("Check-in snoozed for 7 days.");
          }}
        />
      )}

      {activeTab === "train" && (
        <TrainTab
          userId={profile.id}
          profile={profile}
          routines={routines}
          sessions={sessions}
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
          userId={profile.id}
          sets={allSets}
          sessions={sessions}
          exercises={exercises}
          recovery={recovery}
          bodyWeightKg={latestBodyWeightKg}
          unit={profile.unit_system}
          anatomySex={profile.sex === "female" ? "female" : "male"}
          reevalStatus={reevalStatus}
          onStartReeval={(groupKey) => void handleStartReeval(groupKey)}
          onTrainMuscle={(m) => {
            setFocusMuscle(m);
            setActiveTab("train");
          }}
          onStatusMessage={showToast}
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

      {activeTab === "profile" && (
        <ProfileTab
          profile={profile}
          cloudUser={cloudUser}
          authExpired={authExpired}
          pendingSyncCount={pendingSyncCount}
          encryptedPhotoCount={encryptedPhotos.length}
          weeklyWorkoutsDone={consistency.workoutsThisWeek}
          weeklyGoalStreak={consistency.weeklyGoalStreak}
          latestBodyWeightKg={latestBodyWeightKg}
          onCloudUserChange={setCloudUser}
          onOpenSettings={() => setSettingsOpen(true)}
          onStatusMessage={showToast}
        />
      )}

      {/* Minimizable Active Workout Sheet / Past Workout Editor */}
      {(() => {
        const pastSess = editingSessionId ? sessions.find((s) => s.id === editingSessionId && !s.deleted_at) : undefined;
        const targetSess = pastSess ?? activeSession;
        if (!targetSess) return null;
        const targetSets = pastSess
          ? allSets.filter((s) => s.session_id === pastSess.id && !s.deleted_at)
          : activeSessionSets;
        return (
          <ActiveWorkoutSheet
            session={targetSess}
            sessionSets={targetSets}
            allHistoricalSets={allSets}
            exercises={exercises}
            profile={profile}
            recovery={recovery}
            latestBodyWeightKg={latestBodyWeightKg}
            allBadges={allBadges}
            minimized={pastSess ? false : workoutMinimized}
            isEditingPast={Boolean(pastSess)}
            onMinimize={() => (pastSess ? setEditingSessionId(null) : setWorkoutMinimized(true))}
            onExpand={() => setWorkoutMinimized(false)}
            onFinished={(s) => {
              if (pastSess) {
                setEditingSessionId(null);
                showToast(`Updated ${s.name}: ${s.completedSets} sets.`);
              } else {
                showToast(`Saved ${s.name}: ${s.completedSets} sets, ${s.prs} PRs!`);
              }
            }}
            onStatusMessage={showToast}
          />
        );
      })()}

      {/* 5-Tab Pure Glass Dock + Contextual Explicit Action Pill */}
      <BottomNav
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onOpenFab={() => {
          if (activeTab === "train") {
            if (activeSession) setWorkoutMinimized(false);
            else setDayPickerOpen(true);
          } else {
            setFabOpen(true);
          }
        }}
        hideFab={activeTab === "profile" || activeTab === "ranks"}
      />

      <FabActionSheet
        open={fabOpen}
        onClose={() => setFabOpen(false)}
        onSnapMeal={() => {
          setCaptureMode("photo");
          setCaptureOpen(true);
        }}
        onQuickTextLog={() => {
          setCaptureMode("text");
          setCaptureOpen(true);
        }}
        onScanBarcodeOrText={() => {
          setCaptureMode("barcode");
          setCaptureOpen(true);
        }}
        onStartWorkout={() => {
          if (activeSession) setWorkoutMinimized(false);
          else setDayPickerOpen(true);
        }}
      />

      {/* Split Day Picker Modal ("Which day are you training today?") */}
      {dayPickerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
          onClick={() => setDayPickerOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[80vh] rounded-t-2xl bg-[var(--bg)] border-t border-[var(--border)] p-5 pb-safe flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2 className="text-base font-semibold">Which day are you training?</h2>
              <p className="text-xs text-[var(--ink-3)] mt-0.5">
                Pick a day from your split or start blank.
              </p>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              {routines.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setDayPickerOpen(false);
                    void handleStartRoutine(r);
                  }}
                  className="w-full p-3.5 rounded-xl ui-card text-left flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{r.day_name}</div>
                    <div className="text-xs text-[var(--ink-3)] truncate capitalize">
                      {r.target_muscles.map((m) => m.replace("_", " ")).join(", ") || r.split_name}
                    </div>
                  </div>
                  <span className="text-xs font-semibold shrink-0">Start</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setDayPickerOpen(false);
                  void handleStartRoutine(undefined);
                }}
                className="w-full p-3.5 rounded-xl ui-subtle text-left flex items-center justify-between"
              >
                <div>
                  <div className="text-sm font-semibold">Open session</div>
                  <div className="text-xs text-[var(--ink-3)]">Pick any exercises as you go</div>
                </div>
                <span className="text-xs font-semibold">Start</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <MealCaptureModal
        open={captureOpen}
        initialMode={captureMode}
        userId={profile.id}
        profile={profile}
        todayMeals={todayMeals}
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
        onOpenInstallPrompt={isBrowserMode ? () => setShowInstallPrompt(true) : undefined}
      />

      {installModalEl}

      {/* Non-intrusive toast */}
      <BadgeUnlockModal
        badge={badgeQueue[0] ?? null}
        remainingCount={Math.max(0, badgeQueue.length - 1)}
        onClose={() => setBadgeQueue((q) => q.slice(1))}
        onStatusMessage={showToast}
      />

      {undoBanner && (
        <div
          className="fixed inset-x-4 z-50 flex justify-center"
          style={{ bottom: "calc(78px + env(safe-area-inset-bottom, 0px))" }}
        >
          <div className="px-4 py-2.5 rounded-2xl ui-sheet border border-[var(--border-strong)] flex items-center gap-3 text-xs font-semibold shadow-xl">
            <span className="truncate max-w-[200px]">{undoBanner.label}</span>
            <button
              type="button"
              onClick={() => {
                const fn = undoBanner.onUndo;
                setUndoBanner(null);
                if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
                void fn();
              }}
              className="text-[var(--accent)] font-bold flex items-center gap-1 shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          className="fixed inset-x-4 z-50 flex justify-center pointer-events-none"
          style={{ top: "max(16px, env(safe-area-inset-top, 16px))" }}
        >
          <div className="px-4 py-2.5 rounded-xl bg-[var(--cta-bg)] text-[var(--cta-ink)] text-xs font-medium flex items-center gap-2 max-w-sm">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{toast}</span>
          </div>
        </div>
      )}
    </div>
  );
}
