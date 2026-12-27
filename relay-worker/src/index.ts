/**
 * goltv-seg-relay — standalone segment relay for goltv.stream.
 *
 * Serves ONLY the CDN-cacheable media paths (`/api/hls/seg`, `/api/canales/seg`).
 * Everything else falls through to the app server, which owns pages,
 * playlists, manifests, chat and APIs.
 *
 * Ported 1:1 from the Next.js relay routes + libs so tokens sealed by the app
 * (LPF_PROXY_SECRET / CANALES_PROXY_SECRET) open identically here.
 */

import { Buffer } from "node:buffer";
import { createDecipheriv, createHash } from "node:crypto";

const UPSTREAM_TIMEOUT_MS = 30_000;
/** Populate fetches fail fast: Render re-triggers on the next playlist poll,
 * so a slow upstream should not hold a worker request for 30-90s. */
const POPULATE_TIMEOUT_MS = 12_000;

const PASSTHROUGH_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
};

const SEGMENT_HEADERS = {
  ...CORS_HEADERS,
  "Cache-Control": "public, max-age=86400, immutable",
  Vary: "Accept-Encoding",
};

const NO_STORE_HEADERS = {
  ...CORS_HEADERS,
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

/* ------------------------------------------------------------------ *
 * Shared helpers
 * ------------------------------------------------------------------ */

function sha256Key(secret: string): Buffer {
  return createHash("sha256").update(secret).digest();
}

type GcmDecipher = ReturnType<typeof createDecipheriv> & {
  setAuthTag(tag: Buffer): void;
  setAAD(buffer: Buffer): void;
};

/**
 * Structural stand-in for the Workers ExecutionContext: keeps the R2 put
 * alive after the response without depending on @cloudflare/workers-types,
 * which the app's own tsc run (Northflank build) does not provide.
 */
interface WorkerCtx {
  waitUntil(promise: Promise<unknown>): void;
}

function httpsUrl(value: string, base?: string): URL | null {
  try {
    const url = new URL(value, base);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

/** SSRF guard — same rules as src/lib/url-guard.ts. */
function isBlockedNetworkTarget(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true;
  if (host === "metadata.google.internal") return true;
  if (!host.includes(".") && !host.includes(":")) return true;

  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (host.includes(":")) {
    if (host === "::1" || host === "::") return true;
    if (host.startsWith("fe80") || host.startsWith("fc") || host.startsWith("fd")) return true;
    const mapped = host.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mapped) return isBlockedNetworkTarget(new URL(`http://${mapped[1]}/`));
  }
  return false;
}

function withPassthrough(upstreamRes: Response, extra: Record<string, string>): Headers {
  const headers = new Headers(extra);
  for (const name of PASSTHROUGH_HEADERS) {
    const value = upstreamRes.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

/**
 * Browsers' MediaSource rejects `video/iso.segment` in addSourceBuffer —
 * Shaka hands the segment Content-Type straight to MSE, so every fMP4
 * stream died with NotSupportedError once segments flowed through the
 * relay. `video/mp4` is the MIME browsers accept for the same CMAF bytes.
 */
function clientSegmentMime(contentType: string | null | undefined): string {
  const base = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (base === "video/iso.segment") return "video/mp4";
  if (base === "audio/iso.segment") return "audio/mp4";
  return contentType?.trim() || "application/octet-stream";
}

function withSegmentPassthrough(upstreamRes: Response): Headers {
  const headers = withPassthrough(upstreamRes, SEGMENT_HEADERS);
  headers.set("Content-Type", clientSegmentMime(upstreamRes.headers.get("content-type")));
  return headers;
}

/* ------------------------------------------------------------------ *
 * LPF (partidos) — mirrors sealed-url.ts openLpfUrl + hls-relay relaySegment
 * ------------------------------------------------------------------ */

const LPF_AAD = Buffer.from("goltv-lpf-relay");

function lpfKey(env: Env): Buffer {
  const secret = env.LPF_PROXY_SECRET?.trim();
  if (!secret) throw new Error("LPF_PROXY_SECRET is not configured");
  return sha256Key(secret);
}

function openLpfUrl(token: string, env: Env): string | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 12 + 17) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const cipherText = raw.subarray(12, raw.length - 16);

    const decipher = createDecipheriv("aes-256-gcm", lpfKey(env), iv) as GcmDecipher;
    decipher.setAAD(LPF_AAD);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(cipherText), decipher.final()]).toString("utf8");

    const parsed = JSON.parse(plain) as { u?: unknown; e?: unknown };
    if (typeof parsed.u !== "string" || typeof parsed.e !== "number") return null;
    if (parsed.e < Date.now()) return null;
    return httpsUrl(parsed.u)?.toString() ?? null;
  } catch {
    return null;
  }
}

/**
 * Upstream hosts the relay may fetch, from `HLS_STREAM_HOSTS` (comma-separated).
 * An entry ending in `*` matches by prefix (rotating CDN labels); any other
 * entry matches the host itself or its subdomains. No hosts are baked in.
 */
