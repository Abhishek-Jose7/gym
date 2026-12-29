import { fetchWithTimeout } from "./fetch-utils";

const TOKEN_KEY = "lockin_auth_token";
const USER_KEY = "lockin_auth_user";

export interface CloudUser {
  id: string;
  username: string;
}

const PRODUCTION_API_URL = "https://lockin-api.spect3rum.workers.dev";
const DEFAULT_API_URL =
  process.env.NEXT_PUBLIC_AI_ROUTER_URL?.trim().replace(/\/+$/, "") ||
  (process.env.NODE_ENV === "production" ? PRODUCTION_API_URL : "");

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const custom = window.localStorage.getItem("lockin_ai_router_url")?.trim();
    if (custom) return custom.replace(/\/+$/, "");
  }
  return DEFAULT_API_URL;
}

export function setCustomApiBaseUrl(url: string): void {
  if (typeof window === "undefined") return;
  const clean = url.trim().replace(/\/+$/, "");
  if (clean) window.localStorage.setItem("lockin_ai_router_url", clean);
  else window.localStorage.removeItem("lockin_ai_router_url");
}

export function isCloudApiConfigured(): boolean {
  return getApiBaseUrl().length > 0;
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): CloudUser | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CloudUser;
  } catch {
    return null;
  }
}

export function clearCloudSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  window.localStorage.removeItem("lockin_last_pull_iso");
}

function saveSession(token: string, user: CloudUser): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

async function authenticate(
  endpoint: "/api/auth/register" | "/api/auth/login",
  username: string,
  password: string
): Promise<{ user: CloudUser; token: string }> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new Error("Cloud backup isn't available right now. You can continue offline.");
  }
  const res = await fetchWithTimeout(
    `${baseUrl}${endpoint}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: username.trim(), password }),
    },
    10_000
  );
  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: CloudUser;
    error?: string;
    message?: string;
  };
  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.message || data.error || `HTTP_${res.status}`);
  }
  saveSession(data.token, data.user);
  return { user: data.user, token: data.token };
}

export function registerCloudAccount(username: string, password: string) {
  return authenticate("/api/auth/register", username, password);
}

export function loginCloudAccount(username: string, password: string) {
  return authenticate("/api/auth/login", username, password);
}
