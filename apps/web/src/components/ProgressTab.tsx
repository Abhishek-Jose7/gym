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
import { Check, Download, Flame, Lock, Plus, Scale, ShieldCheck, Trash2 } from "lucide-react";
import {
  deleteEncryptedProgressPhoto,
  loadDecryptedProgressPhotoUrl,
  saveEncryptedProgressPhoto,
} from "@/lib/crypto-vault";
import { db } from "@/lib/db";
import { toLogicalDate } from "@/lib/date";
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
      const date = s.completed_at.slice(0, 10);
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

  // EMA & Sunday TDEE Engine
  const emaSeries = useMemo(() => {
    const raw = bodyMetrics
      .filter((b) => !b.deleted_at && b.weight_kg !== null)
      .map((b) => ({ logical_date: b.logical_date, weight_kg: b.weight_kg! }));
    return computeEmaSeries(raw).map((pt) => ({
      date: pt.logical_date.slice(5),
      scale: kgToDisplay(pt.weight_kg, profile.unit_system),
      ema: kgToDisplay(pt.ema_weight_kg, profile.unit_system),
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
      }),
    [profile.kcal_target, profile.goal_type, bodyMetrics, mealLogs]
  );

  const consistency = useMemo(
    () =>
      computeConsistencySummary({
        sessions,
        mealLogs,
        proteinTargetG: profile.protein_g,
      }),
    [sessions, mealLogs, profile.protein_g]
  );

  // Encrypted local progress vault URLs (decrypted in RAM only!)
  const [decryptedUrls, setDecryptedUrls] = useState<Record<string, string>>({});
  const [sliderPos, setSliderPos] = useState(50);

  useEffect(() => {
    let active = true;
    const loadedUrls: string[] = [];
    void (async () => {
      const next: Record<string, string> = {};
      for (const rec of encryptedPhotos.slice(-8)) {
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
      onStatusMessage("Encrypted locally with AES-GCM. Never uploaded to cloud or AI.");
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

  const firstPhoto = encryptedPhotos[0];
  const lastPhoto = encryptedPhotos[encryptedPhotos.length - 1];

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-4">
      <h1 className="text-xl font-bold tracking-tight">Progress</h1>

      {/* Segmented Toggle */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#141416] border border-[#242428]">
        {(
          [
            ["strength", "Strength"],
            ["body", "Body & TDEE"],
            ["consistency", "Consistency"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSegment(id)}
            className={`py-2 rounded-xl text-xs font-semibold transition ${
              segment === id ? "bg-[#0A0A0A] text-[#10B981] border border-[#242428]" : "text-[#71717A]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* STRENGTH */}
      {segment === "strength" && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">Estimated 1RM Curve ({profile.unit_system})</h2>
              {loggedExercises.length > 0 && (
                <select
                  value={activeExId}
                  onChange={(e) => setSelectedExId(e.target.value)}
                  className="max-w-[170px] px-2 py-1 rounded-lg bg-[#0A0A0A] border border-[#242428] text-[11px]"
                >
                  {loggedExercises.map(([id, name]) => (
                    <option key={id} value={id}>{name}</option>
                  ))}
                </select>
              )}
            </div>
            {e1rmData.length === 0 ? (
              <p className="text-xs text-[#71717A] py-8 text-center">
                Complete working sets in a workout to plot your Epley 1RM progression.
              </p>
            ) : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={e1rmData}>
                    <CartesianGrid stroke="#242428" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="#71717A" fontSize={10} />
                    <YAxis stroke="#71717A" fontSize={10} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{ background: "#141416", border: "1px solid #242428", borderRadius: 12, fontSize: 11 }}
                    />
                    <Line type="monotone" dataKey="e1rm" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
            <div>
              <h2 className="text-sm font-bold">Weekly Effective Sets vs 10–20 Band</h2>
              <p className="text-[11px] text-[#71717A]">Primary = 1.0 · Secondary = 0.5 · Warm-ups excluded</p>
            </div>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeklyMuscleData}>
                  <CartesianGrid stroke="#242428" strokeDasharray="3 3" />
                  <XAxis dataKey="muscle" stroke="#71717A" fontSize={9} angle={-35} textAnchor="end" height={45} />
                  <YAxis stroke="#71717A" fontSize={10} domain={[0, 24]} />
                  <ReferenceArea y1={10} y2={20} fill="#10B981" fillOpacity={0.1} />
                  <Tooltip
                    contentStyle={{ background: "#141416", border: "1px solid #242428", borderRadius: 12, fontSize: 11 }}
                  />
                  <Bar dataKey="sets" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* BODY & ADAPTIVE TDEE */}
      {segment === "body" && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#10B981] shrink-0" />
            <input
              type="number"
              inputMode="decimal"
              value={weighInput}
              onChange={(e) => setWeighInput(e.target.value)}
              placeholder={`Log morning weight (${profile.unit_system})`}
              className="flex-1 px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs tabular-nums"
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
              className="px-4 py-2 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold"
            >
              Log
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">7-Day EMA Weight Trend ({profile.unit_system})</h2>
              <span className="text-[10px] text-[#71717A]">Scale vs Smoothed EMA</span>
            </div>
            {emaSeries.length === 0 ? (
              <p className="text-xs text-[#71717A] py-8 text-center">Log weigh-ins to plot your EMA trend curve.</p>
            ) : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={emaSeries}>
                    <CartesianGrid stroke="#242428" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="#71717A" fontSize={10} />
                    <YAxis stroke="#71717A" fontSize={10} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{ background: "#141416", border: "1px solid #242428", borderRadius: 12, fontSize: 11 }}
                    />
                    <Line type="monotone" dataKey="scale" stroke="#71717A" strokeWidth={1.5} dot={{ r: 2 }} />
                    <Line type="monotone" dataKey="ema" stroke="#10B981" strokeWidth={2.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Sunday Adaptive TDEE Engine Check-in */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">Sunday Adaptive TDEE Check-in</h2>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                  adaptiveTdee.canAdjust ? "bg-[#10B981]/15 text-[#10B981]" : "bg-[#F59E0B]/15 text-[#F59E0B]"
                }`}
              >
                {adaptiveTdee.canAdjust ? "Ready" : "Guardrail Hold"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              <div className="p-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428]">
                <div className="text-[#71717A] text-[10px]">Weigh-ins (7d)</div>
                <div className={`font-bold ${adaptiveTdee.weighInCount7d >= 4 ? "text-[#10B981]" : "text-[#F59E0B]"}`}>
                  {adaptiveTdee.weighInCount7d} / 4 min
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428]">
                <div className="text-[#71717A] text-[10px]">Complete Days ≥60%</div>
                <div className={`font-bold ${adaptiveTdee.completeNutritionDays7d >= 5 ? "text-[#10B981]" : "text-[#F59E0B]"}`}>
                  {adaptiveTdee.completeNutritionDays7d} / 5 min
                </div>
              </div>
            </div>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">{adaptiveTdee.reason}</p>
            {adaptiveTdee.canAdjust && adaptiveTdee.adjustmentKcal !== 0 && (
              <button
                type="button"
                onClick={handleApplyTdeeAdjustment}
                className="w-full py-2.5 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold flex items-center justify-center gap-1.5"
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
            <div className="p-3 rounded-2xl bg-[#141416] border border-[#242428] text-center">
              <Flame className="w-4 h-4 text-[#10B981] mx-auto mb-1" />
              <div className="text-xl font-bold">{consistency.combinedStreak}</div>
              <div className="text-[10px] text-[#71717A]">Active Streak</div>
            </div>
            <div className="p-3 rounded-2xl bg-[#141416] border border-[#242428] text-center">
              <div className="text-xl font-bold text-[#10B981]">{consistency.workoutStreak}</div>
              <div className="text-[10px] text-[#71717A]">Workout Streak</div>
              <div className="text-[9px] text-[#71717A] mt-0.5">{consistency.totalWorkoutsYear}/yr</div>
            </div>
            <div className="p-3 rounded-2xl bg-[#141416] border border-[#242428] text-center">
              <div className="text-xl font-bold text-[#60A5FA]">{consistency.proteinStreak}</div>
              <div className="text-[10px] text-[#71717A]">Protein Streak</div>
              <div className="text-[9px] text-[#71717A] mt-0.5">{consistency.proteinHitsYear}/yr</div>
            </div>
          </div>

          {/* GitHub-style Annual Consistency Heatmap */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428]">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">Annual Consistency</h2>
              <div className="flex items-center gap-1 text-[9px] text-[#71717A]">
                <span className="w-2 h-2 rounded-sm bg-[#242428]" />
                <span className="w-2 h-2 rounded-sm bg-[#065F46]" />
                <span className="w-2 h-2 rounded-sm bg-[#059669]" />
                <span className="w-2 h-2 rounded-sm bg-[#10B981]" />
              </div>
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="grid grid-flow-col grid-rows-7 gap-[3px] w-max">
                {consistency.heatmap.map((d) => (
                  <div
                    key={d.date}
                    title={`${d.date}: ${d.workoutDone ? "Workout" : ""}${d.workoutDone && d.proteinHit ? " + " : ""}${d.proteinHit ? "Protein" : ""}${!d.workoutDone && !d.proteinHit ? "Rest" : ""}`}
                    className={`w-2.5 h-2.5 rounded-[2px] ${
                      d.level === 3
                        ? "bg-[#10B981]"
                        : d.level === 2
                          ? "bg-[#059669]"
                          : d.level === 1
                            ? "bg-[#065F46]"
                            : "bg-[#1C1C20]"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Private On-Device Encrypted Progress Vault (AES-GCM Web Crypto) */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#10B981]" />
                  Private Progress Vault
                </h2>
                <p className="text-[11px] text-[#71717A] flex items-center gap-1 mt-0.5">
                  <ShieldCheck className="w-3 h-3 text-[#10B981]" />
                  AES-GCM encrypted local-only · never synced or sent to AI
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
                className="px-3 py-1.5 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            {encryptedPhotos.length >= 2 && firstPhoto && lastPhoto && decryptedUrls[firstPhoto.key] && decryptedUrls[lastPhoto.key] && (
              <div className="space-y-2">
                <div className="relative w-full h-64 rounded-2xl overflow-hidden border border-[#242428] bg-[#0A0A0A]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={decryptedUrls[lastPhoto.key]}
                    alt="After"
                    width={480}
                    height={640}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={decryptedUrls[firstPhoto.key]}
                      alt="Before"
                      width={480}
                      height={640}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div
                    className="absolute inset-y-0 w-0.5 bg-[#10B981]"
                    style={{ left: `${sliderPos}%` }}
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 text-[10px]">
                    {firstPhoto.logical_date}
                  </span>
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/70 text-[10px]">
                    {lastPhoto.logical_date}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={sliderPos}
                  onChange={(e) => setSliderPos(Number(e.target.value))}
                  className="w-full accent-[#10B981]"
                />
              </div>
            )}

            {encryptedPhotos.length === 0 ? (
              <p className="text-xs text-[#71717A] text-center py-4">
                No encrypted progress photos stored yet.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {encryptedPhotos.map((rec) => (
                  <div key={rec.key} className="relative rounded-xl overflow-hidden border border-[#242428] bg-[#0A0A0A] aspect-[3/4]">
                    {decryptedUrls[rec.key] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={decryptedUrls[rec.key]} alt={rec.logical_date} width={240} height={320} className="w-full h-full object-cover" />
                    )}
                    <div className="absolute inset-x-0 bottom-0 p-1 bg-black/75 flex items-center justify-between text-[9px]">
                      <span className="tabular-nums">{rec.logical_date.slice(5)}</span>
                      <div className="flex gap-1">
                        {decryptedUrls[rec.key] && (
                          <a
                            href={decryptedUrls[rec.key]}
                            download={`lockin-${rec.logical_date}.webp`}
                            aria-label="Export photo locally"
                          >
                            <Download className="w-3 h-3 text-[#10B981]" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteEncryptedProgressPhoto(rec.key)}
                          aria-label="Delete photo"
                        >
                          <Trash2 className="w-3 h-3 text-red-400" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
