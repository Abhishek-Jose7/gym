"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Check, ChevronLeft, ChevronRight, Download, Flame, Lock, Plus, Scale, Trash2, Trophy, X } from "lucide-react";
import {
  deleteEncryptedProgressPhoto,
  loadDecryptedProgressPhotoUrl,
  saveEncryptedProgressPhoto,
} from "@/lib/crypto-vault";
import { db } from "@/lib/db";
import { addDays, parseLogicalDate, toLogicalDate } from "@/lib/date";
import { dataUrlToBlob } from "@/lib/fetch-utils";
import { computeConsistencySummary } from "@/lib/habits";
import { compressImageForAi } from "@/lib/image";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { computeEmaSeries, evaluateSundayAdaptiveTdee } from "@/lib/tdee-engine";
import { effectiveLoadKg, estimate1RM, kgToDisplay } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import type {
  BodyMetric,
  EncryptedPhotoRecord,
  Exercise,
  MealLog,
  MuscleGroup,
  UserProfile,
  WorkoutSession,
  WorkoutSet,
} from "@/types/db";

interface ProgressTabProps {
  profile: UserProfile;
  sessions: WorkoutSession[];
  sets: WorkoutSet[];
  exercises: Exercise[];
  mealLogs: MealLog[];
  bodyMetrics: BodyMetric[];
  encryptedPhotos: EncryptedPhotoRecord[];
  recovery: Record<MuscleGroup, MuscleRecoveryStatus>;
  latestBodyWeightKg: number;
  onQuickWeighIn: (displayWeight: number) => void;
  onStatusMessage: (msg: string) => void;
}

