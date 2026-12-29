"use client";

import { useMemo, useState } from "react";
import { Award, ChevronDown, Edit3, Info, Plus, Search, Trash2, X } from "lucide-react";
import { db } from "@/lib/db";
import { formatMuscleLabel, resolvePrimaryMuscle } from "@/lib/muscles";
import {
  computePhysiqueRanks,
  previewRankForLift,
  RANK_TIERS,
  type MuscleRankDetail,
} from "@/lib/ranks";
import { REEVAL_GROUPS, type ReevalGroupKey, type ReevalStatus } from "@/lib/reevaluation";
import type { MuscleRecoveryStatus } from "@/lib/recovery";
import { displayToKg, formatWeightWithUnit, getExerciseLoggingHint, kgToDisplay } from "@/lib/units";
import { uuidv7 } from "@/lib/uuid";
import { HumanAnatomySvg, type AnatomySex } from "./HumanAnatomySvg";
import type { Exercise, MuscleGroup, UnitSystem, WorkoutSession, WorkoutSet } from "@/types/db";

interface RanksTabProps {
  userId: string;
  sets: WorkoutSet[];
  sessions?: WorkoutSession[];
  exercises: Exercise[];
  recovery: Record<MuscleGroup, MuscleRecoveryStatus>;
  bodyWeightKg: number;
  unit: UnitSystem;
  anatomySex: AnatomySex;
  reevalStatus?: ReevalStatus;
  onStartReeval?: (groupKey?: ReevalGroupKey) => void;
  onTrainMuscle: (muscle: MuscleGroup) => void;
  onStatusMessage?: (msg: string) => void;
}

function readinessColor(pct: number): string {
  if (pct >= 80) return "#1D5C3F";
  if (pct >= 45) return "#825300";
  return "#8E2C26";
}

