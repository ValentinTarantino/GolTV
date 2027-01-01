import type { Match } from "./types";

type MatchWatchTarget = Pick<Match, "id" | "_preferredPlayer"> & {
  homeTeam: Pick<Match["homeTeam"], "name">;
  awayTeam: Pick<Match["awayTeam"], "name">;
  league: Pick<Match["league"], "name">;
};

export function matchWatchUrl(match: MatchWatchTarget): string {
  const query = new URLSearchParams();
  if (match._preferredPlayer) query.set("player", match._preferredPlayer);
  query.set("home", match.homeTeam.name);
  query.set("away", match.awayTeam.name);
  query.set("league", match.league.name);
  return `/watch/${match.id}?${query.toString()}`;
}
