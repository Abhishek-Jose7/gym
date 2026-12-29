import type { Exercise, MuscleGroup, WorkoutSession, WorkoutSet } from "@/types/db";

export type FatigueRuleId =
  | "junk_volume"
  | "pattern_redundancy"
  | "acute_fatigue_dropoff"
  | "split_drift"
  | "split_neglect"
  | "injury_caution";

export interface LocalFatigueAlert {
  ruleId: FatigueRuleId;
  severity: "info" | "warn" | "action";
  headline: string;
  explanation: string;
  affectedExerciseId?: string;
  affectedExerciseName?: string;
  targetMuscle?: MuscleGroup;
  deterministicSwap?: {
    replaceExerciseId: string;
    replaceExerciseName: string;
    suggestedExercise: Exercise;
    estimatedLoadRatio: number;
  };
}

/**
 * Maps common injury/soreness tags to contraindicated movement patterns or names
 * so both local deterministic swaps and Stage 2 AI Spotter avoid aggravating joints.
 */
const INJURY_PATTERNS: Array<{ tagRegex: RegExp; avoidPatterns: string[]; avoidNameRegex: RegExp }> = [
  {
    tagRegex: /shoulder|rotator|impinge/i,
    avoidPatterns: ["vertical_push", "decline_push"],
    avoidNameRegex: /(upright row|behind.?the.?neck|dip|overhead press|military press)/i,
  },
  {
    tagRegex: /elbow|tricep.*tendon|golf|tennis/i,
    avoidPatterns: [],
    avoidNameRegex: /(skull crusher|lying tricep|jm press|close.?grip.*dip)/i,
  },
  {
    tagRegex: /lower.?back|lumbar|sciatica|spine/i,
    avoidPatterns: [],
    avoidNameRegex: /(good morning|barbell deadlift|bent.?over barbell row|hyperextension)/i,
  },
  {
    tagRegex: /knee|patella|meniscus/i,
    avoidPatterns: ["knee_extension"],
    avoidNameRegex: /(sissy squat|jump squat|deep barbell squat|leg extension)/i,
  },
  {
    tagRegex: /wrist/i,
    avoidPatterns: [],
    avoidNameRegex: /(barbell curl|wrist curl|front squat|push.?up)/i,
  },
];

export function isContraindicatedByInjury(exercise: Exercise, injuries: string[]): boolean {
  if (!injuries.length) return false;
  for (const tag of injuries) {
    for (const rule of INJURY_PATTERNS) {
      if (!rule.tagRegex.test(tag)) continue;
      if (rule.avoidPatterns.includes(exercise.movement_pattern)) return true;
      if (rule.avoidNameRegex.test(exercise.name)) return true;
    }
  }
  return false;
}

/**
 * Infers de-facto target muscles during a freestyle/unscheduled workout
 * from the first 1–2 exercises in the session (PRD Section 8.4).
 */
export function inferSessionTargetMuscles(
  session: WorkoutSession,
  exerciseMap: Map<string, Exercise>
): MuscleGroup[] {
  if (session.target_muscles && session.target_muscles.length > 0) {
    return session.target_muscles;
  }
  const inferred = new Set<MuscleGroup>();
  for (const slot of session.session_exercises.slice(0, 2)) {
    const ex = exerciseMap.get(slot.exercise_id);
    const primary = ex?.primary_muscle ?? slot.primary_muscle;
    if (primary) inferred.add(primary);
    for (const sec of ex?.secondary_muscles ?? []) {
      inferred.add(sec);
    }
  }
  return Array.from(inferred);
}

/**
 * Computes effective hypertrophy sets inside the current session (primary = 1.0, secondary = 0.5).
 * Warm-up sets (`W`) are strictly excluded.
 */
export function computeSessionEffectiveSets(
  sets: WorkoutSet[],
  exerciseMap: Map<string, Exercise>
): Partial<Record<MuscleGroup, number>> {
  const counts: Partial<Record<MuscleGroup, number>> = {};
  for (const s of sets) {
    if (s.deleted_at || !s.completed_at || s.set_type === "W") continue;
    const ex = exerciseMap.get(s.exercise_id);
    if (!ex) continue;
    counts[ex.primary_muscle] = (counts[ex.primary_muscle] ?? 0) + 1.0;
    for (const sec of ex.secondary_muscles) {
      counts[sec] = (counts[sec] ?? 0) + 0.5;
    }
  }
  return counts;
}