function isAllowedStreamUrl(url: URL, env: Env): boolean {
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (env.HLS_STREAM_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((entry) => {
      if (entry.endsWith("*")) return host.startsWith(entry.slice(0, -1));
      const suffix = entry.replace(/^\.+/, "");
      return host === suffix || host.endsWith(`.${suffix}`);
    });
}

/**
 * LPF playlist hosts configured on the app (`LPF_STREAM_HOSTS`). The populate
 * endpoint fetches these on behalf of Render, so the worker needs the same
 * allowlist or every LPF segment populate would 403.
 */
function isLpfStreamHostAllowed(url: URL, env: Env): boolean {
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (env.LPF_STREAM_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some(
      (suffix) =>
        host === suffix.replace(/^\./, "") ||
        host.endsWith(suffix.startsWith(".") ? suffix : `.${suffix}`)
    );
}

const PLAYER_PAGE_PATH_RE = /\/(?:framelatin|framestream)\.php$/i;

function isEmbedPlayerPage(url: URL, env: Env): boolean {
  const host = url.hostname.toLowerCase();
  const domains = (env.EMBED_PLAYER_DOMAINS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  const isPlayerHost = domains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
  return isPlayerHost && PLAYER_PAGE_PATH_RE.test(url.pathname);
}

function rot13(value: string): string {
  return value.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= "Z" ? 65 : 97;
    return String.fromCharCode(base + ((c.charCodeAt(0) - base + 13) % 26));
  });
}

function decodeMirrorParam(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return atob(rot13(decodeURIComponent(raw.slice(8))));
  } catch {
    return null;
  }
}

