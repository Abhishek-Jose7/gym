import { parseAllowedOrigins, type Env } from "./env";

export function buildCorsHeaders(request: Request, env: Env): Headers {
  const headers = new Headers();
  const origin = request.headers.get("Origin")?.replace(/\/+$/, "");
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);

  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  } else if (!origin && allowed.length > 0) {
    // Non-browser health/CLI clients do not send Origin
    headers.set("Vary", "Origin");
  }

  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, X-Admin-Token, X-Dev-User-Id, X-Client-Timezone"
  );
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

export function isOriginAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true; // Non-CORS direct request (still requires JWT)
  const normalized = origin.replace(/\/+$/, "");
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  return allowed.includes(normalized);
}

export function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Headers
): Response {
  const headers = new Headers(corsHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(body), { status, headers });
}
