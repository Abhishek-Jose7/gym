"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  Cloud,
  Download,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  Sun,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { resetCloudAccountData } from "@/lib/ai-client";
import { importBestSetsFromCsv } from "@/lib/calibration";
import {
  clearCloudSession,
  isCloudApiConfigured,
  isOwnerAccount,
  loginCloudAccount,
  loginWithGoogleCredential,
  registerCloudAccount,
  type CloudUser,
} from "@/lib/cloud-auth";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { toLogicalDate } from "@/lib/date";
import { db } from "@/lib/db";
import { exportAllLogsJson, resetAllDataKeepAccount } from "@/lib/export-data";
import {
  getExistingPushSubscription,
  isWebPushSupported,
  subscribeDeviceToPush,
  syncPushPreferencesIfSubscribed,
  unsubscribeDeviceFromPush,
} from "@/lib/push-client";
import { getEffectiveMealTimes } from "@/lib/reminders";
import { flushSyncQueue } from "@/lib/sync";
import { applyTheme, getStoredTheme, type AppTheme } from "@/lib/theme";
import type { GoalType, UnitSystem, UserProfile } from "@/types/db";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  cloudUser: CloudUser | null;
  onCloudUserChange: (user: CloudUser | null) => void;
  pendingSyncCount: number;
  onStatusMessage: (msg: string) => void;
  onOpenInstallPrompt?: () => void;
}

const EQUIPMENT = ["barbell", "dumbbell", "cable", "machine", "bodyweight", "kettlebell", "bands"];