function mirrorBackupUrl(upstream: URL): URL | null {
  const rawQuery = upstream.search;
  if (!rawQuery.includes("_ctuph=") || !rawQuery.includes("_ctump=")) return null;
  const pick = (key: string): string | null => {
    const m = rawQuery.match(new RegExp(`[?&]${key}=([^&]*)`));
    return m ? m[1] : null;
  };
  const path = decodeMirrorParam(pick("_ctuph"));
  const mirror = decodeMirrorParam(pick("_ctump"));
  if (!path || !mirror) return null;
  const host = mirror.split("@").pop();
  if (!host) return null;
  try {
    const url = new URL(`https://${host}${path}`);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

const EDGE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function upstreamHeaders(upstream: URL, range: string | null, env: Env): Record<string, string> {
  // Always send a browser UA: upstream CDNs (tribuna.lol included) bot-block
  // the default worker/empty agent with a bare "Forbidden" body, which then
  // gets cached as immutable for 24h and black-screens the player.
  const headers: Record<string, string> = { Accept: "*/*", "User-Agent": EDGE_UA };
  if (range) headers.Range = range;
  if (upstream.hostname.startsWith("fhlsport")) {
    const referer = env.PLAYER_SIX_REFERER?.trim();
    if (referer) headers["Referer"] = referer;
  }
  return headers;
}

async function fetchWithMirrorFallback(
  upstream: URL,
  range: string | null,
  env: Env,
  timeoutMs = UPSTREAM_TIMEOUT_MS
): Promise<Response> {
  const headers = upstreamHeaders(upstream, range, env);
  const candidates: URL[] = [];
  const backup = mirrorBackupUrl(upstream);
  if (backup && backup.hostname !== upstream.hostname && !isBlockedNetworkTarget(backup)) {
    candidates.push(backup);
  }
  candidates.push(upstream);

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate, {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok || res.status === 206 || candidate === candidates[candidates.length - 1]) {
        return res;
      }
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("all upstream candidates failed");
}

/**
 * Populate-side parallel range fetch. Viewers are throttled per connection
 * by the upstream CDNs (~300-500KB/s), but the populate is the only consumer
 * that needs the whole object — splitting it into concurrent Range GETs
 * multiplies throughput so R2 fills before the player asks for the segment.
 *
 * The probe doubles as slice zero: `bytes=0-N` either returns 206 +
 * Content-Range (seekable object → fan out the rest) or 200 with the full
 * body (range ignored → buffer it like a normal fetch). Returns null when
 * any part fails so callers can retry on the next playlist poll.
 */
const RANGE_PROBE_BYTES = 256 * 1024;
const POPULATE_PARTS = 4;

interface RangeFetchResult {
  status: number;
  headers: Headers;
  body: ArrayBuffer;
}

async function fetchUpstreamRanges(
  upstream: URL,
  env: Env,
  timeoutMs: number
): Promise<RangeFetchResult | null> {
  let probe: Response;
  try {
    probe = await fetchWithMirrorFallback(
      upstream,
      `bytes=0-${RANGE_PROBE_BYTES - 1}`,
      env,
      timeoutMs
    );
  } catch {
    return null;
  }
  if (!probe.ok && probe.status !== 206) return null;

  const contentRange = probe.headers.get("content-range") ?? "";
  const total = Number(contentRange.match(/\/(\d+)\s*$/)?.[1] ?? 0);
  const ranged = probe.status === 206 && Number.isFinite(total) && total > 0;

  // A 206 without a parseable total would buffer only a slice — refuse it.
  if (probe.status === 206 && !ranged) return null;

  // Range ignored: the probe body already is the whole object.
  if (!ranged) {
    try {
      return { status: probe.status, headers: probe.headers, body: await probe.arrayBuffer() };
    } catch {
      return null;
    }
  }

  const probeBody = await probe.arrayBuffer().catch(() => null);
  if (!probeBody) return null;
  // The probe already covers the whole object.
  if (total <= RANGE_PROBE_BYTES) {
    const headers = new Headers(probe.headers);
    headers.delete("Content-Range");
    headers.set("Content-Length", String(total));
    return { status: 200, headers, body: probeBody };
  }

  const rest = total - RANGE_PROBE_BYTES;
  const chunk = Math.ceil(rest / POPULATE_PARTS);
  const parts = await Promise.all(
    Array.from({ length: POPULATE_PARTS }, (_, i) => {
      const a = RANGE_PROBE_BYTES + i * chunk;
      const b = Math.min(total - 1, RANGE_PROBE_BYTES + (i + 1) * chunk - 1);
      return fetchWithMirrorFallback(upstream, `bytes=${a}-${b}`, env, timeoutMs)
        .then(async (res) => {
          if (res.status !== 206 && !res.ok) return null;
          return res.arrayBuffer();
        })
        .catch(() => null);
    })
  );

  let sum = probeBody.byteLength;
  for (const part of parts) {
    if (part === null) return null;
    sum += part.byteLength;
  }
  // A part that came back short means a truncated transfer — reject rather
  // than store a corrupt object.
  if (sum !== total) return null;

  const out = new Uint8Array(sum);
  let offset = 0;
  out.set(new Uint8Array(probeBody), offset);
  offset += probeBody.byteLength;
  for (const part of parts) {
    if (part === null) return null;
    out.set(new Uint8Array(part), offset);
    offset += part.byteLength;
  }

  const headers = new Headers(probe.headers);
  headers.delete("Content-Range");
  headers.set("Content-Length", String(total));
  return { status: 200, headers, body: out.buffer };
}

async function handleLpfSeg(request: Request, env: Env, url: URL, ctx?: WorkerCtx): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const rawToken = url.searchParams.get("t");
  const rawPlain = url.searchParams.get("u");

  let target: string | null = null;
  if (rawToken) {
    try {
      target = openLpfUrl(rawToken, env);
    } catch {
      target = null;
    }
    if (!target) {
      return new Response("Invalid or expired stream token", { status: 400 });
    }
  } else {
    target = rawPlain;
  }

  let upstream: URL;
  try {
    upstream = new URL(target ?? "");
  } catch {
    return new Response("Missing or invalid segment URL", { status: 400 });
  }
  if (upstream.protocol !== "https:") {
    return new Response("Segment URL not allowed", { status: 403 });
  }
  if (isEmbedPlayerPage(upstream, env)) {
    return new Response("Player pages are not segments", { status: 400 });
  }
  // Embed-playlist segments carry ?k=embed: their CDNs rotate hosts, so they
  // skip the stream allowlist and rely on the sealed token + SSRF guard.
  const segKind = url.searchParams.get("k") === "embed" ? "embed" : "lpf";
  if (segKind === "embed") {
    if (isBlockedNetworkTarget(upstream)) {
      return new Response(`Blocked segment host: ${upstream.hostname}`, { status: 403 });
    }
  } else if (!isAllowedStreamUrl(upstream, env) && !isLpfStreamHostAllowed(upstream, env)) {
    return new Response("Stream host not allowed", { status: 403 });
  }

  const range = request.headers.get("range");
  const bucket = env.SEGMENTS_BUCKET;

  // Serve from R2 when the proactive populate already stored the segment.
  // A miss falls through to the plain upstream passthrough below: writing
  // the segment to R2 on the viewer path doubles the per-byte CPU cost of
  // every cold segment (tee + upload), which is what pushed this worker
  // over the Free-plan CPU limit and cut playback mid-stream. R2 is filled
  // exclusively by /api/populate — one call per unique segment instead of
  // one per viewer.
  if (bucket && request.method === "GET" && !range) {
    const tokenForKey = rawToken ?? upstream.toString();
    const key = r2SegmentKey(segKind, tokenForKey);
    const fromR2 = await r2ServeSegment(bucket, key);
    if (fromR2) return fromR2;
  }

  // Playlists relay straight through with no-store — never cached anywhere.
  if (upstream.pathname.toLowerCase().endsWith(".m3u8")) {
    try {
      const playlistRes = await fetchWithMirrorFallback(upstream, range, env, POPULATE_TIMEOUT_MS);
      return new Response(playlistRes.body, {
        status: playlistRes.status,
        headers: withPassthrough(playlistRes, NO_STORE_HEADERS),
      });
    } catch (error) {
      console.warn("[seg-relay] playlist upstream failed:", error);
      return new Response("Stream unavailable", { status: 502 });
    }
  }

  // Passthrough to upstream (misses, Range requests or R2 disabled).
  try {
    const upstreamRes = await fetchWithMirrorFallback(upstream, range, env);

    if (!upstreamRes.ok) {
      console.log(
        JSON.stringify({
          evt: "seg-upstream-error",
          status: upstreamRes.status,
          host: upstream.hostname,
          path: upstream.pathname.slice(0, 120),
        })
      );
    }

    const contentType = upstreamRes.headers.get("content-type") ?? "";
    const isPlaylist =
      upstream.pathname.toLowerCase().endsWith(".m3u8") || contentType.includes("mpegurl");

    if (isPlaylist) {
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: withPassthrough(upstreamRes, NO_STORE_HEADERS),
      });
    }

    // Only successful segment bodies are immutable; caching an upstream 4xx/5xx
    // for 24h would pin a transient failure at the edge.
    const okHeaders = upstreamRes.ok
      ? withSegmentPassthrough(upstreamRes)
      : withPassthrough(upstreamRes, NO_STORE_HEADERS);

    if (request.method === "HEAD") {
      return new Response(null, {
        status: upstreamRes.status,
        headers: okHeaders,
      });
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: okHeaders,
    });
  } catch (error) {
    console.warn("[seg-relay] lpf upstream failed:", error);
    return new Response("Upstream stream unavailable", { status: 502 });
  }
}

/* ------------------------------------------------------------------ *
 * Canales — mirrors streams.ts openCanalToken + canal seg route
 * ------------------------------------------------------------------ */

const CANAL_AAD = Buffer.from("goltv-canales-relay");

function canalKey(env: Env): Buffer {
  const secret = env.CANALES_PROXY_SECRET?.trim();
  if (!secret) throw new Error("CANALES_PROXY_SECRET is not configured");
  return sha256Key(secret);
}

interface CanalToken {
  url: string;
  encrypted: boolean;
}

