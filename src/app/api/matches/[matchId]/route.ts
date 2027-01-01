import { findPlayerFiveStreams } from "@/lib/player-five-source";
import { findPlayerOneChannels } from "@/lib/player-one-source";
import { findPlayerZeroChannels } from "@/lib/player-zero-source";
import { findPrimaryStreams } from "@/lib/primary-player-source";
import { findGridStreams } from "@/lib/grid-source";
import { findLpfStreams } from "@/lib/lpf-source";
import { findPlayerTwoStreams } from "@/lib/player-two-source";
import { findPlayerSixStreams } from "@/lib/player-six-source";
import { LIVE_STATUSES, getLeagueIdByName, getLeagueLogo as rawLeagueLogo, matchPlLeague } from "@/lib/constants";
import { proxyImageUrl, publicChannels } from "@/lib/public-url";

/** League badge URLs go through the image proxy so CDN hosts stay hidden. */
const getLeagueLogo = (leagueId: number): string => proxyImageUrl(rawLeagueLogo(leagueId));
import { findAgendaFixtureById } from "@/lib/agenda-fixture";
import { findFinishedMatch } from "@/lib/finished-matches";
import { isIPBanned } from "@/lib/chat";
import { touchRequestPresence } from "@/lib/presence";
import { BANNED_HEADER } from "@/lib/viewer-id";
import type { Match } from "@/lib/types";
import { validateParams, validateQuery, createErrorResponse, matchIdParamsSchema, matchIdQuerySchema } from "@/lib/validators";

function getClientIP(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const realIP = request.headers.get("x-real-ip");
  if (realIP) return realIP;
  const cfIP = request.headers.get("cf-connecting-ip");
  if (cfIP) return cfIP;
  return "unknown";
}

// Stream selection depends on the requested player mode and provider's current
// match mapping. Reusing a response can keep the previous channel attached
// after switching between providers.
export const revalidate = 0;

/**
 * Shared-link stampede guard: when the match link goes out, hundreds of
 * viewers open it within the same minute and each request used to rerun the
 * fixture lookup plus every provider resolution for that player mode. The
 * provider calls are already cached internally, but the assembly still cost
 * CPU per viewer. The cache key carries the player mode, so a 30s response
 * can never attach the previous provider's channels after a switch;
 * `?refresh=1` (the player's retry button) skips the *read* so a retry always
 * gets a fresh resolve, but still writes the result back — one retry used to
 * leave the cache cold for every other viewer.
 */
const MATCH_RESPONSE_TTL_MS = 30_000;
const matchResponseCache = new Map<string, { expiresAt: number; response: Response }>();
const MATCH_RESPONSE_CACHE_MAX = 500;
const AGENDA_FIXTURE_LOOKUP_TIMEOUT_MS = 8_000;

/** Serializes a match with iframe channel URLs sealed behind internal routes. */
function respond(match: Match): Response {
  return Response.json({ match: { ...match, channels: publicChannels(match.channels) } });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ matchId: string }> }
) {
  const clientIP = getClientIP(request);
  if (await isIPBanned(clientIP)) {
    return Response.json(
      { error: "Access denied" },
      { status: 403, headers: { [BANNED_HEADER]: "1" } }
    );
  }

  const { matchId } = await context.params;
  touchRequestPresence(request, matchId);

  const sp = new URL(request.url).searchParams;
  const cacheEnabled = !process.env.JEST_WORKER_ID;
  // `?refresh=1` is the player's retry button: it skips the *read* so a retry
  // always gets a fresh resolve, but the result is still written back — one
  // retry used to leave the cache cold for every other viewer.
  const bypassRead = sp.get("refresh") === "1";
  const cacheKey = [
    matchId,
    sp.get("player") ?? "",
    sp.get("home") ?? "",
    sp.get("away") ?? "",
    sp.get("league") ?? "",
    sp.get("streamId") ?? "",
  ].join("|");
  if (cacheEnabled && !bypassRead) {
    const hit = matchResponseCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) return hit.response.clone();
  }

  const res = await computeMatch(request, context);
  if (cacheEnabled && res.status === 200) {
    if (matchResponseCache.size > MATCH_RESPONSE_CACHE_MAX) matchResponseCache.clear();
    matchResponseCache.set(cacheKey, {
      expiresAt: Date.now() + MATCH_RESPONSE_TTL_MS,
      response: res.clone(),
    });
  }
  return res;
}

