"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Calculator,
  Camera,
  Check,
  ChevronDown,
  Clock,
  History,
  Link2,
  Loader2,
  Minus,
  Plus,
  Search,
  MessageSquare,
  Timer,
  Trash2,
  Trophy,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import {
  identifyMachinePhoto,
  requestLiveCoachSpotter,
} from "@/lib/ai-client";
import { BADGE_TIER_STYLES, type BadgeStatus } from "@/lib/badges";
import { playFeedback } from "@/lib/audio";
import { db } from "@/lib/db";
import {
  evaluateStage1FatigueRules,
  findLocalSwap,
  type LocalFatigueAlert,
} from "@/lib/fatigue-engine";
import { compressImageForAi } from "@/lib/image";
import { formatMuscleLabel } from "@/lib/muscles";
import { analyzeSessionPlan } from "@/lib/plan-analyzer";
import { checkSetSanity, recomputePrFlagsForExercise } from "@/lib/pr";
import { buildExerciseInsight, computeWorkoutVolumeSummary } from "@/lib/progression";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { getGoalTargetRepMax } from "@/lib/training-goals";
import { displayToKg, getExerciseLoggingHint, kgToDisplay } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import { BadgeArt } from "./BadgeArt";
import { PlateCalculatorModal } from "./PlateCalculatorModal";
import type { AiCoachLiveResponse } from "@/types/ai";
import type {
  Exercise,
  ExerciseSchema,
  MuscleGroup,
  SetType,
  UserProfile,
  WorkoutSession,
  WorkoutSet,
} from "@/types/db";

interface ActiveWorkoutSheetProps {
  session: WorkoutSession;
  sessionSets: WorkoutSet[];
  allHistoricalSets: WorkoutSet[];
  exercises: Exercise[];
  profile: UserProfile;
  recovery: Record<MuscleGroup, MuscleRecoveryStatus>;
  latestBodyWeightKg: number;
  allBadges?: BadgeStatus[];
  minimized: boolean;
  isEditingPast?: boolean;
  onMinimize: () => void;
  onExpand: () => void;
  onFinished: (summary: { prs: number; completedSets: number; name: string }) => void;
  onStatusMessage: (msg: string) => void;
}