function openCanalToken(token: string, env: Env): CanalToken | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 12 + 17) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const cipherText = raw.subarray(12, raw.length - 16);

    const decipher = createDecipheriv("aes-256-gcm", canalKey(env), iv) as GcmDecipher;
    decipher.setAAD(CANAL_AAD);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(cipherText), decipher.final()]).toString("utf8");

    const parsed = JSON.parse(plain) as { u?: unknown; e?: unknown; k?: unknown };
    if (typeof parsed.u !== "string" || typeof parsed.e !== "number") return null;
    if (parsed.e < Date.now()) return null;
    const url = httpsUrl(parsed.u);
    if (!url) return null;
    return { url: url.toString(), encrypted: parsed.k === 1 };
  } catch {
    return null;
  }
}

const DASH_PLACEHOLDERS: Array<[string, string]> = [
  ["$Time$", "time"],
  ["$Number$", "number"],
  ["$Bandwidth$", "bandwidth"],
  ["$RepresentationID$", "representationid"],
];

function expandDashTemplate(url: string, params: URLSearchParams): string {
  let expanded = url;
  for (const [placeholder, name] of DASH_PLACEHOLDERS) {
    const value = params.get(name);
    if (value) expanded = expanded.split(placeholder).join(value);
  }
  return expanded;
}

function isCanalStreamHost(url: URL, env: Env): boolean {
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return (env.CANALES_STREAM_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .some((suffix) => host === suffix.replace(/^\./, "") || host.endsWith(suffix.startsWith(".") ? suffix : `.${suffix}`));
}

/** Renames the encryption boxes so clear media reads as unencrypted (1:1 port). */
function neutralizeDrmBoxes(buffer: Buffer): Buffer {
  const copy = Buffer.from(buffer);
  const swaps = ["pssh", "sinf", "senc", "saiz", "saio", "sbgp", "sgpd", "encv", "enca"];
  for (const tag of swaps) {
    const to = tag === "encv" ? "avc1" : tag === "enca" ? "mp4a" : "free";
    let index = copy.indexOf(tag);
    while (index !== -1) {
      copy.write(to, index, 4, "latin1");
      index = copy.indexOf(tag);
    }
  }
  return copy;
}

async function canalFetchUpstream(url: URL, headers: Record<string, string>): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.ok || res.status < 500) return res;
      lastError = new Error(`upstream ${res.status}`);
    } catch (error) {
      lastError = error;
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  throw lastError instanceof Error ? lastError : new Error("upstream unavailable");
}

async function handleCanalSeg(request: Request, env: Env, url: URL, ctx?: WorkerCtx): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }

  const rawToken = url.searchParams.get("t");
  const sealed = rawToken ? openCanalToken(rawToken, env) : null;
  if (!sealed) {
    return new Response("Invalid stream reference", { status: 400 });
  }

  // The player substitutes the DASH placeholders next to the sealed token.
  let target = expandDashTemplate(sealed.url, url.searchParams);

  // Low latency HLS part requests carry their own query parameters.
  const partParams = new URLSearchParams();
  for (const name of ["_HLS_msn", "_HLS_part", "_HLS_skip"]) {
    const value = url.searchParams.get(name);
    if (value !== null) partParams.set(name, value);
  }
  if ([...partParams.keys()].length > 0) {
    const withParts = new URL(target);
    for (const [name, value] of partParams) withParts.searchParams.set(name, value);
    target = withParts.toString();
  }

  let upstream: URL;
  try {
    upstream = new URL(target);
  } catch {
    return new Response("Missing or invalid segment URL", { status: 400 });
  }
  if (!isCanalStreamHost(upstream, env)) {
    return new Response("Stream host not allowed", { status: 403 });
  }

  const range = request.headers.get("range");
  // Concrete segment URL keys R2: repeat viewers are served from the bucket
  // instead of fetching upstream again. Range requests bypass the bucket —
  // slicing stored bodies is not worth it for a rare path.
  const r2Key =
    env.SEGMENTS_BUCKET && request.method === "GET" && !range
      ? canalDashR2Key(upstream)
      : null;
  if (r2Key && env.SEGMENTS_BUCKET) {
    const stored = await r2ServeSegment(env.SEGMENTS_BUCKET, r2Key);
    if (stored) return stored;
  }

  try {
    const headers: Record<string, string> = { Accept: "*/*" };
    if (range) headers.Range = range;

    const upstreamRes = await canalFetchUpstream(upstream, headers);

    if (!upstreamRes.ok) {
      return new Response("Stream unavailable", {
        status: upstreamRes.status === 404 ? 503 : upstreamRes.status,
      });
    }

    const contentType = upstreamRes.headers.get("content-type") ?? "";
    const isPlaylist =
      upstream.pathname.toLowerCase().endsWith(".m3u8") || contentType.includes("mpegurl");
    const isManifest =
      upstream.pathname.toLowerCase().endsWith(".mpd") || contentType.includes("dash");

    // Playlists/manifests must never be cached.
    if (isPlaylist || isManifest) {
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: withPassthrough(upstreamRes, NO_STORE_HEADERS),
      });
    }

    if (request.method === "HEAD") {
      return new Response(null, {
        status: upstreamRes.status,
        headers: withSegmentPassthrough(upstreamRes),
      });
    }

    const isInit = upstream.pathname.toLowerCase().includes("-init.");
    const needsDrmRewrite = isInit && !sealed.encrypted;

    // Everything except unencrypted init segments streams straight through —
    // tee into R2 on a miss instead of buffering the whole segment.
    if (!needsDrmRewrite) {
      if (r2Key && env.SEGMENTS_BUCKET && upstreamRes.body) {
        const [forR2, forClient] = upstreamRes.body.tee();
        const put = r2PutSegment(
          env,
          "canal-dash",
          upstream.href,
          forR2,
          contentType || "application/octet-stream"
        ).catch(() => {});
        if (ctx) ctx.waitUntil(put);
        else await put;
        return new Response(forClient, {
          status: upstreamRes.status,
          statusText: upstreamRes.statusText,
          headers: withSegmentPassthrough(upstreamRes),
        });
      }
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: withSegmentPassthrough(upstreamRes),
      });
    }

    const body = Buffer.from(await upstreamRes.arrayBuffer());
    const finalBody = neutralizeDrmBoxes(body);

    // Populate-on-miss: the first viewer of this segment seeds R2 so the
    // rest of the audience is served from the bucket/edge. A failed put
    // must not break playback, so it is swallowed.
    if (r2Key && env.SEGMENTS_BUCKET) {
      await r2PutSegment(
        env,
        "canal-dash",
        upstream.href,
        finalBody,
        contentType || "application/octet-stream"
      ).catch(() => {});
    }

    return new Response(new Uint8Array(finalBody), {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: withSegmentPassthrough(upstreamRes),
    });
  } catch (error) {
    console.warn("[seg-relay] canal upstream failed:", error);
    return new Response("Stream unavailable", { status: 502 });
  }
}

