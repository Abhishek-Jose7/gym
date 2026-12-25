"use client";

import { useRef, useState } from "react";
import {
  Bell,
  Check,
  Cloud,
  Download,
  LogOut,
  RefreshCw,
  Shield,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { importBestSetsFromCsv } from "@/lib/calibration";
import {
  clearCloudSession,
  getApiBaseUrl,
  isCloudApiConfigured,
  loginCloudAccount,
  registerCloudAccount,
  setCustomApiBaseUrl,
  type CloudUser,
} from "@/lib/cloud-auth";
import { db } from "@/lib/db";
import { flushSyncQueue } from "@/lib/sync";
import type { GoalType, UnitSystem, UserProfile } from "@/types/db";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  cloudUser: CloudUser | null;
  onCloudUserChange: (user: CloudUser | null) => void;
  pendingSyncCount: number;
  onStatusMessage: (msg: string) => void;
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
}: SettingsDrawerProps) {
  const [workerUrl, setWorkerUrl] = useState(() => getApiBaseUrl());
  const [newInjury, setNewInjury] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register">("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const csvRef = useRef<HTMLInputElement>(null);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported"
  );

  if (!open) return null;

  const updateProfile = async (patch: Partial<UserProfile>) => {
    await db.users_profile.update(profile.id, {
      ...patch,
      sync_status: "pending",
      updated_at: new Date().toISOString(),
    });
  };

  const handleEnableNotifications = async () => {
    if (!("Notification" in window)) {
      setNotifStatus("unsupported");
      onStatusMessage("Notifications are not supported in this browser context.");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifStatus(perm);
      onStatusMessage(perm === "granted" ? "Rest timer alerts enabled." : `Notification permission: ${perm}`);
    } catch {
      onStatusMessage("Could not request notification permission.");
    }
  };

  const handleCloudAuth = async () => {
    setAuthBusy(true);
    try {
      const res =
        authMode === "register"
          ? await registerCloudAccount(username, password)
          : await loginCloudAccount(username, password);
      onCloudUserChange(res.user);
      setPassword("");
      onStatusMessage(`Signed in as @${res.user.username} (Cloudflare D1).`);
      void flushSyncQueue();
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : "Auth failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = () => {
    clearCloudSession();
    onCloudUserChange(null);
    onStatusMessage("Signed out (local data stays safely on device).");
  };

  const handleManualSync = async () => {
    setSyncing(true);
    const res = await flushSyncQueue();
    setSyncing(false);
    if (res.error) onStatusMessage(`Sync error: ${res.error}`);
    else if (res.skippedReason) onStatusMessage(`Sync skipped: ${res.skippedReason}`);
    else onStatusMessage(`D1 Synced ↑${res.pushed} ↓${res.pulled}`);
  };

  const handleCsvImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const count = await importBestSetsFromCsv(profile.id, text, profile.unit_system);
    onStatusMessage(count > 0 ? `Imported ${count} lifts — Physique Ranks updated!` : "No recognizable lifts found in CSV.");
  };

  const handleExportJson = async () => {
    const payload = {
      exported_at: new Date().toISOString(),
      note: "Encrypted progress photo ciphertexts stay strictly in browser vault and are excluded from plaintext JSON export.",
      profile,
      routines: await db.routines.toArray(),
      workout_sessions: await db.workout_sessions.toArray(),
      workout_sets: await db.workout_sets.toArray(),
      meal_logs: await db.meal_logs.toArray(),
      meal_items: await db.meal_items.toArray(),
      body_metrics: (await db.body_metrics.toArray()).map((m) => ({
        ...m,
        encrypted_photo_key: undefined,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lockin-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onStatusMessage("Exported local JSON backup.");
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-md h-full bg-[#0A0A0A] border-l border-[#242428] overflow-y-auto p-5 pt-safe pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-bold tracking-tight">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#141416] border border-[#242428] flex items-center justify-center text-[#A1A1AA]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          {/* Units, Anatomy Model & Sound */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Weight Unit (canonical kg)</span>
              <div className="flex p-0.5 rounded-lg bg-[#0A0A0A] border border-[#242428]">
                {(["kg", "lb"] as UnitSystem[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => updateProfile({ unit_system: u })}
                    className={`px-3 py-1 rounded-md text-xs font-semibold uppercase ${
                      profile.unit_system === u ? "bg-[#10B981] text-[#0A0A0A]" : "text-[#71717A]"
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Goal</span>
              <select
                value={profile.goal_type}
                onChange={(e) => updateProfile({ goal_type: e.target.value as GoalType })}
                className="px-2.5 py-1.5 rounded-lg bg-[#0A0A0A] border border-[#242428] text-xs"
              >
                <option value="cut">Cut</option>
                <option value="recomp">Recomp</option>
                <option value="lean_bulk">Lean Bulk</option>
                <option value="maintain">Maintain</option>
              </select>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium">
                {profile.sound_enabled ? <Volume2 className="w-4 h-4 text-[#10B981]" /> : <VolumeX className="w-4 h-4 text-[#71717A]" />}
                Audio Chime (iOS fallback)
              </div>
              <button
                type="button"
                onClick={() => updateProfile({ sound_enabled: !profile.sound_enabled })}
                className={`px-3 py-1 rounded-full text-xs font-semibold ${
                  profile.sound_enabled ? "bg-[#10B981]/20 text-[#10B981]" : "bg-[#242428] text-[#A1A1AA]"
                }`}
              >
                {profile.sound_enabled ? "On" : "Muted"}
              </button>
            </div>

            <button
              type="button"
              onClick={handleEnableNotifications}
              className="w-full py-2.5 px-3 rounded-xl bg-[#0A0A0A] border border-[#242428] flex items-center justify-between text-xs font-medium"
            >
              <span className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#F59E0B]" />
                Enable Local Rest Timer Alerts
              </span>
              <span className="capitalize text-[#A1A1AA]">{notifStatus}</span>
            </button>
          </div>

          {/* Macro Targets */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-2.5">
            <div className="text-xs font-semibold text-[#A1A1AA] uppercase tracking-wider">Daily Targets</div>
            <div className="grid grid-cols-4 gap-2 tabular-nums">
              {(
                [
                  ["kcal_target", "kcal"],
                  ["protein_g", "P (g)"],
                  ["carbs_g", "C (g)"],
                  ["fat_g", "F (g)"],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-[10px] text-[#71717A] mb-1">{label}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={profile[field]}
                    onChange={(e) => updateProfile({ [field]: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full px-2 py-1.5 rounded-lg bg-[#0A0A0A] border border-[#242428] text-xs font-semibold"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Equipment Profile */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-2.5">
            <div className="text-xs font-semibold text-[#A1A1AA] uppercase tracking-wider">Gym Equipment Profile</div>
            <div className="flex flex-wrap gap-1.5">
              {EQUIPMENT.map((eq) => {
                const active = profile.equipment_profile.includes(eq);
                return (
                  <button
                    key={eq}
                    type="button"
                    onClick={() =>
                      updateProfile({
                        equipment_profile: active
                          ? profile.equipment_profile.filter((x) => x !== eq)
                          : [...profile.equipment_profile, eq],
                      })
                    }
                    className={`px-2.5 py-1 rounded-full text-xs capitalize border flex items-center gap-1 ${
                      active
                        ? "bg-[#10B981]/15 border-[#10B981]/60 text-[#10B981]"
                        : "bg-[#0A0A0A] border-[#242428] text-[#71717A]"
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                    {eq}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Injury Tags */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-2.5">
            <div className="text-xs font-semibold text-[#A1A1AA] uppercase tracking-wider">
              Active Soreness / Injury Tags
            </div>
            <div className="flex flex-wrap gap-1.5">
              {profile.injuries.map((inj) => (
                <button
                  key={inj}
                  type="button"
                  onClick={() => updateProfile({ injuries: profile.injuries.filter((x) => x !== inj) })}
                  className="px-2.5 py-1 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/50 text-[#F59E0B] text-xs flex items-center gap-1"
                >
                  {inj} <X className="w-3 h-3" />
                </button>
              ))}
              {profile.injuries.length === 0 && <span className="text-xs text-[#71717A]">None active.</span>}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newInjury}
                onChange={(e) => setNewInjury(e.target.value)}
                placeholder="e.g. Left Shoulder Impingement"
                className="flex-1 px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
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
                className="px-3 py-2 rounded-xl bg-[#F59E0B] text-[#0A0A0A] text-xs font-semibold"
              >
                Add
              </button>
            </div>
          </div>

          {/* Cloudflare Worker Endpoint */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#A1A1AA] uppercase tracking-wider">
              <Shield className="w-3.5 h-3.5 text-[#10B981]" />
              Cloudflare Worker API URL
            </div>
            <div className="flex gap-2">
              <input
                type="url"
                value={workerUrl}
                onChange={(e) => setWorkerUrl(e.target.value)}
                placeholder="https://lockin-api.your-subdomain.workers.dev"
                className="flex-1 px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  setCustomApiBaseUrl(workerUrl);
                  onStatusMessage("Cloudflare Worker URL saved.");
                }}
                className="px-3 py-2 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-semibold"
              >
                Save
              </button>
            </div>
          </div>

          {/* Zero-Pause Cloudflare D1 Cloud Account (Zero Emails, Zero Supabase!) */}
          <div className="p-4 rounded-2xl bg-[#141416] border border-[#242428] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#38BDF8] uppercase tracking-wider">
                <Cloud className="w-3.5 h-3.5" />
                Cloudflare D1 Sync (Zero Pause)
              </div>
              <span className="text-[11px] text-[#A1A1AA] tabular-nums">{pendingSyncCount} pending</span>
            </div>

            {!isCloudApiConfigured() ? (
              <p className="text-[11px] text-[#71717A]">
                Save your Cloudflare Worker URL above to enable cross-device D1 backup &amp; AI features.
              </p>
            ) : cloudUser ? (
              <div className="space-y-2">
                <div className="text-xs text-[#F4F4F5]">Signed in as <strong>@{cloudUser.username}</strong></div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleManualSync}
                    className="flex-1 py-2 rounded-xl bg-[#10B981] text-[#0A0A0A] text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
                    Sync Now
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#0A0A0A] border border-[#242428]">
                  {(["register", "login"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAuthMode(m)}
                      className={`py-1 rounded text-[11px] font-semibold ${
                        authMode === m ? "bg-[#141416] text-[#10B981]" : "text-[#71717A]"
                      }`}
                    >
                      {m === "register" ? "Create Account" : "Sign In"}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  className="w-full px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (8+ chars)"
                  className="w-full px-3 py-2 rounded-xl bg-[#0A0A0A] border border-[#242428] text-xs"
                />
                <button
                  type="button"
                  disabled={authBusy || username.trim().length < 3 || password.length < 8}
                  onClick={() => void handleCloudAuth()}
                  className="w-full py-2 rounded-xl bg-[#38BDF8] text-[#0A0A0A] text-xs font-bold disabled:opacity-45"
                >
                  {authBusy ? "Connecting…" : authMode === "register" ? "Create D1 Account" : "Sign In"}
                </button>
              </div>
            )}
          </div>

          {/* Import Hevy / Strong CSV or Re-calibrate + Export */}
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
            className="w-full py-3 rounded-2xl bg-[#141416] border border-[#242428] text-xs font-semibold flex items-center justify-center gap-2 hover:border-[#38BDF8]/50"
          >
            <Upload className="w-4 h-4 text-[#38BDF8]" />
            Import Hevy / Strong CSV (Update Ranks)
          </button>

          <button
            type="button"
            onClick={() => void updateProfile({ onboarding_complete: false })}
            className="w-full py-3 rounded-2xl bg-[#141416] border border-[#242428] text-xs font-semibold text-[#A1A1AA]"
          >
            Re-run Onboarding &amp; Strength Calibration
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="w-full py-3 rounded-2xl bg-[#141416] border border-[#242428] text-xs font-semibold flex items-center justify-center gap-2 hover:border-[#10B981]/50"
          >
            <Download className="w-4 h-4 text-[#10B981]" />
            Export Local Workout &amp; Nutrition JSON
          </button>
        </div>
      </div>
    </div>
  );
}
