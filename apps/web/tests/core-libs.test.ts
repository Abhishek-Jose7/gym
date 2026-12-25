import { describe, expect, it } from "vitest";
import { calculatePlates } from "../src/lib/plates";
import {
  displayToKg,
  effectiveLoadKg,
  estimate1RM,
  kgToDisplay,
} from "../src/lib/units";
import { detectSetPr } from "../src/lib/pr";
import { computeMuscleRecovery } from "../src/lib/recovery";
import {
  decryptBytesAesGcm,
  encryptBytesAesGcm,
  generateVaultKey,
} from "../src/lib/crypto-vault";
import { isLateNightWindow } from "../src/lib/date";
import { TOPOLOGICAL_SYNC_ORDER, sanitizeForCloud } from "../src/lib/sync";
import { uuidv7 } from "../src/lib/uuid";
import type { Exercise, WorkoutSet } from "../src/types/db";

describe("Units, Effective Load, Plates & 1RM", () => {
  it("rounds kg (0.5) and lb (1.0) cleanly without ugly decimals", () => {
    expect(kgToDisplay(60, "lb")).toBe(132);
    expect(kgToDisplay(60.26, "kg")).toBe(60.5);
    const back = displayToKg(135, "lb");
    expect(kgToDisplay(back, "lb")).toBe(135);
  });

  it("handles bodyweight, weighted_bw, and inverse assisted loads", () => {
    expect(effectiveLoadKg("bodyweight", 0, 0, 80)).toBe(80);
    expect(effectiveLoadKg("weighted_bw", 0, 20, 80)).toBe(100);
    // Less counterweight = stronger effective load!
    expect(effectiveLoadKg("assisted", 15, 0, 80)).toBeGreaterThan(
      effectiveLoadKg("assisted", 30, 0, 80)
    );
  });

  it("calculates Epley 1RM and barbell plates in kg and lb", () => {
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 10)).toBeCloseTo(133.3, 1);

    const metric = calculatePlates(100, "kg", 20);
    expect(metric.perSide).toEqual([{ plate: 25, count: 1 }, { plate: 15, count: 1 }]);
    expect(metric.achievedWeight).toBe(100);

    const imperial = calculatePlates(225, "lb", 45);
    expect(imperial.perSide).toEqual([{ plate: 45, count: 2 }]);
    expect(imperial.achievedWeight).toBe(225);
  });
});

describe("PR Detection, Recovery Readiness, Crypto Vault, Sync & Date", () => {
  const ex: Exercise = {
    id: "dip",
    name: "Assisted Dip",
    primary_muscle: "triceps",
    secondary_muscles: ["chest"],
    movement_pattern: "decline_push",
    load_type: "assisted",
    is_unilateral: false,
    equipment: "machine",
    cues: [],
    is_custom: false,
  };

  it("detects PR inversely for assisted exercises and ignores warm-ups/deloads", () => {
    const prior: WorkoutSet[] = [
      {
        id: "p1",
        user_id: "u1",
        session_id: "s0",
        exercise_id: "dip",
        exercise_name: "Assisted Dip",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 30, // 30kg assist -> 50kg effective at 80kg BW
        added_weight_kg: 0,
        reps: 8,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: new Date().toISOString(),
        sync_status: "synced",
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
    ];
    // Lower counterweight (20kg assist -> 60kg effective) = Weight PR!
    const better = detectSetPr({
      currentSet: { exercise_id: "dip", weight_kg: 20, added_weight_kg: 0, reps: 8, set_type: "N" },
      historicalSets: prior,
      loadType: "assisted",
      bodyWeightKg: 80,
      deloadMode: false,
    });
    expect(better.isPr).toBe(true);
    expect(better.prTypes).toContain("weight");

    // Warm-up or deload excluded
    expect(
      detectSetPr({
        currentSet: { exercise_id: "dip", weight_kg: 10, added_weight_kg: 0, reps: 10, set_type: "W" },
        historicalSets: prior,
        loadType: "assisted",
        bodyWeightKg: 80,
        deloadMode: false,
      }).isPr
    ).toBe(false);
  });

  it("computes effective 7-day sets (primary=1.0, secondary=0.5) and recovery readiness", () => {
    const now = Date.now();
    const sets: WorkoutSet[] = [
      {
        id: "s1",
        user_id: "u1",
        session_id: "sess",
        exercise_id: "dip",
        exercise_name: "Assisted Dip",
        superset_group_id: null,
        set_order: 1,
        weight_kg: 20,
        added_weight_kg: 0,
        reps: 10,
        rir: 1,
        rpe: 9,
        set_type: "N",
        is_pr: false,
        pr_types: [],
        completed_at: new Date(now - 3600_000).toISOString(),
        sync_status: "pending",
        updated_at: new Date(now).toISOString(),
        deleted_at: null,
      },
    ];
    const rec = computeMuscleRecovery(sets, [ex], now);
    expect(rec.triceps.weeklyEffectiveSets).toBe(1.0);
    expect(rec.chest.weeklyEffectiveSets).toBe(0.5);
    expect(rec.triceps.readinessPct).toBeLessThan(rec.chest.readinessPct);
  });

  it("encrypts and decrypts bytes cleanly via Web Crypto AES-GCM", async () => {
    const key = await generateVaultKey();
    const original = new TextEncoder().encode("private-progress-photo-bytes");
    const enc = await encryptBytesAesGcm(key, original);
    expect(enc.ciphertextB64).not.toEqual(Buffer.from(original).toString("base64"));
    const decrypted = await decryptBytesAesGcm(key, enc.ivB64, enc.ciphertextB64);
    expect(new TextDecoder().decode(decrypted)).toBe("private-progress-photo-bytes");
  });

  it("keeps topological sync order and strips strictly local-only fields", () => {
    expect(TOPOLOGICAL_SYNC_ORDER.indexOf("workout_sessions")).toBeLessThan(
      TOPOLOGICAL_SYNC_ORDER.indexOf("workout_sets")
    );
    expect(TOPOLOGICAL_SYNC_ORDER.indexOf("meal_logs")).toBeLessThan(
      TOPOLOGICAL_SYNC_ORDER.indexOf("meal_items")
    );
    const cleaned = sanitizeForCloud(
      "body_metrics",
      { id: "b1", logical_date: "2026-06-01", weight_kg: 80, encrypted_photo_key: "secret", sync_status: "pending" },
      "auth-123"
    );
    expect(cleaned.encrypted_photo_key).toBeUndefined();
    expect(cleaned.sync_status).toBeUndefined();
    expect(cleaned.user_id).toBe("auth-123");
  });

  it("generates monotonic UUIDv7 and detects 00:00–03:59 late-night logging window", () => {
    const a = uuidv7(1700000000000);
    const b = uuidv7(1700000001000);
    expect(a[14]).toBe("7");
    expect(b > a).toBe(true);
    expect(isLateNightWindow(new Date(2026, 5, 15, 0, 30))).toBe(true);
    expect(isLateNightWindow(new Date(2026, 5, 15, 3, 59))).toBe(true);
    expect(isLateNightWindow(new Date(2026, 5, 15, 4, 0))).toBe(false);
  });
});
