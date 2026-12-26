"use client";

import { useEffect } from "react";

/**
 * Routes whitelisted read-only GETs through the goltv-cdn edge cache so
 * hundreds of identical polls collapse into one origin hit per TTL window.
 * Keep API_CDN_PREFIXES in sync with API_CACHE_RULES in
 * cdn-worker/src/index.ts — the worker 404s anything not listed, and POSTs,
 * SSE streams, segment bytes and admin endpoints are never rewritten.
 */
const CDN_ORIGIN = "https://goltv-cdn.zaheil444.workers.dev";

const API_CDN_PREFIXES = [
  "/api/matches",
  "/api/chat?",
  "/api/lpf/matches",
  "/api/nba/matches",
  "/api/tennis/matches",
  "/api/combat/matches",
  "/api/motor/matches",
  "/api/hls?",
  "/api/lpf/stream",
  "/api/img",
  "/api/presence",
  "/api/viewers?",
  "/api/ticker",
];

let installed = false;

function installApiCdn() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      // Only plain string URLs are rewritten; Request objects pass through.
      if (typeof input !== "string") return originalFetch(input, init);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD") {
        return originalFetch(input, init);
      }
      const url = new URL(input, window.location.origin);
      if (url.origin !== window.location.origin) {
        return originalFetch(input, init);
      }
      // Local dev must hit the local server — routing /api/* through the
      // production CDN worker would proxy to goltv.stream and break any
      // endpoint that isn't deployed yet.
      if (
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1"
      ) {
        return originalFetch(input, init);
      }
      const target = url.pathname + url.search;
      if (!API_CDN_PREFIXES.some((prefix) => target.startsWith(prefix))) {
        return originalFetch(input, init);
      }
      // `cache: "no-store"` would defeat the edge TTL — the short server-side
      // cache is the freshness contract for these endpoints.
      const { cache: _cache, ...rest } = init ?? {};
      return originalFetch(CDN_ORIGIN + target, rest);
    } catch {
      return originalFetch(input, init);
    }
  };
}

// Module side effect: runs when the bundle evaluates, before any component
// effect can fire its first fetch.
installApiCdn();

export default function ApiCdn() {
  useEffect(() => {
    installApiCdn();
  }, []);
  return null;
}
