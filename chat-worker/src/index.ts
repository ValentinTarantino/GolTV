/**
 * goltv-chat — Cloudflare Worker + Durable Objects backend for GolTV chat.
 *
 * Routes:
 *  GET  /health                      → liveness
 *  GET  /rooms/:id/messages?offset=  → history (public, CORS for goltv.stream)
 *  GET  /rooms/:id/ws                → WebSocket upgrade → ChatRoom fan-out
 *  POST /rooms/:id/ingest            → secret-guarded; Next.js POST forwards here
 *  POST /rooms/:id/delete            → secret-guarded; admin delete notify
 *
 * Reads (history + WS) are ban-checked against the Next.js ban list, cached
 * 15s per isolate — same semantics the old /api/chat + /api/chat/stream had.
 */

import { ChatRoom } from "./chat-room";
import { SitePresence } from "./site-presence";

export { ChatRoom, SitePresence };

interface Env {
  CHAT_ROOM: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
  };
  SITE_PRESENCE?: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
  };
  CHAT_INGEST_SECRET?: string;
  SITE_ORIGIN?: string;
}

const MATCH_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const BAN_TTL_MS = 15_000;
const DEFAULT_SITE_ORIGIN = "https://goltv.stream";
// Reads are public chat data — any secure origin may fetch them (the site is
// served on multiple domains). Writes stay secret-guarded regardless.
const LOCAL_ORIGINS = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

let banCache: { ips: Set<string>; expiresAt: number } | null = null;

async function bannedIPs(env: Env): Promise<Set<string>> {
  const now = Date.now();
  if (banCache && now < banCache.expiresAt) return banCache.ips;
  try {
    const origin = env.SITE_ORIGIN ?? DEFAULT_SITE_ORIGIN;
    const res = await fetch(`${origin}/api/chat-bans`, {
      headers: { "x-chat-secret": env.CHAT_INGEST_SECRET ?? "" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const data = (await res.json()) as { banned?: string[] };
      banCache = { ips: new Set(data.banned ?? []), expiresAt: now + BAN_TTL_MS };
      return banCache.ips;
    }
  } catch {
    // Fail open with whatever stale cache exists — same as the old route.
  }
  return banCache?.ips ?? new Set<string>();
}

function getClientIP(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return (
    request.headers.get("x-real-ip") ??
    request.headers.get("cf-connecting-ip") ??
    "unknown"
  );
}

function isAllowedOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  // Non-browser clients (curl, the Next.js server) send no Origin.
  if (!origin) return true;
  if (LOCAL_ORIGINS.has(origin)) return true;
  try {
    return new URL(origin).protocol === "https:";
  } catch {
    return false;
  }
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin");
  return isAllowedOrigin(request) && origin
    ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" }
    : {};
}

function secretOk(request: Request, env: Env): boolean {
  const secret = env.CHAT_INGEST_SECRET;
  return !!secret && request.headers.get("x-chat-secret") === secret;
}

function roomStub(env: Env, matchId: string, path: string, request: Request) {
  const id = env.CHAT_ROOM.idFromName(matchId);
  const stub = env.CHAT_ROOM.get(id);
  const url = new URL(request.url);
  // The DO parses matchId from the path — the runtime does not pass the
  // room name to the constructor.
  url.pathname = `/${matchId}${path}`;
  return stub.fetch(new Request(url.toString(), request));
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders(request),
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, x-chat-secret",
        },
      });
    }

    if (parts[0] === "health" && request.method === "GET") {
      return Response.json({ ok: true });
    }

    // /rooms/:matchId/<action>
    if (parts[0] === "rooms" && parts[1] && MATCH_ID_RE.test(parts[1])) {
      const matchId = parts[1];
      const action = parts[2];

      if (action === "messages" && request.method === "GET") {
        if (!isAllowedOrigin(request)) return new Response("Forbidden", { status: 403 });
        if ((await bannedIPs(env)).has(getClientIP(request))) {
          return new Response("Access denied", {
            status: 403,
            headers: { "x-goltv-banned": "1" },
          });
        }
        const res = await roomStub(env, matchId, "/messages", request);
        const headers = new Headers(res.headers);
        for (const [k, v] of Object.entries(corsHeaders(request))) headers.set(k, v);
        headers.set("Cache-Control", "no-store");
        return new Response(res.body, { status: res.status, headers });
      }

      if (action === "ws" && request.method === "GET") {
        if (!isAllowedOrigin(request)) return new Response("Forbidden", { status: 403 });
        if ((await bannedIPs(env)).has(getClientIP(request))) {
          return new Response("Access denied", {
            status: 403,
            headers: { "x-goltv-banned": "1" },
          });
        }
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
          return new Response("Expected WebSocket upgrade", { status: 400 });
        }
        return roomStub(env, matchId, "/ws", request);
      }

      // Live viewer count for the room — public aggregate, no ban check.
      if (action === "viewers" && request.method === "GET") {
        if (!isAllowedOrigin(request)) return new Response("Forbidden", { status: 403 });
        const res = await roomStub(env, matchId, "/viewers", request);
        const headers = new Headers(res.headers);
        for (const [k, v] of Object.entries(corsHeaders(request))) headers.set(k, v);
        headers.set("Cache-Control", "no-store");
        return new Response(res.body, { status: res.status, headers });
      }

      // Server-to-server only: the Next.js POST/admin routes call these.
      if ((action === "ingest" || action === "delete") && request.method === "POST") {
        if (!secretOk(request, env)) return new Response("Forbidden", { status: 403 });
        return roomStub(env, matchId, `/${action === "ingest" ? "ingest" : "delete"}`, request);
      }
    }

    // Site-wide live viewer count — every room bumps the shared DO on
    // WebSocket accept/close, so this stays accurate at any scale.
    if (parts[0] === "site" && parts[1] === "viewers" && request.method === "GET") {
      if (!isAllowedOrigin(request)) return new Response("Forbidden", { status: 403 });
      if (!env.SITE_PRESENCE) return Response.json({ count: 0 });
      const id = env.SITE_PRESENCE.idFromName("site");
      const res = await env.SITE_PRESENCE.get(id).fetch("https://site-presence.internal/count");
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(corsHeaders(request))) headers.set(k, v);
      headers.set("Cache-Control", "no-store");
      return new Response(res.body, { status: res.status, headers });
    }

    return new Response("Not found", { status: 404 });
  },
};

export default worker;
