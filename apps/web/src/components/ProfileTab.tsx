"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  Cloud,
  Download,
  EyeOff,
  Lock,
  LogOut,
  PauseCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { deleteCloudAccount } from "@/lib/ai-client";
import { toLogicalDate } from "@/lib/date";
import {
  clearCloudSession,
  type CloudUser,
} from "@/lib/cloud-auth";
import {
  exportEncryptedVaultBackup,
  restoreEncryptedVaultBackup,
} from "@/lib/crypto-vault";
import { db } from "@/lib/db";
import {
  exportAllLogsJson,
  exportWorkoutsCsv,
  wipeLocalDatabase,
} from "@/lib/export-data";
import { flushSyncQueue } from "@/lib/sync";
import { calculateInitialTargets } from "@/lib/tdee-engine";
import { displayToKg, kgToDisplay } from "@/lib/units";
import type { DietType, GoalType, UserProfile } from "@/types/db";

interface ProfileTabProps {
  profile: UserProfile;
  cloudUser: CloudUser | null;
  authExpired: boolean;
  pendingSyncCount: number;
  encryptedPhotoCount: number;
  weeklyWorkoutsDone: number;
  weeklyGoalStreak: number;
  latestBodyWeightKg?: number;
  onCloudUserChange: (u: CloudUser | null) => void;
  onOpenSettings: () => void;
  onStatusMessage: (msg: string) => void;
}

const GOAL_RATE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: -0.75, label: "Fast cut (−0.75% / week)" },
  { value: -0.5, label: "Moderate cut (−0.5% / week)" },
  { value: -0.25, label: "Slow cut (−0.25% / week)" },
  { value: 0, label: "Maintain (0% / week)" },
  { value: 0.25, label: "Lean gain (+0.25% / week)" },
  { value: 0.5, label: "Standard gain (+0.5% / week)" },
];

