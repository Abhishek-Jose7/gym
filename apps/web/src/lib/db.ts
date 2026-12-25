import Dexie, { type EntityTable } from "dexie";
import type {
  BodyMetric,
  CachedFoodRecord,
  EncryptedPhotoRecord,
  Exercise,
  LocalBlobRecord,
  MealItem,
  MealLog,
  Routine,
  UserProfile,
  VaultKeyRecord,
  WorkoutSession,
  WorkoutSet,
} from "@/types/db";
import { createDefaultProfile, createStarterRoutines, DEFAULT_LOCAL_USER_ID } from "./defaults";
import { fetchWithTimeout } from "./fetch-utils";

class LockinDatabase extends Dexie {
  users_profile!: EntityTable<UserProfile, "id">;
  exercises!: EntityTable<Exercise, "id">;
  routines!: EntityTable<Routine, "id">;
  workout_sessions!: EntityTable<WorkoutSession, "id">;
  workout_sets!: EntityTable<WorkoutSet, "id">;
  meal_logs!: EntityTable<MealLog, "id">;
  meal_items!: EntityTable<MealItem, "id">;
  body_metrics!: EntityTable<BodyMetric, "id">;
  food_cache!: EntityTable<CachedFoodRecord, "id">;
  local_blobs!: EntityTable<LocalBlobRecord, "key">;
  encrypted_photos!: EntityTable<EncryptedPhotoRecord, "key">;
  vault_keys!: EntityTable<VaultKeyRecord, "id">;

  constructor() {
    super("lockin_pwa_v2");
    this.version(1).stores({
      users_profile: "id, sync_status, updated_at",
      exercises: "id, name, primary_muscle, equipment, movement_pattern, is_custom, sync_status",
      routines: "id, user_id, split_name, day_of_week, sync_status, updated_at, deleted_at",
      workout_sessions: "id, user_id, routine_id, status, started_at, sync_status, updated_at, deleted_at",
      workout_sets: "id, session_id, exercise_id, set_order, completed_at, sync_status, updated_at, deleted_at",
      meal_logs: "id, user_id, logical_date, meal_slot, is_saved_staple, source, sync_status, updated_at, deleted_at",
      meal_items: "id, meal_log_id, is_hidden_calorie, sync_status, deleted_at",
      body_metrics: "id, user_id, &logical_date, sync_status, updated_at, deleted_at",
      food_cache: "id, barcode, name, source, cached_at",
      local_blobs: "key, created_at",
      encrypted_photos: "key, logical_date, created_at",
      vault_keys: "id",
    });
  }
}

export const db = new LockinDatabase();

let initPromise: Promise<void> | null = null;

/**
 * Requests durable IndexedDB persistence (mitigates iOS/Android storage eviction)
 * and seeds the bundled 900+ ExerciseDB records + starter profile/routines once.
 */
export function ensureDatabaseSeeded(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        await navigator.storage.persist().catch(() => false);
      }
    } catch {
      // Non-fatal
    }

    // 1. Seed bundled ExerciseDB library (910 exercises) once
    const existingExCount = await db.exercises.count();
    if (existingExCount < 100) {
      try {
        const res = await fetchWithTimeout("/data/exercises.json", {}, 10_000);
        if (res.ok) {
          const data = (await res.json()) as Exercise[];
          if (Array.isArray(data) && data.length > 0) {
            await db.exercises.bulkPut(data);
          }
        }
      } catch (err) {
        console.warn("Could not seed exercises.json:", err);
      }
    }

    // 2. Ensure default local profile exists
    const profileCount = await db.users_profile.count();
    let userId = DEFAULT_LOCAL_USER_ID;
    if (profileCount === 0) {
      const profile = createDefaultProfile(DEFAULT_LOCAL_USER_ID);
      await db.users_profile.put(profile);
    } else {
      const first = await db.users_profile.toCollection().first();
      if (first) userId = first.id;
    }

    // 3. Seed starter splits (PPL, Upper/Lower, Full Body) referencing actual bundled exercises
    const routineCount = await db.routines.count();
    if (routineCount === 0) {
      const starters = createStarterRoutines(userId);
      // Resolve fallback IDs gracefully in case an exercise ID differs slightly
      const allEx = await db.exercises.toArray();
      const byId = new Set(allEx.map((e) => e.id));
      const byName = new Map(allEx.map((e) => [e.name.toLowerCase(), e]));

      const normalized = starters.map((r) => ({
        ...r,
        exercise_order: r.exercise_order
          .map((item) => {
            if (byId.has(item.exercise_id)) return item;
            const match =
              byName.get(item.exercise_name.toLowerCase()) ||
              allEx.find((e) =>
                e.name.toLowerCase().includes(item.exercise_name.toLowerCase().split(" ")[0])
              );
            return match
              ? { ...item, exercise_id: match.id, exercise_name: match.name }
              : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null),
      }));

      await db.routines.bulkPut(normalized);
      const firstRoutine = normalized[0];
      if (firstRoutine) {
        await db.users_profile.update(userId, { active_split_id: firstRoutine.id });
      }
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export async function getActiveUserId(): Promise<string> {
  const first = await db.users_profile.toCollection().first();
  return first?.id ?? DEFAULT_LOCAL_USER_ID;
}
