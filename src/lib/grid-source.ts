import { createHash } from "node:crypto";
import { getCache, setCache } from "./cache";
import { toHlsProxyUrl } from "./hls-proxy";
import { matchTeamsPair } from "./team-matching";
import type { Channel } from "./types";

function boardApi(): string {
  return (process.env.GRID_API_BASE?.trim() ?? "").replace(/\/+$/, "");
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const BOARD_CACHE_TTL = 45_000;
const LIVE_PROBE_TTL = 20_000;
// The board lists every signal a fixture has; viewers asked for the full
// set, so the cap only guards against a pathological board, not normal use.
const MAX_CHANNELS = 30;
const PROBE_TIMEOUT_MS = 8_000;

type ProgrammingOption = {
  id?: string | number;
  name?: string;
  language?: string;
  availableFrom?: number;
};

type ProgrammingEvent = {
  home?: string;
  away?: string;
  sport?: string;
  options?: ProgrammingOption[];
};

type ProgrammingBoard = {
  events?: ProgrammingEvent[];
};

async function fetchBoard(): Promise<ProgrammingBoard | null> {
  const cacheKey = "grid:board";
  const cached = await getCache<ProgrammingBoard>(cacheKey);
  if (cached) return cached;
  try {
    const res = await fetch(`${boardApi()}/api/programming`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const board = (await res.json()) as ProgrammingBoard;
    await setCache(cacheKey, board, BOARD_CACHE_TTL);
    return board;
  } catch {
    return null;
  }
}

function playlistUrl(optionId: string): string {
  return `${boardApi()}/stream/${encodeURIComponent(optionId)}/index.m3u8`;
}

/**
 * Playlists only exist while the option is actually broadcasting, so
 * candidates are probed and dead ones dropped — a viewer
 * never gets a channel that answers 404.
 */
async function probeLive(url: string): Promise<boolean> {
  const cacheKey = `grid:live:${url}`;
  const cached = await getCache<boolean>(cacheKey);
  if (cached !== null) return cached;
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "*/*" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: "no-store",
    });
    const live = res.ok && (await res.text()).includes("#EXTM3U");
    await setCache(cacheKey, live, LIVE_PROBE_TTL);
    return live;
  } catch {
    await setCache(cacheKey, false, LIVE_PROBE_TTL);
    return false;
  }
}

/**
 * The board's per-match player, as sealed HLS channels.
 *
 * The upstream publishes a daily programming grid where every fixture lists
 * the signals carrying it. Each option resolves to an HLS playlist; only the
 * options live at request time are offered. Channel URLs
 * go through the same sealed relay every other HLS source uses, so provider
 * hosts and playlist internals never reach the browser.
 */
export async function findGridStreams(homeTeam: string, awayTeam: string): Promise<Channel[]> {
  if (!boardApi()) return [];
  const board = await fetchBoard();
  const events = board?.events;
  if (!events?.length) return [];

  const urls: string[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (!event.home || !event.away) continue;
    if (!matchTeamsPair(event.home, event.away, homeTeam, awayTeam)) continue;
    for (const option of event.options ?? []) {
      const optionId = String(option.id ?? "").trim();
      if (!optionId) continue;
      const url = playlistUrl(optionId);
      if (seen.has(url)) continue;
      seen.add(url);
      urls.push(url);
    }
  }
  if (!urls.length) return [];

  const live = await Promise.all(urls.map(probeLive));
  const channels: Channel[] = [];
  for (let i = 0; i < urls.length && channels.length < MAX_CHANNELS; i++) {
    if (!live[i]) continue;
    const url = urls[i];
    channels.push({
      id: `grid-${createHash("sha256").update(url).digest("hex").slice(0, 16)}`,
      name: `Señal ${channels.length + 1}`,
      url: toHlsProxyUrl(url),
      kind: "hls",
    });
  }
  return channels;
}