export function ProfileTab({
  profile,
  cloudUser,
  authExpired,
  pendingSyncCount,
  encryptedPhotoCount,
  weeklyWorkoutsDone,
  weeklyGoalStreak,
  latestBodyWeightKg = 75,
  onCloudUserChange,
  onOpenSettings,
  onStatusMessage,
}: ProfileTabProps) {
  const [passphrase, setPassphrase] = useState("");
  const [allergyInput, setAllergyInput] = useState((profile.allergies ?? []).join(", "));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  // Editable nutrition calculation inputs
  const [heightInput, setHeightInput] = useState(String(profile.height_cm || 175));
  const [ageInput, setAgeInput] = useState(String(profile.age || 25));
  const [weightInput, setWeightInput] = useState(String(kgToDisplay(latestBodyWeightKg, profile.unit_system)));
  const [sexInput, setSexInput] = useState<"male" | "female">(profile.sex === "female" ? "female" : "male");
  const [activityInput, setActivityInput] = useState<UserProfile["activity_level"]>(profile.activity_level);
  const [goalRateInput, setGoalRateInput] = useState<number>(
    profile.goal_rate_pct ??
      (profile.goal_type === "cut" ? -0.5 : profile.goal_type === "lean_bulk" ? 0.25 : 0)
  );

  const previewCalc = calculateInitialTargets({
    sex: sexInput,
    age: Math.max(13, Math.min(100, Number(ageInput) || 25)),
    height_cm: Math.max(120, Math.min(230, Number(heightInput) || 175)),
    weight_kg: Math.max(30, displayToKg(Number(weightInput) || 75, profile.unit_system)),
    activity_level: activityInput,
    goal_type: profile.goal_type,
    goal_rate_pct: goalRateInput,
  });

  const handleSaveBodyStats = async () => {
    const safeAge = Math.max(13, Math.min(100, Math.round(Number(ageInput) || 25)));
    const safeHeight = Math.max(120, Math.min(230, Math.round(Number(heightInput) || 175)));
    await updateProfile({
      sex: sexInput,
      age: safeAge,
      height_cm: safeHeight,
      activity_level: activityInput,
      goal_rate_pct: goalRateInput,
      kcal_target: previewCalc.kcal_target,
      protein_g: previewCalc.protein_g,
      carbs_g: previewCalc.carbs_g,
      fat_g: previewCalc.fat_g,
      adaptive_window_start: toLogicalDate(),
    });
    onStatusMessage(`Saved stats & updated daily target to ${previewCalc.kcal_target} kcal.`);
  };

  const daysSinceExport = profile.last_vault_export_at
    ? Math.floor((Date.now() - Date.parse(profile.last_vault_export_at)) / 86_400_000)
    : null;
  const needsVaultReminder =
    encryptedPhotoCount > 0 && (daysSinceExport === null || daysSinceExport >= 30);

  const updateProfile = async (patch: Partial<UserProfile>) => {
    const now = new Date().toISOString();
    await db.users_profile.update(profile.id, {
      ...patch,
      sync_status: "pending",
      updated_at: now,
    });
  };

  const handleGoalChange = async (nextGoal: GoalType) => {
    if (nextGoal === profile.goal_type) return;
    // Automatically reset the 7-day adaptive evaluation window when goal_type changes mid-week!
    await updateProfile({
      goal_type: nextGoal,
      adaptive_window_start: toLogicalDate(),
    });
    onStatusMessage(`Switched to ${nextGoal.replace("_", " ")} — weekly calorie check-in reset.`);
  };

  const handleExportVault = async () => {
    try {
      setBusy(true);
      const { blob, count } = await exportEncryptedVaultBackup(passphrase);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `lockin-vault-${new Date().toISOString().slice(0, 10)}.lockin`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      await updateProfile({ last_vault_export_at: new Date().toISOString() });
      setPassphrase("");
      onStatusMessage(`Exported ${count} encrypted photo${count === 1 ? "" : "s"} to .lockin vault.`);
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Vault export failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreVault = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (passphrase.trim().length < 6) {
        onStatusMessage("Enter your backup passphrase above before restoring.");
        return;
      }
      setBusy(true);
      const text = await file.text();
      const count = await restoreEncryptedVaultBackup(text, passphrase);
      setPassphrase("");
      onStatusMessage(`Restored ${count} encrypted progress photo${count === 1 ? "" : "s"}.`);
    } catch {
      onStatusMessage("Wrong passphrase or invalid .lockin backup file.");
    } finally {
      setBusy(false);
      if (restoreInputRef.current) restoreInputRef.current.value = "";
    }
  };

  const handleDeleteAll = async () => {
    try {
      setBusy(true);
      if (cloudUser) {
        await deleteCloudAccount().catch(() => {});
        clearCloudSession();
        onCloudUserChange(null);
      }
      await wipeLocalDatabase();
      window.location.reload();
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Could not delete account.");
      setBusy(false);
    }
  };

  return (
    <div className="px-4 pt-safe pb-nav-safe max-w-lg mx-auto space-y-4">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Profile</h1>
          <p className="text-xs text-[var(--ink-3)]">
            {cloudUser ? `@${cloudUser.username}` : "Local-First Athlete"} · {profile.goal_type.replace("_", " ")}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-3 py-2 rounded-xl glass-pill text-xs font-semibold flex items-center gap-1.5"
        >
          <Settings className="w-3.5 h-3.5 text-[var(--ink)]" />
          Settings
        </button>
      </header>

      {/* Weekly Goal Streak & Pause Mode */}
      <section className="p-4 rounded-2xl glass-card space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold text-[var(--ink)] uppercase tracking-wider">Weekly Goal Streak</div>
            <div className="text-2xl font-black tabular-nums mt-0.5">
              {weeklyGoalStreak} <span className="text-sm font-medium text-[var(--ink-2)]">weeks</span>
            </div>
            <div className="text-xs text-[var(--ink-3)] tabular-nums">
              {weeklyWorkoutsDone} / {profile.weekly_goal_workouts ?? 4} workouts this week
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {[3, 4, 5, 6].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => void updateProfile({ weekly_goal_workouts: n })}
                className={`w-8 h-8 rounded-lg text-xs font-bold tabular-nums border ${
                  (profile.weekly_goal_workouts ?? 4) === n
                    ? "btn-accent border-transparent"
                    : "glass-pill text-[var(--ink-2)]"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void updateProfile({ pause_mode: !profile.pause_mode })}
          className={`w-full p-3 rounded-xl border flex items-center justify-between text-xs font-semibold transition ${
            profile.pause_mode
              ? "bg-[var(--amber-bg)] border-[var(--amber)]/40 text-[var(--amber)]"
              : "glass-pill text-[var(--ink-2)]"
          }`}
        >
          <span className="flex items-center gap-2">
            <PauseCircle className="w-4 h-4" />
            Pause / Sick Mode (freezes streaks &amp; calorie check-ins)
          </span>
          <span className="font-bold">{profile.pause_mode ? "ON" : "OFF"}</span>
        </button>
      </section>

      {/* Goal & Display Preferences */}
      <section className="p-4 rounded-2xl glass-card space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-[var(--ink-3)]">Goal &amp; Display</div>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              ["cut", "Cut"],
              ["recomp", "Recomp"],
              ["lean_bulk", "Bulk"],
              ["maintain", "Maintain"],
            ] as const
          ).map(([g, label]) => (
            <button
              key={g}
              type="button"
              onClick={() => void handleGoalChange(g)}
              className={`py-2 rounded-xl text-xs font-bold border ${
                profile.goal_type === g ? "btn-electric border-transparent" : "glass-pill text-[var(--ink-2)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void updateProfile({ hide_exact_calories: !profile.hide_exact_calories })}
          className="w-full p-3 rounded-xl glass-pill flex items-center justify-between text-xs font-semibold"
        >
          <span className="flex items-center gap-2">
            <EyeOff className="w-4 h-4 text-[var(--ink)]" />
            Hide Exact Calories (Protein + Habits Only)
          </span>
          <span className={profile.hide_exact_calories ? "text-[var(--ink)] font-bold" : "text-[var(--ink-3)]"}>
            {profile.hide_exact_calories ? "ON" : "OFF"}
          </span>
        </button>
      </section>

      {/* Body Stats, Activity Level & Goal Rate (used for calorie & macro calculations) */}
      <section className="p-4 rounded-2xl glass-card space-y-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--ink-3)]">
            Body Stats &amp; Pace
          </div>
          <p className="text-[11px] text-[var(--ink-3)] mt-0.5">
            Used to calculate your daily calories, protein, and strength ranks.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div>
            <label className="block text-[10px] text-[var(--ink-3)] mb-1">Height (cm)</label>
            <input
              type="number"
              inputMode="numeric"
              value={heightInput}
              onChange={(e) => setHeightInput(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl ui-input text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[var(--ink-3)] mb-1">Age</label>
            <input
              type="number"
              inputMode="numeric"
              value={ageInput}
              onChange={(e) => setAgeInput(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl ui-input text-xs font-semibold"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[var(--ink-3)] mb-1">Weight ({profile.unit_system})</label>
            <input
              type="number"
              inputMode="decimal"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              className="w-full px-2.5 py-2 rounded-xl ui-input text-xs font-semibold"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] text-[var(--ink-3)] mb-1">Sex (for benchmarks)</label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl ui-subtle">
              {(["male", "female"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSexInput(s)}
                  className={`py-1.5 rounded-lg text-[11px] font-semibold capitalize ${
                    sexInput === s ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]" : "text-[var(--ink-3)]"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[10px] text-[var(--ink-3)] mb-1">Activity level</label>
            <select
              value={activityInput}
              onChange={(e) => setActivityInput(e.target.value as UserProfile["activity_level"])}
              className="w-full px-2.5 py-2 rounded-xl ui-input text-[11px] font-medium"
            >
              <option value="sedentary">Sedentary (desk job)</option>
              <option value="light">Light (2–3 workouts/wk)</option>
              <option value="moderate">Moderate (4–5 workouts/wk)</option>
              <option value="active">Active (6 workouts + steps)</option>
              <option value="athlete">Athlete (very active)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-[10px] text-[var(--ink-3)] mb-1">Weekly goal pace</label>
          <select
            value={goalRateInput}
            onChange={(e) => setGoalRateInput(Number(e.target.value))}
            className="w-full px-2.5 py-2 rounded-xl ui-input text-xs font-medium"
          >
            {GOAL_RATE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="p-3 rounded-xl ui-subtle flex items-center justify-between gap-2 text-xs tabular-nums">
          <div>
            <div className="text-[10px] text-[var(--ink-3)]">Suggested daily target</div>
            <div className="font-bold text-[var(--ink)]">
              {previewCalc.kcal_target.toLocaleString()} kcal · {previewCalc.protein_g}g P · {previewCalc.carbs_g}g C · {previewCalc.fat_g}g F
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveBodyStats()}
            className="shrink-0 px-3 py-2 rounded-lg btn-electric text-xs font-semibold"
          >
            Apply
          </button>
        </div>
      </section>

      {/* Diet & Allergies */}
      <section className="p-4 rounded-2xl glass-card space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-[var(--ink-3)]">Dietary Preferences</div>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              ["non_veg", "Non-Veg"],
              ["eggetarian", "Egg"],
              ["veg", "Veg"],
              ["vegan", "Vegan"],
            ] as Array<[DietType, string]>
          ).map(([dt, label]) => (
            <button
              key={dt}
              type="button"
              onClick={() => void updateProfile({ diet_type: dt })}
              className={`py-2 rounded-xl text-[11px] font-bold border ${
                (profile.diet_type ?? "non_veg") === dt
                  ? "btn-accent border-transparent"
                  : "glass-pill text-[var(--ink-2)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={allergyInput}
            onChange={(e) => setAllergyInput(e.target.value)}
            placeholder="Allergies (e.g. peanuts, lactose, gluten)"
            className="flex-1 px-3 py-2 rounded-xl glass-pill text-xs text-[var(--ink)] placeholder-[var(--ink-3)]"
          />
          <button
            type="button"
            onClick={() => {
              const list = allergyInput
                .split(",")
                .map((x) => x.trim())
                .filter(Boolean);
              void updateProfile({ allergies: list });
              onStatusMessage("Saved allergies.");
            }}
            className="px-3.5 rounded-xl btn-electric text-xs font-bold"
          >
            Save
          </button>
        </div>
      </section>

      {/* Cloud Sync Status (Offline JWT Safe!) */}
      <section className="p-4 rounded-2xl glass-card space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ink-3)]">
            <Cloud className="w-4 h-4 text-[var(--ink)]" />
            Account & Backup
          </div>
          <span className="text-[11px] text-[var(--ink-3)] tabular-nums">{pendingSyncCount} pending</span>
        </div>

        {authExpired && (
          <div className="p-2.5 rounded-xl bg-[var(--amber-bg)] border border-[var(--amber)]/35 text-xs text-[var(--amber)]">
            Cloud session expired — local logging continues safely. Re-sign in via Settings whenever you&apos;re online.
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await flushSyncQueue();
              if (res.authExpired) onStatusMessage("Session expired — re-sign in to sync.");
              else if (res.error) onStatusMessage(`Sync pending (${res.error}).`);
              else onStatusMessage(`Synced: ${res.pushed} pushed, ${res.pulled} pulled.`);
            }}
            className="flex-1 py-2.5 rounded-xl glass-pill text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Now
          </button>
          {cloudUser && (
            <button
              type="button"
              onClick={() => {
                clearCloudSession();
                onCloudUserChange(null);
                onStatusMessage("Signed out — local data kept safe on-device.");
              }}
              className="px-4 py-2.5 rounded-xl glass-pill text-xs font-semibold flex items-center gap-1.5 text-[var(--ink-2)]"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          )}
        </div>
      </section>

      {/* Encrypted Vault (.lockin) Backup & Restore */}
      <section className="p-4 rounded-2xl glass-card space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ink-3)]">
            <Lock className="w-4 h-4 text-[var(--accent)]" />
            Private Photo Backup
          </span>
          <span className="text-[11px] text-[var(--ink-3)] tabular-nums">{encryptedPhotoCount} photos</span>
        </div>

        {needsVaultReminder && (
          <div className="p-2.5 rounded-xl bg-[var(--amber-bg)] border border-[var(--amber)]/35 text-[11px] text-[var(--amber)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Monthly reminder: export a .lockin backup so browser resets or phone upgrades never erase your progress photos.
          </div>
        )}

        <input
          type="password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          placeholder="Vault backup passphrase (min 6 chars)"
          className="w-full px-3 py-2 rounded-xl glass-pill text-xs text-[var(--ink)] placeholder-[var(--ink-3)]"
        />
        <input
          ref={restoreInputRef}
          type="file"
          accept=".lockin,application/octet-stream,application/json"
          className="hidden"
          onChange={(e) => void handleRestoreVault(e.target.files?.[0])}
        />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportVault()}
            className="py-2.5 rounded-xl btn-electric text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export Vault
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => restoreInputRef.current?.click()}
            className="py-2.5 rounded-xl glass-pill text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            Restore .lockin
          </button>
        </div>
      </section>

      {/* Export All Logs & Delete Account */}
      <section className="p-4 rounded-2xl glass-card space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--ink-3)]">
          <ShieldCheck className="w-4 h-4 text-[var(--ink)]" />
          Data Ownership
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void exportWorkoutsCsv().then(() => onStatusMessage("Exported CSV."))}
            className="py-2.5 rounded-xl glass-pill text-xs font-semibold"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void exportAllLogsJson().then(() => onStatusMessage("Exported JSON."))}
            className="py-2.5 rounded-xl glass-pill text-xs font-semibold"
          >
            Export All JSON
          </button>
        </div>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="w-full py-2.5 rounded-xl border border-[var(--red)]/35 text-[var(--red)] text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Account &amp; Cloud Data
          </button>
        ) : (
          <div className="p-3 rounded-xl bg-[var(--red-bg)] border border-[var(--red)]/40 space-y-2">
            <p className="text-xs text-[var(--ink)] font-semibold">
              Permanently delete local logs and cloud backup cloud data? Export JSON first if needed.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="py-2 rounded-lg glass-pill text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteAll()}
                className="py-2 rounded-lg bg-[var(--red)] text-white text-xs font-bold"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
