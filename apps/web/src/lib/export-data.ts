import { db } from "./db";

function triggerDownload(filename: string, content: string | Blob, mime = "application/json") {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportAllLogsJson(): Promise<void> {
  const [profile, routines, sessions, sets, meals, mealItems, bodyMetrics, customEx] =
    await Promise.all([
      db.users_profile.toArray(),
      db.routines.toArray(),
      db.workout_sessions.toArray(),
      db.workout_sets.toArray(),
      db.meal_logs.toArray(),
      db.meal_items.toArray(),
      db.body_metrics.toArray(),
      db.exercises.filter((e) => e.is_custom).toArray(),
    ]);

  const dump = {
    app: "LOCKIN",
    exported_at: new Date().toISOString(),
    profile,
    routines,
    workout_sessions: sessions,
    workout_sets: sets,
    meal_logs: meals,
    meal_items: mealItems,
    body_metrics: bodyMetrics,
    custom_exercises: customEx,
  };
  triggerDownload(`lockin-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(dump, null, 2));
}

function csvEsc(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportWorkoutsCsv(): Promise<void> {
  const [sessions, sets] = await Promise.all([
    db.workout_sessions.filter((s) => !s.deleted_at).toArray(),
    db.workout_sets.filter((s) => !s.deleted_at).toArray(),
  ]);
  const sMap = new Map(sessions.map((s) => [s.id, s]));
  const header = "date,session,exercise,set_order,weight_kg,added_weight_kg,reps,duration_sec,set_type,spotted,is_pr";
  const rows = sets
    .sort((a, b) => (a.completed_at ?? "").localeCompare(b.completed_at ?? ""))
    .map((r) => {
      const sess = sMap.get(r.session_id);
      return [
        csvEsc(sess?.ended_at ?? r.completed_at ?? sess?.started_at ?? ""),
        csvEsc(sess?.split_day_name ?? ""),
        csvEsc(r.exercise_name),
        r.set_order,
        r.weight_kg,
        r.added_weight_kg,
        r.reps,
        r.duration_sec ?? "",
        r.set_type,
        r.is_spotted ? "true" : "false",
        r.is_pr ? "true" : "false",
      ].join(",");
    });
  triggerDownload(
    `lockin-workouts-${new Date().toISOString().slice(0, 10)}.csv`,
    [header, ...rows].join("\n"),
    "text/csv"
  );
}

export async function wipeLocalDatabase(): Promise<void> {
  await Promise.all([
    db.users_profile.clear(),
    db.routines.clear(),
    db.workout_sessions.clear(),
    db.workout_sets.clear(),
    db.meal_logs.clear(),
    db.meal_items.clear(),
    db.body_metrics.clear(),
    db.encrypted_photos.clear(),
    db.local_blobs.clear(),
    db.vault_keys.clear(),
  ]);
  window.localStorage.removeItem("lockin_last_pull_iso");
}

/**
 * Wipes all workout, meal, split, metric, and photo data while keeping the user signed in,
 * then resets onboarding_complete to false so they restart from Step 1 cleanly.
 */
export async function resetAllDataKeepAccount(userId: string): Promise<void> {
  const now = new Date().toISOString();
  await Promise.all([
    db.routines.clear(),
    db.workout_sessions.clear(),
    db.workout_sets.clear(),
    db.meal_logs.clear(),
    db.meal_items.clear(),
    db.body_metrics.clear(),
    db.encrypted_photos.clear(),
    db.local_blobs.clear(),
    db.users_profile.update(userId, {
      onboarding_complete: false,
      active_split_id: null,
      exercise_notes: {},
      sync_status: "pending",
      updated_at: now,
    }),
  ]);
  window.localStorage.removeItem("lockin_last_pull_iso");
}