/**
 * Finds a safe, equipment-aware, non-redundant swap from the local ExerciseDB
 * (used immediately offline AND passed as candidate_swaps to Stage 2 AI Spotter).
 */
export function findLocalSwap(
  current: Exercise,
  library: Exercise[],
  options: {
    equipmentProfile: string[];
    injuries: string[];
    avoidSamePattern?: boolean;
    preferredMuscle?: MuscleGroup;
    excludeIds?: Set<string>;
  }
): { exercise: Exercise; loadRatio: number } | null {
  const eqSet = new Set(
    (options.equipmentProfile.length ? options.equipmentProfile : ["barbell", "dumbbell", "cable", "machine", "bodyweight"]).map(
      (e) => e.toLowerCase()
    )
  );
  const targetMuscle = options.preferredMuscle ?? current.primary_muscle;

  const candidates = library.filter((cand) => {
    if (cand.id === current.id) return false;
    if (options.excludeIds?.has(cand.id)) return false;
    if (cand.primary_muscle !== targetMuscle) return false;
    if (cand.category === "cardio" || cand.category === "stretching") return false;
    if (!eqSet.has(cand.equipment.toLowerCase()) && cand.equipment !== "bodyweight") return false;
    if (isContraindicatedByInjury(cand, options.injuries)) return false;
    if (options.avoidSamePattern && cand.movement_pattern === current.movement_pattern) return false;
    return true;
  });

  // Fallback: allow same pattern if no different pattern matches equipment
  const pool =
    candidates.length > 0
      ? candidates
      : library.filter(
          (cand) =>
            cand.id !== current.id &&
            !options.excludeIds?.has(cand.id) &&
            cand.primary_muscle === targetMuscle &&
            !isContraindicatedByInjury(cand, options.injuries) &&
            (eqSet.has(cand.equipment.toLowerCase()) || cand.equipment === "bodyweight")
        );

  if (pool.length === 0) return null;

  // Prefer cable/machine/dumbbell for joint-friendly swaps
  const rank = (e: Exercise) => {
    if (e.equipment === "cable") return 0;
    if (e.equipment === "machine") return 1;
    if (e.equipment === "dumbbell") return 2;
    return 3;
  };
  pool.sort((a, b) => rank(a) - rank(b));

  const picked = pool[0];
  let loadRatio = 0.85;
  if (current.load_type === "barbell" && picked.load_type === "dumbbell") loadRatio = 0.38;
  else if (current.load_type === "barbell" && picked.load_type === "cable") loadRatio = 0.4;
  else if (current.load_type === "dumbbell" && picked.load_type === "barbell") loadRatio = 2.1;
  else if (picked.is_unilateral && !current.is_unilateral) loadRatio = 0.45;
  else if (picked.load_type === "machine") loadRatio = 0.9;

  return { exercise: picked, loadRatio };
}

/**
 * Stage 1 — Local Deterministic Rule Engine (0ms, $0, 100% offline).
 * Implements all PRD Section 3 FR-2.2 & Section 8.4 edge cases.
 */
