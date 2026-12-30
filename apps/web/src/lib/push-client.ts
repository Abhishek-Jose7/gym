import { getApiBaseUrl, getStoredToken } from "./cloud-auth";
import { getEffectiveMealTimes } from "./reminders";
import type { UserProfile } from "@/types/db";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buf = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function bytesToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function getPushServerStatus(): Promise<{ configured: boolean; publicKey: string | null }> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) return { configured: false, publicKey: null };
  try {
    const res = await fetch(`${baseUrl}/api/push/public-key`);
    if (!res.ok) return { configured: false, publicKey: null };
    return (await res.json()) as { configured: boolean; publicKey: string | null };
  } catch {
    return { configured: false, publicKey: null };
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

async function postSubscription(sub: PushSubscription, profile: UserProfile): Promise<void> {
  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  if (!baseUrl || !token) throw new Error("Sign in first to enable closed-app push alerts.");

  const payload = {
    endpoint: sub.endpoint,
    p256dh: bytesToBase64Url(sub.getKey("p256dh")),
    auth: bytesToBase64Url(sub.getKey("auth")),
    tz_offset_min: -new Date().getTimezoneOffset(),
    meal_times: getEffectiveMealTimes(profile),
    meal_reminders_enabled: Boolean(profile.meal_reminders_enabled),
    water_reminders_enabled: Boolean(profile.water_reminders_enabled),
    water_goal_ml: profile.water_goal_ml ?? 3000,
  };

  const res = await fetch(`${baseUrl}/api/push/subscribe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `HTTP_${res.status}`);
  }
}

export async function subscribeDeviceToPush(profile: UserProfile): Promise<PushSubscription> {
  if (!isWebPushSupported()) {
    throw new Error("Push isn't supported here — on iPhone, install LOCKIN to Home Screen first.");
  }
  const token = getStoredToken();
  if (!token) throw new Error("Sign in from Settings first to turn on closed-app push.");

  const server = await getPushServerStatus();
  if (!server.configured || !server.publicKey) {
    throw new Error("Push keys aren't set on the server yet.");
  }

  const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (perm !== "granted") {
    throw new Error("Notifications permission was blocked.");
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(server.publicKey),
    });
  }
  await postSubscription(sub, profile);
  return sub;
}

export async function unsubscribeDeviceFromPush(): Promise<void> {
  const sub = await getExistingPushSubscription();
  if (!sub) return;
  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  if (baseUrl && token) {
    await fetch(`${baseUrl}/api/push/unsubscribe`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});
  }
  await sub.unsubscribe().catch(() => {});
}

export async function syncPushPreferencesIfSubscribed(profile: UserProfile): Promise<void> {
  const sub = await getExistingPushSubscription();
  if (!sub || !getStoredToken()) return;
  await postSubscription(sub, profile).catch(() => {});
}

export async function sendTestPush(): Promise<{ ok: boolean; sent: number; failed: number; lastError?: string }> {
  const baseUrl = getApiBaseUrl();
  const token = getStoredToken();
  if (!baseUrl || !token) throw new Error("Sign in first.");
  const res = await fetch(`${baseUrl}/api/push/test`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: "{}",
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    sent?: number;
    failed?: number;
    error?: string;
    lastError?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `HTTP_${res.status}`);
  }
  return {
    ok: Boolean(data.ok),
    sent: data.sent ?? 0,
    failed: data.failed ?? 0,
    lastError: data.lastError,
  };
}
