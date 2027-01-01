import { getCache, setCache } from "./cache";
import { isAllowedStreamUrl, toEmbedRelayUrl, toHlsProxyUrl } from "./hls-proxy";
import type { Channel } from "./types";

/**
 * Resolution of frame-restricted player embeds.
 *
 * The feed's "generated" rows point at a static wrapper page that only builds
 * the real player URL in the browser (`?id=<ch>` becomes
 * `<edge>.<domain>/framelatin.php?ch=<ch>`) and then frames a page whose CSP
 * `frame-ancestors` refuses every origin but the provider's own family. The
 * player page itself answers `?_json=1` with the signed HLS path — but only for
 * requests that advertise `Sec-Fetch-Dest: iframe`; anything else is redirected
 * away. Resolving both steps server-side turns the blocked signal into a plain
 * HLS playlist that the native player can render.
 */

export const EMBED_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Player-family domains, all from `EMBED_PLAYER_DOMAINS` (comma-separated). */

const WRAPPER_PATH_RE = /\/(?:streamlat|streameast)\.html$/i;
/**
 * Player pages of the same family: `framelatin.php?ch=` (football feeds) and
 * `framestream.php?id=` (the boxing/MMA wrapper). Both answer `?_json=1` with a
 * signed playlist and gate the answer the same way.
 */
const PLAYER_PAGE_PATH_RE = /\/(?:framelatin|framestream)\.php$/i;
const CHANNEL_PARAM_RE = /^[A-Za-z0-9._~-]{2,120}$/;
const DOMAIN_RE = /^[a-z0-9][a-z0-9.-]{3,62}$/i;
const EDGE_RE = /^[a-z0-9-]{2,24}$/i;

const WRAPPER_CACHE_TTL = 5 * 60 * 1000;
const PLAYLIST_CACHE_TTL = 10_000;
const REQUEST_TIMEOUT_MS = 6000;

function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export interface WrapperConfig {
  domain: string;
  edges: string[];
  /** Player page the wrapper frames: framelatin.php?ch= or framestream.php?id=. */
  playerPath?: "framelatin" | "framestream";
  /** Query param carrying the channel id on the player page. */
  channelParam?: "ch" | "id";
}

function httpsUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

function playerDomains(): string[] {
  return (process.env.EMBED_PLAYER_DOMAINS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => DOMAIN_RE.test(entry));
}

/** True for the provider's own player hosts (any edge subdomain). */
export function isPlayerHost(host: string): boolean {
  const normalized = host.toLowerCase();
  return playerDomains().some(
    (domain) => normalized === domain || normalized.endsWith(`.${domain}`)
  );
}

/** True for a resolved player page we can query for its signed playlist. */
export function isEmbedPlayerPage(url: URL): boolean {
  return isPlayerHost(url.hostname) && PLAYER_PAGE_PATH_RE.test(url.pathname);
}

/** True for the feed's static wrapper page (builds the player URL client-side). */
export function isPlayerWrapperPage(url: URL): boolean {
  if (!WRAPPER_PATH_RE.test(url.pathname)) return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  // Never follow a wrapper pointed at an IP literal: the config we parse there
  // would turn this resolver into a request forwarder.
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.startsWith("[") || host.includes(":")) return false;
  return true;
}

