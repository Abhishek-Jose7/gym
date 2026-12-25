import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, "../apps/web/public/data/exercises.json");
const SOURCE_URL = "https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/dist/exercises.json";

const MUSCLE_MAP = {
  chest: "chest",
  lats: "lats",
  "middle back": "upper_back",
  "lower back": "lower_back",
  traps: "traps",
  shoulders: "front_delts",
  biceps: "biceps",
  triceps: "triceps",
  forearms: "forearms",
  quadriceps: "quads",
  hamstrings: "hamstrings",
  glutes: "glutes",
  calves: "calves",
  abdominals: "abs",
  abductors: "glutes",
  adductors: "adductors",
  neck: "traps",
};

function refinePrimaryMuscle(rawName, rawMuscle) {
  const n = rawName.toLowerCase();
  if (rawMuscle === "shoulders") {
    if (/(rear|reverse|face pull|bent.?over.*raise|bent.?over.*fly|band pull.?apart|external rotation)/.test(n)) {
      return "rear_delts";
    }
    if (/(lateral|side raise|side lateral|upright row)/.test(n)) {
      return "side_delts";
    }
    return "front_delts";
  }
  return MUSCLE_MAP[rawMuscle] || "abs";
}

function normalizeEquipment(raw) {
  const e = (raw || "body only").toLowerCase();
  if (e === "barbell" || e === "e-z curl bar") return "barbell";
  if (e === "dumbbell") return "dumbbell";
  if (e === "cable") return "cable";
  if (e === "machine") return "machine";
  if (e === "body only") return "bodyweight";
  if (e === "kettlebells") return "kettlebell";
  if (e === "bands") return "bands";
  return "other";
}

function inferLoadType(name, rawEquip) {
  const n = name.toLowerCase();
  const eq = normalizeEquipment(rawEquip);
  if (/assisted/.test(n)) return "assisted";
  if (/weighted.*(pull.?up|chin.?up|dip|push.?up|muscle.?up)/.test(n)) return "weighted_bw";
  if (eq === "bodyweight") return "bodyweight";
  if (eq === "barbell") return "barbell";
  if (eq === "dumbbell" || eq === "kettlebell") return "dumbbell";
  if (eq === "cable") return "cable";
  if (eq === "machine") return "machine";
  return "dumbbell";
}

function inferUnilateral(name) {
  const n = name.toLowerCase();
  return /(one[- ]arm|single[- ]arm|one[- ]leg|single[- ]leg|unilateral|alternating|bulgarian split|split squat|lunge|step[- ]up|single[- ]db|single[- ]dumbbell|concentration curl|kickback)/.test(
    n
  );
}

function inferMovementPattern(name, primary, force, mechanic) {
  const n = name.toLowerCase();
  if (/(walk|run|jog|sprint|bike|cycl|rowing machine|elliptical|jump rope|burpee|jumping jack|stair)/.test(n)) {
    return "cardio";
  }
  if (/(stretch|mobility|foam roll|smr|cat|cobra|yoga|release)/.test(n)) {
    return "mobility";
  }
  if (primary === "chest") {
    if (/(incline|low[- ]to[- ]high)/.test(n)) return "incline_push";
    if (/(decline|dip|high[- ]to[- ]low)/.test(n)) return "decline_push";
    if (/(fly|flye|crossover|pec deck)/.test(n)) return "chest_isolation";
    return "horizontal_push";
  }
  if (primary === "lats" || primary === "upper_back") {
    if (/(pull[- ]?up|chin[- ]?up|pulldown|pull[- ]down|pullover)/.test(n)) return "vertical_pull";
    if (/(row|t-bar|inverted)/.test(n)) return "horizontal_pull";
    if (/(shrug)/.test(n)) return "shrug";
    return force === "pull" ? "horizontal_pull" : "vertical_pull";
  }
  if (primary === "traps") return "shrug";
  if (primary === "front_delts") {
    if (/(press|push press|jerk|arnold|handstand)/.test(n)) return "vertical_push";
    if (/(raise)/.test(n)) return "shoulder_isolation";
    return "vertical_push";
  }
  if (primary === "side_delts") return "shoulder_isolation";
  if (primary === "rear_delts") return "rear_delt";
  if (primary === "biceps" || primary === "forearms") return "elbow_flexion";
  if (primary === "triceps") return "elbow_extension";
  if (primary === "quads") {
    if (/(lunge|split squat|step[- ]up|bulgarian)/.test(n)) return "lunge";
    if (/(extension|sissy)/.test(n)) return "knee_extension";
    return "squat";
  }
  if (primary === "hamstrings") {
    if (/(leg curl|hamstring curl|seated curl|lying curl|nordic)/.test(n)) return "knee_flexion";
    return "hip_hinge";
  }
  if (primary === "glutes") {
    if (/(abduct|clam|side[- ]lying)/.test(n)) return "hip_abduction";
    if (/(lunge|split squat|step[- ]up)/.test(n)) return "lunge";
    if (/(squat)/.test(n)) return "squat";
    return "hip_hinge";
  }
  if (primary === "adductors") return "hip_adduction";
  if (primary === "calves") return "calf_raise";
  if (primary === "lower_back") return "hip_hinge";
  if (primary === "abs") {
    if (/(plank|hold|carry|farmer|dead bug|bird dog|pallof|rollout)/.test(n)) return "core_stability";
    return "core_flexion";
  }
  return mechanic === "compound" ? "horizontal_push" : "core_stability";
}