/* ------------------------------------------------------------------ *
 * R2 populate — pre-fetch segments into the bucket so viewers are
 * served by the CDN/R2 layer instead of this worker.
 * ------------------------------------------------------------------ */

/** Minimal R2Bucket surface used here (avoids a workers-types dependency). */
interface R2ObjectLike {
  size?: number;
  arrayBuffer?(): Promise<ArrayBuffer>;
  body?: ReadableStream | null;
  httpMetadata?: { contentType?: string; cacheControl?: string };
}

interface R2ListedObject {
  key: string;
  size?: number;
  httpMetadata?: { contentType?: string; cacheControl?: string };
}

interface R2BucketLike {
  head(key: string): Promise<R2ObjectLike | null>;
  get(key: string): Promise<R2ObjectLike | null>;
  list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ objects: R2ListedObject[]; truncated: boolean; cursor?: string }>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }
  ): Promise<unknown>;
}

function r2SegmentKey(kind: string, token: string): string {
  const hex = createHash("sha256").update(token).digest("hex");
  return `v1/${kind}/${hex.slice(0, 48)}`;
}

async function r2PutSegment(
  env: Env,
  kind: string,
  token: string,
  body: ArrayBuffer | Uint8Array | ReadableStream,
  contentType: string
): Promise<string> {
  const bucket = env.SEGMENTS_BUCKET;
  if (!bucket) throw new Error("SEGMENTS_BUCKET binding missing");
  const key = r2SegmentKey(kind, token);
  await bucket.put(key, body, {
    httpMetadata: {
      contentType: clientSegmentMime(contentType),
      cacheControl: "public, max-age=86400, immutable",
    },
  });
  return key;
}

async function r2HasSegment(env: Env, kind: string, token: string): Promise<boolean> {
  const bucket = env.SEGMENTS_BUCKET;
  if (!bucket) return false;
  return (await bucket.head(r2SegmentKey(kind, token))) !== null;
}

/**
 * DASH media templates seal the URL *before* the player expands `$Number$`,
 * so one token maps to many concrete segments and cannot key R2 directly.
 * The expanded upstream URL is deterministic per segment, so it keys the
 * object instead: first viewer populates, everyone else hits R2.
 */
function canalDashR2Key(upstream: URL): string {
  return r2SegmentKey("canal-dash", upstream.href);
}

/** Serves a stored segment body, or null when the object is absent.
 *  Streams the R2 body instead of buffering it — a 4MB segment no longer
 *  gets copied through worker memory on every viewer request. */
async function r2ServeSegment(
  bucket: R2BucketLike,
  key: string
): Promise<Response | null> {
  const obj = await bucket.get(key).catch(() => null);
  if (!obj) return null;
  const headers = new Headers(SEGMENT_HEADERS);
  headers.set("Content-Type", clientSegmentMime(obj.httpMetadata?.contentType));
  if (obj.size != null) headers.set("Content-Length", String(obj.size));
  if (obj.body) {
    return new Response(obj.body, { status: 200, headers });
  }
  if (!obj.arrayBuffer) return null;
  const body = await obj.arrayBuffer();
  if (obj.size == null) headers.set("Content-Length", String(body.byteLength));
  return new Response(body, { status: 200, headers });
}

/**
 * Rejects bodies that would poison R2: a truncated transfer (upstream closed
 * early but fetch still resolved) or a TS segment whose payload does not
 * start on a 188-byte sync boundary. A corrupt object is worse than a 502 —
 * it hangs or fails every viewer at that timestamp until the token bucket
 * rotates, and the edge caches the URL as immutable.
 */
function segmentBodySanity(
  body: ArrayBuffer | Uint8Array,
  contentType: string,
  contentLength: string | null,
  pathname = ""
): string | null {
  if (body.byteLength === 0) return "empty body";
  if (contentLength) {
    const expected = Number(contentLength);
    if (Number.isFinite(expected) && expected > 0 && body.byteLength !== expected) {
      return `truncated ${body.byteLength}/${expected}`;
    }
  }
  const looksTs =
    contentType.includes("mp2t") || /\.ts($|\?)/i.test(pathname);
  if (looksTs && body.byteLength >= 188) {
    const first = body instanceof Uint8Array ? body[0] : new Uint8Array(body)[0];
    if (first !== 0x47) return "bad ts sync";
  }
  return null;
}