const SET_TYPE_ORDER: SetType[] = ["W", "N", "D", "F", "M"];
const SET_TYPE_COLORS: Record<SetType, string> = {
  W: "text-[var(--blue)] border-[var(--blue)]/30 bg-[var(--blue-bg)]",
  N: "text-[var(--ink-2)] border-[var(--border)] bg-[var(--surface-2)]",
  D: "text-[var(--ink)] border-[var(--border-strong)] bg-[var(--surface-2)]",
  F: "text-[var(--red)] border-rose-400/45 bg-rose-400/15",
  M: "text-[var(--amber)] border-[var(--amber)]/30 bg-[var(--amber-bg)]",
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function toDatetimeLocalValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function inferSchema(ex?: Exercise, slotSchema?: ExerciseSchema): ExerciseSchema {
  if (slotSchema) return slotSchema;
  if (ex?.metric_schema) return ex.metric_schema;
  const n = ex?.name.toLowerCase() ?? "";
  if (/plank|dead hang|wall sit|hollow hold/.test(n)) return "duration_sec";
  if (/farmer|suitcase carry|loaded carry|sled/.test(n)) return "weight_duration";
  if (ex?.load_type === "bodyweight") return "reps_only";
  return "weight_reps";
}

export function ActiveWorkoutSheet({
  session,
  sessionSets,
  allHistoricalSets,
  exercises,
  profile,
  recovery,
  latestBodyWeightKg,
  allBadges,
  minimized,
  isEditingPast,
  onMinimize,
  onExpand,
  onFinished,
  onStatusMessage,
}: ActiveWorkoutSheetProps) {
  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const timerAlertedRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const machinePhotoRef = useRef<HTMLInputElement>(null);
  const machineLibraryRef = useRef<HTMLInputElement>(null);
  const [historyOpenExId, setHistoryOpenExId] = useState<string | null>(null);
  const [effortMode, setEffortMode] = useState<"rir" | "rpe">(profile.effort_mode ?? "rir");
  const [showEffortHelp, setShowEffortHelp] = useState(false);
  const [showVolumeHelp, setShowVolumeHelp] = useState(false);

  const volumeSummary = useMemo(
    () =>
      computeWorkoutVolumeSummary({
        sets: sessionSets,
        exMap,
        bodyWeightKg: latestBodyWeightKg,
        unit: profile.unit_system,
      }),
    [sessionSets, exMap, latestBodyWeightKg, profile.unit_system]
  );

  const startedMs = Date.parse(session.started_at);
  const elapsedMin = Math.max(0, Math.floor((nowMs - startedMs) / 60_000));

  useEffect(() => {
    const updateClock = () => setNowMs(Date.now());
    const interval = window.setInterval(updateClock, 500);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        updateClock();
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    try {
      const nav = navigator as unknown as {
        wakeLock: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      if (wakeLockRef.current) return;
      wakeLockRef.current = await nav.wakeLock.request("screen");
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void acquireWakeLock();
    return () => {
      const wl = wakeLockRef.current;
      wakeLockRef.current = null;
      if (wl) void wl.release().catch(() => {});
    };
  }, [acquireWakeLock]);

  const restRemainingMs = session.rest_end_time_ms ? Math.max(0, session.rest_end_time_ms - nowMs) : 0;

  useEffect(() => {
    if (
      session.rest_end_time_ms &&
      restRemainingMs === 0 &&
      timerAlertedRef.current !== session.rest_end_time_ms
    ) {
      timerAlertedRef.current = session.rest_end_time_ms;
      playFeedback("timer_done", profile.sound_enabled);
      if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("LOCKIN — Rest Complete", { body: "Time to hit your next set." });
        } catch {
          // Ignore
        }
      }
    }
  }, [restRemainingMs, session.rest_end_time_ms, profile.sound_enabled]);

  // Forgotten active session > 2 hours inactivity check
  const [dismissedIdlePrompt, setDismissedIdlePrompt] = useState(false);
  const lastCompletedSetMs = useMemo(() => {
    const times = sessionSets
      .filter((s) => !s.deleted_at && s.completed_at)
      .map((s) => Date.parse(s.completed_at!))
      .filter(Number.isFinite);
    return times.length > 0 ? Math.max(...times) : null;
  }, [sessionSets]);

  const lastActivityMs = Math.max(
    lastCompletedSetMs ?? 0,
    session.last_activity_at ? Date.parse(session.last_activity_at) : 0,
    startedMs
  );
  const isForgottenSession = !dismissedIdlePrompt && nowMs - lastActivityMs > 2 * 3_600_000;

  // Release Screen Wake Lock when a forgotten session is detected so battery isn't drained
  useEffect(() => {
    if (isForgottenSession && wakeLockRef.current) {
      const wl = wakeLockRef.current;
      wakeLockRef.current = null;
      void wl.release().catch(() => {});
    }
  }, [isForgottenSession]);

  const stage1Alerts = useMemo(
    () =>
      evaluateStage1FatigueRules({
        session,
        sets: sessionSets,
        exerciseLibrary: exercises,
        equipmentProfile: profile.equipment_profile,
        injuries: profile.injuries,
      }),
    [session, sessionSets, exercises, profile.equipment_profile, profile.injuries]
  );

  // Instant Plan Analysis & "What's Missing"
  const plannedExercises = useMemo(
    () =>
      session.session_exercises
        .map((slot) => exMap.get(slot.exercise_id))
        .filter((e): e is Exercise => Boolean(e)),
    [session.session_exercises, exMap]
  );
  const planAnalysis = useMemo(
    () =>
      analyzeSessionPlan({
        targetMuscles: session.target_muscles ?? [],
        plannedExercises,
        library: exercises,
        equipmentProfile: profile.equipment_profile,
        injuries: profile.injuries,
      }),
    [session.target_muscles, plannedExercises, exercises, profile.equipment_profile, profile.injuries]
  );

  const [aiBanner, setAiBanner] = useState<AiCoachLiveResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [dismissedRuleKey, setDismissedRuleKey] = useState<string>("");
  const lastAutoCoachKeyRef = useRef<string>("");
  const [identifyingMachine, setIdentifyingMachine] = useState(false);

  const [showPlateCalc, setShowPlateCalc] = useState(false);
  const [plateWeight, setPlateWeight] = useState(0);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exQuery, setExQuery] = useState("");
  const [swapTargetIdx, setSwapTargetIdx] = useState<number | null>(null);
  const [swapQuery, setSwapQuery] = useState("");
  const [showTimeEditor, setShowTimeEditor] = useState(false);
  const [startEditVal, setStartEditVal] = useState(() => toDatetimeLocalValue(session.started_at));
  const [endEditVal, setEndEditVal] = useState(() => toDatetimeLocalValue(new Date().toISOString()));
  const [customEndIso, setCustomEndIso] = useState<string | null>(null);

  // Sanity confirmation state (>500 kg, >100 reps, >2.5x prev best)
  const [sanityConfirm, setSanityConfirm] = useState<{
    warnings: string[];
    onProceed: () => Promise<void>;
  } | null>(null);

  // 5-second Undo snackbar
  const [undoItem, setUndoItem] = useState<{
    label: string;
    onUndo: () => Promise<void>;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const showUndo = (label: string, onUndo: () => Promise<void>) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setUndoItem({ label, onUndo });
    undoTimerRef.current = window.setTimeout(() => setUndoItem(null), 5000);
  };

  // Finish summary modal state (plain tap to Finish -> confirmation modal)
  const [finishSummary, setFinishSummary] = useState<{
    completedSets: number;
    prs: number;
    earnedBadges: BadgeStatus[];
  } | null>(null);

  const setsByEx = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    for (const s of sessionSets) {
      if (s.deleted_at) continue;
      const arr = map.get(s.exercise_id) ?? [];
      arr.push(s);
      map.set(s.exercise_id, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.set_order - b.set_order);
    return map;
  }, [sessionSets]);

  const ghostByEx = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    const past = allHistoricalSets
      .filter((s) => !s.deleted_at && s.completed_at && s.session_id !== session.id)
      .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
    for (const s of past) {
      const existing = map.get(s.exercise_id);
      if (!existing) map.set(s.exercise_id, [s]);
      else if (existing[0].session_id === s.session_id) existing.push(s);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.set_order - b.set_order);
    return map;
  }, [allHistoricalSets, session.id]);

  // Dynamic PR recomputation after ANY set edit, delete, complete, or undo
  const recomputeAndPersistPrs = useCallback(
    async (exerciseId: string, loadType: Exercise["load_type"]) => {
      const rows = await db.workout_sets.where("exercise_id").equals(exerciseId).toArray();
      const sessions = await db.workout_sessions.toArray();
      const deloadIds = new Set(sessions.filter((s) => s.deload_mode).map((s) => s.id));
      const updates = recomputePrFlagsForExercise({
        allSetsForExercise: rows,
        loadType,
        bodyWeightKg: latestBodyWeightKg,
        deloadSessionIds: deloadIds,
      });
      for (const u of updates) {
        await db.workout_sets.update(u.id, {
          is_pr: u.is_pr,
          pr_types: u.pr_types,
          sync_status: "pending",
          updated_at: new Date().toISOString(),
        });
      }
    },
    [latestBodyWeightKg]
  );

  const touchActivity = async () => {
    const now = new Date().toISOString();
    await db.workout_sessions.update(session.id, { last_activity_at: now, updated_at: now });
  };

  const triggerAiSpotter = useCallback(
    async (alerts: LocalFatigueAlert[], manual: boolean) => {
      if (aiLoading) return;
      setAiLoading(true);
      try {
        const rolling7d: Record<string, number> = {};
        for (const [m, r] of Object.entries(recovery)) {
          if (r.weeklyEffectiveSets > 0) rolling7d[m] = r.weeklyEffectiveSets;
        }
        const candidates: string[] = [];
        const focusExId = alerts[0]?.affectedExerciseId ?? session.session_exercises[0]?.exercise_id;
        const focusEx = focusExId ? exMap.get(focusExId) : undefined;
        if (focusEx) {
          const sw = findLocalSwap(focusEx, exercises, {
            equipmentProfile: profile.equipment_profile,
            injuries: profile.injuries,
            avoidSamePattern: true,
            excludeIds: new Set(session.session_exercises.map((e) => e.exercise_id)),
          });
          if (sw) candidates.push(sw.exercise.name);
        }
        const res = await requestLiveCoachSpotter({
          split_day: session.split_day_name,
          deload_mode: session.deload_mode,
          triggered_rules: alerts.map((a) => `${a.ruleId}: ${a.headline}`),
          equipment_profile: profile.equipment_profile,
          injuries: profile.injuries,
          rolling_7d_sets: rolling7d,
          session_exercises: session.session_exercises.map((slot) => ({
            name: slot.exercise_name,
            primary: slot.primary_muscle,
            pattern: slot.movement_pattern,
            sets: (setsByEx.get(slot.exercise_id) ?? [])
              .filter((s) => s.completed_at)
              .map((s) => ({ w: s.weight_kg, r: s.reps, t: s.set_type, rir: s.rir })),
          })),
          candidate_swaps: candidates,
        });
        setAiBanner(res);
      } catch (err) {
        if (manual) {
          onStatusMessage(
            `AI Spotter offline (${err instanceof Error ? err.message : "unavailable"}) — local rules active.`
          );
        }
      } finally {
        setAiLoading(false);
      }
    },
    [aiLoading, recovery, session, exMap, exercises, profile.equipment_profile, profile.injuries, setsByEx, onStatusMessage]
  );

  useEffect(() => {
    const topAlert = stage1Alerts[0];
    if (!topAlert) return;
    const key = `${topAlert.ruleId}:${topAlert.affectedExerciseId ?? ""}`;
    if (key === lastAutoCoachKeyRef.current || key === dismissedRuleKey) return;
    lastAutoCoachKeyRef.current = key;
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void triggerAiSpotter(stage1Alerts, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage1Alerts.length]);

  const startRestTimer = async (durationSec: number) => {
    const endMs = Date.now() + durationSec * 1000;
    timerAlertedRef.current = null;
    await db.workout_sessions.update(session.id, {
      rest_end_time_ms: endMs,
      rest_duration_sec: durationSec,
      updated_at: new Date().toISOString(),
    });
  };

  const adjustRestTimer = async (deltaSec: number) => {
    if (!session.rest_end_time_ms) return;
    const nextEnd = Math.max(Date.now(), session.rest_end_time_ms + deltaSec * 1000);
    await db.workout_sessions.update(session.id, {
      rest_end_time_ms: nextEnd,
      updated_at: new Date().toISOString(),
    });
  };

  const clearRestTimer = async () => {
    await db.workout_sessions.update(session.id, {
      rest_end_time_ms: null,
      rest_duration_sec: null,
      updated_at: new Date().toISOString(),
    });
  };

  const handleSaveExerciseNote = async (exerciseId: string, note: string) => {
    const nextNotes = { ...(profile.exercise_notes ?? {}), [exerciseId]: note.trim() };
    await db.users_profile.update(profile.id, {
      exercise_notes: nextNotes,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleAddSet = async (slotIdx: number) => {
    const slot = session.session_exercises[slotIdx];
    if (!slot) return;
    const current = setsByEx.get(slot.exercise_id) ?? [];
    const last = current[current.length - 1];
    const ghost = ghostByEx.get(slot.exercise_id)?.[current.length];
    const now = new Date().toISOString();
    await db.workout_sets.put({
      id: uuidv7(),
      user_id: session.user_id,
      session_id: session.id,
      exercise_id: slot.exercise_id,
      exercise_name: slot.exercise_name,
      superset_group_id: slot.superset_group_id,
      pool_group_id: slot.pool_group_id ?? null,
      set_order: (last?.set_order ?? 0) + 1,
      weight_kg: last?.weight_kg ?? ghost?.weight_kg ?? 0,
      added_weight_kg: last?.added_weight_kg ?? ghost?.added_weight_kg ?? 0,
      reps: last?.reps ?? ghost?.reps ?? 0,
      duration_sec: last?.duration_sec ?? ghost?.duration_sec ?? null,
      rir: last?.rir ?? null,
      rpe: last?.rpe ?? null,
      set_type: "N",
      is_spotted: false,
      is_pr: false,
      pr_types: [],
      completed_at: null,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });
    await touchActivity();
  };

  const handleDeleteSet = async (s: WorkoutSet, loadType: Exercise["load_type"]) => {
    const now = new Date().toISOString();
    await db.workout_sets.update(s.id, { deleted_at: now, sync_status: "pending", updated_at: now });
    await recomputeAndPersistPrs(s.exercise_id, loadType);
    showUndo(`Deleted set #${s.set_order}`, async () => {
      await db.workout_sets.update(s.id, {
        deleted_at: null,
        sync_status: "pending",
        updated_at: new Date().toISOString(),
      });
      await recomputeAndPersistPrs(s.exercise_id, loadType);
    });
  };

  const handleDeleteExerciseSlot = async (slotIdx: number) => {
    const slot = session.session_exercises[slotIdx];
    if (!slot) return;
    const prevSlots = [...session.session_exercises];
    const nextSlots = prevSlots.filter((_, i) => i !== slotIdx);
    const exSets = setsByEx.get(slot.exercise_id) ?? [];
    const now = new Date().toISOString();

    await db.workout_sessions.update(session.id, {
      session_exercises: nextSlots,
      sync_status: "pending",
      updated_at: now,
    });
    for (const s of exSets) {
      await db.workout_sets.update(s.id, { deleted_at: now, sync_status: "pending", updated_at: now });
    }
    await recomputeAndPersistPrs(slot.exercise_id, slot.load_type);

    showUndo(`Removed ${slot.exercise_name}`, async () => {
      await db.workout_sessions.update(session.id, {
        session_exercises: prevSlots,
        sync_status: "pending",
        updated_at: new Date().toISOString(),
      });
      for (const s of exSets) {
        await db.workout_sets.update(s.id, {
          deleted_at: null,
          sync_status: "pending",
          updated_at: new Date().toISOString(),
        });
      }
      await recomputeAndPersistPrs(slot.exercise_id, slot.load_type);
    });
  };

  const commitToggleComplete = async (
    s: WorkoutSet,
    slot: WorkoutSession["session_exercises"][number],
    slotIdx: number
  ) => {
    const completing = !s.completed_at;
    const now = new Date().toISOString();
    await db.workout_sets.update(s.id, {
      completed_at: completing ? now : null,
      sync_status: "pending",
      updated_at: now,
    });
    await recomputeAndPersistPrs(slot.exercise_id, slot.load_type);
    await touchActivity();

    if (completing) {
      const updated = await db.workout_sets.get(s.id);
      playFeedback(updated?.is_pr ? "pr" : "set_done", profile.sound_enabled);
      const nextSlot = session.session_exercises[slotIdx + 1];
      const moreInSuperset =
        slot.superset_group_id && nextSlot && nextSlot.superset_group_id === slot.superset_group_id;
      if (!moreInSuperset) await startRestTimer(slot.rest_sec);
    }
  };

  const handleToggleSetComplete = async (
    s: WorkoutSet,
    slot: WorkoutSession["session_exercises"][number],
    slotIdx: number
  ) => {
    if (!s.completed_at) {
      const sanity = checkSetSanity({
        weightKg: s.weight_kg,
        addedWeightKg: s.added_weight_kg,
        reps: s.reps,
        loadType: slot.load_type,
        bodyWeightKg: latestBodyWeightKg,
        historicalSets: allHistoricalSets.filter((h) => h.session_id !== session.id),
        exerciseId: slot.exercise_id,
      });
      if (!sanity.ok) {
        setSanityConfirm({
          warnings: sanity.warnings,
          onProceed: async () => {
            setSanityConfirm(null);
            await commitToggleComplete(s, slot, slotIdx);
          },
        });
        return;
      }
    }
    await commitToggleComplete(s, slot, slotIdx);
  };

  const handleCycleSetType = async (s: WorkoutSet, loadType: Exercise["load_type"]) => {
    const idx = SET_TYPE_ORDER.indexOf(s.set_type);
    const next = SET_TYPE_ORDER[(idx + 1) % SET_TYPE_ORDER.length];
    await db.workout_sets.update(s.id, {
      set_type: next,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    if (s.completed_at) await recomputeAndPersistPrs(s.exercise_id, loadType);
  };

  const handleToggleSpotted = async (s: WorkoutSet, loadType: Exercise["load_type"]) => {
    await db.workout_sets.update(s.id, {
      is_spotted: !s.is_spotted,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    if (s.completed_at) await recomputeAndPersistPrs(s.exercise_id, loadType);
  };

  const handleToggleSupersetWithNext = async (idx: number) => {
    const a = session.session_exercises[idx];
    const b = session.session_exercises[idx + 1];
    if (!a || !b) return;
    const nextList = [...session.session_exercises];
    const groupId =
      a.superset_group_id && a.superset_group_id === b.superset_group_id
        ? null
        : `ss-${uuidv7().slice(0, 8)}`;
    nextList[idx] = { ...a, superset_group_id: groupId };
    nextList[idx + 1] = { ...b, superset_group_id: groupId };
    await db.workout_sessions.update(session.id, {
      session_exercises: nextList,
      updated_at: new Date().toISOString(),
    });
    onStatusMessage(groupId ? `Superset linked: ${a.exercise_name} + ${b.exercise_name}` : "Superset unlinked.");
  };

  // Mid-exercise "Swap Remaining Sets" preserving completed sets & pooling volume via pool_group_id
  const handleSwapRemainingSets = async (slotIdx: number, suggested: Exercise, loadRatio = 0.9) => {
    const slot = session.session_exercises[slotIdx];
    if (!slot) return;
    const oldSets = setsByEx.get(slot.exercise_id) ?? [];
    const completedOld = oldSets.filter((s) => s.completed_at);
    const uncompletedOld = oldSets.filter((s) => !s.completed_at);
    const poolId = slot.pool_group_id ?? `pool-${uuidv7().slice(0, 8)}`;
    const now = new Date().toISOString();

    const ghostLoad = ghostByEx.get(suggested.id)?.[0]?.weight_kg;
    const oldW = oldSets[0]?.weight_kg ?? 0;
    const estimatedKg =
      ghostLoad && ghostLoad > 0
        ? ghostLoad
        : oldW > 0
          ? Math.round(oldW * loadRatio * 2) / 2
          : 0;

    const newSlot = {
      exercise_id: suggested.id,
      exercise_name: suggested.name,
      superset_group_id: null,
      pool_group_id: poolId,
      rest_sec: ["squat", "hip_hinge", "horizontal_push", "vertical_pull"].includes(
        suggested.movement_pattern
      )
        ? 180
        : 90,
      load_type: suggested.load_type,
      metric_schema: inferSchema(suggested),
      is_unilateral: suggested.is_unilateral,
      primary_muscle: suggested.primary_muscle,
      movement_pattern: suggested.movement_pattern,
    };

    const nextSlots = [...session.session_exercises];
    if (completedOld.length > 0) {
      // Keep original slot with completed sets intact, insert swapped lift right after for remaining sets!
      nextSlots[slotIdx] = { ...slot, pool_group_id: poolId };
      nextSlots.splice(slotIdx + 1, 0, newSlot);
    } else {
      nextSlots[slotIdx] = newSlot;
    }

    await db.workout_sessions.update(session.id, {
      session_exercises: nextSlots,
      sync_status: "pending",
      updated_at: now,
    });

    for (const s of uncompletedOld) {
      await db.workout_sets.update(s.id, { deleted_at: now, sync_status: "pending", updated_at: now });
    }
    const remainingCount = Math.max(1, uncompletedOld.length || 3);
    for (let i = 0; i < remainingCount; i++) {
      await db.workout_sets.put({
        id: uuidv7(),
        user_id: session.user_id,
        session_id: session.id,
        exercise_id: suggested.id,
        exercise_name: suggested.name,
        superset_group_id: null,
        pool_group_id: poolId,
        set_order: i + 1,
        weight_kg: estimatedKg,
        added_weight_kg: 0,
        reps: uncompletedOld[i]?.reps || 10,
        duration_sec: uncompletedOld[i]?.duration_sec ?? null,
        rir: null,
        rpe: null,
        set_type: "N",
        is_spotted: false,
        is_pr: false,
        pr_types: [],
        completed_at: null,
        sync_status: "pending",
        updated_at: now,
        deleted_at: null,
      });
    }
    setSwapTargetIdx(null);
    setAiBanner(null);
    onStatusMessage(`Swapped remaining ${remainingCount} sets → ${suggested.name}.`);
  };

  const handleAddExerciseToSession = async (ex: Exercise) => {
    const now = new Date().toISOString();
    const isCompound = [
      "squat",
      "hip_hinge",
      "horizontal_push",
      "incline_push",
      "vertical_push",
      "vertical_pull",
      "horizontal_pull",
    ].includes(ex.movement_pattern);
    const schema = inferSchema(ex);
    const nextSlots = [
      ...session.session_exercises,
      {
        exercise_id: ex.id,
        exercise_name: ex.name,
        superset_group_id: null,
        rest_sec: isCompound ? 180 : 90,
        load_type: ex.load_type,
        metric_schema: schema,
        is_unilateral: ex.is_unilateral,
        primary_muscle: ex.primary_muscle,
        movement_pattern: ex.movement_pattern,
      },
    ];
    await db.workout_sessions.update(session.id, {
      session_exercises: nextSlots,
      last_activity_at: now,
      sync_status: "pending",
      updated_at: now,
    });
    const ghost = ghostByEx.get(ex.id)?.[0];
    // Always seeds 3 clean sets ready to log weight/reps (or duration)
    for (let i = 0; i < 3; i++) {
      await db.workout_sets.put({
        id: uuidv7(),
        user_id: session.user_id,
        session_id: session.id,
        exercise_id: ex.id,
        exercise_name: ex.name,
        superset_group_id: null,
        set_order: i + 1,
        weight_kg: ghost?.weight_kg ?? 0,
        added_weight_kg: ghost?.added_weight_kg ?? 0,
        reps: ghost?.reps ?? 0,
        duration_sec: schema.includes("duration") ? ghost?.duration_sec ?? 45 : null,
        rir: null,
        rpe: null,
        set_type: "N",
        is_spotted: false,
        is_pr: false,
        pr_types: [],
        completed_at: null,
        sync_status: "pending",
        updated_at: now,
        deleted_at: null,
      });
    }
    setShowAddExercise(false);
    setExQuery("");
  };

  // Add a completely custom lift by name right from the search box
  const handleQuickCreateCustomExercise = async (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const now = new Date().toISOString();
    const custom: Exercise = {
      id: `custom-${uuidv7()}`,
      user_id: session.user_id,
      name: clean,
      primary_muscle: session.target_muscles[0] ?? "mid_chest",
      secondary_muscles: [],
      movement_pattern: "isolation",
      load_type: "machine",
      metric_schema: "weight_reps",
      is_unilateral: false,
      equipment: "machine",
      cues: [],
      is_custom: true,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    };
    await db.exercises.put(custom);
    await handleAddExerciseToSession(custom);
    onStatusMessage(`Added "${clean}" with 3 sets ready.`);
  };

  // AI Machine Photo Identifier -> matches DB or creates custom lift + seeds 3 sets!
  const handleMachinePhotoPicked = async (file: File | undefined) => {
    if (!file) return;
    setIdentifyingMachine(true);
    try {
      const comp = await compressImageForAi(file, 768, 0.78);
      const res = await identifyMachinePhoto({
        imageBase64: comp.dataUrl,
        mimeType: comp.mimeType,
      });
      if (!res.is_machine || !res.suggested_exercise_name) {
        onStatusMessage(res.error_reason || "Could not identify gym equipment — add manually.");
        return;
      }
      const q = res.suggested_exercise_name.toLowerCase();
      const matched =
        exercises.find((e) => !e.deleted_at && e.name.toLowerCase() === q) ??
        exercises.find((e) => !e.deleted_at && e.name.toLowerCase().includes(q.split(" ")[0]));

      if (matched) {
        await handleAddExerciseToSession(matched);
        onStatusMessage(`Identified "${res.machine_name || matched.name}" → added 3 sets.`);
      } else {
        const now = new Date().toISOString();
        const created: Exercise = {
          id: `scan-${uuidv7()}`,
          user_id: session.user_id,
          name: res.suggested_exercise_name,
          primary_muscle: res.primary_muscle ?? "mid_chest",
          secondary_muscles: [],
          movement_pattern: res.movement_pattern ?? "horizontal_push",
          load_type: res.load_type ?? "machine",
          metric_schema: res.metric_schema ?? "weight_reps",
          is_unilateral: false,
          equipment: res.load_type ?? "machine",
          cues: res.notes ? [res.notes] : [],
          is_custom: true,
          sync_status: "pending",
          updated_at: now,
          deleted_at: null,
        };
        await db.exercises.put(created);
        await handleAddExerciseToSession(created);
        onStatusMessage(`Identified "${created.name}" → added 3 sets.`);
      }
    } catch (err) {
      onStatusMessage(
        `Machine scan unavailable (${err instanceof Error ? err.message : "offline"}) — search by name instead.`
      );
    } finally {
      setIdentifyingMachine(false);
      if (machinePhotoRef.current) machinePhotoRef.current.value = "";
    }
  };

  const openFinishSummary = async () => {
    const completed = sessionSets.filter((s) => !s.deleted_at && s.completed_at);
    const prs = completed.filter((s) => s.is_pr && !s.is_spotted).length;
    const isReeval = session.id.startsWith("reeval-");
    const previewBadges = (allBadges ?? []).filter(
      (b) =>
        (b.id === "first_workout" && !b.unlocked && completed.length > 0) ||
        (b.id === "first_pr" && !b.unlocked && prs > 0) ||
        (b.id === "first_reeval" && !b.unlocked && isReeval && completed.length > 0) ||
        (b.id === "heavy_session" && !b.unlocked && volumeSummary.totalVolumeDisplay >= (profile.unit_system === "lb" ? 11000 : 5000)) ||
        (b.id === "ten_ton_session" && !b.unlocked && volumeSummary.totalVolumeDisplay >= (profile.unit_system === "lb" ? 22000 : 10000))
    );
    setFinishSummary({ completedSets: completed.length, prs, earnedBadges: previewBadges });
  };

  const confirmFinish = async (customEndedAt?: string) => {
    const endIso =
      customEndedAt ??
      customEndIso ??
      (isEditingPast && session.ended_at ? session.ended_at : new Date().toISOString());
    const completed = sessionSets.filter((s) => !s.deleted_at && s.completed_at);
    const prs = completed.filter((s) => s.is_pr && !s.is_spotted).length;
    await db.workout_sessions.update(session.id, {
      status: "completed",
      ended_at: endIso,
      rest_end_time_ms: null,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    onFinished({ prs, completedSets: completed.length, name: session.split_day_name });
  };

  const handleSaveTimestamps = async () => {
    const startIso = startEditVal ? new Date(startEditVal).toISOString() : session.started_at;
    const endIso = endEditVal ? new Date(endEditVal).toISOString() : null;
    if (endIso) setCustomEndIso(endIso);
    await db.workout_sessions.update(session.id, {
      started_at: startIso,
      ...(endIso ? { last_activity_at: endIso, ended_at: endIso } : {}),
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    setShowTimeEditor(false);
    onStatusMessage("Updated workout timestamp.");
  };

  const topLocalAlert = stage1Alerts.find(
    (a) => `${a.ruleId}:${a.affectedExerciseId ?? ""}` !== dismissedRuleKey
  );

  // MINIMIZED FLOATING GLASS BAR
  if (minimized) {
    return (
      <div className="fixed inset-x-0 bottom-nav-offset z-40 px-3 max-w-lg mx-auto">
        <button
          type="button"
          onClick={onExpand}
          className="w-full p-3 rounded-2xl glass-dock border border-[var(--blue)]/35 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
            <div className="text-left min-w-0">
              <div className="text-xs font-bold truncate">{session.split_day_name}</div>
              <div className="text-[10px] text-[var(--ink-3)] tabular-nums">{elapsedMin}m elapsed</div>
            </div>
          </div>
          {restRemainingMs > 0 ? (
            <div className="px-2.5 py-1 rounded-lg btn-accent text-xs font-bold tabular-nums flex items-center gap-1">
              <Timer className="w-3.5 h-3.5" />
              {formatCountdown(restRemainingMs)}
            </div>
          ) : (
            <span className="text-xs text-[var(--ink)] font-bold">Expand</span>
          )}
        </button>
      </div>
    );
  }

  const filteredAddEx = exercises
    .filter((e) => !e.deleted_at && e.name.toLowerCase().includes(exQuery.trim().toLowerCase()))
    .slice(0, 45);
  const filteredSwapEx = exercises
    .filter((e) => !e.deleted_at && e.name.toLowerCase().includes(swapQuery.trim().toLowerCase()))
    .slice(0, 40);

  return (
    <div className="fixed inset-0 z-50 glass-full-screen flex flex-col">
      <input
        ref={machinePhotoRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleMachinePhotoPicked(e.target.files?.[0]);
          e.currentTarget.value = "";
        }}
      />
      <input
        ref={machineLibraryRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleMachinePhotoPicked(e.target.files?.[0]);
          e.currentTarget.value = "";
        }}
      />

      {/* Top Bar with Hold-to-Finish button */}
      <div className="px-4 pt-safe pb-3 border-b border-[var(--border)] max-w-lg w-full mx-auto flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize workout"
          className="w-9 h-9 rounded-full glass-pill flex items-center justify-center text-[var(--ink-2)]"
        >
          <ChevronDown className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setShowTimeEditor(true)}
          className="text-center min-w-0"
          title="Tap to edit workout start time"
        >
          <div className="text-sm font-bold truncate">{session.split_day_name}</div>
          <div className="text-[10px] text-[var(--ink-3)] tabular-nums flex items-center justify-center gap-1">
            <Clock className="w-3 h-3" />
            {elapsedMin}m · {session.deload_mode ? "Deload" : "Tap to edit time"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => (isEditingPast ? void confirmFinish() : void openFinishSummary())}
          className="px-4 py-2 rounded-xl btn-electric text-xs font-bold select-none active:scale-95 transition"
        >
          {isEditingPast ? "Done" : "Finish"}
        </button>
      </div>

      {/* Action Pills */}
      <div className="px-4 py-2 border-b border-[var(--border)] max-w-lg w-full mx-auto flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => machinePhotoRef.current?.click()}
          disabled={identifyingMachine}
          className="shrink-0 px-3 py-1.5 rounded-full glass-pill border border-[var(--blue)]/35 text-[var(--ink)] text-[11px] font-semibold flex items-center gap-1"
        >
          {identifyingMachine ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3" />}
          {identifyingMachine ? "Scanning…" : "Snap Machine"}
        </button>
        <button
          type="button"
          onClick={() => machineLibraryRef.current?.click()}
          disabled={identifyingMachine}
          className="shrink-0 px-2.5 py-1.5 rounded-full glass-pill text-[var(--ink-2)] text-[11px] font-medium flex items-center gap-1"
        >
          <Upload className="w-3 h-3" />
          Library
        </button>
        <button
          type="button"
          onClick={() => void triggerAiSpotter(stage1Alerts, true)}
          disabled={aiLoading}
          className="shrink-0 px-3 py-1.5 rounded-full glass-pill border border-[var(--amber)]/35 text-[var(--amber)] text-[11px] font-semibold flex items-center gap-1"
        >
          {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <MessageSquare className="w-3 h-3" />}
          AI Spotter
        </button>
        <button
          type="button"
          onClick={() => {
            setPlateWeight(profile.unit_system === "kg" ? 100 : 225);
            setShowPlateCalc(true);
          }}
          className="shrink-0 px-3 py-1.5 rounded-full glass-pill text-[11px] font-medium flex items-center gap-1"
        >
          <Calculator className="w-3 h-3 text-[var(--ink)]" />
          Plates
        </button>
        <button
          type="button"
          onClick={() =>
            void db.workout_sessions.update(session.id, {
              deload_mode: !session.deload_mode,
              updated_at: new Date().toISOString(),
            })
          }
          className={`shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-medium ${
            session.deload_mode ? "bg-[var(--amber-bg)] border-[var(--amber)]/40 text-[var(--amber)]" : "glass-pill text-[var(--ink-3)]"
          }`}
        >
          Deload {session.deload_mode ? "ON" : "OFF"}
        </button>
      </div>

      {/* Live Total Weight Lifted + Effort Mode Toggle (with plain-English ? explanations!) */}
      <div className="px-4 py-2 border-b border-[var(--border)] max-w-lg w-full mx-auto space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
          <div className="text-[var(--ink-2)] flex items-center gap-2 min-w-0">
            <span>
              <strong className="text-[var(--ink)]">{volumeSummary.workingSets}</strong> sets
            </span>
            <span className="text-[var(--ink-3)]">·</span>
            <button
              type="button"
              onClick={() => {
                setShowVolumeHelp((v) => !v);
                setShowEffortHelp(false);
              }}
              className="inline-flex items-center gap-1 hover:text-[var(--ink)]"
            >
              <strong className="text-[var(--ink)]">
                {volumeSummary.totalVolumeDisplay.toLocaleString()} {profile.unit_system}
              </strong>{" "}
              lifted <span className="text-[10px] text-[var(--ink-3)] border border-[var(--border)] rounded-full w-3.5 h-3.5 inline-flex items-center justify-center">?</span>
            </button>
            {volumeSummary.prs > 0 && (
              <>
                <span className="text-[var(--ink-3)]">·</span>
                <span className="text-[var(--amber)] font-semibold">{volumeSummary.prs} PR</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = effortMode === "rir" ? "rpe" : "rir";
                setEffortMode(next);
                void db.users_profile.update(profile.id, {
                  effort_mode: next,
                  sync_status: "pending",
                  updated_at: new Date().toISOString(),
                });
              }}
              className="px-2 py-0.5 rounded-full ui-subtle text-[10px] font-semibold text-[var(--ink-2)]"
              title="Switch between Reps Left (RIR) and Effort out of 10 (RPE)"
            >
              {effortMode === "rir" ? "Reps left" : "Effort /10"}
            </button>
            <button
              type="button"
              aria-label="What do Reps Left and Effort mean?"
              onClick={() => {
                setShowEffortHelp((v) => !v);
                setShowVolumeHelp(false);
              }}
              className="w-5 h-5 rounded-full ui-subtle text-[10px] font-bold text-[var(--ink-2)] flex items-center justify-center"
            >
              ?
            </button>
          </div>
        </div>

        {showVolumeHelp && (
          <div className="p-2.5 rounded-xl ui-subtle text-[11px] text-[var(--ink-2)] leading-relaxed flex items-start justify-between gap-2">
            <span>
              <strong className="text-[var(--ink)]">Total lifted ({volumeSummary.totalVolumeDisplay.toLocaleString()} {profile.unit_system}):</strong>{" "}
              every completed working set&apos;s <em>weight × reps</em> added together (warm-ups excluded). For example, 60 {profile.unit_system} × 10 reps × 3 sets = 1,800 {profile.unit_system}. Great for tracking whether your sessions are gradually growing over time.
            </span>
            <button type="button" onClick={() => setShowVolumeHelp(false)} aria-label="Close">
              <X className="w-3.5 h-3.5 text-[var(--ink-3)]" />
            </button>
          </div>
        )}

        {showEffortHelp && (
          <div className="p-2.5 rounded-xl ui-subtle text-[11px] text-[var(--ink-2)] leading-relaxed flex items-start justify-between gap-2">
            <span>
              <strong className="text-[var(--ink)]">How to track effort (optional):</strong>{" "}
              <strong>RIR (Reps Left)</strong> = how many more clean reps you could still do after finishing the set.{" "}
              <strong>0</strong> = couldn&apos;t do 1 more · <strong>1</strong> = maybe 1 left · <strong>2–3</strong> = tough with solid form · <strong>4+</strong> = light.{" "}
              <strong>RPE</strong> is the same idea out of 10 (10 = max, 9 = 1 left, 8 = 2 left). Leave it blank (<strong>–</strong>) whenever you&apos;re unsure.
            </span>
            <button type="button" onClick={() => setShowEffortHelp(false)} aria-label="Close">
              <X className="w-3.5 h-3.5 text-[var(--ink-3)]" />
            </button>
          </div>
        )}
      </div>

      {/* Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 py-3 max-w-lg w-full mx-auto space-y-4 pb-32">
        {/* Forgotten Session (>2h inactivity) prompt */}
        {isForgottenSession && (
          <div className="p-3.5 rounded-2xl glass-card border border-[var(--amber)]/40 space-y-2.5">
            <div className="text-xs font-bold text-[var(--amber)]">
              Still working out? (No activity for 2+ hours)
            </div>
            <p className="text-[11px] text-[var(--ink-2)]">
              Auto-ending at your last logged set keeps workout duration stats accurate and releases Screen Wake Lock.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDismissedIdlePrompt(true)}
                className="py-2 rounded-xl glass-pill text-xs font-semibold"
              >
                Keep Going
              </button>
              <button
                type="button"
                onClick={() =>
                  void confirmFinish(
                    new Date(lastCompletedSetMs ?? startedMs).toISOString()
                  )
                }
                className="py-2 rounded-xl btn-electric text-xs font-bold"
              >
                End at Last Set
              </button>
            </div>
          </div>
        )}

        {/* Instant Plan Analysis & "What's Missing" Card */}
        {(session.target_muscles.length > 0 || plannedExercises.length > 0) && (
          <div className="p-3.5 rounded-2xl glass-card space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink)]">
                Plan Analysis · {plannedExercises.length > 0 ? `${planAnalysis.score}/100` : "Ready"}
              </span>
              {session.target_muscles.length > 0 && (
                <span className="text-[10px] text-[var(--ink-3)]">
                  {planAnalysis.coveredMuscles.length}/{session.target_muscles.length} muscles covered
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--ink-2)]">{planAnalysis.balanceNote}</p>

            {planAnalysis.gaps.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--amber)]">
                  Missing Today (tap to add 3 sets)
                </div>
                {planAnalysis.gaps.slice(0, 4).map((gap) => (
                  <div key={gap.muscle} className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-[var(--ink)] mr-1">
                      {formatMuscleLabel(gap.muscle)}:
                    </span>
                    {gap.suggestedExercises.slice(0, 2).map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => void handleAddExerciseToSession(ex)}
                        className="px-2 py-1 rounded-full glass-pill text-[10px] text-[var(--ink)] hover:border-[var(--border-strong)]"
                      >
                        + {ex.name}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {planAnalysis.redundancies.length > 0 && (
              <p className="text-[10px] text-[var(--amber)] pt-1">
                Overlap: {planAnalysis.redundancies[0]}
              </p>
            )}
          </div>
        )}

        {/* Stage 1 / 2 AI Spotter Banner */}
        {(aiBanner || topLocalAlert) && (
          <div className="p-3.5 rounded-2xl glass-card border border-[var(--amber)]/40 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-[var(--amber)]">
                    {aiBanner ? aiBanner.headline : topLocalAlert?.headline}
                  </div>
                  <p className="text-xs text-[var(--ink)] mt-0.5 leading-relaxed">
                    {aiBanner ? aiBanner.explanation : topLocalAlert?.explanation}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (topLocalAlert) {
                    setDismissedRuleKey(`${topLocalAlert.ruleId}:${topLocalAlert.affectedExerciseId ?? ""}`);
                  }
                  setAiBanner(null);
                }}
                className="text-[var(--amber)]/70 p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {topLocalAlert?.deterministicSwap && (
              <button
                type="button"
                onClick={() => {
                  const sw = topLocalAlert.deterministicSwap!;
                  const idx = session.session_exercises.findIndex(
                    (s) => s.exercise_id === sw.replaceExerciseId
                  );
                  if (idx !== -1) {
                    void handleSwapRemainingSets(idx, sw.suggestedExercise, sw.estimatedLoadRatio);
                  }
                }}
                className="w-full py-2 rounded-xl btn-electric text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Swap remaining → {topLocalAlert.deterministicSwap.suggestedExercise.name}
              </button>
            )}
          </div>
        )}

        {/* Blank-Start Exercise Adder / Set Logger */}
        {session.session_exercises.length === 0 ? (
          <div className="p-5 rounded-2xl glass-card border-dashed text-center space-y-3">
            <p className="text-sm font-semibold text-[var(--ink)]">Plan today&apos;s session</p>
            <p className="text-xs text-[var(--ink-3)]">
              Type any exercise name or snap a photo of a machine — we&apos;ll load 3 sets ready to log and analyze what&apos;s missing.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowAddExercise(true)}
                className="py-3 rounded-xl btn-electric text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> Type Exercise
              </button>
              <button
                type="button"
                onClick={() => machinePhotoRef.current?.click()}
                className="py-3 rounded-xl glass-pill text-xs font-bold text-[var(--ink)] flex items-center justify-center gap-1.5"
              >
                <Camera className="w-4 h-4" /> Snap Machine
              </button>
            </div>
          </div>
        ) : (
          session.session_exercises.map((slot, slotIdx) => {
            const ex = exMap.get(slot.exercise_id);
            const schema = inferSchema(ex, slot.metric_schema);
            const rows = setsByEx.get(slot.exercise_id) ?? [];
            const ghosts = ghostByEx.get(slot.exercise_id) ?? [];
            const nextSlot = session.session_exercises[slotIdx + 1];
            const isLinkedNext = Boolean(
              slot.superset_group_id && nextSlot?.superset_group_id === slot.superset_group_id
            );
            const savedNote = profile.exercise_notes?.[slot.exercise_id] ?? "";
            const logHint = getExerciseLoggingHint(
              {
                name: slot.exercise_name,
                load_type: slot.load_type,
                is_unilateral: slot.is_unilateral,
                primary_muscle: slot.primary_muscle,
                metric_schema: schema,
              },
              profile.unit_system
            );
            const insight = buildExerciseInsight({
              exerciseId: slot.exercise_id,
              loadType: slot.load_type,
              unit: profile.unit_system,
              bodyWeightKg: latestBodyWeightKg,
              historicalSets: allHistoricalSets,
              excludeSessionId: session.id,
              readinessPct: recovery[slot.primary_muscle]?.readinessPct ?? 100,
              deloadMode: session.deload_mode,
              targetRepMax: getGoalTargetRepMax(profile.training_goals),
              movementPattern: slot.movement_pattern,
            });
            const historyOpen = historyOpenExId === slot.exercise_id;

            return (
              <div
                key={`${slot.exercise_id}-${slotIdx}`}
                className={`p-3.5 rounded-2xl glass-card space-y-2.5 ${
                  slot.superset_group_id ? "border-[var(--blue)]/40" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <h3 className="text-sm font-bold">{slot.exercise_name}</h3>
                      {logHint.badgeText && (
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-semibold ${
                            slot.load_type === "assisted"
                              ? "bg-[var(--amber-bg)] text-[var(--amber)]"
                              : slot.load_type === "weighted_bw"
                                ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                                : "bg-[var(--blue-bg)] text-[var(--ink)]"
                          }`}
                        >
                          {logHint.badgeText}
                        </span>
                      )}
                      {schema !== "weight_reps" && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded glass-pill text-[var(--ink-2)] font-semibold uppercase">
                          {schema.replace("_", " ")}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-[var(--ink-3)] tabular-nums mt-0.5">
                      Rest: {slot.rest_sec}s · {formatMuscleLabel(slot.primary_muscle)}
                    </p>
                    {logHint.helperText && (
                      <p className="text-[10px] text-[var(--blue)] font-medium mt-0.5">
                        {logHint.helperText}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setHistoryOpenExId(historyOpen ? null : slot.exercise_id)}
                      title="Exercise history"
                      aria-label="Exercise history"
                      className={`p-1.5 rounded-lg border ${
                        historyOpen ? "btn-accent border-transparent" : "glass-pill text-[var(--ink-2)]"
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>
                    {nextSlot && (
                      <button
                        type="button"
                        onClick={() => void handleToggleSupersetWithNext(slotIdx)}
                        title="Superset with next"
                        className={`p-1.5 rounded-lg border ${
                          isLinkedNext ? "btn-accent border-transparent" : "glass-pill text-[var(--ink-3)]"
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSwapTargetIdx(slotIdx);
                        setSwapQuery("");
                      }}
                      title="Swap remaining sets"
                      className="p-1.5 rounded-lg glass-pill text-[var(--ink-2)]"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteExerciseSlot(slotIdx)}
                      title="Remove exercise"
                      className="p-1.5 rounded-lg glass-pill text-[var(--ink-3)] hover:text-[var(--ink)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Previous performance + progression recommendation */}
                <div className="p-2.5 rounded-xl ui-subtle space-y-1">
                  {insight.lastSession && (
                    <div className="text-[11px] text-[var(--ink-2)] tabular-nums flex items-center justify-between gap-2">
                      <span className="truncate">
                        Last time: <strong className="text-[var(--ink)]">{insight.lastSession.summary}</strong>
                      </span>
                      <span className="text-[10px] text-[var(--ink-3)] shrink-0">
                        {insight.lastSession.date.slice(5)}
                      </span>
                    </div>
                  )}
                  <div
                    className={`text-[11px] font-semibold ${
                      insight.recommendation.kind === "bump_weight"
                        ? "text-[var(--accent)]"
                        : insight.recommendation.kind === "add_reps"
                          ? "text-[var(--blue)]"
                          : insight.recommendation.kind === "hold"
                            ? "text-[var(--amber)]"
                            : "text-[var(--ink-2)]"
                    }`}
                  >
                    {insight.recommendation.headline}
                  </div>
                  <div className="text-[10px] text-[var(--ink-3)] leading-snug">
                    {insight.recommendation.detail}
                  </div>
                </div>

                {/* Inline Exercise History Drawer */}
                {historyOpen && (
                  <div className="p-2.5 rounded-xl ui-subtle space-y-2 border border-[var(--border-strong)]/40">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--ink)]">Past sessions</span>
                      {insight.bestE1rmDisplay > 0 && (
                        <span className="text-[10px] text-[var(--ink-3)] tabular-nums">
                          Best est. 1-rep max: {insight.bestE1rmDisplay} {profile.unit_system}
                        </span>
                      )}
                    </div>
                    {insight.history.length === 0 ? (
                      <p className="text-[11px] text-[var(--ink-3)]">
                        No past logs yet — complete this lift to start tracking history.
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--border)] max-h-40 overflow-y-auto">
                        {insight.history.map((h) => (
                          <div key={h.sessionId} className="py-1.5 flex items-center justify-between gap-2 text-[11px] tabular-nums">
                            <div className="min-w-0">
                              <span className="text-[var(--ink-3)] mr-2">{h.date}</span>
                              <span className="text-[var(--ink)] font-medium truncate">{h.summary}</span>
                            </div>
                            <span className="text-[10px] text-[var(--ink-3)] shrink-0">
                              {h.volumeDisplay.toLocaleString()} {profile.unit_system}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* One-line pinned machine/pulley/pin note beneath ghost values */}
                <input
                  type="text"
                  defaultValue={savedNote}
                  placeholder="Pin / pulley note (e.g. Seat 4 · 2:1 cable ratio)…"
                  onBlur={(e) => {
                    if (e.target.value !== savedNote) {
                      void handleSaveExerciseNote(slot.exercise_id, e.target.value);
                      void touchActivity();
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[10px] text-[var(--ink-2)] placeholder-[var(--ink-3)]"
                />

                {/* Column Header adapted to 4 metric schemas + unilateral/dumbbell clarity */}
                <div className="grid grid-cols-[30px_1fr_64px_58px_40px_34px_22px] gap-1 text-[9px] uppercase tracking-wider text-[var(--ink-3)] px-0.5">
                  <span>Set</span>
                  <span>Last</span>
                  <span className="text-center">{logHint.weightHeader}</span>
                  <span className="text-center">
                    {schema === "weight_duration" ? "Sec" : schema === "duration_sec" ? "—" : logHint.repsHeader}
                  </span>
                  <span className="text-center">Spot</span>
                  <span className="text-center">✓</span>
                  <span />
                </div>

                {rows.map((s, rowIdx) => {
                  const ghost = ghosts[rowIdx];
                  const dispLoad = kgToDisplay(
                    slot.load_type === "weighted_bw" ? s.added_weight_kg : s.weight_kg,
                    profile.unit_system
                  );
                  const isDone = Boolean(s.completed_at);

                  return (
                    <div
                      key={s.id}
                      className={`grid grid-cols-[30px_1fr_64px_58px_40px_34px_22px] gap-1 items-center py-1 px-0.5 rounded-xl ${
                        isDone ? "bg-[var(--accent-bg)]" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleCycleSetType(s, slot.load_type)}
                        title="Cycle W / N / D / F / M"
                        className={`h-8 rounded-lg border text-[10px] font-bold tabular-nums ${SET_TYPE_COLORS[s.set_type]}`}
                      >
                        {s.set_type === "N" ? rowIdx + 1 : s.set_type}
                      </button>

                      <span className="text-[10px] text-[var(--ink-3)] truncate tabular-nums">
                        {ghost
                          ? schema === "duration_sec"
                            ? `${ghost.duration_sec ?? 0}s`
                            : `${kgToDisplay(slot.load_type === "weighted_bw" ? ghost.added_weight_kg : ghost.weight_kg, profile.unit_system)}${profile.unit_system}×${ghost.reps}`
                          : "—"}
                      </span>

                      {schema === "duration_sec" ? (
                        <input
                          type="number"
                          inputMode="numeric"
                          defaultValue={s.duration_sec ?? ""}
                          placeholder="sec"
                          onBlur={(e) => {
                            const sec = Math.max(0, Math.round(Number(e.target.value) || 0));
                            void db.workout_sets.update(s.id, {
                              duration_sec: sec,
                              reps: 1,
                              sync_status: "pending",
                              updated_at: new Date().toISOString(),
                            });
                            void touchActivity();
                          }}
                          className="h-8 w-full rounded-lg glass-pill text-center text-xs font-semibold tabular-nums"
                        />
                      ) : (
                        <input
                          type="number"
                          inputMode="decimal"
                          defaultValue={dispLoad > 0 ? dispLoad : ""}
                          placeholder={schema === "reps_only" ? "BW" : logHint.weightPlaceholder}
                          disabled={schema === "reps_only"}
                          onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
                          onBlur={async (e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            const kg = displayToKg(val, profile.unit_system);
                            await db.workout_sets.update(s.id, {
                              ...(slot.load_type === "weighted_bw"
                                ? { added_weight_kg: kg }
                                : { weight_kg: kg }),
                              sync_status: "pending",
                              updated_at: new Date().toISOString(),
                            });
                            void touchActivity();
                            if (s.completed_at) await recomputeAndPersistPrs(s.exercise_id, slot.load_type);
                          }}
                          className="h-8 w-full rounded-lg glass-pill text-center text-xs font-semibold tabular-nums disabled:opacity-45"
                        />
                      )}

                      {schema === "duration_sec" ? (
                        <span className="text-center text-[10px] text-[var(--ink-3)]">hold</span>
                      ) : schema === "weight_duration" ? (
                        <input
                          type="number"
                          inputMode="numeric"
                          defaultValue={s.duration_sec ?? ""}
                          placeholder="sec"
                          onBlur={(e) => {
                            const sec = Math.max(0, Math.round(Number(e.target.value) || 0));
                            void db.workout_sets.update(s.id, {
                              duration_sec: sec,
                              reps: 1,
                              sync_status: "pending",
                              updated_at: new Date().toISOString(),
                            });
                            void touchActivity();
                          }}
                          className="h-8 w-full rounded-lg glass-pill text-center text-xs font-semibold tabular-nums"
                        />
                      ) : (
                        <input
                          type="number"
                          inputMode="numeric"
                          defaultValue={s.reps > 0 ? s.reps : ""}
                          placeholder={logHint.repsPlaceholder}
                          onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
                          onBlur={async (e) => {
                            const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                            await db.workout_sets.update(s.id, {
                              reps: val,
                              sync_status: "pending",
                              updated_at: new Date().toISOString(),
                            });
                            void touchActivity();
                            if (s.completed_at) await recomputeAndPersistPrs(s.exercise_id, slot.load_type);
                          }}
                          className="h-8 w-full rounded-lg glass-pill text-center text-xs font-semibold tabular-nums"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() => void handleToggleSpotted(s, slot.load_type)}
                        title="Spotted set (no official PR)"
                        className={`h-8 rounded-lg text-[9px] font-bold border ${
                          s.is_spotted
                            ? "bg-[var(--amber-bg)] border-[var(--amber)]/45 text-[var(--amber)]"
                            : "glass-pill text-[var(--ink-3)]"
                        }`}
                      >
                        {s.is_spotted ? "SPT" : "—"}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSetComplete(s, slot, slotIdx)}
                        className={`h-8 rounded-lg flex items-center justify-center transition active:scale-95 ${
                          isDone ? "btn-electric" : "glass-pill text-[var(--ink-3)]"
                        }`}
                      >
                        {s.is_pr && !s.is_spotted ? (
                          <Trophy className="w-3.5 h-3.5" />
                        ) : (
                          <Check className="w-4 h-4" strokeWidth={2.5} />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteSet(s, slot.load_type)}
                        aria-label="Delete set"
                        className="flex items-center justify-center text-[var(--ink-3)] hover:text-[var(--ink)]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>

                      {schema === "weight_duration" && (
                        <div className="col-span-full flex items-center gap-2 pt-1 pl-8">
                          <span className="text-[10px] text-[var(--ink-3)]">Distance (m, optional)</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            defaultValue={s.distance_m ?? ""}
                            placeholder="m"
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              const dist = raw === "" ? null : Math.max(0, Number(raw) || 0);
                              void db.workout_sets.update(s.id, {
                                distance_m: dist,
                                sync_status: "pending",
                                updated_at: new Date().toISOString(),
                              });
                              void touchActivity();
                            }}
                            className="h-7 w-20 rounded-md ui-input text-center text-[11px] font-medium tabular-nums"
                          />
                        </div>
                      )}

                      {s.set_type !== "W" && (
                        <div className="col-span-full flex items-center justify-between gap-2 pt-1 pl-8 pr-1">
                          <button
                            type="button"
                            onClick={() => setShowEffortHelp(true)}
                            className="text-[10px] text-[var(--ink-3)] hover:text-[var(--ink-2)] text-left"
                          >
                            {effortMode === "rir" ? "Reps left?" : "Effort /10?"}
                          </button>
                          <div className="flex items-center gap-1 tabular-nums">
                            <button
                              type="button"
                              onClick={() =>
                                void db.workout_sets.update(s.id, {
                                  rir: null,
                                  rpe: null,
                                  sync_status: "pending",
                                  updated_at: new Date().toISOString(),
                                })
                              }
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                s.rir === null && s.rpe === null
                                  ? "bg-[var(--surface-2)] text-[var(--ink)] border border-[var(--border)]"
                                  : "text-[var(--ink-3)]"
                              }`}
                              title="Leave blank / skip"
                            >
                              –
                            </button>
                            {effortMode === "rir"
                              ? ([0, 1, 2, 3, 4] as const).map((val) => {
                                  const active = s.rir === val;
                                  return (
                                    <button
                                      key={val}
                                      type="button"
                                      onClick={() =>
                                        void db.workout_sets.update(s.id, {
                                          rir: active ? null : val,
                                          rpe: active ? null : 10 - val,
                                          sync_status: "pending",
                                          updated_at: new Date().toISOString(),
                                        })
                                      }
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                        active
                                          ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                                          : "ui-subtle text-[var(--ink-3)]"
                                      }`}
                                    >
                                      {val === 4 ? "4+" : val}
                                    </button>
                                  );
                                })
                              : ([6, 7, 8, 9, 10] as const).map((val) => {
                                  const active = s.rpe === val;
                                  return (
                                    <button
                                      key={val}
                                      type="button"
                                      onClick={() =>
                                        void db.workout_sets.update(s.id, {
                                          rpe: active ? null : val,
                                          rir: active ? null : 10 - val,
                                          sync_status: "pending",
                                          updated_at: new Date().toISOString(),
                                        })
                                      }
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                        active
                                          ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                                          : "ui-subtle text-[var(--ink-3)]"
                                      }`}
                                    >
                                      {val}
                                    </button>
                                  );
                                })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => void handleAddSet(slotIdx)}
                  className="w-full py-2 rounded-xl glass-pill text-[11px] font-semibold text-[var(--ink-2)] flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Set
                </button>
              </div>
            );
          })
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowAddExercise(true)}
            className="py-3 rounded-2xl glass-card border-dashed text-xs font-semibold text-[var(--ink)] flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Add Exercise
          </button>
          <button
            type="button"
            onClick={() => machinePhotoRef.current?.click()}
            disabled={identifyingMachine}
            className="py-3 rounded-2xl glass-card text-xs font-bold text-[var(--ink)] flex items-center justify-center gap-1.5"
          >
            <Camera className="w-4 h-4" /> Snap Machine
          </button>
        </div>
      </div>

      {/* 5-second Undo Snackbar */}
      {undoItem && (
        <div
          className="fixed inset-x-4 z-50 flex justify-center"
          style={{ bottom: session.rest_end_time_ms ? "88px" : "20px" }}
        >
          <div className="px-4 py-2.5 rounded-2xl glass-card-strong flex items-center gap-3 text-xs font-semibold">
            <span>{undoItem.label}</span>
            <button
              type="button"
              onClick={() => {
                const fn = undoItem.onUndo;
                setUndoItem(null);
                void fn();
              }}
              className="text-[var(--ink)] font-bold flex items-center gap-1"
            >
              <Undo2 className="w-3.5 h-3.5" /> Undo
            </button>
          </div>
        </div>
      )}

      {/* Bottom Drift-Free Rest Timer Bar */}
      {session.rest_end_time_ms && (
        <div
          className="fixed inset-x-0 bottom-0 z-50 glass-card-strong border-t border-[var(--blue)]/35 px-4 py-3"
          style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom, 0px))" }}
        >
          <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void adjustRestTimer(-15)}
              className="px-3 py-2 rounded-xl glass-pill text-xs font-bold tabular-nums flex items-center gap-1"
            >
              <Minus className="w-3 h-3" /> 15s
            </button>
            <div className="text-center">
              <div className="text-xl font-bold text-[var(--ink)] tabular-nums leading-none">
                {formatCountdown(restRemainingMs)}
              </div>
              <div className="text-[9px] uppercase tracking-wider text-[var(--ink-3)] mt-0.5">
                {restRemainingMs === 0 ? "Rest Done!" : "Rest Timer"}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void adjustRestTimer(15)}
                className="px-3 py-2 rounded-xl glass-pill text-xs font-bold tabular-nums flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> 15s
              </button>
              <button
                type="button"
                onClick={() => void clearRestTimer()}
                className="px-2.5 py-2 rounded-xl glass-pill text-xs text-[var(--ink-2)]"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sanity Confirmation Modal (>500 kg, >100 reps, >2.5x prev best) */}
      {sanityConfirm && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl glass-card-strong p-5 space-y-3">
            <h3 className="text-base font-bold text-[var(--amber)]">Double-check this set</h3>
            <ul className="text-xs text-[var(--ink-2)] space-y-1 list-disc pl-4">
              {sanityConfirm.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSanityConfirm(null)}
                className="py-2.5 rounded-xl glass-pill text-xs font-semibold"
              >
                Fix Typo
              </button>
              <button
                type="button"
                onClick={() => void sanityConfirm.onProceed()}
                className="py-2.5 rounded-xl btn-electric text-xs font-bold"
              >
                Yes, Log It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editable Workout Timestamp Modal (for backlogging after dead battery) */}
      {showTimeEditor && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setShowTimeEditor(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl glass-card-strong p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">Edit Workout Timestamps</h3>
            <p className="text-[11px] text-[var(--ink-3)]">
              Backlogging after a dead phone battery? Muscle recovery anchors to your ended time.
            </p>
            <label className="block text-xs text-[var(--ink-2)]">
              Started
              <input
                type="datetime-local"
                value={startEditVal}
                onChange={(e) => setStartEditVal(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl glass-pill text-xs text-[var(--ink)]"
              />
            </label>
            <label className="block text-xs text-[var(--ink-2)]">
              Last Activity / End Time
              <input
                type="datetime-local"
                value={endEditVal}
                onChange={(e) => setEndEditVal(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl glass-pill text-xs text-[var(--ink)]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowTimeEditor(false)}
                className="py-2.5 rounded-xl glass-pill text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveTimestamps()}
                className="py-2.5 rounded-xl btn-electric text-xs font-bold"
              >
                Save Time
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Exercise Modal (Search 910+ OR add custom name directly!) */}
      {showAddExercise && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
          onClick={() => setShowAddExercise(false)}
        >
          <div
            className="w-full max-w-lg h-[78vh] rounded-t-[28px] glass-card-strong border-b-0 p-5 pb-safe flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Add Exercise (3 sets seeded)</h3>
              <button type="button" onClick={() => setShowAddExercise(false)}>
                <X className="w-4 h-4 text-[var(--ink-2)]" />
              </button>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--ink-3)] absolute left-3 top-2.5" />
                <input
                  type="text"
                  autoFocus
                  value={exQuery}
                  onChange={(e) => setExQuery(e.target.value)}
                  placeholder="Type exercise name or search 910+ lifts…"
                  className="w-full pl-9 pr-3 py-2 rounded-xl glass-pill text-xs text-[var(--ink)]"
                />
              </div>
              <button
                type="button"
                onClick={() => machinePhotoRef.current?.click()}
                className="px-3 rounded-xl glass-pill text-xs font-bold text-[var(--ink)] flex items-center gap-1"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>
            {exQuery.trim().length >= 2 && (
              <button
                type="button"
                onClick={() => void handleQuickCreateCustomExercise(exQuery)}
                className="w-full py-2.5 px-3 rounded-xl btn-accent text-xs font-bold text-left flex items-center justify-between"
              >
                <span>Create &amp; add &ldquo;{exQuery.trim()}&rdquo; (3 sets)</span>
                <Plus className="w-4 h-4" />
              </button>
            )}
            <div className="flex-1 overflow-y-auto space-y-1.5">
              {filteredAddEx.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => void handleAddExerciseToSession(ex)}
                  className="w-full p-3 rounded-xl glass-pill text-left flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-semibold">{ex.name}</div>
                    <div className="text-[10px] text-[var(--ink-3)] capitalize">
                      {formatMuscleLabel(ex.primary_muscle)} · {ex.equipment}
                    </div>
                  </div>
                  <Plus className="w-4 h-4 text-[var(--ink)]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mid-Exercise Swap Remaining Sets Modal */}
      {swapTargetIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center"
          onClick={() => setSwapTargetIdx(null)}
        >
          <div
            className="w-full max-w-lg h-[72vh] rounded-t-[28px] glass-card-strong border-b-0 p-5 pb-safe flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Swap Remaining Sets</h3>
                <p className="text-[10px] text-[var(--ink-3)]">
                  Completed sets stay saved; volume pools across both movements.
                </p>
              </div>
              <button type="button" onClick={() => setSwapTargetIdx(null)}>
                <X className="w-4 h-4 text-[var(--ink-2)]" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={swapQuery}
              onChange={(e) => setSwapQuery(e.target.value)}
              placeholder="Search replacement lift…"
              className="w-full px-3 py-2 rounded-xl glass-pill text-xs"
            />
            <div className="flex-1 overflow-y-auto space-y-1.5">
              {filteredSwapEx.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => void handleSwapRemainingSets(swapTargetIdx, ex)}
                  className="w-full p-3 rounded-xl glass-pill text-left flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-semibold">{ex.name}</div>
                    <div className="text-[10px] text-[var(--ink-3)] capitalize">
                      {formatMuscleLabel(ex.primary_muscle)} · {ex.equipment}
                    </div>
                  </div>
                  <ArrowRightLeft className="w-4 h-4 text-[var(--ink)]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Finish Summary Modal */}
      {finishSummary && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl ui-sheet p-5 space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[var(--accent-bg)] text-[var(--accent)] flex items-center justify-center mx-auto">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold">Finish Workout?</h3>
              <p className="text-xs text-[var(--ink-2)] mt-1 tabular-nums">
                {volumeSummary.workingSets} working sets ·{" "}
                <strong className="text-[var(--ink)]">
                  {volumeSummary.totalVolumeDisplay.toLocaleString()} {profile.unit_system}
                </strong>{" "}
                lifted ·{" "}
                <strong className="text-[var(--accent)]">{finishSummary.prs} PRs</strong>
              </p>
              <p className="text-[11px] text-[var(--ink-3)] mt-1">
                Total lifted = weight × reps across working sets.
              </p>
            </div>
            {finishSummary.earnedBadges.length > 0 && (
              <div className="p-3 rounded-xl ui-subtle text-left space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  Badges unlocked
                </div>
                {finishSummary.earnedBadges.map((b) => (
                  <div key={b.id} className="flex items-center gap-2.5 text-xs">
                    <BadgeArt badgeId={b.id} tier={b.tier} unlocked size={38} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate">{b.title}</div>
                      <div className="text-[10px] text-[var(--ink-3)] truncate">{b.desc}</div>
                    </div>
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                      style={{
                        color: BADGE_TIER_STYLES[b.tier].color,
                        backgroundColor: BADGE_TIER_STYLES[b.tier].bg,
                      }}
                    >
                      {BADGE_TIER_STYLES[b.tier].label}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFinishSummary(null)}
                className="py-3 rounded-xl ui-card text-xs font-semibold"
              >
                Keep Lifting
              </button>
              <button
                type="button"
                onClick={() => void confirmFinish()}
                className="py-3 rounded-xl btn-electric text-xs font-bold"
              >
                Save &amp; Finish
              </button>
            </div>
          </div>
        </div>
      )}

      <PlateCalculatorModal
        open={showPlateCalc}
        onClose={() => setShowPlateCalc(false)}
        initialWeight={plateWeight}
        unit={profile.unit_system}
      />
    </div>
  );
}