export function RanksTab({
  userId,
  sets,
  sessions,
  exercises,
  recovery,
  bodyWeightKg,
  unit,
  anatomySex,
  reevalStatus,
  onStartReeval,
  onTrainMuscle,
  onStatusMessage,
}: RanksTabProps) {
  const summary = useMemo(
    () =>
      computePhysiqueRanks({
        sets,
        sessions,
        exercises,
        bodyWeightKg,
        sex: anatomySex,
        recovery,
      }),
    [sets, sessions, exercises, bodyWeightKg, anatomySex, recovery]
  );

  const [viewMode, setViewMode] = useState<"ranks" | "recovery">("ranks");
  const [selected, setSelected] = useState<MuscleGroup>("mid_chest");
  const [sortOrder, setSortOrder] = useState<"weakest" | "strongest">("weakest");
  const [showMethod, setShowMethod] = useState(false);
  const [showReevalPlan, setShowReevalPlan] = useState(false);

  // Edit / Manage Strength Lifts Modal (real edits to saved lifts & baselines!)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMuscle, setEditorMuscle] = useState<MuscleGroup | "all">("all");
  const [addSearch, setAddSearch] = useState("");
  const [newLiftEx, setNewLiftEx] = useState<Exercise | null>(null);
  const [newW, setNewW] = useState("");
  const [newR, setNewR] = useState("8");

  const activeDetail: MuscleRankDetail = summary.muscles[selected];
  const exMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);

  const colorFor = (m: MuscleGroup) =>
    viewMode === "ranks" ? summary.muscles[m].color : readinessColor(summary.muscles[m].readinessPct);

  const badgeText = (m: MuscleGroup) =>
    viewMode === "ranks" ? summary.muscles[m].tier : `${summary.muscles[m].readinessPct}%`;

  const roster = useMemo(() => {
    const majors: MuscleGroup[] = [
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
      "calves",
      "abs",
    ];
    const list = majors.map((m) => summary.muscles[m]);
    return list.sort((a, b) => (sortOrder === "weakest" ? a.score - b.score : b.score - a.score));
  }, [summary, sortOrder]);

  // Best real saved set per exercise for editing
  const bestSetByEx = useMemo(() => {
    const map = new Map<string, WorkoutSet>();
    for (const s of sets) {
      if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
      const ex = exMap.get(s.exercise_id);
      if (!ex) continue;
      if (editorMuscle !== "all" && resolvePrimaryMuscle(ex) !== editorMuscle) continue;
      const prev = map.get(s.exercise_id);
      const currScore = s.weight_kg * (1 + s.reps / 30);
      const prevScore = prev ? prev.weight_kg * (1 + prev.reps / 30) : -1;
      if (!prev || currScore > prevScore) map.set(s.exercise_id, s);
    }
    return Array.from(map.values()).sort((a, b) => a.exercise_name.localeCompare(b.exercise_name));
  }, [sets, exMap, editorMuscle]);

  const addableExercises = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return exercises
      .filter((e) => {
        if (e.deleted_at || e.category === "cardio" || e.category === "stretching") return false;
        if (editorMuscle !== "all" && resolvePrimaryMuscle(e) !== editorMuscle) return false;
        if (q && !e.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 30);
  }, [exercises, editorMuscle, addSearch]);

  const handleSaveNewLift = async () => {
    if (!newLiftEx) return;
    const wNum = Number(newW) || 0;
    const rNum = Math.max(1, Math.round(Number(newR) || 0));
    if (newLiftEx.load_type !== "bodyweight" && wNum <= 0) return;
    const now = new Date().toISOString();
    const loadKg = newLiftEx.load_type === "bodyweight" ? 0 : displayToKg(wNum, unit);
    const sessionId = `rank-edit-${uuidv7()}`;
    await Promise.all([
      db.workout_sessions.put({
        id: sessionId,
        user_id: userId,
        routine_id: null,
        split_day_name: "Strength Update",
        status: "completed",
        deload_mode: false,
        target_muscles: [resolvePrimaryMuscle(newLiftEx)],
        session_exercises: [
          {
            exercise_id: newLiftEx.id,
            exercise_name: newLiftEx.name,
            superset_group_id: null,
            rest_sec: 120,
            load_type: newLiftEx.load_type,
            metric_schema: newLiftEx.metric_schema ?? "weight_reps",
            is_unilateral: newLiftEx.is_unilateral,
            primary_muscle: newLiftEx.primary_muscle,
            movement_pattern: newLiftEx.movement_pattern,
          },
        ],
        rest_end_time_ms: null,
        rest_duration_sec: null,
        started_at: now,
        last_activity_at: now,
        ended_at: now,
        notes: "Updated from Ranks editor",
        sync_status: "pending",
        updated_at: now,
        deleted_at: null,
      }),
      db.workout_sets.put({
        id: uuidv7(),
        user_id: userId,
        session_id: sessionId,
        exercise_id: newLiftEx.id,
        exercise_name: newLiftEx.name,
        superset_group_id: null,
        set_order: 1,
        weight_kg: newLiftEx.load_type === "weighted_bw" ? 0 : loadKg,
        added_weight_kg: newLiftEx.load_type === "weighted_bw" ? loadKg : 0,
        reps: rNum,
        rir: null,
        rpe: null,
        set_type: "N",
        is_spotted: false,
        is_pr: false,
        pr_types: [],
        completed_at: now,
        sync_status: "pending",
        updated_at: now,
        deleted_at: null,
      }),
    ]);
    setNewLiftEx(null);
    setNewW("");
    setNewR("8");
    setAddSearch("");
    onStatusMessage?.(`Saved ${newLiftEx.name} — ranks updated.`);
  };

  const handleUpdateSetEntry = async (s: WorkoutSet, weightDisp: number, reps: number) => {
    const kg = displayToKg(Math.max(0, weightDisp), unit);
    const ex = exMap.get(s.exercise_id);
    await db.workout_sets.update(s.id, {
      ...(ex?.load_type === "weighted_bw" ? { added_weight_kg: kg } : { weight_kg: kg }),
      reps: Math.max(1, Math.round(reps)),
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    onStatusMessage?.(`Updated ${s.exercise_name}.`);
  };

  const handleDeleteSetEntry = async (id: string) => {
    await db.workout_sets.update(id, {
      deleted_at: new Date().toISOString(),
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
    onStatusMessage?.("Removed lift entry.");
  };

  const hasAnyRealData = sets.some((s) => !s.deleted_at && s.completed_at && s.set_type !== "W");

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Strength Ranks</h1>
          <p className="text-xs text-[var(--ink-3)] capitalize">
            {anatomySex} benchmarks · real logged lifts only
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditorMuscle("all");
            setEditorOpen(true);
          }}
          className="px-3 py-2 rounded-lg btn-electric text-xs font-semibold flex items-center gap-1.5"
        >
          <Edit3 className="w-3.5 h-3.5" />
          Edit Lifts
        </button>
      </header>

      {/* Overall Summary Card */}
      <section className="p-4 rounded-xl ui-card space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div
              className="w-14 h-14 rounded-xl ui-subtle flex flex-col items-center justify-center shrink-0 border"
              style={{ borderColor: summary.overallTier.color }}
            >
              <span
                className="text-2xl font-bold leading-none"
                style={{ color: summary.overallTier.color }}
              >
                {summary.overallTier.tier}
              </span>
            </div>
            <div>
              <div className="text-[11px] text-[var(--ink-3)]">Overall Level</div>
              <div className="text-lg font-semibold leading-tight">{summary.overallTier.label}</div>
              <div className="text-xs text-[var(--ink-2)] tabular-nums mt-0.5">
                Balance {summary.symmetryScore}/100
              </div>
            </div>
          </div>

          <div className="text-right tabular-nums">
            <div className="text-2xl font-semibold">{summary.overallScore}</div>
            <div className="text-[10px] text-[var(--ink-3)] uppercase tracking-wider">Score</div>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-[var(--ink-2)] mb-1 tabular-nums">
            <span>
              {summary.nextTier ? `Next: ${summary.nextTier.tier} (${summary.nextTier.label})` : "Top rank reached"}
            </span>
            <span>{summary.progressPct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${summary.progressPct}%`, backgroundColor: summary.overallTier.color }}
            />
          </div>
        </div>

        {/* Data completeness strip: Measured vs Estimated vs Unlogged */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border)] text-[10px] tabular-nums">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[var(--accent)] font-semibold">
              {summary.measuredMuscles} measured
            </span>
            <span className="text-[var(--amber)] font-semibold">
              {summary.estimatedMuscles} estimated
            </span>
            <span className="text-[var(--ink-3)]">
              {summary.unloggedMuscles} unlogged
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowMethod((v) => !v)}
            className="inline-flex items-center gap-1 text-[var(--ink-2)] font-semibold hover:text-[var(--ink)] shrink-0"
          >
            <Info className="w-3 h-3" />
            How scored
            <ChevronDown className={`w-3 h-3 transition-transform ${showMethod ? "rotate-180" : ""}`} />
          </button>
        </div>

        {/* Transparent Methodology Accordion */}
        {showMethod && (
          <div className="p-3 rounded-xl ui-subtle space-y-2 text-[11px] text-[var(--ink-2)] leading-relaxed">
            <div>
              <strong className="text-[var(--ink)]">Overall Score ({summary.overallScore}):</strong>{" "}
              Equal average across {summary.totalMajorMuscles} major muscles (with &lt;4 muscles logged, only logged muscles are averaged so beginners aren&apos;t unfairly penalized; after 4+, unlogged groups count as 0).
            </div>
            <div>
              <strong className="text-[var(--ink)]">Balance ({summary.symmetryScore}/100):</strong>{" "}
              Measures spread across all {summary.totalMajorMuscles} muscles. Large gaps or unlogged groups lower Balance — one strong lift cannot carry the whole score.
            </div>
            <div>
              <strong className="text-[var(--ink)]">Exercise Weighting &amp; Carryover:</strong>{" "}
              Working sets add 1.0× volume to primary muscle and 0.5× to helpers. Compound lifts pass a capped indirect strength estimate (max 82% of the primary lift&apos;s rank) so spillover never outranks direct training.
            </div>
            <div>
              <strong className="text-[var(--ink)]">Equipment &amp; Bodyweight Fairness:</strong>{" "}
              Benchmarks scale to your bodyweight and biological sex ({anatomySex === "female" ? "female: ~0.64× upper / 0.78× lower" : "male baseline"}). Bodyweight lifts factor in your bodyweight; dumbbells double per-hand weight (×2.05); barbell/EZ curls halve total bar load (×0.5); leg press scales ×0.48, hack squat ×0.72, machine presses/rows ×0.90.
            </div>
            <div>
              <strong className="text-[var(--ink)]">Measured vs. Estimated:</strong>{" "}
              <em>Measured</em> comes from real logged workouts. <em>Estimated</em> comes from calibration, manual rank edits, or indirect compound carryover.
            </div>
          </div>
        )}

        {!hasAnyRealData && (
          <div className="p-3 rounded-lg ui-subtle flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--ink-2)]">
              No lifts logged yet. Add your usual weights to unlock your real ranks.
            </span>
            <button
              type="button"
              onClick={() => {
                setEditorMuscle("all");
                setEditorOpen(true);
              }}
              className="shrink-0 px-3 py-1.5 rounded-md btn-electric text-xs font-semibold"
            >
              Add Lifts
            </button>
          </div>
        )}
      </section>

      {/* Monthly Strength Check-In Card (ALL 19 anatomy muscle groups across 3 quick days) */}
      {reevalStatus && (() => {
        const remaining = Math.max(0, reevalStatus.targetSessions - reevalStatus.sessionsLast30Days);
        const estWeeks = Math.max(1, Math.ceil(remaining / Math.max(1, reevalStatus.targetSessions / 4)));
        const dueLabel = reevalStatus.due
          ? "Due now"
          : remaining > 0
            ? `Due in ~${estWeeks} ${estWeeks === 1 ? "week" : "weeks"}`
            : "Next check-in soon";
        return (
          <section className="p-4 rounded-2xl ui-card space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Award className={`w-3.5 h-3.5 shrink-0 ${reevalStatus.due ? "text-[var(--accent)]" : "text-[var(--ink-3)]"}`} />
                  <span>
                    Rank Re-Evaluation ·{" "}
                    <span className={reevalStatus.due ? "text-[var(--accent)]" : "text-[var(--ink)]"}>
                      {dueLabel}
                    </span>
                  </span>
                </div>
                <p className="text-[11px] text-[var(--ink-3)] mt-0.5 tabular-nums">
                  {reevalStatus.sessionsLast30Days} / {reevalStatus.targetSessions} workouts (1 month at your weekly goal, not 30 days straight)
                </p>
              </div>
              {reevalStatus.suggestedLifts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowReevalPlan((v) => !v)}
                  className="shrink-0 px-2.5 py-1 rounded-full ui-subtle text-[10px] font-semibold text-[var(--ink-2)]"
                >
                  {showReevalPlan ? "Hide" : reevalStatus.due ? "Start" : "View plan"}
                </button>
              )}
            </div>
            <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${reevalStatus.progressPct}%`,
                  backgroundColor: reevalStatus.due ? "var(--accent)" : "var(--ink-2)",
                }}
              />
            </div>
            {(showReevalPlan || reevalStatus.due) && reevalStatus.suggestedLifts.length > 0 && (
              <div className="space-y-2 pt-1.5 border-t border-[var(--border)]">
                <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)] tabular-nums">
                  <span>All 19 anatomy muscles across 3 short sessions</span>
                  <span>{reevalStatus.evaluatedCount}/{reevalStatus.totalAnatomyMuscles} tested</span>
                </div>
                {REEVAL_GROUPS.map((grp) => {
                  const items = reevalStatus.suggestedLifts.filter((l) => l.group === grp.key);
                  if (items.length === 0) return null;
                  const doneCount = items.filter((l) => l.evaluatedThisCycle).length;
                  return (
                    <div key={grp.key} className="p-2.5 rounded-xl ui-subtle flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold truncate">{grp.title}</div>
                        <div className="text-[10px] text-[var(--ink-3)] tabular-nums">
                          {doneCount}/{items.length} tested
                        </div>
                      </div>
                      {onStartReeval && (
                        <button
                          type="button"
                          onClick={() => onStartReeval(grp.key)}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                            reevalStatus.due ? "btn-electric" : "ui-card text-[var(--ink)]"
                          }`}
                        >
                          {doneCount === items.length ? "Retest" : "Start Day"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {/* View Switch */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-lg ui-subtle">
        <button
          type="button"
          onClick={() => setViewMode("ranks")}
          className={`py-1.5 rounded-md text-xs font-medium transition ${
            viewMode === "ranks" ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]" : "text-[var(--ink-3)]"
          }`}
        >
          Ranks (F–S+)
        </button>
        <button
          type="button"
          onClick={() => setViewMode("recovery")}
          className={`py-1.5 rounded-md text-xs font-medium transition ${
            viewMode === "recovery" ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]" : "text-[var(--ink-3)]"
          }`}
        >
          Recovery
        </button>
      </div>

      {viewMode === "ranks" && (
        <div className="flex items-center justify-between gap-1 px-1 overflow-x-auto">
          {RANK_TIERS.map((r) => (
            <div
              key={r.tier}
              className="flex items-center gap-1 text-[10px] font-semibold shrink-0 text-[var(--ink-2)]"
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color }} />
              <span>{r.tier}</span>
            </div>
          ))}
        </div>
      )}

      {/* Body Map */}
      <HumanAnatomySvg
        selectedMuscle={selected}
        onSelectMuscle={setSelected}
        sex={anatomySex}
        showCallouts
        getRegionInfo={(m) => ({
          color: colorFor(m),
          badgeText: badgeText(m),
          subtitle: summary.muscles[m].label,
          fillOpacity: viewMode === "ranks" ? (summary.muscles[m].score === 0 ? 0.25 : 0.78) : 0.72,
        })}
      />

      {/* Selected Muscle Card with Edit button */}
      <section className="p-4 rounded-xl ui-card space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-lg ui-subtle border flex items-center justify-center text-lg font-bold shrink-0"
              style={{ borderColor: activeDetail.color, color: activeDetail.color }}
            >
              {activeDetail.tier}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{formatMuscleLabel(activeDetail.muscle)}</h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wider ${
                    activeDetail.dataSource === "measured"
                      ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                      : activeDetail.dataSource === "estimated"
                        ? "bg-[var(--amber-bg)] text-[var(--amber)]"
                        : "ui-subtle text-[var(--ink-3)]"
                  }`}
                >
                  {activeDetail.dataSource}
                </span>
              </div>
              <p className="text-xs text-[var(--ink-2)]">{activeDetail.label}</p>
            </div>
          </div>

          <div className="flex gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditorMuscle(activeDetail.muscle);
                setEditorOpen(true);
              }}
              className="px-2.5 py-1.5 rounded-lg ui-subtle text-[11px] font-medium"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => onTrainMuscle(activeDetail.muscle)}
              className="px-2.5 py-1.5 rounded-lg btn-electric text-[11px] font-semibold"
            >
              Exercises
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
          <div className="p-2.5 rounded-lg ui-subtle">
            <div className="text-xs font-semibold">
              {activeDetail.bestE1rmKg > 0 ? formatWeightWithUnit(activeDetail.bestE1rmKg, unit) : "—"}
            </div>
            <div className="text-[10px] text-[var(--ink-3)]">Est. 1-Rep Max</div>
          </div>
          <div className="p-2.5 rounded-lg ui-subtle">
            <div className="text-xs font-semibold">
              {activeDetail.bwRatio > 0 ? `${activeDetail.bwRatio}× BW` : "—"}
            </div>
            <div className="text-[10px] text-[var(--ink-3)]">vs Bodyweight</div>
          </div>
          <div className="p-2.5 rounded-lg ui-subtle">
            <div className="text-xs font-semibold">{activeDetail.readinessPct}%</div>
            <div className="text-[10px] text-[var(--ink-3)]">Ready</div>
          </div>
        </div>

        {activeDetail.bestExerciseName && (
          <p className="text-xs text-[var(--ink-2)]">
            Best lift: <strong className="text-[var(--ink)]">{activeDetail.bestExerciseName}</strong>
          </p>
        )}
      </section>

      {/* Badges */}
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-3)] flex items-center gap-1.5">
          <Award className="w-3.5 h-3.5" />
          Milestones ({summary.badges.filter((b) => b.unlocked).length}/{summary.badges.length})
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {summary.badges.map((b) => (
            <div
              key={b.id}
              className={`p-3 rounded-xl ui-card ${b.unlocked ? "" : "opacity-50"}`}
            >
              <div className="text-xs font-semibold">{b.title}</div>
              <div className="text-[10px] text-[var(--ink-3)] mt-0.5">{b.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Muscle Roster */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-3)]">All Muscles</h3>
          <button
            type="button"
            onClick={() => setSortOrder((s) => (s === "weakest" ? "strongest" : "weakest"))}
            className="text-xs text-[var(--ink-2)] underline underline-offset-2"
          >
            {sortOrder === "weakest" ? "Weakest first" : "Strongest first"}
          </button>
        </div>

        <div className="divide-y divide-[var(--border)] rounded-xl ui-card overflow-hidden">
          {roster.map((m) => (
            <button
              key={m.muscle}
              type="button"
              onClick={() => setSelected(m.muscle)}
              className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-[var(--surface-2)] transition"
            >
              <span
                className="w-7 h-7 rounded-md ui-subtle border text-xs font-bold flex items-center justify-center shrink-0"
                style={{ borderColor: m.color, color: m.color }}
              >
                {m.tier}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium truncate">{formatMuscleLabel(m.muscle)}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[9px] font-semibold uppercase ${
                        m.dataSource === "measured"
                          ? "text-[var(--accent)]"
                          : m.dataSource === "estimated"
                            ? "text-[var(--amber)]"
                            : "text-[var(--ink-3)]"
                      }`}
                    >
                      {m.dataSource === "measured" ? "Measured" : m.dataSource === "estimated" ? "Est." : "—"}
                    </span>
                    <span className="text-[11px] text-[var(--ink-3)]">{m.label}</span>
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Edit Strength Lifts Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center"
          onClick={() => setEditorOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[86vh] rounded-t-2xl bg-[var(--bg)] border-t border-[var(--border)] p-5 pb-safe flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Edit Strength Lifts</h3>
                <p className="text-xs text-[var(--ink-3)]">
                  {editorMuscle === "all"
                    ? "Add, update, or remove lifts to set your ranks."
                    : `Editing ${formatMuscleLabel(editorMuscle)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Add / Log New Best Lift */}
            <div className="p-3 rounded-xl ui-card space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--ink-3)] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={addSearch}
                  onChange={(e) => {
                    setAddSearch(e.target.value);
                    setNewLiftEx(null);
                  }}
                  placeholder="Search exercise to add or update..."
                  className="w-full pl-8 pr-3 py-2 rounded-lg ui-input text-xs"
                />
              </div>

              {!newLiftEx && (addSearch.trim().length > 0 || editorMuscle !== "all") && (
                <div className="max-h-36 overflow-y-auto divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg">
                  {addableExercises.map((ex) => (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => {
                        setNewLiftEx(ex);
                        setAddSearch(ex.name);
                      }}
                      className="w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--surface-2)]"
                    >
                      <span className="truncate">{ex.name}</span>
                      <Plus className="w-3.5 h-3.5 shrink-0 text-[var(--ink-3)]" />
                    </button>
                  ))}
                </div>
              )}

              {newLiftEx && (() => {
                const newHint = getExerciseLoggingHint(newLiftEx, unit);
                return (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold truncate">{newLiftEx.name}</span>
                    {Number(newW) > 0 && Number(newR) > 0 && (
                      <span className="font-bold text-[var(--ink-2)] shrink-0 ml-2">
                        Rank{" "}
                        {
                          previewRankForLift({
                            exercise: newLiftEx,
                            weightKg: displayToKg(Number(newW), unit),
                            reps: Number(newR),
                            bodyWeightKg,
                            sex: anatomySex,
                          }).meta.tier
                        }
                      </span>
                    )}
                  </div>
                  {newHint.helperText && (
                    <p className="text-[10px] text-[var(--blue)]">{newHint.helperText}</p>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={newW}
                      onChange={(e) => setNewW(e.target.value)}
                      placeholder={newHint.weightHeader}
                      className="flex-1 px-2.5 py-2 rounded-lg ui-input text-xs tabular-nums"
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      value={newR}
                      onChange={(e) => setNewR(e.target.value)}
                      placeholder={newHint.repsHeader}
                      className="w-24 px-2.5 py-2 rounded-lg ui-input text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveNewLift()}
                      className="px-4 py-2 rounded-lg btn-electric text-xs font-semibold"
                    >
                      Save
                    </button>
                  </div>
                </div>
                );
              })()}
            </div>

            {/* Existing Saved Lifts */}
            <div className="flex-1 overflow-y-auto space-y-2">
              {bestSetByEx.length === 0 ? (
                <p className="text-xs text-[var(--ink-3)] text-center py-6">
                  No saved lifts here yet. Search above to add one.
                </p>
              ) : (
                bestSetByEx.map((s) => {
                  const ex = exMap.get(s.exercise_id);
                  const wDisp = kgToDisplay(
                    ex?.load_type === "weighted_bw" ? s.added_weight_kg : s.weight_kg,
                    unit
                  );
                  return (
                    <div key={s.id} className="p-3 rounded-xl ui-card flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold truncate">{s.exercise_name}</div>
                        <div className="text-[10px] text-[var(--ink-3)]">
                          {ex ? formatMuscleLabel(resolvePrimaryMuscle(ex)) : ""}
                        </div>
                      </div>
                      <input
                        type="number"
                        inputMode="decimal"
                        defaultValue={wDisp}
                        onBlur={(e) => void handleUpdateSetEntry(s, Number(e.target.value) || 0, s.reps)}
                        className="w-16 px-2 py-1 rounded-md ui-input text-xs text-center tabular-nums"
                        aria-label={`Weight for ${s.exercise_name}`}
                      />
                      <span className="text-xs text-[var(--ink-3)]">×</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        defaultValue={s.reps}
                        onBlur={(e) => void handleUpdateSetEntry(s, wDisp, Number(e.target.value) || 1)}
                        className="w-12 px-1.5 py-1 rounded-md ui-input text-xs text-center tabular-nums"
                        aria-label={`Reps for ${s.exercise_name}`}
                      />
                      <button
                        type="button"
                        onClick={() => void handleDeleteSetEntry(s.id)}
                        className="p-1.5 text-[var(--ink-3)] hover:text-[var(--red)]"
                        aria-label={`Delete ${s.exercise_name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
