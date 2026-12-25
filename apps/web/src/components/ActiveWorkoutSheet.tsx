"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Calculator,
  Check,
  ChevronDown,
  Link2,
  Loader2,
  Minus,
  Plus,
  Search,
  Sparkles,
  Timer,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { requestGeneratedVisual, requestLiveCoachSpotter } from "@/lib/ai-client";
import { playFeedback } from "@/lib/audio";
import { db } from "@/lib/db";
import {
  evaluateStage1FatigueRules,
  findLocalSwap,
  type LocalFatigueAlert,
} from "@/lib/fatigue-engine";
import { sha256Hex } from "@/lib/image";
import { detectSetPr } from "@/lib/pr";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { displayToKg, kgToDisplay } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import { PlateCalculatorModal } from "./PlateCalculatorModal";
import type { AiCoachLiveResponse } from "@/types/ai";
import type {
  Exercise,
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
  minimized: boolean;
  onMinimize: () => void;
  onExpand: () => void;
  onFinished: (summary: { prs: number; completedSets: number; name: string }) => void;
  onStatusMessage: (msg: string) => void;
}

const SET_TYPE_ORDER: SetType[] = ["W", "N", "D", "F", "M"];
const SET_TYPE_COLORS: Record<SetType, string> = {
  W: "text-sky-400 border-sky-400/40 bg-sky-400/10",
  N: "text-[#A1A1AA] border-[#242428] bg-[#0A0A0A]",
  D: "text-purple-400 border-purple-400/40 bg-purple-400/10",
  F: "text-red-400 border-red-400/40 bg-red-400/10",
  M: "text-[#F59E0B] border-[#F59E0B]/40 bg-[#F59E0B]/10",
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ActiveWorkoutSheet({
  session,
  sessionSets,
  allHistoricalSets,
  exercises,
  profile,
  recovery,
  latestBodyWeightKg,
  minimized,
  onMinimize,
  onExpand,
  onFinished,
  onStatusMessage,
}: ActiveWorkoutSheetProps) {
  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  // Drift-free timestamp-anchored rest timer (PRD FR-3.3 & Section 8.2)
  const [nowMs, setNowMs] = useState(() => Date.now());
  const timerAlertedRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Elapsed workout clock
  const startedMs = Date.parse(session.started_at);
  const elapsedMin = Math.max(0, Math.floor((nowMs - startedMs) / 60_000));

  useEffect(() => {
    const updateClock = () => setNowMs(Date.now());
    const interval = window.setInterval(updateClock, 500);
    const onVis = () => {
      if (document.visibilityState === "visible") {
        updateClock();
        // Re-acquire Screen Wake Lock when returning from lock/app switch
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
      // Unsupported or rejected (e.g. low power mode) — non-fatal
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
          // Ignore on restricted contexts
        }
      }
    }
  }, [restRemainingMs, session.rest_end_time_ms, profile.sound_enabled]);

  // Stage 1 Local Deterministic Fatigue & Redundancy Engine (0ms, $0)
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

  // Stage 2 AI Spotter state
  const [aiBanner, setAiBanner] = useState<AiCoachLiveResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [dismissedRuleKey, setDismissedRuleKey] = useState<string>("");
  const lastAutoCoachKeyRef = useRef<string>("");

  const [showPlateCalc, setShowPlateCalc] = useState(false);
  const [plateWeight, setPlateWeight] = useState(0);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exQuery, setExQuery] = useState("");
  const [finishSummary, setFinishSummary] = useState<{
    completedSets: number;
    prs: number;
    prCardUrl: string | null;
    genLoading: boolean;
  } | null>(null);

  // Group sets by exercise_id in order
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

  // Previous-session ghost lookup (`Last: 60kg × 10`)
  const ghostByEx = useMemo(() => {
    const map = new Map<string, WorkoutSet[]>();
    const past = allHistoricalSets
      .filter((s) => !s.deleted_at && s.completed_at && s.session_id !== session.id)
      .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
    for (const s of past) {
      const existing = map.get(s.exercise_id);
      if (!existing) {
        map.set(s.exercise_id, [s]);
      } else if (existing[0].session_id === s.session_id) {
        existing.push(s);
      }
    }
    for (const arr of map.values()) arr.sort((a, b) => a.set_order - b.set_order);
    return map;
  }, [allHistoricalSets, session.id]);

  // Call Stage 2 AI Spotter (only when Stage 1 trips OR user manually taps "AI Spotter / Swap")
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
            `AI Spotter offline (${err instanceof Error ? err.message : "unavailable"}) — local rules & swaps remain active.`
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

  // Rest timer helpers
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
      set_order: (last?.set_order ?? 0) + 1,
      weight_kg: last?.weight_kg ?? ghost?.weight_kg ?? 0,
      added_weight_kg: last?.added_weight_kg ?? ghost?.added_weight_kg ?? 0,
      reps: last?.reps ?? ghost?.reps ?? 0,
      rir: last?.rir ?? 1,
      rpe: null,
      set_type: "N",
      is_pr: false,
      pr_types: [],
      completed_at: null,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });
  };

  const handleDeleteSet = async (setId: string) => {
    await db.workout_sets.update(setId, {
      deleted_at: new Date().toISOString(),
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleToggleSetComplete = async (
    s: WorkoutSet,
    slot: WorkoutSession["session_exercises"][number],
    slotIdx: number
  ) => {
    const completing = !s.completed_at;
    const now = new Date().toISOString();
    let isPr = false;
    let prTypes: WorkoutSet["pr_types"] = [];

    if (completing) {
      const pr = detectSetPr({
        currentSet: s,
        historicalSets: allHistoricalSets.filter((h) => h.session_id !== session.id),
        loadType: slot.load_type,
        bodyWeightKg: latestBodyWeightKg,
        deloadMode: session.deload_mode,
      });
      isPr = pr.isPr;
      prTypes = pr.prTypes;
      playFeedback(isPr ? "pr" : "set_done", profile.sound_enabled);
    }

    await db.workout_sets.update(s.id, {
      completed_at: completing ? now : null,
      is_pr: completing ? isPr : false,
      pr_types: completing ? prTypes : [],
      sync_status: "pending",
      updated_at: now,
    });

    // PRD Section 8.4: Superset auto-rest suppression!
    // Only start rest timer when completing the FINAL exercise in a superset group.
    if (completing) {
      const nextSlot = session.session_exercises[slotIdx + 1];
      const moreInSuperset =
        slot.superset_group_id &&
        nextSlot &&
        nextSlot.superset_group_id === slot.superset_group_id;
      if (!moreInSuperset) {
        await startRestTimer(slot.rest_sec);
      }
    }
  };

  const handleCycleSetType = async (s: WorkoutSet) => {
    const idx = SET_TYPE_ORDER.indexOf(s.set_type);
    const next = SET_TYPE_ORDER[(idx + 1) % SET_TYPE_ORDER.length];
    await db.workout_sets.update(s.id, {
      set_type: next,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleToggleSupersetWithNext = async (idx: number) => {
    const a = session.session_exercises[idx];
    const b = session.session_exercises[idx + 1];
    if (!a || !b) return;
    const nextList = [...session.session_exercises];
    const groupId = a.superset_group_id && a.superset_group_id === b.superset_group_id ? null : `ss-${uuidv7().slice(0, 8)}`;
    nextList[idx] = { ...a, superset_group_id: groupId };
    nextList[idx + 1] = { ...b, superset_group_id: groupId };
    await db.workout_sessions.update(session.id, {
      session_exercises: nextList,
      updated_at: new Date().toISOString(),
    });
    onStatusMessage(groupId ? `Superset linked: ${a.exercise_name} + ${b.exercise_name}` : "Superset unlinked.");
  };

  // 1-tap Exercise Swap preserving set count & estimating starting load (FR-2.3)
  const handleSwapExercise = async (
    replaceExerciseId: string,
    suggested: Exercise,
    loadRatio: number
  ) => {
    const oldSets = setsByEx.get(replaceExerciseId) ?? [];
    const oldWeightKg = oldSets[0]?.weight_kg ?? 0;
    const ghostLoad = ghostByEx.get(suggested.id)?.[0]?.weight_kg;
    const estimatedKg =
      ghostLoad !== undefined && ghostLoad > 0
        ? ghostLoad
        : oldWeightKg > 0
          ? Math.round((oldWeightKg * loadRatio) * 2) / 2
          : 0;

    const nextSlots = session.session_exercises.map((slot) =>
      slot.exercise_id === replaceExerciseId
        ? {
            ...slot,
            exercise_id: suggested.id,
            exercise_name: suggested.name,
            load_type: suggested.load_type,
            is_unilateral: suggested.is_unilateral,
            primary_muscle: suggested.primary_muscle,
            movement_pattern: suggested.movement_pattern,
            rest_sec: ["squat", "hip_hinge", "horizontal_push", "vertical_pull"].includes(
              suggested.movement_pattern
            )
              ? 180
              : 90,
          }
        : slot
    );

    const now = new Date().toISOString();
    await db.workout_sessions.update(session.id, {
      session_exercises: nextSlots,
      sync_status: "pending",
      updated_at: now,
    });

    const preserveCount = Math.max(2, oldSets.filter((s) => !s.completed_at).length || oldSets.length || 3);
    // Soft-delete uncompleted old sets
    for (const s of oldSets) {
      if (!s.completed_at) {
        await db.workout_sets.update(s.id, { deleted_at: now, sync_status: "pending", updated_at: now });
      }
    }
    // Add preserved sets for replacement exercise
    for (let i = 0; i < preserveCount; i++) {
      await db.workout_sets.put({
        id: uuidv7(),
        user_id: session.user_id,
        session_id: session.id,
        exercise_id: suggested.id,
        exercise_name: suggested.name,
        superset_group_id: null,
        set_order: i + 1,
        weight_kg: estimatedKg,
        added_weight_kg: 0,
        reps: oldSets[i]?.reps || 10,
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

    setAiBanner(null);
    onStatusMessage(`Swapped to ${suggested.name} (${preserveCount} sets preserved).`);
  };

  const handleAddExerciseToSession = async (ex: Exercise) => {
    const now = new Date().toISOString();
    const isCompound = ["squat", "hip_hinge", "horizontal_push", "incline_push", "vertical_push", "vertical_pull", "horizontal_pull"].includes(
      ex.movement_pattern
    );
    const nextSlots = [
      ...session.session_exercises,
      {
        exercise_id: ex.id,
        exercise_name: ex.name,
        superset_group_id: null,
        rest_sec: isCompound ? 180 : 90,
        load_type: ex.load_type,
        is_unilateral: ex.is_unilateral,
        primary_muscle: ex.primary_muscle,
        movement_pattern: ex.movement_pattern,
      },
    ];
    await db.workout_sessions.update(session.id, {
      session_exercises: nextSlots,
      sync_status: "pending",
      updated_at: now,
    });
    const ghost = ghostByEx.get(ex.id)?.[0];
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
        reps: ghost?.reps ?? 10,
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
    setShowAddExercise(false);
    setExQuery("");
  };

  const handleFinish = async () => {
    const completed = sessionSets.filter((s) => !s.deleted_at && s.completed_at);
    const prs = completed.filter((s) => s.is_pr).length;
    setFinishSummary({ completedSets: completed.length, prs, prCardUrl: null, genLoading: false });
  };

  const confirmFinish = async () => {
    const now = new Date().toISOString();
    const completed = sessionSets.filter((s) => !s.deleted_at && s.completed_at);
    const prs = completed.filter((s) => s.is_pr).length;
    await db.workout_sessions.update(session.id, {
      status: "completed",
      ended_at: now,
      rest_end_time_ms: null,
      sync_status: "pending",
      updated_at: now,
    });
    onFinished({ prs, completedSets: completed.length, name: session.split_day_name });
  };

  const handleGeneratePrCard = async () => {
    if (!finishSummary) return;
    setFinishSummary({ ...finishSummary, genLoading: true });
    try {
      const prompt = `${session.split_day_name} completed with ${finishSummary.prs} personal records and ${finishSummary.completedSets} sets`;
      const hash = await sha256Hex(`pr_card:${prompt}`);
      const cached = await db.local_blobs.get(hash);
      if (cached) {
        setFinishSummary({ ...finishSummary, genLoading: false, prCardUrl: cached.data_url });
        return;
      }
      const res = await requestGeneratedVisual({ kind: "pr_card", prompt, cache_hash: hash });
      await db.local_blobs.put({
        key: hash,
        mime_type: "image/png",
        data_url: res.image_data_url,
        created_at: new Date().toISOString(),
      });
      setFinishSummary({ ...finishSummary, genLoading: false, prCardUrl: res.image_data_url });
    } catch (err) {
      setFinishSummary({ ...finishSummary, genLoading: false });
      onStatusMessage(err instanceof Error ? err.message : "Could not generate PR card.");
    }
  };

  const topLocalAlert = stage1Alerts.find(
    (a) => `${a.ruleId}:${a.affectedExerciseId ?? ""}` !== dismissedRuleKey
  );

  // MINIMIZED STICKY MINI-BAR (lets users log a protein shake mid-session!)
  if (minimized) {
    return (
      <div className="fixed inset-x-0 bottom-nav-offset z-40 px-3 max-w-lg mx-auto">
        <button
          type="button"
          onClick={onExpand}
          className="w-full p-3 rounded-2xl bg-[#141416]/95 backdrop-blur-xl border border-[#10B981]/50 shadow-xl flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse shrink-0" />
            <div className="text-left min-w-0">
              <div className="text-xs font-bold truncate">{session.split_day_name}</div>
              <div className="text-[10px] text-[#A1A1AA] tabular-nums">{elapsedMin}m elapsed</div>
            </div>
          </div>
          {restRemainingMs > 0 ? (
            <div className="px-2.5 py-1 rounded-lg bg-[#10B981] text-[#0A0A0A] text-xs font-bold tabular-nums flex items-center gap-1">
              <Timer className="w-3.5 h-3.5" />
              {formatCountdown(restRemainingMs)}
            </div>
          ) : (
            <span className="text-xs text-[#10B981] font-semibold">Expand</span>
          )}
        </button>
      </div>
    );
  }

  const filteredAddEx = exercises
    .filter((e) => !e.deleted_at && e.name.toLowerCase().includes(exQuery.trim().toLowerCase()))
    .slice(0, 40);

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0A0A] flex flex-col">
      {/* Top Bar */}
      <div className="px-4 pt-safe pb-3 border-b border-[#242428] max-w-lg w-full mx-auto flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize workout"
          className="w-9 h-9 rounded-full bg-[#141416] border border-[#242428] flex items-center justify-center text-[#A1A1AA]"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
        <div className="text-center min-w-0">
          <div className="text-sm font-bold truncate">{session.split_day_name}</div>
          <div className="text-[10px] text-[#71717A] tabular-nums">
            {elapsedMin}m · {session.deload_mode ? "Deload Mode" : "Hypertrophy"}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleFinish()}
          className="px-3.5 py-2 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold"
        >
          Finish
        </button>
      </div>

      {/* Action Pills Bar */}
      <div className="px-4 py-2 border-b border-[#242428] max-w-lg w-full mx-auto flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => void triggerAiSpotter(stage1Alerts, true)}
          disabled={aiLoading}
          className="shrink-0 px-3 py-1.5 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B] text-[11px] font-semibold flex items-center gap-1"
        >
          {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
          AI Spotter / Swap
        </button>
        <button
          type="button"
          onClick={() => {
            setPlateWeight(profile.unit_system === "kg" ? 100 : 225);
            setShowPlateCalc(true);
          }}
          className="shrink-0 px-3 py-1.5 rounded-full bg-[#141416] border border-[#242428] text-[11px] font-medium flex items-center gap-1"
        >
          <Calculator className="w-3 h-3 text-[#10B981]" />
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
            session.deload_mode
              ? "bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[#F59E0B]"
              : "bg-[#141416] border-[#242428] text-[#71717A]"
          }`}
        >
          Deload {session.deload_mode ? "ON" : "OFF"}
        </button>
      </div>

      {/* Main Set Grid Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 py-3 max-w-lg w-full mx-auto space-y-4 pb-28">
        {/* Stage 1 + Stage 2 AI Spotter Banner (Amber, 1-tap Swap) */}
        {(aiBanner || topLocalAlert) && (
          <div className="p-3.5 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/45 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-[#F59E0B]">
                    {aiBanner ? aiBanner.headline : topLocalAlert?.headline}
                    {aiBanner?._meta && (
                      <span className="ml-1.5 text-[9px] font-normal text-[#F59E0B]/75">
                        via {aiBanner._meta.provider}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#F4F4F5]/90 mt-0.5 leading-relaxed">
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
                className="text-[#F59E0B]/70 p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {topLocalAlert?.deterministicSwap && (
              <button
                type="button"
                onClick={() => {
                  const sw = topLocalAlert.deterministicSwap!;
                  void handleSwapExercise(sw.replaceExerciseId, sw.suggestedExercise, sw.estimatedLoadRatio);
                }}
                className="w-full py-2 rounded-xl bg-[#F59E0B] text-[#0A0A0A] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Swap {topLocalAlert.deterministicSwap.replaceExerciseName} → {topLocalAlert.deterministicSwap.suggestedExercise.name}
              </button>
            )}
          </div>
        )}

        {/* Exercises */}
        {session.session_exercises.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#141416] border border-dashed border-[#242428] text-center">
            <p className="text-sm text-[#A1A1AA]">Freestyle session ready</p>
            <p className="text-xs text-[#71717A] mt-1">
              Add your first lift below — target muscles are inferred automatically.
            </p>
          </div>
        ) : (
          session.session_exercises.map((slot, slotIdx) => {
            const rows = setsByEx.get(slot.exercise_id) ?? [];
            const ghosts = ghostByEx.get(slot.exercise_id) ?? [];
            const nextSlot = session.session_exercises[slotIdx + 1];
            const isLinkedNext = Boolean(
              slot.superset_group_id && nextSlot?.superset_group_id === slot.superset_group_id
            );

            return (
              <div
                key={`${slot.exercise_id}-${slotIdx}`}
                className={`p-3.5 rounded-2xl bg-[#141416] border space-y-2.5 ${
                  slot.superset_group_id ? "border-[#60A5FA]/50" : "border-[#242428]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center flex-wrap gap-1.5">
                      <h3 className="text-sm font-bold">{slot.exercise_name}</h3>
                      {slot.is_unilateral && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#60A5FA]/15 text-[#60A5FA] font-semibold">
                          Per Hand
                        </span>
                      )}
                      {slot.load_type === "assisted" && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#F59E0B]/15 text-[#F59E0B] font-semibold">
                          Assist (−)
                        </span>
                      )}
                      {slot.load_type === "weighted_bw" && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] font-semibold">
                          +Added
                        </span>
                      )}
                      {slot.superset_group_id && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#60A5FA]/20 text-[#60A5FA] font-semibold">
                          Superset
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-[#71717A] tabular-nums mt-0.5">
                      Rest: {slot.rest_sec}s ·{" "}
                      {slot.load_type === "bodyweight"
                        ? `BW (${kgToDisplay(latestBodyWeightKg, profile.unit_system)}${profile.unit_system})`
                        : slot.load_type === "assisted"
                          ? "Lower counterweight = stronger"
                          : slot.load_type === "weighted_bw"
                            ? "Enter added belt weight"
                            : slot.primary_muscle.replace("_", " ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {nextSlot && (
                      <button
                        type="button"
                        onClick={() => void handleToggleSupersetWithNext(slotIdx)}
                        title="Link/unlink superset with next exercise"
                        className={`p-1.5 rounded-lg border ${
                          isLinkedNext
                            ? "bg-[#60A5FA]/20 border-[#60A5FA]/50 text-[#60A5FA]"
                            : "bg-[#0A0A0A] border-[#242428] text-[#71717A]"
                        }`}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const cur = exMap.get(slot.exercise_id);
                        if (!cur) return;
                        const sw = findLocalSwap(cur, exercises, {
                          equipmentProfile: profile.equipment_profile,
                          injuries: profile.injuries,
                          avoidSamePattern: true,
                          excludeIds: new Set(session.session_exercises.map((e) => e.exercise_id)),
                        });
                        if (sw) void handleSwapExercise(cur.id, sw.exercise, sw.loadRatio);
                      }}
                      title="Quick swap"
                      className="p-1.5 rounded-lg bg-[#0A0A0A] border border-[#242428] text-[#A1A1AA]"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Column Header */}
                <div className="grid grid-cols-[34px_1fr_68px_56px_46px_38px_24px] gap-1.5 text-[9px] uppercase tracking-wider text-[#71717A] px-0.5">
                  <span>Set</span>
                  <span>Last</span>
                  <span className="text-center">
                    {slot.load_type === "assisted"
                      ? `Asst`
                      : slot.load_type === "weighted_bw"
                        ? `+${profile.unit_system}`
                        : profile.unit_system}
                  </span>
                  <span className="text-center">Reps</span>
                  <span className="text-center">RIR</span>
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
                      className={`grid grid-cols-[34px_1fr_68px_56px_46px_38px_24px] gap-1.5 items-center py-1 px-0.5 rounded-xl transition ${
                        isDone ? "bg-[#10B981]/10" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleCycleSetType(s)}
                        title="Tap to cycle W / N / D / F / M"
                        className={`h-8 rounded-lg border text-[10px] font-bold tabular-nums ${SET_TYPE_COLORS[s.set_type]}`}
                      >
                        {s.set_type === "N" ? rowIdx + 1 : s.set_type}
                      </button>

                      <span className="text-[10px] text-[#71717A] truncate tabular-nums">
                        {ghost
                          ? `${kgToDisplay(slot.load_type === "weighted_bw" ? ghost.added_weight_kg : ghost.weight_kg, profile.unit_system)}${profile.unit_system}×${ghost.reps}`
                          : "—"}
                      </span>

                      <input
                        type="number"
                        inputMode="decimal"
                        defaultValue={dispLoad > 0 ? dispLoad : ""}
                        placeholder={slot.load_type === "bodyweight" ? "BW" : profile.unit_system}
                        disabled={slot.load_type === "bodyweight"}
                        onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
                        onBlur={(e) => {
                          const val = Number(e.target.value) || 0;
                          const kg = displayToKg(val, profile.unit_system);
                          void db.workout_sets.update(s.id, {
                            ...(slot.load_type === "weighted_bw"
                              ? { added_weight_kg: kg }
                              : { weight_kg: kg }),
                            sync_status: "pending",
                            updated_at: new Date().toISOString(),
                          });
                        }}
                        className="h-8 w-full rounded-lg bg-[#0A0A0A] border border-[#242428] text-center text-xs font-semibold tabular-nums disabled:opacity-50"
                      />

                      <input
                        type="number"
                        inputMode="numeric"
                        defaultValue={s.reps > 0 ? s.reps : ""}
                        placeholder="reps"
                        onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
                        onBlur={(e) => {
                          const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                          void db.workout_sets.update(s.id, {
                            reps: val,
                            sync_status: "pending",
                            updated_at: new Date().toISOString(),
                          });
                        }}
                        className="h-8 w-full rounded-lg bg-[#0A0A0A] border border-[#242428] text-center text-xs font-semibold tabular-nums"
                      />

                      <input
                        type="number"
                        inputMode="decimal"
                        defaultValue={s.rir ?? ""}
                        placeholder="—"
                        onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          void db.workout_sets.update(s.id, {
                            rir: v === "" ? null : Math.max(0, Math.min(5, Number(v))),
                            sync_status: "pending",
                            updated_at: new Date().toISOString(),
                          });
                        }}
                        className="h-8 w-full rounded-lg bg-[#0A0A0A] border border-[#242428] text-center text-[11px] tabular-nums"
                      />

                      <button
                        type="button"
                        onClick={() => void handleToggleSetComplete(s, slot, slotIdx)}
                        className={`h-8 rounded-lg flex items-center justify-center transition active:scale-95 ${
                          isDone
                            ? "bg-[#10B981] text-[#0A0A0A] animate-pulse-soft"
                            : "bg-[#0A0A0A] border border-[#242428] text-[#71717A]"
                        }`}
                      >
                        {s.is_pr ? <Trophy className="w-3.5 h-3.5" /> : <Check className="w-4 h-4" strokeWidth={2.5} />}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDeleteSet(s.id)}
                        aria-label="Delete set"
                        className="flex items-center justify-center text-[#71717A] hover:text-red-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => void handleAddSet(slotIdx)}
                  className="w-full py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-[11px] font-semibold text-[#A1A1AA] hover:text-[#10B981] flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Set
                </button>
              </div>
            );
          })
        )}

        <button
          type="button"
          onClick={() => setShowAddExercise(true)}
          className="w-full py-3 rounded-2xl bg-[#141416] border border-dashed border-[#242428] text-xs font-bold text-[#10B981] flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Add Exercise
        </button>
      </div>

      {/* Bottom Drift-Free Rest Timer Bar */}
      {session.rest_end_time_ms && (
        <div
          className="fixed inset-x-0 bottom-0 z-50 bg-[#141416]/95 backdrop-blur-xl border-t border-[#10B981]/40 px-4 py-3"
          style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom, 0px))" }}
        >
          <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void adjustRestTimer(-15)}
              className="px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs font-bold tabular-nums flex items-center gap-1"
            >
              <Minus className="w-3 h-3" /> 15s
            </button>
            <div className="text-center">
              <div className="text-xl font-bold text-[#10B981] tabular-nums leading-none">
                {formatCountdown(restRemainingMs)}
              </div>
              <div className="text-[9px] uppercase tracking-wider text-[#71717A] mt-0.5">
                {restRemainingMs === 0 ? "Rest Done!" : "Rest Timer"}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void adjustRestTimer(15)}
                className="px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs font-bold tabular-nums flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> 15s
              </button>
              <button
                type="button"
                onClick={() => void clearRestTimer()}
                className="px-2.5 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs text-[#A1A1AA]"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Exercise Modal */}
      {showAddExercise && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-end justify-center"
          onClick={() => setShowAddExercise(false)}
        >
          <div
            className="w-full max-w-lg h-[75vh] rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Add Exercise</h3>
              <button type="button" onClick={() => setShowAddExercise(false)}>
                <X className="w-4 h-4 text-[#A1A1AA]" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-2.5" />
              <input
                type="text"
                autoFocus
                value={exQuery}
                onChange={(e) => setExQuery(e.target.value)}
                placeholder="Search 900+ exercises…"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
              />
            </div>
            <div className="flex-1 overflow-y-auto space-y-1.5">
              {filteredAddEx.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => void handleAddExerciseToSession(ex)}
                  className="w-full p-3 rounded-xl bg-[#0A0A0A] border border-[#242428] text-left flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-semibold">{ex.name}</div>
                    <div className="text-[10px] text-[#71717A] capitalize">
                      {ex.primary_muscle.replace("_", " ")} · {ex.equipment}
                    </div>
                  </div>
                  <Plus className="w-4 h-4 text-[#10B981]" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Finish Summary Modal */}
      {finishSummary && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-[#141416] border border-[#242428] p-5 space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center mx-auto">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold">Session Complete!</h3>
              <p className="text-xs text-[#A1A1AA] mt-1">
                {finishSummary.completedSets} sets completed ·{" "}
                <strong className="text-[#10B981]">{finishSummary.prs} PRs</strong>
              </p>
            </div>
            {finishSummary.prCardUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={finishSummary.prCardUrl}
                alt="PR Milestone Card"
                width={176}
                height={176}
                className="w-44 h-44 rounded-2xl mx-auto border border-[#242428] object-cover"
              />
            )}
            <button
              type="button"
              disabled={finishSummary.genLoading}
              onClick={() => void handleGeneratePrCard()}
              className="w-full py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs font-semibold text-[#10B981] flex items-center justify-center gap-1.5"
            >
              {finishSummary.genLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Generate Shareable PR Emblem
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFinishSummary(null)}
                className="py-3 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs font-semibold"
              >
                Keep Going
              </button>
              <button
                type="button"
                onClick={() => void confirmFinish()}
                className="py-3 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold"
              >
                Finish &amp; Save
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
