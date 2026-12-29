"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dumbbell,
  Loader2,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { requestGeneratedVisual } from "@/lib/ai-client";
import { db } from "@/lib/db";
import { sha256Hex } from "@/lib/image";
import { resolvePrimaryMuscle } from "@/lib/muscles";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { uuidv7 } from "@/lib/uuid";
import { MuscleHeatmap } from "./MuscleHeatmap";
import { SplitBuilderModal } from "./SplitBuilderModal";
import type { Exercise, LoadType, MuscleGroup, Routine, UserProfile, WorkoutSession, WorkoutSet } from "@/types/db";

interface TrainTabProps {
  userId: string;
  profile: UserProfile;
  routines: Routine[];
  sessions: WorkoutSession[];
  exercises: Exercise[];
  allSets: WorkoutSet[];
  recovery: Record<MuscleGroup, MuscleRecoveryStatus>;
  initialMuscleFilter?: MuscleGroup | null;
  onClearInitialFilter?: () => void;
  onStartRoutine: (routine?: Routine) => void;
  onStatusMessage: (msg: string) => void;
}

const MUSCLE_OPTIONS: MuscleGroup[] = [
  "upper_chest",
  "mid_chest",
  "lower_chest",
  "front_delts",
  "side_delts",
  "rear_delts",
  "lats",
  "upper_back",
  "lower_back",
  "traps",
  "biceps",
  "triceps",
  "forearms",
  "quads",
  "hamstrings",
  "glutes",
  "adductors",
  "calves",
  "abs",
];