/** Extract the player domain and edge list from the wrapper's inline script. */
export function parseWrapperConfig(html: string): WrapperConfig | null {
  // streamlat.html declares `edgeDomain = ... || 'domain'`; streameast.html
  // hardcodes the domain inside the frame URL template instead.
  const domain =
    html.match(/edgeDomain\s*=\s*[^;]*?\|\|\s*['"]([^'"]+)['"]/i)?.[1]?.trim().toLowerCase() ??
    html.match(/\$\{\s*edge\s*\}\.([a-z0-9][a-z0-9.-]*)/i)?.[1]?.trim().toLowerCase();
  const rawEdges = html.match(/const\s+edges\s*=\s*\[([^\]]+)\]/i)?.[1] ?? "";
  const edges = rawEdges
    .split(",")
    .map((entry) => entry.trim().replace(/^['"]|['"]$/g, ""))
    .filter((entry) => EDGE_RE.test(entry));
  if (!domain || !DOMAIN_RE.test(domain) || edges.length === 0) return null;
  if (/framestream\.php/i.test(html)) {
    return { domain, edges, playerPath: "framestream", channelParam: "id" };
  }
  return { domain, edges };
}

/** Deterministic edge pick so repeated builds keep the same upstream host. */
function stableIndex(value: string, size: number): number {
  let hash = 0;
  for (let index = 0; index < value.length; index++) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash % size;
}

/**
 * Turn a wrapper URL (`streamlat.html?id=<ch>`) into the provider player page
 * the wrapper would have framed. The wrapper's own `domain`/`edge` overrides are
 * honoured but must stay inside the allowlisted player families.
 */
export function embedPageFromWrapper(wrapper: URL, config: WrapperConfig): URL | null {
  const requestedDomain = (wrapper.searchParams.get("domain") ?? "").trim().toLowerCase();
  const domain = DOMAIN_RE.test(requestedDomain) ? requestedDomain : config.domain;
  const channel =
    wrapper.searchParams.get("id") ||
    wrapper.searchParams.get("key") ||
    (wrapper.searchParams.get("mid")
      ? `${wrapper.searchParams.get("mid")}-${wrapper.searchParams.get("n") ?? "1"}`
      : "");
  if (!CHANNEL_PARAM_RE.test(channel)) return null;
  const edge = config.edges[stableIndex(channel, config.edges.length)];
  const playerPath = config.playerPath ?? "framelatin";
  const channelParam = config.channelParam ?? "ch";
  const page = httpsUrl(
    `https://${edge}.${domain}/${playerPath}.php?${channelParam}=${encodeURIComponent(channel)}`
  );
  return page && isPlayerHost(page.hostname) ? page : null;
}

async function wrapperConfig(wrapper: URL, signal?: AbortSignal): Promise<WrapperConfig | null> {
  const key = `embed:wrapper:${wrapper.origin}${wrapper.pathname}`;
  const cached = await getCache<WrapperConfig>(key);
  if (cached) return cached;
  try {
    const response = await fetch(`${wrapper.origin}${wrapper.pathname}`, {
      headers: {
        "User-Agent": EMBED_USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        "Sec-Fetch-Dest": "iframe",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "cross-site",
      },
      redirect: "follow",
      signal: requestSignal(signal),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const config = parseWrapperConfig(await response.text());
    if (config) await setCache(key, config, WRAPPER_CACHE_TTL);
    return config;
  } catch {
    return null;
  }
}

/**
 * Resolve any frame-restricted embed URL to the player page that owns its
 * signed playlist. Wrapper pages are translated; player pages pass through;
 * everything else returns null so the caller keeps its iframe fallback.
 */
export async function embedPageFor(
  value: string | URL,
  signal?: AbortSignal
): Promise<URL | null> {
  const url = typeof value === "string" ? httpsUrl(value) : value;
  if (!url || url.protocol !== "https:") return null;
  if (isEmbedPlayerPage(url)) return url;
  if (!isPlayerWrapperPage(url)) return null;
  const config = await wrapperConfig(url, signal);
  return config ? embedPageFromWrapper(url, config) : null;
}

interface CachedPlaylist {
  url: string;
  expiresAt: number;
}

/**
 * Ask a player page for its signed playlist (`?_json=1`). Tokens are short
 * lived, so results are cached only briefly; a not-yet-started signal reports
 * `ready:false` and is treated as unresolved instead of handing the player a
 * playlist that would 404.
 */
export async function resolveEmbedPlaylist(
  page: URL,
  signal?: AbortSignal
): Promise<URL | null> {
  if (!isEmbedPlayerPage(page)) return null;
  const key = `embed:playlist:${page.href}`;
  const cached = await getCache<CachedPlaylist>(key);
  if (cached) return httpsUrl(cached.url);

  const endpoint = new URL(page.href);
  endpoint.searchParams.set("_json", "1");

  try {
    const response = await fetch(endpoint, {
      headers: {
        "User-Agent": EMBED_USER_AGENT,
        Accept: "application/json,text/plain,*/*",
        Referer: `${page.origin}/`,
        // The player gate only answers requests that look like an embedded
        // frame; without this it redirects to an unrelated site.
        "Sec-Fetch-Dest": "iframe",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "cross-site",
      },
      redirect: "manual",
      signal: requestSignal(signal),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { url?: unknown; exp?: unknown; ready?: unknown };
    if (payload.ready !== true || typeof payload.url !== "string") return null;
    const playlist = httpsUrl(new URL(payload.url, page.origin).href);
    if (!playlist || !isPlayerHost(playlist.hostname)) return null;

    const expiresAt = typeof payload.exp === "number" ? payload.exp * 1000 : 0;
    const ttl = expiresAt
      ? Math.max(0, Math.min(PLAYLIST_CACHE_TTL, expiresAt - Date.now() - 20_000))
      : PLAYLIST_CACHE_TTL;
    if (ttl > 0) await setCache(key, { url: playlist.href, expiresAt }, ttl);
    return playlist;
  } catch {
    return null;
  }
}

const HTML_M3U8_RE = /https?:\/\/[^\s"'<>\\)]+?\.m3u8(?:\?[^\s"'<>\\)]*)?/gi;
const FRAME_TAG_RE = /<iframe\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/i;
const IP_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$|^\[/;

async function fetchEmbedHtml(
  page: URL,
  referer?: string,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const response = await fetch(page, {
      headers: {
        "User-Agent": EMBED_USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
        Referer: referer ?? `${page.origin}/`,
      },
      redirect: "follow",
      signal: requestSignal(signal),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (type && !type.includes("html")) return null;
    return await response.text();
  } catch {
    return null;
  }
}

/**
 * Fallback for embed pages outside the kora-plus family that publish their
 * playlist straight in the markup (tvf90-style Clappr/cdnpeer players): the
 * page iframes a sibling that inlines the signed `.m3u8` URL. Follow up to
 * two same-host iframe hops looking for an allowlisted playlist; anything
 * else returns null so the caller keeps its iframe fallback.
 */
export async function resolveDirectHls(
  start: URL,
  signal?: AbortSignal
): Promise<URL | null> {
  // Each hop remembers the page that framed it: providers gate the child on
  // the parent's full URL, not just its origin.
  let frontier: { url: URL; referer?: string }[] = [{ url: start }];
  for (let depth = 0; depth < 3 && frontier.length > 0 && !signal?.aborted; depth++) {
    const next: { url: URL; referer?: string }[] = [];
    for (const { url: page, referer } of frontier) {
      if (signal?.aborted) break;
      const html = await fetchEmbedHtml(page, referer ?? `${page.origin}/`, signal);
      if (!html) continue;
      for (const match of html.matchAll(HTML_M3U8_RE)) {
        const candidate = httpsUrl(match[0].replace(/&amp;/g, "&"));
        if (candidate && isAllowedStreamUrl(candidate)) return candidate;
      }
      const frame = html.match(FRAME_TAG_RE);
      if (frame && depth < 2) {
        try {
          const child = new URL(frame[1].replace(/&amp;/g, "&"), page);
          if (
            child.protocol === "https:" &&
            child.hostname === page.hostname &&
            !IP_LITERAL_RE.test(child.hostname)
          ) {
            next.push({ url: child, referer: page.href });
          }
        } catch { /* ignore malformed frame src */ }
      }
    }
    frontier = next;
  }
  return null;
}

/**
 * Drop the duplicated row of a signal once it plays natively. The feed lists
 * every signal twice (a frame-restricted "generated" wrapper and the page it
 * wraps); once one of them resolves to HLS the sibling adds nothing but a
 * blocked frame. Signals whose labels differ are never collapsed.
 */
export function collapseDuplicateLabels(channels: Channel[]): Channel[] {
  const playing = new Set(
    channels.filter((channel) => channel.kind === "hls").map((channel) => channel.name)
  );
  return channels.filter(
    (channel) => channel.kind === "hls" || !playing.has(channel.name)
  );
}

/**
 * Upgrade frame-restricted iframe channels to native HLS. Channels that are not
 * wrappers, or whose signal has not started, are returned untouched so the
 * caller keeps its existing fallback.
 */
export async function resolveEmbedChannels(
  channels: Channel[],
  signal?: AbortSignal
): Promise<Channel[]> {
  const resolved = await Promise.all(
    channels.map(async (channel): Promise<Channel> => {
      if (channel.kind !== "iframe" || signal?.aborted) return channel;
      const page = await embedPageFor(channel.url, signal);
      if (signal?.aborted) return channel;
      if (page) {
        const playlist = await resolveEmbedPlaylist(page, signal);
        if (signal?.aborted) return channel;
        if (playlist) {
          return {
            id: channel.id,
            name: channel.name,
            url: toEmbedRelayUrl(page.href),
            kind: "hls",
            ...(channel.headers ? { headers: channel.headers } : {}),
          };
        }
      }
      // Non-wrapper embeds (tvf90-style player pages) can still publish a
      // direct allowlisted playlist; upgrade those too so every feed option
      // plays natively instead of showing a dead frame.
      if (signal?.aborted) return channel;
      const directPage = httpsUrl(channel.url);
      if (directPage) {
        const direct = await resolveDirectHls(directPage, signal).catch(() => null);
        if (direct) {
          return {
            id: channel.id,
            name: channel.name,
            url: toHlsProxyUrl(direct.href),
            kind: "hls",
            ...(channel.headers ? { headers: channel.headers } : {}),
          };
        }
      }
      return channel;
    })
  );
  return collapseDuplicateLabels(resolved);
}