export function ProgressTab({
  profile,
  sessions,
  sets,
  exercises,
  mealLogs,
  bodyMetrics,
  encryptedPhotos,
  recovery,
  latestBodyWeightKg,
  onQuickWeighIn,
  onStatusMessage,
}: ProgressTabProps) {
  const [segment, setSegment] = useState<"strength" | "body" | "consistency">("strength");
  const [heatmapRange, setHeatmapRange] = useState<"16w" | "year">("16w");
  const heatmapScrollRef = useRef<HTMLDivElement>(null);
  const [weighInput, setWeighInput] = useState("");
  const vaultFileRef = useRef<HTMLInputElement>(null);

  // Strength e1RM picker
  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  const loggedExercises = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sets) {
      if (!s.deleted_at && s.completed_at && s.set_type !== "W") {
        map.set(s.exercise_id, s.exercise_name);
      }
    }
    return Array.from(map.entries());
  }, [sets]);
  const [selectedExId, setSelectedExId] = useState<string>("");
  const activeExId = selectedExId || loggedExercises[0]?.[0] || "";

  const e1rmData = useMemo(() => {
    if (!activeExId) return [];
    const ex = exMap.get(activeExId);
    const byDate = new Map<string, number>();
    for (const s of sets) {
      if (s.deleted_at || !s.completed_at || s.set_type === "W" || s.exercise_id !== activeExId) continue;
      const date = toLogicalDate(new Date(s.completed_at));
      const eff = effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, latestBodyWeightKg);
      const e1rm = kgToDisplay(estimate1RM(eff, s.reps), profile.unit_system);
      if (e1rm > (byDate.get(date) ?? 0)) byDate.set(date, e1rm);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, e1rm]) => ({ date: date.slice(5), e1rm }));
  }, [activeExId, exMap, sets, latestBodyWeightKg, profile.unit_system]);

  const weeklyMuscleData = useMemo(() => {
    const majors: MuscleGroup[] = [
      "chest",
      "lats",
      "upper_back",
      "front_delts",
      "side_delts",
      "biceps",
      "triceps",
      "quads",
      "hamstrings",
      "glutes",
      "calves",
      "abs",
    ];
    return majors.map((m) => ({
      muscle: m.replace("_", " ").slice(0, 7),
      sets: recovery[m].weeklyEffectiveSets,
    }));
  }, [recovery]);

  // Weekly training volume across real completed weeks (tonnage & working sets)
  const weeklyVolumeData = useMemo(() => {
    const byWeek = new Map<string, { label: string; volume: number; sets: number }>();
    for (const s of sets) {
      if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
      const d = new Date(s.completed_at);
      const offsetToMon = (d.getDay() + 6) % 7;
      const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offsetToMon);
      const weekKey = toLogicalDate(mon);
      const ex = exMap.get(s.exercise_id);
      const effKg = effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, latestBodyWeightKg);
      const vol = s.reps > 0 ? kgToDisplay(effKg * s.reps, profile.unit_system) : 0;
      const existing = byWeek.get(weekKey) ?? { label: weekKey.slice(5), volume: 0, sets: 0 };
      existing.volume = Math.round(existing.volume + vol);
      existing.sets += 1;
      byWeek.set(weekKey, existing);
    }
    return Array.from(byWeek.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, v]) => v);
  }, [sets, exMap, latestBodyWeightKg, profile.unit_system]);

  const milestones = useMemo(() => {
    const completedWorkouts = sessions.filter((s) => s.status === "completed" && !s.deleted_at).length;
    const prSets = sets
      .filter((s) => !s.deleted_at && s.completed_at && s.is_pr && !s.is_spotted && s.set_type !== "W")
      .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
    let totalVolKg = 0;
    for (const s of sets) {
      if (s.deleted_at || !s.completed_at || s.set_type === "W" || s.reps <= 0) continue;
      const ex = exMap.get(s.exercise_id);
      totalVolKg += effectiveLoadKg(ex?.load_type ?? "barbell", s.weight_kg, s.added_weight_kg, latestBodyWeightKg) * s.reps;
    }
    return {
      completedWorkouts,
      prCount: prSets.length,
      recentPrs: prSets.slice(0, 5),
      totalVolumeDisplay: Math.round(kgToDisplay(totalVolKg, profile.unit_system)),
    };
  }, [sessions, sets, exMap, latestBodyWeightKg, profile.unit_system]);

  // EMA & Sunday TDEE Engine (excludes water-weight outliers, respects pause_mode & goal reset)
  const emaSeries = useMemo(() => {
    const raw = bodyMetrics
      .filter((b) => !b.deleted_at && b.weight_kg !== null)
      .map((b) => ({ logical_date: b.logical_date, weight_kg: b.weight_kg!, is_outlier: b.is_outlier }));
    return computeEmaSeries(raw).map((pt) => ({
      date: pt.logical_date.slice(5),
      fullDate: pt.logical_date,
      scale: kgToDisplay(pt.weight_kg, profile.unit_system),
      ema: kgToDisplay(pt.ema_weight_kg, profile.unit_system),
      isOutlier: Boolean(pt.is_outlier),
    }));
  }, [bodyMetrics, profile.unit_system]);

  const adaptiveTdee = useMemo(
    () =>
      evaluateSundayAdaptiveTdee({
        todayLogicalDate: toLogicalDate(),
        currentKcalTarget: profile.kcal_target,
        goalType: profile.goal_type,
        bodyMetrics,
        mealLogs,
        pauseMode: profile.pause_mode,
        adaptiveWindowStart: profile.adaptive_window_start,
      }),
    [profile.kcal_target, profile.goal_type, profile.pause_mode, profile.adaptive_window_start, bodyMetrics, mealLogs]
  );

  const consistency = useMemo(
    () =>
      computeConsistencySummary({
        sessions,
        mealLogs,
        proteinTargetG: profile.protein_g,
        weeklyGoalTarget: profile.weekly_goal_workouts,
        pauseMode: profile.pause_mode,
      }),
    [sessions, mealLogs, profile.protein_g, profile.weekly_goal_workouts, profile.pause_mode]
  );

  useEffect(() => {
    if (segment === "consistency" && heatmapRange === "year" && heatmapScrollRef.current) {
      heatmapScrollRef.current.scrollLeft = heatmapScrollRef.current.scrollWidth;
    }
  }, [segment, heatmapRange]);

  const heatmapWeeks = useMemo(() => {
    const byDate = new Map(consistency.heatmap.map((d) => [d.date, d]));
    const todayStr = toLogicalDate();
    const todayD = parseLogicalDate(todayStr);
    const dow = todayD.getDay(); // 0=Sun..6=Sat
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const thisMonday = addDays(todayStr, mondayOffset);
    const weekCount = heatmapRange === "16w" ? 16 : 52;
    const firstMonday = addDays(thisMonday, -(weekCount - 1) * 7);

    const weeks: Array<{
      monthLabel: string;
      days: Array<{
        date: string;
        level: 0 | 1 | 2 | 3;
        workoutDone: boolean;
        proteinHit: boolean;
        isFuture: boolean;
        isToday: boolean;
      }>;
    }> = [];
    let prevMonth = -1;
    for (let w = 0; w < weekCount; w++) {
      const weekStart = addDays(firstMonday, w * 7);
      const days = [];
      let monthLabel = "";
      for (let d = 0; d < 7; d++) {
        const iso = addDays(weekStart, d);
        const dt = parseLogicalDate(iso);
        if (d === 0 && dt.getMonth() !== prevMonth) {
          monthLabel = dt.toLocaleDateString("en-US", { month: "short" });
          prevMonth = dt.getMonth();
        }
        const hit = byDate.get(iso);
        days.push({
          date: iso,
          level: hit?.level ?? 0,
          workoutDone: Boolean(hit?.workoutDone),
          proteinHit: Boolean(hit?.proteinHit),
          isFuture: iso > todayStr,
          isToday: iso === todayStr,
        });
      }
      weeks.push({ monthLabel, days });
    }
    return weeks;
  }, [consistency.heatmap, heatmapRange]);

  const toggleWeighInOutlier = async (m: BodyMetric) => {
    await db.body_metrics.update(m.id, {
      is_outlier: !m.is_outlier,
      outlier_reason: !m.is_outlier ? "Creatine / High Sodium" : null,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    onStatusMessage(
      !m.is_outlier
        ? `Marked ${m.logical_date} as Outlier (ignored in trend & calorie check-in).`
        : `Included ${m.logical_date} back in your trend & calorie check-in.`
    );
  };

  // Encrypted local progress vault URLs (decrypted in RAM only!) + openable Lightbox viewer
  const [decryptedUrls, setDecryptedUrls] = useState<Record<string, string>>({});
  const [sliderPos, setSliderPos] = useState(50);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const loadedUrls: string[] = [];
    void (async () => {
      const next: Record<string, string> = {};
      for (const rec of encryptedPhotos) {
        try {
          const url = await loadDecryptedProgressPhotoUrl(rec);
          loadedUrls.push(url);
          next[rec.key] = url;
        } catch {
          // Skip unreadable ciphertext
        }
      }
      if (active) setDecryptedUrls(next);
    })();
    return () => {
      active = false;
      for (const u of loadedUrls) URL.revokeObjectURL(u);
    };
  }, [encryptedPhotos]);

  const handleUploadVaultPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await compressImageForAi(file, 960, 0.85);
      const blob = dataUrlToBlob(img.dataUrl, img.mimeType);
      const keyId = `vault-${uuidv7()}`;
      const today = toLogicalDate();
      await saveEncryptedProgressPhoto({
        keyId,
        logicalDate: today,
        weightKg: latestBodyWeightKg,
        blob,
      });
      // Link locally in body_metrics (encrypted_photo_key stripped before Supabase sync!)
      const existing = await db.body_metrics.where("logical_date").equals(today).first();
      if (existing) {
        await db.body_metrics.update(existing.id, { encrypted_photo_key: keyId });
      }
      onStatusMessage("Photo saved privately on this phone.");
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Could not encrypt photo.");
    }
  };

  const handleApplyTdeeAdjustment = async () => {
    if (!adaptiveTdee.canAdjust || adaptiveTdee.adjustmentKcal === 0) return;
    const newKcal = adaptiveTdee.recommendedKcal;
    const pG = profile.protein_g;
    const fG = Math.round(Math.max(40, (newKcal * 0.25) / 9));
    const cG = Math.round(Math.max(50, (newKcal - pG * 4 - fG * 9) / 4));
    await db.users_profile.update(profile.id, {
      kcal_target: newKcal,
      fat_g: fG,
      carbs_g: cG,
      last_tdee_check_date: toLogicalDate(),
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    onStatusMessage(`Updated daily target to ${newKcal} kcal.`);
  };

  const sortedPhotos = [...encryptedPhotos].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const firstPhoto = sortedPhotos[0];
  const lastPhoto = sortedPhotos[sortedPhotos.length - 1];
  const lightboxPhoto = lightboxIdx !== null ? sortedPhotos[lightboxIdx] : null;

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-5">
      <h1 className="text-2xl font-semibold tracking-tight pt-1">Progress</h1>

      {/* Always-visible Progress Photos Gallery (openable + scrollable!) */}
      <section className="p-4 rounded-xl ui-card space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[var(--ink-2)]" />
              Progress Photos
            </h2>
            <p className="text-[11px] text-[var(--ink-3)] mt-0.5">
              Private on this phone · tap any photo to view full screen
            </p>
          </div>
          <input
            ref={vaultFileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleUploadVaultPhoto(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => vaultFileRef.current?.click()}
            className="px-3 py-1.5 rounded-lg btn-electric text-xs font-semibold flex items-center gap-1 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add photo
          </button>
        </div>

        {sortedPhotos.length === 0 ? (
          <button
            type="button"
            onClick={() => vaultFileRef.current?.click()}
            className="w-full py-6 rounded-lg ui-subtle border-dashed text-xs text-[var(--ink-2)] font-medium"
          >
            No photos yet — tap to add your first check-in photo
          </button>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {sortedPhotos.map((rec, idx) => (
              <button
                key={rec.key}
                type="button"
                onClick={() => setLightboxIdx(idx)}
                className="relative shrink-0 w-24 h-32 rounded-lg overflow-hidden ui-subtle border border-[var(--border)] text-left"
              >
                {decryptedUrls[rec.key] && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={decryptedUrls[rec.key]}
                    alt={`Check-in ${rec.logical_date}`}
                    className="w-full h-full object-cover"
                  />
                )}
                <span className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-black/65 text-[9px] text-white font-medium tabular-nums truncate">
                  {rec.logical_date.slice(5)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Segmented Toggle */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl ui-subtle">
        {(
          [
            ["strength", "Strength"],
            ["body", "Weight"],
            ["consistency", "Streaks"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSegment(id)}
            className={`py-2 rounded-lg text-xs font-medium transition ${
              segment === id
                ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] font-semibold"
                : "text-[var(--ink-3)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Full-Screen Scrollable Photo Lightbox */}
      {lightboxPhoto && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 pt-safe pb-safe"
          onClick={() => setLightboxIdx(null)}
        >
          <div className="flex items-center justify-between text-white" onClick={(e) => e.stopPropagation()}>
            <div className="tabular-nums">
              <div className="text-sm font-semibold">{lightboxPhoto.logical_date}</div>
              <div className="text-xs text-zinc-400">
                {lightboxIdx + 1} / {sortedPhotos.length}
                {lightboxPhoto.weight_kg
                  ? ` · ${kgToDisplay(lightboxPhoto.weight_kg, profile.unit_system)} ${profile.unit_system}`
                  : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await deleteEncryptedProgressPhoto(lightboxPhoto.key);
                  setLightboxIdx(null);
                  onStatusMessage("Deleted photo.");
                }}
                className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-white"
                aria-label="Delete photo"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-white"
                aria-label="Close photo"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 flex items-center justify-center relative overflow-hidden my-4"
            onClick={(e) => e.stopPropagation()}
          >
            {decryptedUrls[lightboxPhoto.key] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={decryptedUrls[lightboxPhoto.key]}
                alt={`Progress photo ${lightboxPhoto.logical_date}`}
                className="max-h-full max-w-full rounded-xl object-contain"
              />
            )}
          </div>

          <div className="flex items-center justify-center gap-4" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              disabled={lightboxIdx === 0}
              onClick={() => setLightboxIdx(Math.max(0, lightboxIdx - 1))}
              className="px-4 py-2.5 rounded-lg bg-white/10 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-30"
            >
              <ChevronLeft className="w-4 h-4" /> Prev
            </button>
            <button
              type="button"
              disabled={lightboxIdx >= sortedPhotos.length - 1}
              onClick={() => setLightboxIdx(Math.min(sortedPhotos.length - 1, lightboxIdx + 1))}
              className="px-4 py-2.5 rounded-lg bg-white/10 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-30"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STRENGTH */}
      {segment === "strength" && (
        <div className="space-y-4">
          {/* Personal Records & Milestones */}
          <div className="p-4 rounded-2xl ui-card space-y-3">
            <div>
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[var(--amber)]" />
                Records &amp; Milestones
              </h2>
              <p className="text-[11px] text-[var(--ink-3)] mt-0.5">
                Real completed workouts only — no estimated filler data.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="p-2.5 rounded-xl ui-subtle">
                <div className="text-lg font-bold">{milestones.completedWorkouts}</div>
                <div className="text-[10px] text-[var(--ink-3)]">Workouts</div>
              </div>
              <div className="p-2.5 rounded-xl ui-subtle">
                <div className="text-lg font-bold text-[var(--amber)]">{milestones.prCount}</div>
                <div className="text-[10px] text-[var(--ink-3)]">Personal Bests</div>
              </div>
              <div className="p-2.5 rounded-xl ui-subtle">
                <div className="text-lg font-bold">
                  {milestones.totalVolumeDisplay >= 1000
                    ? `${(milestones.totalVolumeDisplay / 1000).toFixed(1)}k`
                    : milestones.totalVolumeDisplay}
                </div>
                <div className="text-[10px] text-[var(--ink-3)]">Total {profile.unit_system}</div>
              </div>
            </div>
            {milestones.recentPrs.length > 0 && (
              <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                {milestones.recentPrs.map((pr) => {
                  const ex = exMap.get(pr.exercise_id);
                  const wDisp = kgToDisplay(ex?.load_type === "weighted_bw" ? pr.added_weight_kg : pr.weight_kg, profile.unit_system);
                  return (
                    <div key={pr.id} className="py-2 flex items-center justify-between text-xs tabular-nums">
                      <span className="truncate font-medium">{pr.exercise_name}</span>
                      <span className="shrink-0 text-[var(--amber)] font-semibold ml-2">
                        {wDisp} {profile.unit_system} × {pr.reps}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Strength Progress (no forced 1-point chart!) */}
          <div className="p-4 rounded-2xl ui-card space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold">Strength Progress</h2>
                <p className="text-[11px] text-[var(--ink-3)]">
                  Est. 1-rep max — the heaviest single rep your sets suggest
                </p>
              </div>
              {loggedExercises.length > 0 && (
                <select
                  value={activeExId}
                  onChange={(e) => setSelectedExId(e.target.value)}
                  className="max-w-[155px] px-2 py-1 rounded-lg ui-input text-[11px]"
                >
                  {loggedExercises.map(([id, name]) => (
                    <option key={id} value={id}>{name}</option>
                  ))}
                </select>
              )}
            </div>
            {e1rmData.length === 0 ? (
              <div className="py-7 text-center space-y-1">
                <p className="text-xs font-medium text-[var(--ink-2)]">No strength data yet</p>
                <p className="text-[11px] text-[var(--ink-3)]">
                  Finish working sets in a workout to track how your lifts improve.
                </p>
              </div>
            ) : e1rmData.length < 2 ? (
              <div className="py-6 px-4 rounded-xl ui-subtle text-center space-y-1 tabular-nums">
                <div className="text-[11px] text-[var(--ink-3)]">Starting point recorded ({e1rmData[0].date})</div>
                <div className="text-2xl font-bold text-[var(--ink)]">
                  {e1rmData[0].e1rm} {profile.unit_system}
                </div>
                <p className="text-[11px] text-[var(--ink-3)]">
                  Log this lift on 1 more day to unlock your trend line.
                </p>
              </div>
            ) : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={e1rmData}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="var(--ink-3)" fontSize={10} />
                    <YAxis stroke="var(--ink-3)" fontSize={10} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 11, color: "var(--ink)" }}
                    />
                    <Line type="monotone" dataKey="e1rm" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Weekly Training Volume */}
          <div className="p-4 rounded-2xl ui-card space-y-3">
            <div>
              <h2 className="text-sm font-bold">Weekly Training Volume ({profile.unit_system})</h2>
              <p className="text-[11px] text-[var(--ink-3)]">
                Total weight × reps lifted across all working sets each week
              </p>
            </div>
            {weeklyVolumeData.length === 0 ? (
              <p className="text-xs text-[var(--ink-3)] py-6 text-center">
                Complete a workout to see your weekly lifting volume.
              </p>
            ) : weeklyVolumeData.length === 1 ? (
              <div className="py-5 px-4 rounded-xl ui-subtle text-center space-y-1 tabular-nums">
                <div className="text-2xl font-bold">
                  {weeklyVolumeData[0].volume.toLocaleString()} {profile.unit_system}
                </div>
                <div className="text-[11px] text-[var(--ink-3)]">
                  {weeklyVolumeData[0].sets} working sets logged this week · train next week to compare
                </div>
              </div>
            ) : (
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyVolumeData}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="label" stroke="var(--ink-3)" fontSize={10} />
                    <YAxis stroke="var(--ink-3)" fontSize={10} />
                    <Tooltip
                      contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 11, color: "var(--ink)" }}
                    />
                    <Bar dataKey="volume" fill="var(--blue)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Muscle-Group Volume Distribution */}
          <div className="p-4 rounded-2xl ui-card space-y-3">
            <div>
              <h2 className="text-sm font-bold">Muscle Volume (Last 7 Days)</h2>
              <p className="text-[11px] text-[var(--ink-3)]">
                Shaded zone shows the typical 10–20 weekly set range for growth
              </p>
            </div>
            {weeklyMuscleData.every((m) => m.sets === 0) ? (
              <p className="text-xs text-[var(--ink-3)] py-6 text-center">
                No working sets logged in the last 7 days yet.
              </p>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weeklyMuscleData}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="muscle" stroke="var(--ink-3)" fontSize={9} angle={-35} textAnchor="end" height={45} />
                    <YAxis stroke="var(--ink-3)" fontSize={10} domain={[0, 24]} />
                    <ReferenceArea y1={10} y2={20} fill="var(--accent)" fillOpacity={0.12} />
                    <Tooltip
                      contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 11, color: "var(--ink)" }}
                    />
                    <Bar dataKey="sets" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BODY & ADAPTIVE TDEE */}
      {segment === "body" && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl glass-card-surface border border-[var(--border)] flex items-center gap-2">
            <Scale className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <input
              type="number"
              inputMode="decimal"
              value={weighInput}
              onChange={(e) => setWeighInput(e.target.value)}
              placeholder={`Log morning weight (${profile.unit_system})`}
              className="flex-1 px-3 py-2 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const n = Number(weighInput);
                if (n > 20) {
                  onQuickWeighIn(n);
                  setWeighInput("");
                }
              }}
              className="px-4 py-2 rounded-xl btn-electric text-xs font-bold"
            >
              Log
            </button>
          </div>

          <div className="p-4 rounded-2xl ui-card space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold">Body Weight Trend ({profile.unit_system})</h2>
                <p className="text-[11px] text-[var(--ink-3)]">
                  Smooth line ignores day-to-day water swings
                </p>
              </div>
            </div>
            {emaSeries.length === 0 ? (
              <p className="text-xs text-[var(--ink-3)] py-7 text-center">
                Log morning weigh-ins to track your real weight trend.
              </p>
            ) : emaSeries.length < 2 ? (
              <div className="py-6 px-4 rounded-xl ui-subtle text-center space-y-1 tabular-nums">
                <div className="text-[11px] text-[var(--ink-3)]">First weigh-in ({emaSeries[0].date})</div>
                <div className="text-2xl font-bold">
                  {emaSeries[0].scale} {profile.unit_system}
                </div>
                <p className="text-[11px] text-[var(--ink-3)]">
                  Add 1 more weigh-in to draw your trend line.
                </p>
              </div>
            ) : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={emaSeries}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="var(--ink-3)" fontSize={10} />
                    <YAxis stroke="var(--ink-3)" fontSize={10} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, fontSize: 11, color: "var(--ink)" }}
                    />
                    <Line
                      type="monotone"
                      dataKey="scale"
                      stroke="var(--ink-3)"
                      strokeWidth={1.5}
                      dot={(props: { cx?: number; cy?: number; payload?: { isOutlier?: boolean } }) => {
                        if (props.cx == null || props.cy == null) return <g />;
                        return props.payload?.isOutlier ? (
                          <circle
                            key={`${props.cx}-${props.cy}`}
                            cx={props.cx}
                            cy={props.cy}
                            r={4}
                            fill="var(--surface)"
                            stroke="var(--amber)"
                            strokeWidth={2}
                          />
                        ) : (
                          <circle
                            key={`${props.cx}-${props.cy}`}
                            cx={props.cx}
                            cy={props.cy}
                            r={2.5}
                            fill="var(--ink-3)"
                          />
                        );
                      }}
                    />
                    <Line type="monotone" dataKey="ema" stroke="var(--ink)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
            {emaSeries.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] text-[var(--ink-3)]">
                  Tap any weigh-in to mark it as an Outlier (creatine / salty meal — ignored in your trend &amp; calorie check-in):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {bodyMetrics
                    .filter((b) => !b.deleted_at && b.weight_kg !== null)
                    .sort((a, b) => b.logical_date.localeCompare(a.logical_date))
                    .slice(0, 7)
                    .map((bm) => (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => void toggleWeighInOutlier(bm)}
                        className={`px-2.5 py-1 rounded-full text-[10px] tabular-nums border ${
                          bm.is_outlier
                            ? "bg-[var(--amber-bg)] border-[var(--amber)]/40 text-[var(--amber)] line-through"
                            : "glass-pill text-[var(--ink-2)]"
                        }`}
                      >
                        {bm.logical_date.slice(5)}: {kgToDisplay(bm.weight_kg!, profile.unit_system)}
                        {profile.unit_system}
                        {bm.is_outlier ? " · Outlier" : ""}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Weekly Calorie Check-in */}
          <div className="p-4 rounded-2xl ui-card space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold">Weekly Calorie Check-in</h2>
                <p className="text-[11px] text-[var(--ink-3)]">
                  Estimated daily calorie nudge once enough real data is logged
                </p>
              </div>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                  adaptiveTdee.canAdjust ? "bg-[var(--accent-bg)] text-[var(--accent)]" : "bg-[var(--amber-bg)] text-[var(--amber)]"
                }`}
              >
                {adaptiveTdee.canAdjust ? "Ready" : "Need more days"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <div className="text-[var(--ink-3)] text-[10px]">Weigh-ins (7d)</div>
                <div className={`font-bold ${adaptiveTdee.weighInCount7d >= 4 ? "text-[var(--accent)]" : "text-[var(--amber)]"}`}>
                  {adaptiveTdee.weighInCount7d} / 4 min
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
                <div className="text-[var(--ink-3)] text-[10px]">Complete Days ≥60%</div>
                <div className={`font-bold ${adaptiveTdee.completeNutritionDays7d >= 5 ? "text-[var(--accent)]" : "text-[var(--amber)]"}`}>
                  {adaptiveTdee.completeNutritionDays7d} / 5 min
                </div>
              </div>
            </div>
            <p className="text-xs text-[var(--ink-2)] leading-relaxed">{adaptiveTdee.reason}</p>
            {adaptiveTdee.incompleteDays7d.length > 0 && (
              <p className="text-[11px] text-[var(--ink-3)] tabular-nums">
                Excluded incomplete days (&lt;60% target): {adaptiveTdee.incompleteDays7d.map((d) => d.slice(5)).join(", ")}
              </p>
            )}
            {adaptiveTdee.canAdjust && adaptiveTdee.adjustmentKcal !== 0 && (
              <button
                type="button"
                onClick={handleApplyTdeeAdjustment}
                className="w-full py-2.5 rounded-xl btn-electric text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                Apply {adaptiveTdee.recommendedKcal} kcal ({adaptiveTdee.adjustmentKcal > 0 ? `+${adaptiveTdee.adjustmentKcal}` : adaptiveTdee.adjustmentKcal})
              </button>
            )}
          </div>
        </div>
      )}

      {/* CONSISTENCY & ENCRYPTED PROGRESS VAULT */}
      {segment === "consistency" && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div className="p-3 rounded-2xl glass-card-surface border border-[var(--border)] text-center">
              <Flame className="w-4 h-4 text-[var(--accent)] mx-auto mb-1" />
              <div className="text-xl font-bold">{consistency.combinedStreak}</div>
              <div className="text-[10px] text-[var(--ink-3)]">Active Streak</div>
            </div>
            <div className="p-3 rounded-2xl glass-card-surface border border-[var(--border)] text-center">
              <div className="text-xl font-bold text-[var(--accent)]">{consistency.workoutStreak}</div>
              <div className="text-[10px] text-[var(--ink-3)]">Workout Streak</div>
              <div className="text-[9px] text-[var(--ink-3)] mt-0.5">{consistency.totalWorkoutsYear}/yr</div>
            </div>
            <div className="p-3 rounded-2xl glass-card-surface border border-[var(--border)] text-center">
              <div className="text-xl font-bold text-[var(--ink)]">{consistency.proteinStreak}</div>
              <div className="text-[10px] text-[var(--ink-3)]">Protein Streak</div>
              <div className="text-[9px] text-[var(--ink-3)] mt-0.5">{consistency.proteinHitsYear}/yr</div>
            </div>
          </div>

          {/* GitHub-style Monday-aligned Horizontal Consistency Heatmap */}
          <div className="p-4 rounded-2xl ui-card space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--ink-2)]">
                  Consistency
                </h2>
                <p className="text-[10px] text-[var(--ink-3)] mt-0.5">
                  Weeks run left → right · today highlighted
                </p>
              </div>
              <div className="flex gap-1 p-0.5 rounded-full ui-subtle text-[10px] font-semibold">
                {(
                  [
                    ["16w", "16w"],
                    ["year", "1 yr"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setHeatmapRange(id)}
                    className={`px-2.5 py-0.5 rounded-full transition ${
                      heatmapRange === id
                        ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                        : "text-[var(--ink-3)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-1.5 items-start">
              {/* Weekday labels (Mon=0, Wed=2, Fri=4) */}
              <div className="shrink-0 pt-[18px] flex flex-col justify-between text-[8px] text-[var(--ink-3)] leading-none" style={{ height: heatmapRange === "16w" ? "118px" : "104px" }}>
                <span>Mon</span>
                <span>Wed</span>
                <span>Fri</span>
                <span>Sun</span>
              </div>

              <div ref={heatmapScrollRef} className="flex-1 overflow-x-auto pb-1">
                <div className={`grid gap-[3px] ${heatmapRange === "16w" ? "grid-flow-col auto-cols-fr min-w-0" : "flex w-max"}`}>
                  {heatmapWeeks.map((week, wi) => (
                    <div key={wi} className="flex flex-col gap-[3px] shrink-0">
                      <span className="h-[14px] text-[8px] font-medium text-[var(--ink-3)] leading-none whitespace-nowrap">
                        {week.monthLabel}
                      </span>
                      {week.days.map((d) => {
                        const cellBg = d.isFuture
                          ? "bg-transparent border border-[var(--border)]/30"
                          : d.level === 3
                            ? "bg-[var(--accent)]"
                            : d.level === 2
                              ? "bg-[var(--accent)]/65"
                              : d.level === 1
                                ? "bg-[var(--accent)]/30"
                                : "bg-[var(--surface-2)]";
                        return (
                          <div
                            key={d.date}
                            title={`${d.date}: ${d.workoutDone ? "Workout" : ""}${d.workoutDone && d.proteinHit ? " + " : ""}${d.proteinHit ? "Protein" : ""}${!d.workoutDone && !d.proteinHit ? (d.isFuture ? "Upcoming" : "Rest") : ""}`}
                            className={`${heatmapRange === "16w" ? "w-full aspect-square max-w-[14px]" : "w-[10px] h-[10px]"} rounded-[2px] ${cellBg} ${
                              d.isToday ? "ring-1 ring-[var(--ink)]" : ""
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 text-[9px] text-[var(--ink-3)] pt-0.5">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-[2px] bg-[var(--surface-2)]" /> Rest
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-[2px] bg-[var(--accent)]/30" /> Protein
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-[2px] bg-[var(--accent)]/65" /> Workout
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-[2px] bg-[var(--accent)]" /> Both
              </span>
            </div>
          </div>

          {/* Before / After Comparison Slider */}
          {sortedPhotos.length >= 2 && firstPhoto && lastPhoto && decryptedUrls[firstPhoto.key] && decryptedUrls[lastPhoto.key] && (
            <div className="p-4 rounded-xl ui-card space-y-2.5">
              <h2 className="text-sm font-semibold">Before &amp; After</h2>
              <div className="relative w-full h-64 rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface-2)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={decryptedUrls[lastPhoto.key]}
                  alt="Latest"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={decryptedUrls[firstPhoto.key]}
                    alt="First"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${sliderPos}%` }} />
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] tabular-nums">
                  {firstPhoto.logical_date}
                </span>
                <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] tabular-nums">
                  {lastPhoto.logical_date}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={sliderPos}
                onChange={(e) => setSliderPos(Number(e.target.value))}
                className="w-full accent-[var(--ink)]"
              />
            </div>
          )}

          {/* Full Photos Grid (tap any to open Lightbox & scroll through) */}
          {sortedPhotos.length > 0 && (
            <div className="p-4 rounded-xl ui-card space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">All Check-in Photos ({sortedPhotos.length})</h2>
                <button
                  type="button"
                  onClick={() => vaultFileRef.current?.click()}
                  className="text-xs font-medium text-[var(--ink-2)] underline underline-offset-2"
                >
                  + Add
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {sortedPhotos.map((rec, idx) => (
                  <div
                    key={rec.key}
                    className="relative rounded-lg overflow-hidden border border-[var(--border)] bg-[var(--surface-2)] aspect-[3/4]"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIdx(idx)}
                      className="w-full h-full block"
                      aria-label={`Open photo from ${rec.logical_date}`}
                    >
                      {decryptedUrls[rec.key] && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={decryptedUrls[rec.key]}
                          alt={rec.logical_date}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </button>
                    <div className="absolute inset-x-0 bottom-0 p-1 bg-black/65 text-white flex items-center justify-between text-[9px]">
                      <span className="tabular-nums">{rec.logical_date.slice(5)}</span>
                      <div className="flex gap-1">
                        {decryptedUrls[rec.key] && (
                          <a
                            href={decryptedUrls[rec.key]}
                            download={`lockin-${rec.logical_date}.webp`}
                            aria-label="Save photo"
                          >
                            <Download className="w-3 h-3 text-white" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteEncryptedProgressPhoto(rec.key)}
                          aria-label="Delete photo"
                        >
                          <Trash2 className="w-3 h-3 text-[var(--red)]" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