function conciseCues(instructions) {
  if (!Array.isArray(instructions) || instructions.length === 0) {
    return ["Control the eccentric for 2-3 seconds and maintain a braced core."];
  }
  return instructions
    .slice(0, 3)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .map((s) => (s.length > 140 ? s.slice(0, 137) + "..." : s));
}

const CUSTOM_STAPLES = [
  {
    id: "lockin-flat-machine-chest-press",
    name: "Flat Machine Chest Press",
    primary_muscle: "chest",
    secondary_muscles: ["triceps", "front_delts"],
    movement_pattern: "horizontal_push",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    category: "strength",
    level: "beginner",
    cues: [
      "Adjust seat so handles align with mid-chest.",
      "Retract shoulder blades into the pad and press smoothly without locking elbows hard.",
      "Control the return until you feel a deep chest stretch.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-weighted-pull-up",
    name: "Weighted Pull-Up",
    primary_muscle: "lats",
    secondary_muscles: ["biceps", "upper_back", "rear_delts"],
    movement_pattern: "vertical_pull",
    load_type: "weighted_bw",
    is_unilateral: false,
    equipment: "bodyweight",
    category: "strength",
    level: "intermediate",
    cues: [
      "Hang from a dead hang with dip belt secured snugly at the hips.",
      "Drive elbows down toward your back pockets until chin clears the bar.",
      "Lower under full control with zero kipping.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-weighted-dip",
    name: "Weighted Chest Dip",
    primary_muscle: "chest",
    secondary_muscles: ["triceps", "front_delts"],
    movement_pattern: "decline_push",
    load_type: "weighted_bw",
    is_unilateral: false,
    equipment: "bodyweight",
    category: "strength",
    level: "intermediate",
    cues: [
      "Lean torso forward ~20 degrees to bias lower chest fibers.",
      "Lower until shoulders reach slightly below elbows with comfort.",
      "Press smoothly back to top without shrugging traps.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-assisted-pull-up",
    name: "Assisted Pull-Up Machine",
    primary_muscle: "lats",
    secondary_muscles: ["biceps", "upper_back"],
    movement_pattern: "vertical_pull",
    load_type: "assisted",
    is_unilateral: false,
    equipment: "machine",
    category: "strength",
    level: "beginner",
    cues: [
      "Log the counterweight stack value — lower counterweight equals more strength.",
      "Depress scapulae before bending elbows.",
      "Pause briefly at the top with chest lifted toward the bar.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-assisted-dip",
    name: "Assisted Dip Machine",
    primary_muscle: "triceps",
    secondary_muscles: ["chest", "front_delts"],
    movement_pattern: "decline_push",
    load_type: "assisted",
    is_unilateral: false,
    equipment: "machine",
    category: "strength",
    level: "beginner",
    cues: [
      "Log the counterweight stack value — lower counterweight means greater load moved.",
      "Keep elbows tucked closer to torso for triceps emphasis.",
      "Avoid excessive shoulder extension at the bottom.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-bayesian-cable-curl",
    name: "Bayesian Cable Curl",
    primary_muscle: "biceps",
    secondary_muscles: ["forearms"],
    movement_pattern: "elbow_flexion",
    load_type: "cable",
    is_unilateral: true,
    equipment: "cable",
    category: "strength",
    level: "intermediate",
    cues: [
      "Step forward of a low cable pulley so the arm trails slightly behind your torso.",
      "Keep elbow pinned behind the midline for maximum long-head stretch.",
      "Curl smoothly toward your shoulder and squeeze for 1 second.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-bulgarian-split-squat",
    name: "Bulgarian Split Squat (Dumbbell)",
    primary_muscle: "quads",
    secondary_muscles: ["glutes", "hamstrings", "adductors"],
    movement_pattern: "lunge",
    load_type: "dumbbell",
    is_unilateral: true,
    equipment: "dumbbell",
    category: "strength",
    level: "intermediate",
    cues: [
      "Rear foot elevated on bench; hold dumbbells per hand.",
      "Drop back knee toward floor with controlled tempo.",
      "Drive through the whole front foot to stand without locking the knee aggressively.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-overhead-cable-tricep-ext",
    name: "Overhead Cable Triceps Extension",
    primary_muscle: "triceps",
    secondary_muscles: [],
    movement_pattern: "elbow_extension",
    load_type: "cable",
    is_unilateral: false,
    equipment: "cable",
    category: "strength",
    level: "beginner",
    cues: [
      "Set rope at waist-to-head height facing away from the stack.",
      "Keep elbows fixed pointing up/forward and brace ribs down.",
      "Allow a deep stretch behind the head before extending fully.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-pec-deck-fly",
    name: "Pec Deck Machine Fly",
    primary_muscle: "chest",
    secondary_muscles: ["front_delts"],
    movement_pattern: "chest_isolation",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    category: "strength",
    level: "beginner",
    cues: [
      "Align handles with lower-mid chest height.",
      "Squeeze forearms together thinking of bringing biceps across the chest.",
      "Stop the stretch just before shoulder front tension spikes.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-cable-lateral-raise",
    name: "Cable Lateral Raise (Single-Arm)",
    primary_muscle: "side_delts",
    secondary_muscles: ["traps"],
    movement_pattern: "shoulder_isolation",
    load_type: "cable",
    is_unilateral: true,
    equipment: "cable",
    category: "strength",
    level: "beginner",
    cues: [
      "Set pulley at wrist height for constant tension from the bottom.",
      "Raise arm in the scapular plane (~30 degrees forward of torso).",
      "Lead with the elbow and stop at shoulder height.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-chest-supported-row",
    name: "Chest-Supported Machine Row",
    primary_muscle: "upper_back",
    secondary_muscles: ["lats", "rear_delts", "biceps"],
    movement_pattern: "horizontal_pull",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    category: "strength",
    level: "beginner",
    cues: [
      "Keep sternum glued to the chest pad to remove lower-back fatigue.",
      "Pull elbows wide for upper back or tucked for lats.",
      "Allow scapulae to protract fully on each eccentric rep.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-pendulum-squat",
    name: "Pendulum Squat",
    primary_muscle: "quads",
    secondary_muscles: ["glutes", "adductors"],
    movement_pattern: "squat",
    load_type: "machine",
    is_unilateral: false,
    equipment: "machine",
    category: "strength",
    level: "intermediate",
    cues: [
      "Place feet low-to-mid on the platform for maximal knee flexion.",
      "Maintain heel contact and control all the way to full depth.",
      "Drive smoothly through the mid-foot without bouncing off safeties.",
    ],
    is_custom: false,
  },
  {
    id: "lockin-romanian-deadlift-db",
    name: "Dumbbell Romanian Deadlift",
    primary_muscle: "hamstrings",
    secondary_muscles: ["glutes", "lower_back", "forearms"],
    movement_pattern: "hip_hinge",
    load_type: "dumbbell",
    is_unilateral: false,
    equipment: "dumbbell",
    category: "strength",
    level: "beginner",
    cues: [
      "Soft knee bend, push hips straight back keeping dumbbells grazing thighs.",
      "Stop when hips stop moving backward (mid-shin stretch).",
      "Squeeze glutes to finish tall without hyperextending the spine.",
    ],
    is_custom: false,
  },
];

async function main() {
  console.log("Fetching open-source free-exercise-db...");
  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching exercises`);
  const rawList = await res.json();

  const seenIds = new Set();
  const seenNames = new Set();
  const output = [];

  for (const staple of CUSTOM_STAPLES) {
    seenIds.add(staple.id);
    seenNames.add(staple.name.toLowerCase());
    output.push(staple);
  }

  for (const raw of rawList) {
    const id = String(raw.id || raw.name).toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const nameKey = String(raw.name).toLowerCase().trim();
    if (seenIds.has(id) || seenNames.has(nameKey)) continue;
    seenIds.add(id);
    seenNames.add(nameKey);

    const rawPrimary = (raw.primaryMuscles && raw.primaryMuscles[0]) || "abdominals";
    const primary_muscle = refinePrimaryMuscle(raw.name, rawPrimary);
    const secondary_muscles = Array.from(
      new Set(
        (raw.secondaryMuscles || [])
          .map((m) => MUSCLE_MAP[m] || null)
          .filter((m) => m && m !== primary_muscle)
      )
    );

    output.push({
      id,
      name: raw.name.trim(),
      primary_muscle,
      secondary_muscles,
      movement_pattern: inferMovementPattern(raw.name, primary_muscle, raw.force, raw.mechanic),
      load_type: inferLoadType(raw.name, raw.equipment),
      is_unilateral: inferUnilateral(raw.name),
      equipment: normalizeEquipment(raw.equipment),
      category: raw.category || "strength",
      level: raw.level || "intermediate",
      cues: conciseCues(raw.instructions),
      is_custom: false,
    });
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(output), "utf8");
  console.log(`Wrote ${output.length} exercises to ${OUT_PATH} (${(fs.statSync(OUT_PATH).size / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