interface PopulateResult {
  status: number;
  body: string;
}

/** Fetches one HLS segment upstream and stores it in R2.
 *  kind "embed" covers segments discovered inside allowlisted embed player
 *  pages: their CDNs rotate hosts, so instead of the stream-host allowlist
 *  they rely on the sealed token (only the app can mint it) plus the SSRF
 *  guard. */
async function populateLpf(env: Env, url: URL, kind = "lpf"): Promise<PopulateResult> {
  const rawToken = url.searchParams.get("t");
  const rawPlain = url.searchParams.get("u");

  let target: string | null = null;
  if (rawToken) {
    try {
      target = openLpfUrl(rawToken, env);
    } catch {
      target = null;
    }
    if (!target) return { status: 400, body: "Invalid or expired stream token" };
  } else {
    target = rawPlain;
  }

  let upstream: URL;
  try {
    upstream = new URL(target ?? "");
  } catch {
    return { status: 400, body: "Missing or invalid segment URL" };
  }
  if (upstream.protocol !== "https:") return { status: 403, body: "Segment URL not allowed" };
  if (isEmbedPlayerPage(upstream, env)) return { status: 400, body: "Player pages are not segments" };
  if (kind === "embed") {
    if (isBlockedNetworkTarget(upstream)) {
      return { status: 403, body: `Blocked segment host: ${upstream.hostname}` };
    }
  } else if (!isAllowedStreamUrl(upstream, env) && !isLpfStreamHostAllowed(upstream, env)) {
    return { status: 403, body: `Stream host not allowed: ${upstream.hostname}` };
  }

  const tokenForKey = rawToken ?? upstream.toString();
  if (await r2HasSegment(env, kind, tokenForKey)) {
    return { status: 200, body: "exists" };
  }

  // Parallel range fetch: the upstream throttles per connection, so one
  // populate pulls the segment in concurrent slices and R2 fills ahead of
  // the viewers that will read it.
  const ranged = await fetchUpstreamRanges(upstream, env, POPULATE_TIMEOUT_MS);
  if (!ranged) return { status: 502, body: "upstream unreachable" };
  if (ranged.status < 200 || ranged.status >= 300) {
    return { status: 502, body: `upstream ${ranged.status}` };
  }

  const contentType = ranged.headers.get("content-type") ?? "";
  const isPlaylist =
    upstream.pathname.toLowerCase().endsWith(".m3u8") || contentType.includes("mpegurl");
  if (isPlaylist) return { status: 200, body: "skip-playlist" };

  const body = ranged.body;
  const sanity = segmentBodySanity(
    body,
    contentType,
    ranged.headers.get("content-length"),
    upstream.pathname
  );
  if (sanity) return { status: 502, body: sanity };
  const head = new TextDecoder().decode(body.slice(0, 64));
  if (contentType.includes("text/html") || /^\s*</.test(head)) {
    return { status: 502, body: "upstream html" };
  }
  try {
    await r2PutSegment(env, kind, tokenForKey, body, contentType);
  } catch (error) {
    console.warn(
      "[seg-relay] lpf put failed:",
      error instanceof Error ? error.message : error
    );
    return { status: 502, body: "store failed" };
  }
  return { status: 200, body: "stored" };
}

/** Fetches one canal HLS segment upstream and stores it in R2. */
async function populateCanal(env: Env, url: URL): Promise<PopulateResult> {
  const rawToken = url.searchParams.get("t");
  const sealed = rawToken ? openCanalToken(rawToken, env) : null;
  if (!sealed || !rawToken) return { status: 400, body: "Invalid stream reference" };

  let target = expandDashTemplate(sealed.url, url.searchParams);
  const partParams = new URLSearchParams();
  for (const name of ["_HLS_msn", "_HLS_part", "_HLS_skip"]) {
    const value = url.searchParams.get(name);
    if (value !== null) partParams.set(name, value);
  }
  if ([...partParams.keys()].length > 0) {
    const withParts = new URL(target);
    for (const [name, value] of partParams) withParts.searchParams.set(name, value);
    target = withParts.toString();
  }

  let upstream: URL;
  try {
    upstream = new URL(target);
  } catch {
    return { status: 400, body: "Missing or invalid segment URL" };
  }
  if (!isCanalStreamHost(upstream, env)) {
    return { status: 403, body: `Stream host not allowed: ${upstream.hostname}` };
  }

  if (await r2HasSegment(env, "canal", rawToken)) {
    return { status: 200, body: "exists" };
  }

  // Same parallel-range fetch as populateLpf: canal CDNs throttle per
  // connection too, and the populate is the only consumer that needs the
  // whole object before viewers read it from R2.
  const ranged = await fetchUpstreamRanges(upstream, env, POPULATE_TIMEOUT_MS);
  if (!ranged) return { status: 502, body: "upstream unreachable" };
  if (ranged.status < 200 || ranged.status >= 300) {
    return { status: 502, body: `upstream ${ranged.status}` };
  }

  const contentType = ranged.headers.get("content-type") ?? "";
  const isPlaylist =
    upstream.pathname.toLowerCase().endsWith(".m3u8") || contentType.includes("mpegurl");
  const isManifest =
    upstream.pathname.toLowerCase().endsWith(".mpd") || contentType.includes("dash");
  if (isPlaylist || isManifest) return { status: 200, body: "skip-playlist" };

  const isInit = upstream.pathname.toLowerCase().includes("-init.");
  if (isInit && !sealed.encrypted) {
    // Init segments are tiny and need DRM box neutralization — buffer them.
    const buf = Buffer.from(ranged.body);
    const sanity = segmentBodySanity(
      buf,
      contentType,
      ranged.headers.get("content-length"),
      upstream.pathname
    );
    if (sanity) return { status: 502, body: sanity };
    const finalBody = neutralizeDrmBoxes(buf);
    await r2PutSegment(env, "canal", rawToken, finalBody, contentType);
    return { status: 200, body: "stored" };
  }

  const body = ranged.body;
  const sanity = segmentBodySanity(
    body,
    contentType,
    ranged.headers.get("content-length"),
    upstream.pathname
  );
  if (sanity) return { status: 502, body: sanity };
  try {
    await r2PutSegment(env, "canal", rawToken, body, contentType);
  } catch (error) {
    console.warn(
      "[seg-relay] canal put failed:",
      error instanceof Error ? error.message : error
    );
    return { status: 502, body: "store failed" };
  }
  return { status: 200, body: "stored" };
}

