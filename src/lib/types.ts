export interface Team {
  id: number;
  name: string;
  logo: string;
}

export interface League {
  id: number;
  name: string;
  country: string;
  logo: string;
  flag: string;
  slug: string;
}

export interface MatchScore {
  home: number | null;
  away: number | null;
  /** Penalty shootout score when the match was decided on pens. */
  penalties?: { home: number | null; away: number | null } | null;
}

export type MatchStatusShort =
  | "NS"
  | "1H"
  | "HT"
  | "2H"
  | "ET"
  | "BT"
  | "P"
  | "FT"
  | "AET"
  | "PEN"
  | "SUSP"
  | "INT"
  | "PST"
  | "CANC"
  | "ABD"
  | "AWD"
  | "WO"
  | "LIVE"
  | "TBD";

export interface Match {
  id: number;
  league: League;
  homeTeam: Team;
  awayTeam: Team;
  date: string;
  timestamp: number;
  status: {
    short: MatchStatusShort;
    long: string;
    elapsed: number | string | null;
  };
  score: MatchScore;
  channels: Channel[];
  broadcastChannels?: string[];
  _streamId?: string;
  _preferredPlayer?: "0" | "3" | "5" | "6";
  _eventSlug?: string;
  _eventSources?: { id: string; name: string; embedIframe: string }[];
}

export interface Channel {
  iframeReferrerPolicy?: "no-referrer";
  provider?: "iframe-bridge" | "primary-feed" | "player-five" | "player-one";
  streamId?: number;
  siteType?: number;
  id: string;
  name: string;
  url: string;
  kind?: "hls" | "dash" | "iframe";
  headers?: Record<string, string>;
  /** ClearKey material for encrypted DASH channels (base64url kid/key). */
  clearKey?: { kid: string; key: string } | null;
  /** Multi-KID ClearKey table (base64url kid → key) for channels whose
   *  stream rotates several key IDs. */
  clearKeys?: Record<string, string> | null;
  /** Groups alternate signals under a parent channel: the selector renders
   *  them collapsed behind a "more options" toggle instead of as flat buttons. */
  parentId?: string;
}

export interface Standing {
  rank: number;
  team: Team;
  points: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalsDiff: number;
  trend: number[];
  destinationColor?: string;
}

export interface StandingsTable {
  name: string;
  standings: Standing[];
}

export interface StandingsTab {
  name: string;
  tables: StandingsTable[];
}

export interface BracketMatch {
  homeTeam: string;
  awayTeam: string;
  homeScore: string;
  awayScore: string;
  round: string;
  status: string;
  winner?: "home" | "away" | "draw";
  penalties?: { home: number | null; away: number | null } | null;
  aggregateHomeScore?: string;
  aggregateAwayScore?: string;
  decidedByPenalties?: boolean;
}

export interface BracketRound {
  name: string;
  matches: BracketMatch[];
}

export interface LeagueStandingsData {
  tabs: StandingsTab[];
  brackets: BracketRound[];
}

export interface LeagueConfig {
  id: number;
  name: string;
  country: string;
  countryFlag: string;
  slug: string;
  season: number;
}
