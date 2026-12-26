import {
  allEspnSlugs,
  loadEspnScoreboards,
  loadEspnScoreboardsByDate,
  type EspnEvent,
} from "@/lib/espn-scores";

export const dynamic = "force-dynamic";

/**
 * Compact scoreboard feed for the header ticker: today's live matches,
 * today's finished results, today's upcoming kickoffs and tomorrow's
 * schedule — all from ESPN's public scoreboards (one cached fetch per
 * league slug, shared with /api/matches).
 */

export interface TickerMatch {
  kind: "live" | "ft" | "today" | "tomorrow";
  home: string;
  away: string;
  homeLogo: string | null;
  awayLogo: string | null;
  homeScore: number | null;
  awayScore: number | null;
  /** Penalty shootout score when decided on pens. */
  homePen: number | null;
  awayPen: number | null;
  /** Running clock ("45+2") or status label for live items. */
  clock: string | null;
  /** "HH:MM" Argentina time for scheduled items. */
  time: string | null;
}

const LIVE_STATUSES = new Set(["1H", "HT", "2H", "ET", "BT", "P", "INT", "LIVE"]);
const FT_STATUSES = new Set(["FT", "AET", "PEN"]);

const GROUP_CAP = { live: 24, ft: 20, today: 16, tomorrow: 16 } as const;
const ROUTE_CACHE_TTL_MS = 8_000;

const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

let routeCache: { at: number; tz: string; items: TickerMatch[] } | null = null;
let routeInflight: { tz: string; promise: Promise<TickerMatch[]> } | null = null;

/** IANA zone from ?tz= — falls back to Argentina time when missing/invalid. */
function safeTimeZone(raw: string | null): string {
  if (!raw) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return raw;
  } catch {
    return DEFAULT_TZ;
  }
}

function dayInZone(dateISO: string, tz: string): string {
  const d = new Date(dateISO);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: tz });
}

function todayInZone(offsetDays: number, tz: string): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toLocaleDateString("en-CA", { timeZone: tz });
}

function espnDates(day: string): string {
  return day.replace(/-/g, "");
}

function kickoffTime(dateISO: string, tz: string): string | null {
  const d = new Date(dateISO);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("es-AR", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function dedupe(events: EspnEvent[]): EspnEvent[] {
  const seen = new Set<string>();
  const out: EspnEvent[] = [];
  for (const event of events) {
    const key = `${event.date}|${event.home}|${event.away}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(event);
  }
  return out;
}

async function computeTickerItems(tz: string): Promise<TickerMatch[]> {
  const today = todayInZone(0, tz);
  const tomorrow = todayInZone(1, tz);
  const slugs = allEspnSlugs();

  const [todayBoards, tomorrowBoards] = await Promise.all([
    loadEspnScoreboards(slugs),
    loadEspnScoreboardsByDate(
      slugs.map((slug) => ({ slug, dates: espnDates(tomorrow) }))
    ),
  ]);

  const todayEvents = dedupe([...todayBoards.values()].flat());
  const tomorrowEvents = dedupe([...tomorrowBoards.values()].flat());

  const live: TickerMatch[] = [];
  const ft: TickerMatch[] = [];
  const todayUpcoming: TickerMatch[] = [];

  for (const event of todayEvents) {
    const base = {
      home: event.home,
      away: event.away,
      homeLogo: event.homeLogo,
      awayLogo: event.awayLogo,
      homeScore: event.homeScore,
      awayScore: event.awayScore,
      homePen: event.homePen,
      awayPen: event.awayPen,
    };
    if (LIVE_STATUSES.has(event.statusShort)) {
      live.push({
        ...base,
        kind: "live",
        clock: event.elapsed,
        time: null,
      });
    } else if (FT_STATUSES.has(event.statusShort)) {
      // Only today's results — the default scoreboard can still carry
      // yesterday's late games as FT.
      if (dayInZone(event.date, tz) === today) {
        ft.push({ ...base, kind: "ft", clock: null, time: null });
      }
    } else if (event.statusShort === "NS" && dayInZone(event.date, tz) === today) {
      todayUpcoming.push({
        ...base,
        kind: "today",
        clock: null,
        time: kickoffTime(event.date, tz),
      });
    }
  }

  // Soonest kickoffs first; live items ordered by clock already coming from
  // ESPN roughly in schedule order — keep provider order for the rest.
  todayUpcoming.sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));

  const tomorrowUpcoming: TickerMatch[] = tomorrowEvents
    .filter((event) => event.statusShort === "NS")
    .map((event) => ({
      kind: "tomorrow" as const,
      home: event.home,
      away: event.away,
      homeLogo: event.homeLogo,
      awayLogo: event.awayLogo,
      homeScore: event.homeScore,
      awayScore: event.awayScore,
      homePen: event.homePen,
      awayPen: event.awayPen,
      clock: null,
      time: kickoffTime(event.date, tz),
    }))
    .sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));

  return [
    ...live.slice(0, GROUP_CAP.live),
    ...ft.slice(0, GROUP_CAP.ft),
    ...todayUpcoming.slice(0, GROUP_CAP.today),
    ...tomorrowUpcoming.slice(0, GROUP_CAP.tomorrow),
  ];
}

export async function GET(request: Request): Promise<Response> {
  const tz = safeTimeZone(new URL(request.url).searchParams.get("tz"));
  if (routeCache && routeCache.tz === tz && Date.now() - routeCache.at < ROUTE_CACHE_TTL_MS) {
    return Response.json({ items: routeCache.items });
  }
  if (!routeInflight || routeInflight.tz !== tz) {
    const promise = computeTickerItems(tz)
      .then((items) => {
        routeCache = { at: Date.now(), tz, items };
        return items;
      })
      .catch(() => {
        // Never 500: fall back to the last good list for this zone, else [].
        return routeCache?.tz === tz ? routeCache.items : [];
      })
      .finally(() => {
        routeInflight = null;
      });
    routeInflight = { tz, promise };
  }
  const items = await routeInflight.promise;
  return Response.json({ items });
}