export function evaluateStage1FatigueRules(input: {
  session: WorkoutSession;
  sets: WorkoutSet[];
  exerciseLibrary: Exercise[];
  equipmentProfile: string[];
  injuries: string[];
}): LocalFatigueAlert[] {
  const { session, sets, exerciseLibrary, equipmentProfile, injuries } = input;
  const alerts: LocalFatigueAlert[] = [];
  const exMap = new Map(exerciseLibrary.map((e) => [e.id, e]));
  const sessionExIds = new Set(session.session_exercises.map((e) => e.exercise_id));
  const isFreestyle = !session.routine_id && session.target_muscles.length === 0;
  const targetMuscles = inferSessionTargetMuscles(session, exMap);
  const completedWorkingSets = sets.filter(
    (s) => !s.deleted_at && s.completed_at !== null && s.set_type !== "W"
  );

  // 1. Injury / Soreness Caution Check (always active, even during deload!)
  for (const slot of session.session_exercises) {
    const ex = exMap.get(slot.exercise_id);
    if (!ex) continue;
    if (isContraindicatedByInjury(ex, injuries)) {
      const swap = findLocalSwap(ex, exerciseLibrary, {
        equipmentProfile,
        injuries,
        avoidSamePattern: true,
        excludeIds: sessionExIds,
      });
      alerts.push({
        ruleId: "injury_caution",
        severity: "action",
        headline: "Joint Caution Flagged",
        explanation: `${ex.name} may aggravate your logged injury (${injuries.join(", ")}). Consider swapping to a joint-friendlier variation.`,
        affectedExerciseId: ex.id,
        affectedExerciseName: ex.name,
        targetMuscle: ex.primary_muscle,
        deterministicSwap: swap
          ? {
              replaceExerciseId: ex.id,
              replaceExerciseName: ex.name,
              suggestedExercise: swap.exercise,
              estimatedLoadRatio: swap.loadRatio,
            }
          : undefined,
      });
    }
  }

  // 2. Junk Volume Risk: >= 10 effective session sets for any muscle (suppressed in deload)
  if (!session.deload_mode) {
    const effSets = computeSessionEffectiveSets(sets, exMap);
    for (const [muscle, count] of Object.entries(effSets) as Array<[MuscleGroup, number]>) {
      if (count >= 10) {
        alerts.push({
          ruleId: "junk_volume",
          severity: "warn",
          headline: `Junk Volume Risk: ${muscle.replace("_", " ")}`,
          explanation: `You've hit ${count.toFixed(1)} effective sets for ${muscle.replace("_", " ")} this session (10+ cap). Additional sets yield diminishing hypertrophy with higher recovery cost.`,
          targetMuscle: muscle,
        });
        break; // Surface highest-priority warning cleanly
      }
    }
  }

  // 3. Movement Pattern Redundancy: 2+ consecutive exercises targeting same primary muscle & plane/pattern
  for (let i = 1; i < session.session_exercises.length; i++) {
    const prev = exMap.get(session.session_exercises[i - 1].exercise_id);
    const curr = exMap.get(session.session_exercises[i].exercise_id);
    if (!prev || !curr) continue;
    if (
      prev.primary_muscle === curr.primary_muscle &&
      prev.movement_pattern === curr.movement_pattern &&
      !["core_flexion", "core_stability", "cardio", "mobility"].includes(curr.movement_pattern)
    ) {
      const swap = findLocalSwap(curr, exerciseLibrary, {
        equipmentProfile,
        injuries,
        avoidSamePattern: true,
        excludeIds: sessionExIds,
      });
      alerts.push({
        ruleId: "pattern_redundancy",
        severity: "action",
        headline: "Redundant Movement Pattern",
        explanation: `${prev.name} and ${curr.name} hit ${curr.primary_muscle.replace("_", " ")} along the exact same plane (${curr.movement_pattern.replace("_", " ")}). Swap to add angle diversity and spare joints.`,
        affectedExerciseId: curr.id,
        affectedExerciseName: curr.name,
        targetMuscle: curr.primary_muscle,
        deterministicSwap: swap
          ? {
              replaceExerciseId: curr.id,
              replaceExerciseName: curr.name,
              suggestedExercise: swap.exercise,
              estimatedLoadRatio: swap.loadRatio,
            }
          : undefined,
      });
      break;
    }
  }

  // 4. Acute Fatigue Drop-Off: >= 30% rep drop across consecutive working sets at identical load
  //    (Excludes warm-ups `W`, deload sessions, and cold-start single sets)
  if (!session.deload_mode) {
    const byExercise = new Map<string, WorkoutSet[]>();
    for (const s of completedWorkingSets) {
      const arr = byExercise.get(s.exercise_id) ?? [];
      arr.push(s);
      byExercise.set(s.exercise_id, arr);
    }

    for (const [exerciseId, exSets] of byExercise.entries()) {
      const sorted = [...exSets].sort((a, b) => a.set_order - b.set_order);
      for (let i = 1; i < sorted.length; i++) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        const sameLoad = Math.abs(prev.weight_kg - curr.weight_kg) < 0.01 &&
          Math.abs(prev.added_weight_kg - curr.added_weight_kg) < 0.01;
        if (sameLoad && prev.reps >= 4 && curr.reps > 0) {
          const dropPct = (prev.reps - curr.reps) / prev.reps;
          const ex = exMap.get(exerciseId);
          // Account for intra-session pre-exhaustion (e.g. user reordered exercises in a crowded gym)
          const priorSetsOnSameMuscle = ex
            ? completedWorkingSets.filter((s) => {
                if (s.exercise_id === exerciseId) return false;
                const sEx = exMap.get(s.exercise_id);
                return sEx && (sEx.primary_muscle === ex.primary_muscle || sEx.secondary_muscles.includes(ex.primary_muscle));
              }).length
            : 0;
          // If heavily pre-exhausted (>= 4 prior sets on this muscle), raise threshold to 45% to avoid false fatigue alarms
          const threshold = priorSetsOnSameMuscle >= 4 ? 0.45 : 0.3;
          if (dropPct >= threshold) {
            const swap = ex
              ? findLocalSwap(ex, exerciseLibrary, {
                  equipmentProfile,
                  injuries,
                  avoidSamePattern: true,
                  excludeIds: sessionExIds,
                })
              : null;
            alerts.push({
              ruleId: "acute_fatigue_dropoff",
              severity: "warn",
              headline: "Acute Fatigue Drop-Off",
              explanation: `Reps dropped ${Math.round(dropPct * 100)}% (${prev.reps} → ${curr.reps}) at identical load on ${curr.exercise_name}${priorSetsOnSameMuscle > 0 ? ` (after ${priorSetsOnSameMuscle} pre-exhaust sets)` : ""}. Extend rest, lower load ~10%, or wrap this movement.`,
              affectedExerciseId: exerciseId,
              affectedExerciseName: curr.exercise_name,
              targetMuscle: ex?.primary_muscle,
              deterministicSwap:
                ex && swap
                  ? {
                      replaceExerciseId: ex.id,
                      replaceExerciseName: ex.name,
                      suggestedExercise: swap.exercise,
                      estimatedLoadRatio: swap.loadRatio,
                    }
                  : undefined,
            });
            break;
          }
        }
      }
    }
  }

  // 5. Split Drift / Neglect (skipped for freestyle workouts with no predefined split!)
  if (!isFreestyle && targetMuscles.length > 0 && session.session_exercises.length > 0) {
    const targetSet = new Set(targetMuscles);
    const drifted = session.session_exercises.find((slot) => {
      const ex = exMap.get(slot.exercise_id);
      if (!ex) return false;
      if (ex.primary_muscle === "abs" || ex.category === "cardio") return false;
      return !targetSet.has(ex.primary_muscle) && !ex.secondary_muscles.some((m) => targetSet.has(m));
    });

    if (drifted) {
      const ex = exMap.get(drifted.exercise_id);
      alerts.push({
        ruleId: "split_drift",
        severity: "info",
        headline: "Split Drift Detected",
        explanation: `${drifted.exercise_name} targets ${ex?.primary_muscle.replace("_", " ") ?? "another muscle"}, which falls outside today's ${session.split_day_name} plan.`,
        affectedExerciseId: drifted.exercise_id,
        affectedExerciseName: drifted.exercise_name,
      });
    }

    // Neglect check late in workout (>= 3 exercises logged or >= 8 completed working sets)
    if (session.session_exercises.length >= 3 && completedWorkingSets.length >= 8) {
      const eff = computeSessionEffectiveSets(sets, exMap);
      const neglected = targetMuscles.find((m) => (eff[m] ?? 0) === 0);
      if (neglected) {
        alerts.push({
          ruleId: "split_neglect",
          severity: "info",
          headline: `${neglected.replace("_", " ")} Untrained Today`,
          explanation: `You're ${completedWorkingSets.length} sets into ${session.split_day_name} with zero sets for ${neglected.replace("_", " ")}. Consider adding 2–3 direct sets.`,
          targetMuscle: neglected,
        });
      }
    }
  }

  return alerts;
}