/**
 * Badge/logo hosts allowed through populate — `IMG_PROXY_HOSTS` env
 * (comma-separated hostnames). Mirrors `IMG_PROXY_HOSTS` in
 * src/lib/public-url.ts. Image populate opens the same daily-bucket sealed
 * tokens the app seals, so without this list the endpoint could fetch
 * arbitrary https URLs.
 */
function isImgHostAllowed(hostname: string, env: Env): boolean {
  const host = hostname.toLowerCase();
  return (env.IMG_PROXY_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
    .includes(host);
}

const IMG_MAX_BYTES = 8 * 1024 * 1024;
const IMG_FETCH_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Fetches one badge/logo upstream and stores it in R2 for edge serving. */
async function populateImg(env: Env, url: URL): Promise<PopulateResult> {
  const rawToken = url.searchParams.get("t");
  if (!rawToken) return { status: 400, body: "Missing or invalid image token" };

  const target = openLpfUrl(rawToken, env);
  if (!target) return { status: 400, body: "Invalid or expired image token" };

  let upstream: URL;
  try {
    upstream = new URL(target);
  } catch {
    return { status: 400, body: "Missing or invalid image URL" };
  }
  if (upstream.protocol !== "https:") {
    return { status: 403, body: "Image URL not allowed" };
  }
  if (!isImgHostAllowed(upstream.hostname, env)) {
    return { status: 403, body: `Image host not allowed: ${upstream.hostname}` };
  }

  if (await r2HasSegment(env, "img", rawToken)) {
    return { status: 200, body: "exists" };
  }

  const upstreamRes = await fetch(upstream, {
    headers: {
      "User-Agent": IMG_FETCH_UA,
      Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });
  // A 404 means the badge is gone upstream for good: report success so
  // Render stops retrying it every dedup window all day. Other failures
  // stay 502 so transient CDN hiccups keep retrying.
  if (upstreamRes.status === 404) return { status: 200, body: "missing" };
  if (!upstreamRes.ok) return { status: 502, body: `upstream ${upstreamRes.status}` };

  const contentType = upstreamRes.headers.get("content-type") ?? "";
  // A badge CDN answering HTML/text means the image is gone — storing it
  // would serve a broken badge from the edge for a day.
  if (contentType && !contentType.startsWith("image/") && contentType !== "application/octet-stream") {
    return { status: 200, body: "skip-nonimage" };
  }

  const body = await upstreamRes.arrayBuffer();
  if (body.byteLength > IMG_MAX_BYTES) return { status: 200, body: "too-large" };

  await r2PutSegment(env, "img", rawToken, body, contentType || "image/png");
  return { status: 200, body: "stored" };
}

/** Max tokens per batched populate invocation (bounds subrequests per call). */
const POPULATE_BATCH_MAX = 12;
/** Concurrent upstream fetches inside one batched invocation. */
const POPULATE_BATCH_CONCURRENCY = 4;

async function handlePopulate(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
  }
  const kind = url.searchParams.get("kind");

  // Batched mode: repeated ?t= params populate several segments inside a
  // single worker invocation — one counted request instead of one per
  // segment. Each token gets its own synthetic URL so the per-kind
  // handlers (token open, allowlists, R2 keys) run unchanged.
  const tokens = url.searchParams.getAll("t").filter(Boolean);
  if (tokens.length > 1) {
    const results: Record<string, number> = {};
    for (let i = 0; i < Math.min(tokens.length, POPULATE_BATCH_MAX); i += POPULATE_BATCH_CONCURRENCY) {
      await Promise.all(
        tokens.slice(i, i + POPULATE_BATCH_CONCURRENCY).map(async (token) => {
          const perToken = new URL(url.toString());
          perToken.searchParams.set("t", token);
          try {
            const result =
              kind === "canal"
                ? await populateCanal(env, perToken)
                : kind === "img"
                  ? await populateImg(env, perToken)
                  : await populateLpf(env, perToken, kind === "embed" ? "embed" : "lpf");
            results[token] = result.status;
          } catch {
            results[token] = 502;
          }
        })
      );
    }
    return Response.json({ results }, { headers: { ...CORS_HEADERS } });
  }

  try {
    const result =
      kind === "canal"
        ? await populateCanal(env, url)
        : kind === "img"
          ? await populateImg(env, url)
          : await populateLpf(env, url, kind === "embed" ? "embed" : "lpf");
    return new Response(result.body, {
      status: result.status,
      headers: { "Content-Type": "text/plain", ...CORS_HEADERS },
    });
  } catch (error) {
    console.warn("[seg-relay] populate failed:", error);
    return new Response("Populate failed", { status: 502 });
  }
}

/* ------------------------------------------------------------------ *
 * Entry point
 * ------------------------------------------------------------------ */

interface Env {
  LPF_PROXY_SECRET?: string;
  LPF_STREAM_HOSTS?: string;
  CANALES_PROXY_SECRET?: string;
  CANALES_STREAM_HOSTS?: string;
  PLAYER_SIX_REFERER?: string;
  EMBED_PLAYER_DOMAINS?: string;
  HLS_STREAM_HOSTS?: string;
  IMG_PROXY_HOSTS?: string;
  SEGMENTS_BUCKET?: R2BucketLike;
}

/** Serves R2 objects for media.goltv.stream with CORS headers. */
async function handleMediaR2(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const bucket = env.SEGMENTS_BUCKET;
  if (!bucket) return new Response("R2 not configured", { status: 500 });

  // Path: /v1/<kind>/<hex>
  const pathParts = url.pathname.split("/").filter(Boolean);
  if (pathParts.length !== 3 || pathParts[0] !== "v1") {
    return new Response("Not found", { status: 404 });
  }
  const [, kind, hex] = pathParts;
  const key = `v1/${kind}/${hex}`;

  const obj = await bucket.get(key).catch(() => null);
  if (!obj) return new Response("Not found", { status: 404 });

  const headers = new Headers(SEGMENT_HEADERS);
  headers.set("Content-Type", clientSegmentMime(obj.httpMetadata?.contentType));
  headers.set("Access-Control-Allow-Origin", "*");
  if (obj.size != null) headers.set("Content-Length", String(obj.size));

  if (obj.body) {
    return new Response(obj.body, { status: 200, headers });
  }
  if (!obj.arrayBuffer) return new Response("Not found", { status: 404 });
  const body = await obj.arrayBuffer();
  if (obj.size == null) headers.set("Content-Length", String(body.byteLength));
  return new Response(body, { status: 200, headers });
}

/**
 * One-shot admin: rewrites stored segment Content-Type metadata so MSE
 * clients get `video/mp4` instead of `video/iso.segment`. Objects populated
 * before the mime normalization keep serving the old type through the
 * direct R2 URL (which bypasses this worker), so they need a metadata
 * rewrite — the body streams R2→R2 without leaving Cloudflare.
 * Guarded by CANALES_PROXY_SECRET via ?key= or x-admin-key.
 */
async function handleFixSegMime(request: Request, env: Env, url: URL): Promise<Response> {
  const secret = env.CANALES_PROXY_SECRET?.trim();
  const provided = url.searchParams.get("key") ?? request.headers.get("x-admin-key") ?? "";
  if (!secret || provided !== secret) {
    return new Response("Forbidden", { status: 403 });
  }
  const bucket = env.SEGMENTS_BUCKET;
  if (!bucket) return new Response("R2 not configured", { status: 500 });
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  }

  const prefix = (url.searchParams.get("prefix") ?? "v1/").replace(/\/+$/, "") + "/";
  const maxObjects = Math.min(Number(url.searchParams.get("max") ?? "5000") || 5000, 20000);
  let cursor: string | undefined;
  let scanned = 0;
  let fixed = 0;
  const fixedKeys: string[] = [];

  do {
    const listed = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const item of listed.objects) {
      if (scanned >= maxObjects) break;
      scanned++;
      const ct = item.httpMetadata?.contentType ?? "";
      const base = ct.split(";")[0].trim().toLowerCase();
      const fixedType =
        base === "video/iso.segment" ? "video/mp4"
        : base === "audio/iso.segment" ? "audio/mp4"
        : null;
      if (!fixedType) continue;
      const obj = await bucket.get(item.key).catch(() => null);
      if (!obj?.body) continue;
      await bucket
        .put(item.key, obj.body, {
          httpMetadata: {
            contentType: fixedType,
            cacheControl: obj.httpMetadata?.cacheControl || "public, max-age=86400, immutable",
          },
        })
        .catch(() => {});
      fixed++;
      if (fixedKeys.length < 20) fixedKeys.push(item.key);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor && scanned < maxObjects);

  return Response.json({ scanned, fixed, prefix, fixedKeys });
}