export function TrainTab({
  userId,
  profile,
  routines,
  sessions,
  exercises,
  allSets,
  recovery,
  initialMuscleFilter,
  onClearInitialFilter,
  onStartRoutine,
  onStatusMessage,
}: TrainTabProps) {
  const [segment, setSegment] = useState<"routines" | "history" | "heatmap" | "library">("routines");
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [muscleFilter, setMuscleFilter] = useState<string>("all");

  useEffect(() => {
    if (initialMuscleFilter) {
      setMuscleFilter(initialMuscleFilter);
      setSegment("library");
      onClearInitialFilter?.();
    }
  }, [initialMuscleFilter, onClearInitialFilter]);
  const [selectedEx, setSelectedEx] = useState<Exercise | null>(null);
  const [generatingIcon, setGeneratingIcon] = useState(false);
  const [iconPreview, setIconPreview] = useState<string | null>(null);

  // Custom exercise modal
  const [showCreateEx, setShowCreateEx] = useState(false);
  const [exName, setExName] = useState("");
  const [exMuscle, setExMuscle] = useState<MuscleGroup>("chest");
  const [exEquip, setExEquip] = useState("cable");
  const [exLoadType, setExLoadType] = useState<LoadType>("cable");
  const [exUnilateral, setExUnilateral] = useState(false);

  // Create routine / dynamic split builder / routine exercise editor
  const [showCreateRoutine, setShowCreateRoutine] = useState(false);
  const [showSplitBuilder, setShowSplitBuilder] = useState(false);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [editExSearch, setEditExSearch] = useState("");
  const [rSplit, setRSplit] = useState("Custom");
  const [rDay, setRDay] = useState("");
  const editingRoutine = routines.find((r) => r.id === editingRoutineId) ?? null;

  const filteredExercises = useMemo(() => {
    const q = query.trim().toLowerCase();
    return exercises
      .filter((e) => {
        if (e.deleted_at) return false;
        const resolved = resolvePrimaryMuscle(e);
        if (
          muscleFilter !== "all" &&
          resolved !== muscleFilter &&
          !(muscleFilter === "chest" && e.primary_muscle === "chest")
        ) {
          return false;
        }
        if (q && !e.name.toLowerCase().includes(q) && !e.equipment.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 80);
  }, [exercises, query, muscleFilter]);

  const toggleDeload = async (routine: Routine) => {
    await db.routines.update(routine.id, {
      deload_mode: !routine.deload_mode,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const bumpMesoWeek = async (routine: Routine) => {
    const next = routine.mesocycle_week >= routine.mesocycle_length ? 1 : routine.mesocycle_week + 1;
    await db.routines.update(routine.id, {
      mesocycle_week: next,
      deload_mode: next === routine.mesocycle_length,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleOpenExercise = async (ex: Exercise) => {
    setSelectedEx(ex);
    setIconPreview(null);
    if (ex.local_icon_blob_key) {
      const blob = await db.local_blobs.get(ex.local_icon_blob_key);
      if (blob) setIconPreview(blob.data_url);
    }
  };

  // FR-5.3: Content-addressed cached AI exercise icons via Cloudflare Workers AI (flux-1-schnell)
  const handleGenerateExIcon = async (ex: Exercise) => {
    setGeneratingIcon(true);
    try {
      const hash = await sha256Hex(`exercise_icon:${ex.name.toLowerCase()}:${ex.primary_muscle}`);
      const existing = await db.local_blobs.get(hash);
      if (existing) {
        setIconPreview(existing.data_url);
        await db.exercises.update(ex.id, { local_icon_blob_key: hash });
        onStatusMessage("Loaded cached icon (0 neurons used).");
        return;
      }
      const res = await requestGeneratedVisual({
        kind: "exercise_icon",
        prompt: `${ex.name} focusing on ${ex.primary_muscle.replace("_", " ")}`,
        cache_hash: hash,
      });
      await db.local_blobs.put({
        key: hash,
        mime_type: "image/png",
        data_url: res.image_data_url,
        created_at: new Date().toISOString(),
      });
      await db.exercises.update(ex.id, { local_icon_blob_key: hash });
      setIconPreview(res.image_data_url);
      onStatusMessage("AI icon generated and cached locally forever.");
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Could not generate icon right now.");
    } finally {
      setGeneratingIcon(false);
    }
  };

  const handleCreateExercise = async () => {
    if (!exName.trim()) return;
    const now = new Date().toISOString();
    await db.exercises.put({
      id: uuidv7(),
      user_id: userId,
      name: exName.trim(),
      primary_muscle: exMuscle,
      secondary_muscles: [],
      movement_pattern: "custom",
      load_type: exLoadType,
      is_unilateral: exUnilateral,
      equipment: exEquip,
      cues: ["Control tempo and track progressive overload each session."],
      is_custom: true,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });
    setExName("");
    setShowCreateEx(false);
    onStatusMessage("Custom exercise saved locally.");
  };

  const handleCreateRoutine = async () => {
    if (!rDay.trim()) return;
    const now = new Date().toISOString();
    await db.routines.put({
      id: uuidv7(),
      user_id: userId,
      split_name: rSplit,
      day_name: rDay.trim(),
      day_of_week: null,
      target_muscles: [],
      exercise_order: [],
      mesocycle_week: 1,
      mesocycle_length: 6,
      deload_mode: false,
      sync_status: "pending",
      updated_at: now,
      deleted_at: null,
    });
    setRDay("");
    setShowCreateRoutine(false);
    onStatusMessage("Routine created.");
  };

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold tracking-tight">Train</h1>
        <button
          type="button"
          onClick={() => onStartRoutine(undefined)}
          className="px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--cta-ink)] text-xs font-bold flex items-center gap-1"
        >
          <Play className="w-3 h-3 fill-current" />
          Freestyle
        </button>
      </header>

      {/* Segmented Toggle */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl ui-subtle">
        {(
          [
            ["routines", "Split"],
            ["history", "History"],
            ["heatmap", "Recovery"],
            ["library", "Library"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSegment(id)}
            className={`py-2 rounded-lg text-xs font-medium transition ${segment === id
              ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)] font-semibold"
              : "text-[var(--ink-3)]"
              }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* WORKOUT HISTORY */}
      {segment === "history" && (
        <div className="space-y-2.5">
          {(() => {
            const completed = [...sessions]
              .filter((s) => !s.deleted_at && s.status === "completed")
              .sort((a, b) => (b.ended_at ?? b.started_at).localeCompare(a.ended_at ?? a.started_at));
            if (completed.length === 0) {
              return (
                <div className="p-6 rounded-xl ui-card border-dashed text-center">
                  <p className="text-sm font-medium text-[var(--ink-2)]">No finished workouts yet</p>
                  <p className="text-xs text-[var(--ink-3)] mt-1">
                    Every workout you finish shows up here so you can look back anytime.
                  </p>
                </div>
              );
            }
            return completed.map((sess) => {
              const sSets = allSets
                .filter((st) => st.session_id === sess.id && !st.deleted_at && st.completed_at)
                .sort((a, b) => a.set_order - b.set_order);
              const workingSets = sSets.filter((st) => st.set_type !== "W");
              const warmupSets = sSets.filter((st) => st.set_type === "W");
              const sessionVolume = Math.round(
                workingSets.reduce((acc, st) => {
                  const wDisp =
                    profile.unit_system === "lb" ? st.weight_kg * 2.20462 : st.weight_kg;
                  return acc + Math.max(0, wDisp) * Math.max(0, st.reps);
                }, 0)
              );
              const byEx = new Map<string, WorkoutSet[]>();
              for (const st of sSets) {
                const arr = byEx.get(st.exercise_name) ?? [];
                arr.push(st);
                byEx.set(st.exercise_name, arr);
              }
              const prs = workingSets.filter((st) => st.is_pr && !st.is_spotted).length;
              const startMs = Date.parse(sess.started_at);
              const endMs = Date.parse(sess.ended_at ?? sess.started_at);
              const durMin = Math.max(0, Math.round((endMs - startMs) / 60_000));
              const isOpen = expandedSessionId === sess.id;
              const setSummary =
                workingSets.length > 0
                  ? `${workingSets.length} working sets`
                  : warmupSets.length > 0
                    ? `${warmupSets.length} warm-up sets only`
                    : "Checked in · no sets logged";
              return (
                <div key={sess.id} className="rounded-xl ui-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setExpandedSessionId(isOpen ? null : sess.id)}
                    className="w-full p-4 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{sess.split_day_name}</div>
                      <div className="text-xs text-[var(--ink-3)] mt-0.5 tabular-nums">
                        {new Date(sess.ended_at ?? sess.started_at).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                        {durMin > 0 ? ` · ${durMin} min` : ""} · {setSummary}
                        {sessionVolume > 0 ? ` · ${sessionVolume.toLocaleString()} ${profile.unit_system}` : ""}
                        {prs > 0 ? ` · ${prs} PR` : ""}
                      </div>
                    </div>
                    <span className="text-xs text-[var(--ink-3)] shrink-0">
                      {isOpen ? "Hide" : "View"}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 pt-2 border-t border-[var(--border)] space-y-2.5">
                      {Array.from(byEx.entries()).map(([exName, list]) => (
                        <div key={exName} className="space-y-1">
                          <div className="text-xs font-semibold">{exName}</div>
                          <div className="flex flex-wrap gap-1.5 tabular-nums">
                            {list.map((st, idx) => (
                              <span
                                key={st.id}
                                className="px-2 py-0.5 rounded-md ui-subtle text-[11px] text-[var(--ink-2)]"
                              >
                                {idx + 1}:{" "}
                                {st.duration_sec
                                  ? `${st.duration_sec}s${st.distance_m ? ` · ${st.distance_m}m` : ""}`
                                  : `${Math.round((profile.unit_system === "lb" ? st.weight_kg * 2.20462 : st.weight_kg) * 2) / 2}${profile.unit_system} × ${st.reps}`}
                                {st.is_pr && !st.is_spotted ? " PR" : ""}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                      <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-3)]">
                        <label className="flex items-center gap-1.5">
                          <span>Ended</span>
                          <input
                            type="datetime-local"
                            defaultValue={(() => {
                              const d = new Date(sess.ended_at ?? sess.started_at);
                              if (Number.isNaN(d.getTime())) return "";
                              const p = (n: number) => String(n).padStart(2, "0");
                              return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
                            })()}
                            onBlur={(e) => {
                              if (!e.target.value) return;
                              const nextIso = new Date(e.target.value).toISOString();
                              if (nextIso === sess.ended_at) return;
                              void db.workout_sessions.update(sess.id, {
                                ended_at: nextIso,
                                sync_status: "pending",
                                updated_at: new Date().toISOString(),
                              });
                              onStatusMessage("Updated workout end time.");
                            }}
                            className="px-2 py-1 rounded-md ui-input text-[11px]"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              );
            });
          })()}
        </div>
      )}

      {/* ROUTINES */}
      {segment === "routines" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setShowSplitBuilder(true)}
              className="py-2.5 px-3 rounded-xl bg-[var(--accent-bg)] border border-[var(--accent)]/45 text-xs font-bold text-[var(--accent)] flex items-center justify-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Build / Switch Split
            </button>
            <button
              type="button"
              onClick={() => setShowCreateRoutine(true)}
              className="py-2.5 px-3 rounded-xl bg-[var(--surface)] border border-dashed border-[var(--border)] text-xs font-semibold text-[var(--ink-2)] flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Single Day
            </button>
          </div>

          {routines.map((r) => (
            <div key={r.id} className="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--ink-2)] font-semibold">
                      {r.split_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => bumpMesoWeek(r)}
                      className="text-[10px] px-2 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-semibold tabular-nums"
                      title="Tap to advance mesocycle week"
                    >
                      Wk {r.mesocycle_week}/{r.mesocycle_length}
                    </button>
                  </div>
                  <h3 className="text-base font-bold mt-1.5">{r.day_name}</h3>
                  <p className="text-[11px] text-[var(--ink-3)] mt-0.5 truncate">
                    {r.exercise_order.map((e) => e.exercise_name).join(" · ") || "Empty template — tap Edit to add lifts"}
                  </p>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onStartRoutine(r)}
                    className="px-3.5 py-2 rounded-xl bg-[var(--accent)] text-[var(--cta-ink)] text-xs font-bold flex items-center justify-center gap-1"
                  >
                    <Play className="w-3 h-3 fill-current" /> Start
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRoutineId(r.id);
                      setEditExSearch("");
                    }}
                    className="px-3 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-[10px] font-semibold text-[var(--ink-2)]"
                  >
                    Edit Lifts
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                <span className="text-[11px] text-[var(--ink-3)] capitalize truncate pr-2">
                  Targets: {r.target_muscles.map((m) => m.replace("_", " ")).join(", ") || "Dynamic"}
                </span>
                <button
                  type="button"
                  onClick={() => toggleDeload(r)}
                  className={`shrink-0 text-[10px] px-2.5 py-1 rounded-full font-semibold border ${r.deload_mode
                    ? "bg-[var(--amber-bg)] border-[var(--amber)]/45 text-[var(--amber)]"
                    : "bg-[var(--bg)] border-[var(--border)] text-[var(--ink-3)]"
                    }`}
                >
                  {r.deload_mode ? "Deload ON" : "Deload OFF"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MUSCLE RECOVERY HEATMAP */}
      {segment === "heatmap" && (
        <MuscleHeatmap
          recovery={recovery}
          onSelectMuscle={(m) => {
            setMuscleFilter(m);
          }}
        />
      )}

      {/* EXERCISE LIBRARY (910+ offline seeded records) */}
      {segment === "library" && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="flex-1 relative">
              <Search className="w-4 h-4 text-[var(--ink-3)] absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 900+ exercises…"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCreateEx(true)}
              className="px-3 rounded-xl bg-[var(--accent)] text-[var(--cta-ink)] text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Custom
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setMuscleFilter("all")}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border ${muscleFilter === "all"
                ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                : "bg-[var(--surface)] border-[var(--border)] text-[var(--ink-3)]"
                }`}
            >
              All
            </button>
            {MUSCLE_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMuscleFilter(m)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] capitalize border ${muscleFilter === m
                  ? "bg-[var(--accent-bg)] border-[var(--accent)] text-[var(--accent)]"
                  : "bg-[var(--surface)] border-[var(--border)] text-[var(--ink-3)]"
                  }`}
              >
                {m.replace("_", " ")}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            {filteredExercises.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => void handleOpenExercise(ex)}
                className="w-full p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between text-left hover:border-[var(--border-strong)]"
              >
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-semibold truncate">{ex.name}</div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)] capitalize mt-0.5">
                    <span>{ex.primary_muscle.replace("_", " ")}</span>
                    <span>·</span>
                    <span>{ex.equipment}</span>
                    {ex.is_unilateral && (
                      <span className="px-1.5 py-0.2 rounded bg-[#60A5FA]/15 text-[#60A5FA]">Per Hand</span>
                    )}
                    {(ex.load_type === "weighted_bw" || ex.load_type === "assisted") && (
                      <span className="px-1.5 py-0.2 rounded bg-[var(--amber-bg)] text-[var(--amber)]">
                        {ex.load_type === "assisted" ? "Assisted" : "Weighted BW"}
                      </span>
                    )}
                  </div>
                </div>
                <Dumbbell className="w-4 h-4 text-[var(--ink-3)] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Exercise Detail Modal */}
      {selectedEx && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center"
          onClick={() => setSelectedEx(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl bg-[var(--surface)] border-t border-x border-[var(--border)] p-5 pb-safe space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {iconPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={iconPreview} alt={selectedEx.name} width={48} height={48} className="w-12 h-12 rounded-xl border border-[var(--border)]" />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)]">
                    <Dumbbell className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <h3 className="text-base font-bold">{selectedEx.name}</h3>
                  <p className="text-xs text-[var(--ink-2)] capitalize">
                    {selectedEx.primary_muscle.replace("_", " ")} · {selectedEx.movement_pattern.replace("_", " ")} · {selectedEx.load_type.replace("_", " ")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEx(null)}
                className="w-8 h-8 rounded-full bg-[var(--bg)] flex items-center justify-center text-[var(--ink-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--ink-2)] uppercase tracking-wider">Form Cues</div>
              {selectedEx.cues.map((cue, idx) => (
                <p key={idx} className="text-xs text-[var(--ink)] leading-relaxed">
                  {idx + 1}. {cue}
                </p>
              ))}
            </div>

            <button
              type="button"
              disabled={generatingIcon}
              onClick={() => void handleGenerateExIcon(selectedEx)}
              className="w-full py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs font-semibold text-[var(--accent)] flex items-center justify-center gap-2"
            >
              {generatingIcon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Dumbbell className="w-3.5 h-3.5" />}
              Create exercise illustration
            </button>
          </div>
        </div>
      )}

      {/* Create Custom Exercise Modal */}
      {showCreateEx && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center"
          onClick={() => setShowCreateEx(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl bg-[var(--surface)] border-t border-x border-[var(--border)] p-5 pb-safe space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">New Custom Exercise</h3>
            <input
              type="text"
              value={exName}
              onChange={(e) => setExName(e.target.value)}
              placeholder="Exercise name"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={exMuscle}
                onChange={(e) => setExMuscle(e.target.value as MuscleGroup)}
                className="px-2 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs capitalize"
              >
                {MUSCLE_OPTIONS.map((m) => (
                  <option key={m} value={m}>{m.replace("_", " ")}</option>
                ))}
              </select>
              <select
                value={exEquip}
                onChange={(e) => setExEquip(e.target.value)}
                className="px-2 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs capitalize"
              >
                {["barbell", "dumbbell", "cable", "machine", "bodyweight", "kettlebell"].map((e) => (
                  <option key={e} value={e}>{e}</option>
                ))}
              </select>
              <select
                value={exLoadType}
                onChange={(e) => setExLoadType(e.target.value as LoadType)}
                className="px-2 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs"
              >
                {["barbell", "dumbbell", "cable", "machine", "bodyweight", "weighted_bw", "assisted"].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--ink-2)]">
              <input
                type="checkbox"
                checked={exUnilateral}
                onChange={(e) => setExUnilateral(e.target.checked)}
                className="accent-[var(--ink)]"
              />
              Unilateral (displays &ldquo;Per Hand / Per Side&rdquo; badge)
            </label>
            <button
              type="button"
              onClick={() => void handleCreateExercise()}
              className="w-full py-3 rounded-2xl bg-[var(--accent)] text-[var(--cta-ink)] font-bold text-sm"
            >
              Save Exercise
            </button>
          </div>
        </div>
      )}

      {/* Routine Exercise Editor Modal */}
      {editingRoutine && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-end justify-center"
          onClick={() => setEditingRoutineId(null)}
        >
          <div
            className="w-full max-w-lg max-h-[85vh] rounded-t-3xl bg-[var(--surface)] border-t border-x border-[var(--border)] p-5 pb-safe flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">{editingRoutine.day_name}</h3>
                <p className="text-[10px] text-[var(--ink-3)]">Add or remove lifts &amp; set targets</p>
              </div>
              <button type="button" onClick={() => setEditingRoutineId(null)}>
                <X className="w-4 h-4 text-[var(--ink-2)]" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {editingRoutine.exercise_order.map((item, idx) => (
                <div key={`${item.exercise_id}-${idx}`} className="p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-2">
                  <span className="text-xs font-medium flex-1 truncate">{item.exercise_name}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={item.target_sets}
                    onChange={(e) => {
                      const next = editingRoutine.exercise_order.map((it, i) =>
                        i === idx ? { ...it, target_sets: Math.max(1, Number(e.target.value) || 1) } : it
                      );
                      void db.routines.update(editingRoutine.id, {
                        exercise_order: next,
                        sync_status: "pending",
                        updated_at: new Date().toISOString(),
                      });
                    }}
                    className="w-12 px-1.5 py-1 rounded bg-[var(--surface)] border border-[var(--border)] text-xs text-center tabular-nums"
                  />
                  <span className="text-[10px] text-[var(--ink-3)]">sets</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = editingRoutine.exercise_order.filter((_, i) => i !== idx);
                      void db.routines.update(editingRoutine.id, {
                        exercise_order: next,
                        sync_status: "pending",
                        updated_at: new Date().toISOString(),
                      });
                    }}
                    className="text-[var(--ink-3)] hover:text-red-400 p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              <input
                type="text"
                value={editExSearch}
                onChange={(e) => setEditExSearch(e.target.value)}
                placeholder="Search 910 exercises to add…"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs mt-2"
              />
              {editExSearch.trim().length >= 2 && (
                <div className="space-y-1">
                  {exercises
                    .filter((e) => !e.deleted_at && e.name.toLowerCase().includes(editExSearch.trim().toLowerCase()))
                    .slice(0, 8)
                    .map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => {
                          const next = [
                            ...editingRoutine.exercise_order,
                            {
                              exercise_id: ex.id,
                              exercise_name: ex.name,
                              target_sets: 3,
                              target_reps: "8-12",
                              default_rest_sec: 120,
                            },
                          ];
                          void db.routines.update(editingRoutine.id, {
                            exercise_order: next,
                            sync_status: "pending",
                            updated_at: new Date().toISOString(),
                          });
                          setEditExSearch("");
                        }}
                        className="w-full p-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between text-xs"
                      >
                        <span className="truncate">{ex.name}</span>
                        <span className="text-[var(--accent)] font-bold shrink-0">+ Add</span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                void db.routines.update(editingRoutine.id, {
                  deleted_at: new Date().toISOString(),
                  sync_status: "pending",
                  updated_at: new Date().toISOString(),
                });
                setEditingRoutineId(null);
                onStatusMessage("Routine day deleted.");
              }}
              className="w-full py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs font-semibold text-red-400"
            >
              Delete This Routine Day
            </button>
          </div>
        </div>
      )}

      <SplitBuilderModal
        open={showSplitBuilder}
        onClose={() => setShowSplitBuilder(false)}
        profile={profile}
        onApplied={onStatusMessage}
      />

      {/* Create Routine Modal */}
      {showCreateRoutine && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center"
          onClick={() => setShowCreateRoutine(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl bg-[var(--surface)] border-t border-x border-[var(--border)] p-5 pb-safe space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">New Routine Template</h3>
            <select
              value={rSplit}
              onChange={(e) => setRSplit(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs"
            >
              <option>PPL</option>
              <option>Upper/Lower</option>
              <option>Arnold</option>
              <option>Full Body</option>
              <option>Custom</option>
            </select>
            <input
              type="text"
              value={rDay}
              onChange={(e) => setRDay(e.target.value)}
              placeholder="e.g. Push B — Shoulders & Arms"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs"
            />
            <button
              type="button"
              onClick={() => void handleCreateRoutine()}
              className="w-full py-3 rounded-2xl bg-[var(--accent)] text-[var(--cta-ink)] font-bold text-sm"
            >
              Create Routine
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
