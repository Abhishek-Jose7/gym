import type { Exercise, MuscleGroup } from "@/types/db";

/**
 * Resolves coarse legacy `"chest"` entries into their true anatomical head
 * (`upper_chest` clavicular, `mid_chest` sternal, `lower_chest` costal)
 * without mutating existing IndexedDB exercise rows.
 */
export function resolvePrimaryMuscle(
  ex: Pick<Exercise, "primary_muscle" | "movement_pattern" | "name">
): MuscleGroup {
  if (ex.primary_muscle !== "chest") return ex.primary_muscle;
  const p = ex.movement_pattern || "";
  const n = ex.name.toLowerCase();

  if (p === "incline_push" || /\b(incline|low[- ]to[- ]high|clavicular|reverse[- ]grip bench)\b/.test(n)) {
    return "upper_chest";
  }
  if (p === "decline_push" || /\b(decline|chest dip|weighted.*dip|high[- ]to[- ]low|dips?)\b/.test(n)) {
    return "lower_chest";
  }
  return "mid_chest";
}

/**
 * Returns secondary muscles with realistic fractional head carryover
 * (e.g., flat bench still hits upper/lower chest slightly; incline hits mid chest).
 */
export function resolveSecondaryMuscles(
  ex: Pick<Exercise, "primary_muscle" | "secondary_muscles" | "movement_pattern" | "name">
): MuscleGroup[] {
  const primary = resolvePrimaryMuscle(ex);
  const out = new Set<MuscleGroup>();

  for (const s of ex.secondary_muscles) {
    if (s === "chest") {
      if (primary !== "mid_chest") out.add("mid_chest");
    } else if (s !== primary) {
      out.add(s);
    }
  }

  // Realistic anatomical fiber overlap across pec heads
  if (primary === "mid_chest") {
    out.add("upper_chest");
    out.add("lower_chest");
  } else if (primary === "upper_chest") {
    out.add("mid_chest");
  } else if (primary === "lower_chest") {
    out.add("mid_chest");
  }

  out.delete(primary);
  return Array.from(out);
}

export function formatMuscleLabel(muscle: MuscleGroup): string {
  const MAP: Record<MuscleGroup, string> = {
    chest: "Chest (All Heads)",
    upper_chest: "Upper Chest (Clavicular)",
    mid_chest: "Mid Chest (Sternal)",
    lower_chest: "Lower Chest (Costal)",
    lats: "Lats (Latissimus Dorsi)",
    upper_back: "Upper Back (Rhomboids)",
    lower_back: "Lower Back (Erectors)",
    traps: "Traps (Trapezius)",
    front_delts: "Front Delts (Anterior)",
    side_delts: "Side Delts (Lateral)",
    rear_delts: "Rear Delts (Posterior)",
    biceps: "Biceps Brachii",
    triceps: "Triceps Brachii",
    forearms: "Forearms",
    quads: "Quads (Quadriceps)",
    hamstrings: "Hamstrings",
    glutes: "Glutes (Gluteus Maximus)",
    adductors: "Adductors",
    calves: "Calves",
    abs: "Abs & Obliques",
  };
  return MAP[muscle] ?? muscle.replace("_", " ");
}