export default {
  async fetch(request: Request, env: Env, ctx: WorkerCtx): Promise<Response> {
    const t0 = performance.now();
    const url = new URL(request.url);

    let res: Response;
    // media.goltv.stream serves R2 objects with CORS; /v1/* on workers.dev is
    // the same handler so MEDIA_CDN_BASE can point here and every stored
    // segment gets the MSE-safe Content-Type regardless of object metadata.
    if (url.hostname === "media.goltv.stream" || url.pathname.startsWith("/v1/")) {
      res = await handleMediaR2(request, env, url);
    } else if (url.pathname === "/api/admin/fix-seg-mime") {
      res = await handleFixSegMime(request, env, url);
    } else if (url.pathname === "/api/hls/seg" || url.pathname.startsWith("/api/hls/seg/")) {
      res = await handleLpfSeg(request, env, url, ctx);
    } else if (url.pathname === "/api/canales/seg" || url.pathname.startsWith("/api/canales/seg/")) {
      res = await handleCanalSeg(request, env, url, ctx);
    } else if (url.pathname === "/api/populate" || url.pathname.startsWith("/api/populate/")) {
      res = await handlePopulate(request, env, url);
    } else {
      res = new Response("Not found", { status: 404 });
    }

    // Slow-request log: wall time up to response creation approximates the
    // CPU cost (streaming bodies are not counted — they flush after return).
    // Only requests over 25ms are logged so Workers Logs stays readable.
    const ms = performance.now() - t0;
    if (ms > 25) {
      console.log(
        JSON.stringify({
          route: url.pathname,
          method: request.method,
          status: res.status,
          ms: Math.round(ms * 10) / 10,
        })
      );
    }
    return res;
  },
};