async function computeMatch(
  request: Request,
  context: { params: Promise<{ matchId: string }> }
): Promise<Response> {
  const paramsValidation = await validateParams(context.params, matchIdParamsSchema);
  if ("error" in paramsValidation) return paramsValidation.error;

  const { matchId } = paramsValidation.data;
  const queryValidation = await validateQuery(request, matchIdQuerySchema);
  if ("error" in queryValidation) return queryValidation.error;

  const { streamId, player } = queryValidation.data;
  let { home, away, league } = queryValidation.data;
  const validPlayer =
    player === "0" || player === "1" || player === "2" || player === "3" || player === "5" || player === "6" || player === "8"
      ? player
      : null;
  // Liga Profesional defaults to Reproductor 0 when the link does not ask for
  // a player; explicit ?player= always wins.
  const defaultPlayer =
    player === undefined && league && matchPlLeague(league, home, away)?.id === 128 ? "0" : "2";
  const playerMode = validPlayer ?? defaultPlayer;
  const id = parseInt(matchId, 10);

  if (isNaN(id) && !streamId) {
    return createErrorResponse("Invalid match ID", 400);
  }

  const match: Match | null = null;
  // API-Football removed — match info comes from agenda sources only

  // Skip the match-based channel lookup since match is always null now.
  // The fallback below handles all cases via agenda sources.

  // Agenda fixtures are not API-Football records: their id is hashSlug(slug)
  // and watch links no longer carry the fixture context, so rebuild it from
  // the cached agendas. Older shared links still work — explicit params win.
  let fixtureDateISO: string | undefined;
  if (!isNaN(id) && (!home || !away)) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const lookup = await Promise.race([
      findAgendaFixtureById(id)
        .then((fixture) => ({ fixture, timedOut: false as const }))
        .catch(() => ({ fixture: null, timedOut: false as const })),
      new Promise<{ fixture: null; timedOut: true }>((resolve) => {
        timeout = setTimeout(
          () => resolve({ fixture: null, timedOut: true }),
          AGENDA_FIXTURE_LOOKUP_TIMEOUT_MS
        );
      }),
    ]).finally(() => {
      if (timeout) clearTimeout(timeout);
    });
    if (lookup.timedOut) {
      console.warn("[matches] Agenda fixture lookup timed out");
      return Response.json(
        { error: "Fixture information is temporarily unavailable" },
        { status: 503 }
      );
    }
    if (lookup.fixture) {
      const fixture = lookup.fixture;
      home = home || fixture.homeTeam;
      away = away || fixture.awayTeam;
      league = league || fixture.leagueName;
      fixtureDateISO = fixture.dateISO;
    }
  }
  const fixtureTimestamp = fixtureDateISO
    ? Math.floor(new Date(fixtureDateISO).getTime() / 1000)
    : Math.floor(Date.now() / 1000);

  // Recently finished fixtures resolve their real status/score from the
  // store: the watch page only blocks the player when no channel survives,
  // so a celebration signal keeps playing under an FT badge.
  const finishedFixture = !isNaN(id) ? await findFinishedMatch(id).catch(() => null) : null;
  const displayStatus = finishedFixture
    ? { short: finishedFixture.status.short, long: "Finalizado", elapsed: null }
    : { short: "LIVE" as const, long: "En Juego", elapsed: null };
  const displayScore = finishedFixture?.score ?? { home: 0, away: 0 };

  const homeTeam = home || "Home";
  const awayTeam = away || "Away";
  const leagueName = league || "Internacional";

  // Player 0: the blog's sports channels, independent of the fixture — they
  // are live TV signals, not per-match streams, so no team lookup applies.
  if (playerMode === "0") {
    // ?refresh=1 (player retry) also bypasses the vault's 10-minute resolve
    // cache, so a dead stream token gets re-minted instead of replayed.
    const fresh = new URL(request.url).searchParams.get("refresh") === "1";
    const channels = await findPlayerZeroChannels({ fresh });
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  // Player 0.5 (mode "1"): external embed provider 24/7 sports channels
  // iframes — fixture-independent like Player 0.
  if (playerMode === "1") {
    const channels = await findPlayerOneChannels();
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  if (playerMode === "6" && home && away) {
    const channels = await findPrimaryStreams(homeTeam, awayTeam);
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  if (playerMode === "2" && home && away) {
    const channels = await findLpfStreams(homeTeam, awayTeam);
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  if (playerMode === "5" && home && away) {
    const channels = await findPlayerFiveStreams(homeTeam, awayTeam);
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  if (playerMode === "8" && home && away) {
    const channels = await findPlayerSixStreams(homeTeam, awayTeam);
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  // Player 4: the programming board's own per-match signals, served as HLS
  // through the shared relay. Team names resolve the fixture; agenda fixture
  // ids fill home/away above when the link does not carry them.
  if (playerMode === "3" && home && away) {
    const channels = await findGridStreams(homeTeam, awayTeam);
    const leagueId = getLeagueIdByName(leagueName);
    const syntheticMatch: Match = {
      id: id || 0,
      league: {
        id: leagueId,
        name: leagueName,
        country: "Internacional",
        logo: getLeagueLogo(leagueId),
        flag: "",
        slug: leagueName.toLowerCase().replace(/\s+/g, "-"),
      },
      homeTeam: { id: 0, name: homeTeam, logo: "" },
      awayTeam: { id: 0, name: awayTeam, logo: "" },
      date: fixtureDateISO ?? new Date().toISOString(),
      timestamp: fixtureTimestamp,
      status: displayStatus,
      score: displayScore,
      channels,
    };

    return respond(syntheticMatch);
  }

  return createErrorResponse("Match not found", 404);
}
