"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dumbbell,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { requestGeneratedVisual } from "@/lib/ai-client";
import { db } from "@/lib/db";
import { sha256Hex } from "@/lib/image";
import { resolvePrimaryMuscle } from "@/lib/muscles";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { uuidv7 } from "@/lib/uuid";
import { MuscleHeatmap } from "./MuscleHeatmap";
import type { Exercise, LoadType, MuscleGroup, Routine, WorkoutSet } from "@/types/db";

interface TrainTabProps {
  userId: string;
  routines: Routine[];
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
  routines,
  exercises,
  recovery,
  initialMuscleFilter,
  onClearInitialFilter,
  onStartRoutine,
  onStatusMessage,
}: TrainTabProps) {
  const [segment, setSegment] = useState<"routines" | "heatmap" | "library">("routines");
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

  // Create routine modal
  const [showCreateRoutine, setShowCreateRoutine] = useState(false);
  const [rSplit, setRSplit] = useState("Custom");
  const [rDay, setRDay] = useState("");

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
          className="px-3 py-1.5 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold flex items-center gap-1"
        >
          <Play className="w-3 h-3 fill-current" />
          Freestyle
        </button>
      </header>

      {/* Segmented Toggle */}
      <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#141416] border border-[#242428]">
        {(
          [
            ["routines", "Routines"],
            ["heatmap", "Recovery"],
            ["library", `Library (${exercises.length})`],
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

      {/* ROUTINES */}
      {segment === "routines" && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowCreateRoutine(true)}
            className="w-full py-2.5 rounded-xl bg-[#141416] border border-dashed border-[#242428] text-xs font-semibold text-[#10B981] flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> New Split / Routine
          </button>

          {routines.map((r) => (
            <div key={r.id} className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] px-2 py-0.5 rounded bg-[#0A0A0A] border border-[#242428] text-[#A1A1AA] font-semibold">
                      {r.split_name}
                    </span>
                    <button
                      type="button"
                      onClick={() => bumpMesoWeek(r)}
                      className="text-[10px] px-2 py-0.5 rounded bg-[#0A0A0A] border border-[#242428] text-[#10B981] font-semibold tabular-nums"
                      title="Tap to advance mesocycle week"
                    >
                      Wk {r.mesocycle_week}/{r.mesocycle_length}
                    </button>
                  </div>
                  <h3 className="text-base font-bold mt-1.5">{r.day_name}</h3>
                  <p className="text-[11px] text-[#71717A] mt-0.5 truncate">
                    {r.exercise_order.map((e) => e.exercise_name).join(" · ") || "Empty template — add exercises mid-workout"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onStartRoutine(r)}
                  className="shrink-0 px-3.5 py-2 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold flex items-center gap-1"
                >
                  <Play className="w-3 h-3 fill-current" /> Start
                </button>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#242428]">
                <span className="text-[11px] text-[#71717A] capitalize">
                  Targets: {r.target_muscles.map((m) => m.replace("_", " ")).join(", ") || "Dynamic"}
                </span>
                <button
                  type="button"
                  onClick={() => toggleDeload(r)}
                  className={`text-[10px] px-2.5 py-1 rounded-full font-semibold border ${
                    r.deload_mode
                      ? "bg-[#F59E0B]/15 border-[#F59E0B]/60 text-[#F59E0B]"
                      : "bg-[#0A0A0A] border-[#242428] text-[#71717A]"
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
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 900+ exercises…"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#141416] border border-[#242428] text-xs"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCreateEx(true)}
              className="px-3 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Custom
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setMuscleFilter("all")}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border ${
                muscleFilter === "all"
                  ? "bg-[#10B981]/15 border-[#10B981] text-[#10B981]"
                  : "bg-[#141416] border-[#242428] text-[#71717A]"
              }`}
            >
              All
            </button>
            {MUSCLE_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMuscleFilter(m)}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] capitalize border ${
                  muscleFilter === m
                    ? "bg-[#10B981]/15 border-[#10B981] text-[#10B981]"
                    : "bg-[#141416] border-[#242428] text-[#71717A]"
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
                className="w-full p-3 rounded-xl bg-[#141416] border border-[#242428] flex items-center justify-between text-left hover:border-[#10B981]/50"
              >
                <div className="min-w-0 pr-2">
                  <div className="text-xs font-semibold truncate">{ex.name}</div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[#71717A] capitalize mt-0.5">
                    <span>{ex.primary_muscle.replace("_", " ")}</span>
                    <span>·</span>
                    <span>{ex.equipment}</span>
                    {ex.is_unilateral && (
                      <span className="px-1.5 py-0.2 rounded bg-[#60A5FA]/15 text-[#60A5FA]">Per Hand</span>
                    )}
                    {(ex.load_type === "weighted_bw" || ex.load_type === "assisted") && (
                      <span className="px-1.5 py-0.2 rounded bg-[#F59E0B]/15 text-[#F59E0B]">
                        {ex.load_type === "assisted" ? "Assisted" : "Weighted BW"}
                      </span>
                    )}
                  </div>
                </div>
                <Dumbbell className="w-4 h-4 text-[#71717A] shrink-0" />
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
            className="w-full max-w-lg rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                {iconPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={iconPreview} alt={selectedEx.name} width={48} height={48} className="w-12 h-12 rounded-xl border border-[#242428]" />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-[#0A0A0A] border border-[#242428] flex items-center justify-center text-[#10B981]">
                    <Dumbbell className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <h3 className="text-base font-bold">{selectedEx.name}</h3>
                  <p className="text-xs text-[#A1A1AA] capitalize">
                    {selectedEx.primary_muscle.replace("_", " ")} · {selectedEx.movement_pattern.replace("_", " ")} · {selectedEx.load_type.replace("_", " ")}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEx(null)}
                className="w-8 h-8 rounded-full bg-[#0A0A0A] flex items-center justify-center text-[#A1A1AA]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[#A1A1AA] uppercase tracking-wider">Form Cues</div>
              {selectedEx.cues.map((cue, idx) => (
                <p key={idx} className="text-xs text-[#F4F4F5] leading-relaxed">
                  {idx + 1}. {cue}
                </p>
              ))}
            </div>

            <button
              type="button"
              disabled={generatingIcon}
              onClick={() => void handleGenerateExIcon(selectedEx)}
              className="w-full py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs font-semibold text-[#10B981] flex items-center justify-center gap-2"
            >
              {generatingIcon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Generate &amp; Cache AI Icon (flux-1-schnell)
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
            className="w-full max-w-lg rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">New Custom Exercise</h3>
            <input
              type="text"
              value={exName}
              onChange={(e) => setExName(e.target.value)}
              placeholder="Exercise name"
              className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                value={exMuscle}
                onChange={(e) => setExMuscle(e.target.value as MuscleGroup)}
                className="px-2 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs capitalize"
              >
                {MUSCLE_OPTIONS.map((m) => (
                  <option key={m} value={m}>{m.replace("_", " ")}</option>
                ))}
              </select>
              <select
                value={exEquip}
                onChange={(e) => setExEquip(e.target.value)}
                className="px-2 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs capitalize"
              >
                {["barbell", "dumbbell", "cable", "machine", "bodyweight", "kettlebell"].map((e) => (
                  <option key={e} value={e}>{e}</option>
                ))}
              </select>
              <select
                value={exLoadType}
                onChange={(e) => setExLoadType(e.target.value as LoadType)}
                className="px-2 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
              >
                {["barbell", "dumbbell", "cable", "machine", "bodyweight", "weighted_bw", "assisted"].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#A1A1AA]">
              <input
                type="checkbox"
                checked={exUnilateral}
                onChange={(e) => setExUnilateral(e.target.checked)}
                className="accent-[#10B981]"
              />
              Unilateral (displays &ldquo;Per Hand / Per Side&rdquo; badge)
            </label>
            <button
              type="button"
              onClick={() => void handleCreateExercise()}
              className="w-full py-3 rounded-2xl bg-[#10B981] text-[#0A0A0A] font-bold text-sm"
            >
              Save Exercise
            </button>
          </div>
        </div>
      )}

      {/* Create Routine Modal */}
      {showCreateRoutine && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center"
          onClick={() => setShowCreateRoutine(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl bg-[#141416] border-t border-x border-[#242428] p-5 pb-safe space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold">New Routine Template</h3>
            <select
              value={rSplit}
              onChange={(e) => setRSplit(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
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
              className="w-full px-3 py-2.5 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
            />
            <button
              type="button"
              onClick={() => void handleCreateRoutine()}
              className="w-full py-3 rounded-2xl bg-[#10B981] text-[#0A0A0A] font-bold text-sm"
            >
              Create Routine
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