export function SettingsDrawer({
  open,
  onClose,
  profile,
  cloudUser,
  onCloudUserChange,
  pendingSyncCount,
  onStatusMessage,
  onOpenInstallPrompt,
}: SettingsDrawerProps) {
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());
  const [newInjury, setNewInjury] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [emailOrUser, setEmailOrUser] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const csvRef = useRef<HTMLInputElement>(null);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "off"
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void getExistingPushSubscription().then((s) => setPushSubscribed(Boolean(s)));
  }, [open]);

  if (!open) return null;

  const updateProfile = async (patch: Partial<UserProfile>) => {
    const next: UserProfile = {
      ...profile,
      ...patch,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    };
    await db.users_profile.update(profile.id, {
      ...patch,
      sync_status: "pending",
      updated_at: next.updated_at,
    });
    if (
      "meal_times" in patch ||
      "meal_reminders_enabled" in patch ||
      "water_reminders_enabled" in patch ||
      "water_goal_ml" in patch
    ) {
      void syncPushPreferencesIfSubscribed(next);
    }
  };

  const handleSetTheme = (next: AppTheme) => {
    setTheme(next);
    applyTheme(next);
  };

  const handleEnableNotifications = async () => {
    if (!("Notification" in window)) {
      setNotifStatus("unavailable");
      onStatusMessage("Notifications aren't available in this browser.");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifStatus(perm);
      onStatusMessage(perm === "granted" ? "Rest timer alerts turned on." : "Alerts stay off.");
    } catch {
      onStatusMessage("Could not turn on notifications.");
    }
  };

  const handleCloudAuth = async () => {
    setAuthBusy(true);
    try {
      const res =
        authMode === "register"
          ? await registerCloudAccount(emailOrUser.trim(), password)
          : await loginCloudAccount(emailOrUser.trim(), password);
      onCloudUserChange(res.user);
      setPassword("");
      onStatusMessage(`Signed in as ${res.user.username}.`);
      void flushSyncQueue();
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleAuth = async (credential: string) => {
    setAuthBusy(true);
    try {
      const res = await loginWithGoogleCredential(credential);
      onCloudUserChange(res.user);
      onStatusMessage(`Signed in as ${res.user.username}.`);
      void flushSyncQueue();
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Could not sign in with Google.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = () => {
    clearCloudSession();
    onCloudUserChange(null);
    onStatusMessage("Signed out. Your logs remain saved on this phone.");
  };

  const handleManualSync = async () => {
    setSyncing(true);
    const res = await flushSyncQueue();
    setSyncing(false);
    if (res.authExpired) onStatusMessage("Please sign in again to back up.");
    else if (res.error) onStatusMessage("Couldn't back up right now — will retry when online.");
    else onStatusMessage("Everything is backed up.");
  };

  const handleCsvImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const count = await importBestSetsFromCsv(profile.id, text, profile.unit_system);
    onStatusMessage(count > 0 ? `Imported ${count} exercises. Ranks updated.` : "No matching exercises found in that file.");
  };

  const handleResetAll = async () => {
    setResetBusy(true);
    try {
      if (cloudUser) {
        await resetCloudAccountData().catch(() => {});
      }
      await resetAllDataKeepAccount(profile.id);
      setConfirmReset(false);
      onClose();
      onStatusMessage("All data cleared — starting fresh setup.");
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[var(--bg)] border-l border-[var(--border)] overflow-y-auto p-5 pt-safe pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-8 h-8 rounded-lg ui-subtle flex items-center justify-center text-[var(--ink-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Appearance: Light / Dark Toggle */}
          <div className="p-4 rounded-xl ui-card space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Appearance</span>
              <div className="flex p-0.5 rounded-lg ui-subtle">
                <button
                  type="button"
                  onClick={() => handleSetTheme("light")}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
                    theme === "light" ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]" : "text-[var(--ink-2)]"
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" /> Light
                </button>
                <button
                  type="button"
                  onClick={() => handleSetTheme("dark")}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
                    theme === "dark" ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]" : "text-[var(--ink-2)]"
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" /> Dark
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
              <span className="text-sm font-medium">Weight Unit</span>
              <div className="flex p-0.5 rounded-lg ui-subtle">
                {(["kg", "lb"] as UnitSystem[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => void updateProfile({ unit_system: u })}
                    className={`px-3 py-1 rounded-md text-xs font-semibold uppercase ${
                      profile.unit_system === u ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]" : "text-[var(--ink-2)]"
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
              <span className="text-sm font-medium">Goal</span>
              <select
                value={profile.goal_type}
                onChange={(e) =>
                  void updateProfile({
                    goal_type: e.target.value as GoalType,
                    adaptive_window_start: toLogicalDate(),
                  })
                }
                className="px-2.5 py-1.5 rounded-lg ui-input text-xs font-medium"
              >
                <option value="cut">Fat loss</option>
                <option value="recomp">Tone &amp; build</option>
                <option value="lean_bulk">Muscle gain</option>
                <option value="maintain">Maintain</option>
              </select>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
              <span className="text-sm font-medium">Strength benchmarks</span>
              <div className="flex p-0.5 rounded-lg ui-subtle">
                {(["male", "female"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void updateProfile({ sex: s })}
                    className={`px-3 py-1 rounded-md text-xs font-medium capitalize ${
                      profile.sex === s ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]" : "text-[var(--ink-2)]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
              <div className="flex items-center gap-2 text-sm font-medium">
                {profile.sound_enabled ? (
                  <Volume2 className="w-4 h-4 text-[var(--accent)]" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[var(--ink-3)]" />
                )}
                Timer sound
              </div>
              <button
                type="button"
                onClick={() => void updateProfile({ sound_enabled: !profile.sound_enabled })}
                className={`px-3 py-1 rounded-md text-xs font-medium ${
                  profile.sound_enabled
                    ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                    : "ui-subtle text-[var(--ink-2)]"
                }`}
              >
                {profile.sound_enabled ? "On" : "Muted"}
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
              <div className="text-sm font-medium">
                Track creatine
                <p className="text-[11px] font-normal text-[var(--ink-3)]">Optional daily toggle on Today</p>
              </div>
              <button
                type="button"
                onClick={() => void updateProfile({ track_creatine: !profile.track_creatine })}
                className={`px-3 py-1 rounded-md text-xs font-medium ${
                  profile.track_creatine
                    ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                    : "ui-subtle text-[var(--ink-2)]"
                }`}
              >
                {profile.track_creatine ? "On" : "Off"}
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              className="w-full py-2.5 px-3 rounded-lg ui-subtle flex items-center justify-between text-xs font-medium"
            >
              <span className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[var(--ink-2)]" />
                Notifications
              </span>
              <span className="text-[var(--ink-3)]">
                {notifStatus === "granted" ? "Allowed" : notifStatus === "denied" ? "Blocked" : "Off"}
              </span>
            </button>
          </div>

          {/* Meal Times & Gentle Reminders */}
          <div className="p-4 rounded-xl ui-card space-y-3">
            <div className="text-xs font-semibold text-[var(--ink-2)] uppercase tracking-wider">
              Meal Times &amp; Reminders
            </div>
            <div className="space-y-2">
              {getEffectiveMealTimes(profile).map((slot, idx, all) => (
                <div key={slot.id} className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={slot.enabled}
                      onChange={(e) => {
                        const next = all.map((m, i) =>
                          i === idx ? { ...m, enabled: e.target.checked } : m
                        );
                        void updateProfile({ meal_times: next });
                      }}
                      className="accent-[var(--accent)] w-3.5 h-3.5"
                    />
                    <span className="truncate">{slot.label}</span>
                  </label>
                  <input
                    type="time"
                    value={slot.time}
                    disabled={!slot.enabled}
                    onChange={(e) => {
                      const next = all.map((m, i) =>
                        i === idx ? { ...m, time: e.target.value } : m
                      );
                      void updateProfile({ meal_times: next });
                    }}
                    className="px-2 py-1 rounded-md ui-input text-[11px] font-semibold tabular-nums disabled:opacity-40"
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-xs">
              <span>Meal time nudges</span>
              <button
                type="button"
                onClick={() => void updateProfile({ meal_reminders_enabled: !profile.meal_reminders_enabled })}
                className={`px-3 py-1 rounded-md font-medium ${
                  profile.meal_reminders_enabled
                    ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                    : "ui-subtle text-[var(--ink-2)]"
                }`}
              >
                {profile.meal_reminders_enabled ? "On" : "Off"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span>Water nudges (max 4/day)</span>
              <button
                type="button"
                onClick={() => void updateProfile({ water_reminders_enabled: !profile.water_reminders_enabled })}
                className={`px-3 py-1 rounded-md font-medium ${
                  profile.water_reminders_enabled
                    ? "bg-[var(--accent-bg)] text-[var(--accent)]"
                    : "ui-subtle text-[var(--ink-2)]"
                }`}
              >
                {profile.water_reminders_enabled ? "On" : "Off"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span>Daily water goal</span>
              <div className="flex gap-1">
                {[2000, 2500, 3000, 3500].map((ml) => (
                  <button
                    key={ml}
                    type="button"
                    onClick={() => void updateProfile({ water_goal_ml: ml })}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                      (profile.water_goal_ml ?? 3000) === ml
                        ? "bg-[var(--cta-bg)] text-[var(--cta-ink)]"
                        : "ui-subtle text-[var(--ink-2)]"
                    }`}
                  >
                    {(ml / 1000).toFixed(1)}L
                  </button>
                ))}
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between text-xs gap-2">
              <div className="min-w-0">
                <div className="font-medium text-[var(--ink)]">Push reminders</div>
                <div className="text-[10px] text-[var(--ink-3)]">
                  Reminds you even when LOCKIN is closed
                </div>
              </div>
              <button
                type="button"
                disabled={pushBusy}
                onClick={async () => {
                  if (!isWebPushSupported()) {
                    onStatusMessage("On iPhone, add LOCKIN to your Home Screen to enable reminders.");
                    return;
                  }
                  setPushBusy(true);
                  try {
                    if (pushSubscribed) {
                      await unsubscribeDeviceFromPush();
                      setPushSubscribed(false);
                      onStatusMessage("Push reminders turned off on this device.");
                    } else {
                      await subscribeDeviceToPush(profile);
                      setPushSubscribed(true);
                      setNotifStatus("granted");
                      onStatusMessage("Push reminders turned on!");
                    }
                  } catch (err) {
                    onStatusMessage(err instanceof Error ? err.message : "Could not update reminders.");
                  } finally {
                    setPushBusy(false);
                  }
                }}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-semibold disabled:opacity-50 ${
                  pushSubscribed ? "bg-[var(--accent-bg)] text-[var(--accent)]" : "btn-electric"
                }`}
              >
                {pushBusy ? "…" : pushSubscribed ? "On" : "Enable"}
              </button>
            </div>
          </div>

          {/* Daily Nutrition Targets */}
          <div className="p-4 rounded-xl ui-card space-y-2.5">
            <div className="text-xs font-semibold text-[var(--ink-2)] uppercase tracking-wider">Daily Targets</div>
            <div className="grid grid-cols-4 gap-2 tabular-nums">
              {(
                [
                  ["kcal_target", "Calories"],
                  ["protein_g", "Protein"],
                  ["carbs_g", "Carbs"],
                  ["fat_g", "Fat"],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-[10px] text-[var(--ink-3)] mb-1">{label}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={profile[field]}
                    onChange={(e) => void updateProfile({ [field]: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-2 py-1.5 rounded-lg ui-input text-xs font-semibold"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Gym Equipment */}
          <div className="p-4 rounded-xl ui-card space-y-2.5">
            <div className="text-xs font-semibold text-[var(--ink-2)] uppercase tracking-wider">Your Gym Equipment</div>
            <div className="flex flex-wrap gap-1.5">
              {EQUIPMENT.map((eq) => {
                const active = profile.equipment_profile.includes(eq);
                return (
                  <button
                    key={eq}
                    type="button"
                    onClick={() =>
                      void updateProfile({
                        equipment_profile: active
                          ? profile.equipment_profile.filter((x) => x !== eq)
                          : [...profile.equipment_profile, eq],
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-md text-xs capitalize border flex items-center gap-1 ${
                      active
                        ? "bg-[var(--accent-bg)] border-[var(--accent)]/40 text-[var(--accent)] font-medium"
                        : "ui-subtle text-[var(--ink-2)]"
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                    {eq}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Soreness / Injury Notes */}
          <div className="p-4 rounded-xl ui-card space-y-2.5">
            <div className="text-xs font-semibold text-[var(--ink-2)] uppercase tracking-wider">
              Joints to Protect
            </div>
            <div className="flex flex-wrap gap-1.5">
              {profile.injuries.map((inj) => (
                <button
                  key={inj}
                  type="button"
                  onClick={() => void updateProfile({ injuries: profile.injuries.filter((x) => x !== inj) })}
                  className="px-2.5 py-1 rounded-md bg-[var(--amber-bg)] text-[var(--amber)] text-xs flex items-center gap-1"
                >
                  {inj} <X className="w-3 h-3" />
                </button>
              ))}
              {profile.injuries.length === 0 && (
                <span className="text-xs text-[var(--ink-3)]">None added.</span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newInjury}
                onChange={(e) => setNewInjury(e.target.value)}
                placeholder="e.g. Left shoulder, lower back"
                className="flex-1 px-3 py-2 rounded-lg ui-input text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const v = newInjury.trim();
                  if (!v) return;
                  if (!profile.injuries.includes(v)) {
                    void updateProfile({ injuries: [...profile.injuries, v] });
                  }
                  setNewInjury("");
                }}
                className="px-3 py-2 rounded-lg btn-electric text-xs font-semibold"
              >
                Add
              </button>
            </div>
          </div>

          {/* Account & Cloud Backup (No developer URLs!) */}
          {isCloudApiConfigured() && (
            <div className="p-4 rounded-xl ui-card space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-2)] uppercase tracking-wider">
                  <Cloud className="w-3.5 h-3.5" />
                  Account &amp; Backup
                </div>
                <span className="text-[11px] text-[var(--ink-3)]">
                  {pendingSyncCount > 0 ? "Saving soon" : "Up to date"}
                </span>
              </div>

              {cloudUser ? (
                <div className="space-y-2">
                  <div className="text-xs text-[var(--ink-2)]">
                    Signed in as <strong className="text-[var(--ink)]">{cloudUser.username}</strong>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => void handleManualSync()}
                      className="flex-1 py-2 rounded-lg btn-electric text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
                      Back up now
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="px-3 py-2 rounded-lg ui-subtle text-xs font-medium flex items-center gap-1"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign out
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <GoogleSignInButton disabled={authBusy} onCredential={(c) => void handleGoogleAuth(c)} />
                  <div className="flex items-center gap-2 text-[10px] text-[var(--ink-3)]">
                    <span className="h-px flex-1 bg-[var(--border)]" />
                    <span>or</span>
                    <span className="h-px flex-1 bg-[var(--border)]" />
                  </div>
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg ui-subtle">
                    {(["register", "login"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setAuthMode(m)}
                        className={`py-1.5 rounded-md text-xs font-medium ${
                          authMode === m
                            ? "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]"
                            : "text-[var(--ink-3)]"
                        }`}
                      >
                        {m === "register" ? "Sign up" : "Sign in"}
                      </button>
                    ))}
                  </div>
                  <input
                    type="email"
                    autoCapitalize="none"
                    value={emailOrUser}
                    onChange={(e) => setEmailOrUser(e.target.value)}
                    placeholder="Email address (or username)"
                    className="w-full px-3 py-2 rounded-lg ui-input text-xs"
                  />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (8+ characters)"
                    className="w-full px-3 py-2 rounded-lg ui-input text-xs"
                  />
                  <button
                    type="button"
                    disabled={authBusy || emailOrUser.trim().length < 3 || password.length < 8}
                    onClick={() => void handleCloudAuth()}
                    className="w-full py-2.5 rounded-lg btn-electric text-xs font-semibold disabled:opacity-45"
                  >
                    {authBusy ? "Please wait..." : authMode === "register" ? "Create account" : "Sign in"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Data Import / Export / Reset */}
          {onOpenInstallPrompt && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInstallPrompt();
              }}
              className="w-full py-3 rounded-xl btn-electric text-xs font-semibold flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Save app to Home Screen
            </button>
          )}
          <input
            ref={csvRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void handleCsvImport(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => csvRef.current?.click()}
            className="w-full py-3 rounded-xl ui-card text-xs font-medium flex items-center justify-center gap-2"
          >
            <Upload className="w-4 h-4 text-[var(--ink-2)]" />
            Import workout history (Hevy / Strong)
          </button>

          <button
            type="button"
            onClick={() => void exportAllLogsJson().then(() => onStatusMessage("Backup file downloaded."))}
            className="w-full py-3 rounded-xl ui-card text-xs font-medium flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4 text-[var(--ink-2)]" />
            Download backup of my data
          </button>

          {isOwnerAccount(cloudUser) &&
            (!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="w-full py-3 rounded-xl border border-[var(--border-strong)] bg-[var(--red-bg)] text-[var(--red)] text-xs font-semibold flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Wipe all data &amp; restart setup
              </button>
            ) : (
              <div className="p-4 rounded-xl bg-[var(--red-bg)] border border-[var(--red)]/35 space-y-2.5">
                <p className="text-xs text-[var(--red)] font-medium leading-relaxed">
                  This clears all workouts, meals, weights, splits, and photos{cloudUser ? ` for ${cloudUser.username}` : ""} and restarts setup from Step 1. Your login stays active.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="py-2 rounded-lg ui-card text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => void handleResetAll()}
                    className="py-2 rounded-lg bg-[var(--red)] text-white text-xs font-semibold"
                  >
                    {resetBusy ? "Clearing..." : "Yes, wipe & restart"}
                  </button>
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
