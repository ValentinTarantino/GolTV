/**
 * Absolute base of the goltv-cdn edge worker. Playlist URLs are emitted as
 * absolute CDN URLs so EVERY client hits the edge cache — hls.js loads
 * manifests over XHR and Safari may use native HLS, neither of which passes
 * through the fetch() interceptor in ApiCdn.tsx. Without this, each viewer's
 * ~2-4s playlist poll lands on the app server directly.
 *
 * Override with API_CDN_BASE; in production it defaults to the workers.dev
 * hostname. Local dev stays relative so tokens sealed with the dev relay key
 * keep working against the local server.
 */
const FALLBACK_CDN_BASE = "https://goltv-cdn.zaheil444.workers.dev";

export function apiCdnBase(): string {
  const env = process.env.API_CDN_BASE?.trim();
  if (env) return env.replace(/\/+$/, "");
  return process.env.NODE_ENV === "production" ? FALLBACK_CDN_BASE : "";
}

/** Absolute edge-cache URL for an API path, or the path itself when no CDN is configured. */
export function apiCdnUrl(path: string): string {
  const base = apiCdnBase();
  return base ? `${base}${path}` : path;
}
