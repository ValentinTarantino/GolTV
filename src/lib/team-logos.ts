import { PROMIEDOS_BADGES, PROMIEDOS_ALIASES } from "./constants";
import { POPULATED_BADGES } from "./badges-populated";
import { BASKETBALL_ESPN_BADGES } from "./basketball-espn-badges";
import { getLocalTeamBadge } from "./local-team-badges";

// Provider basketball feeds use informal/renamed names; map their normalized
// keys to the canonical ESPN badge-map keys.
const BASKETBALL_NAME_ALIASES: Record<string, string> = {
  westpoint: "army",
  armywestpoint: "army",
  louisianalafayette: "louisiana",
  texasarlington: "utarlington",
  arkansaslittlerock: "littlerock",
  ncgreensboro: "uncgreensboro",
  floridaandm: "floridaam",
  floridaamandm: "floridaam",
  appalachianstate: "appstate",
  lakelandmagic: "laketownsquadron",
  okcblue: "oklahomacityblue",
  indsouthbend: "iuindianapolis",
  indianauniversityindianapolis: "iuindianapolis",
  brighamyoung: "byu",
  fairleighdickinsonuniversity: "fairleighdickinson",
};

function sportsDbKey(): string {
  return process.env.SPORTSDB_KEY?.trim() ?? "";
}

function sportsDbBase(): string {
  return (process.env.SPORTSDB_BASE?.trim() ?? "").replace(/\/+$/, "");
}

// Stable API-Football media URLs for common clubs. The image endpoint is
// public and does not consume API quota; IDs are intentionally separate from
// name search so transient provider failures cannot blank a crest.
const API_FOOTBALL_TEAM_IDS: Record<string, number> = {
  flamengo: 127,
  intermilan: 505,
  manchestercity: 50,
};

function apiFootballBadge(key: string): string | null {
  const id = API_FOOTBALL_TEAM_IDS[key];
  return id ? `https://media.api-sports.io/football/teams/${id}.png` : null;
}


interface SportsDBTeam {
  strTeam: string;
  strBadge: string;
}

interface SportsDBResponse {
  teams: SportsDBTeam[] | null;
}

const logoCache = new Map<string, string>();
const pendingLookups = new Map<string, Promise<string>>();

// Negative cache: key -> expiry timestamp (ms). Failed lookups are remembered
// for a short TTL so we don't hammer the API on every request, but a transient
// 429/timeout doesn't blank a team forever.
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const negativeCache = new Map<string, number>();

// Throttle SportsDB searches to avoid the free-tier rate limit (~9 req burst).
const MAX_CONCURRENT_SEARCHES = 3;
const SEARCH_DELAY_MS = 300;
let activeSearches = 0;
const searchQueue: Array<() => void> = [];

function acquireSearchSlot(): Promise<void> {
  if (activeSearches < MAX_CONCURRENT_SEARCHES) {
    activeSearches++;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    searchQueue.push(() => {
      activeSearches++;
      resolve();
    });
  });
}

function releaseSearchSlot(): void {
  activeSearches--;
  const next = searchQueue.shift();
  if (next) next();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalize(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function findBestMatch(teams: SportsDBTeam[], query: string): SportsDBTeam | null {
  const nq = normalize(query);
  if (!nq) return null;

  for (const team of teams) {
    if (normalize(team.strTeam) === nq) return team;
  }
  for (const team of teams) {
    const nt = normalize(team.strTeam);
    if (nt.includes(nq) && nt.length - nq.length <= 6) return team;
    if (nq.includes(nt) && nq.length - nt.length <= 6) return team;
  }
  for (const team of teams) {
    const nt = normalize(team.strTeam);
    const minLen = Math.min(nt.length, nq.length);
    const threshold = Math.max(8, Math.floor(minLen * 0.7));
    if (nt.slice(0, threshold) === nq.slice(0, threshold)) return team;
  }
  return null;
}

// Argentine second-tier clubs (Primera B / Primera Nacional) whose names
// collide with European clubs in the generic catalogs — "Arsenal" in an
// Argentine fixture is Arsenal de Sarandí, never the Premier League side.
// Country-scoped on purpose: these keys must not leak into international
// fixtures. Keys are normalize()d team names.
const ARGENTINA_CLUB_BADGES: Record<string, string> = {
  // Arsenal de Sarandí (Primera B Metropolitana)
  arsenal: "https://r2.thesportsdb.com/images/media/team/badge/t5yzu71580842576.png",
  arsenaldesarandi: "https://r2.thesportsdb.com/images/media/team/badge/t5yzu71580842576.png",
  // Talleres de Remedios de Escalada (providers also drop "de Escalada")
  talleresderemediosdeescalada:
    "https://r2.thesportsdb.com/images/media/team/badge/f08ex91690264922.png",
  talleresderemedios: "https://r2.thesportsdb.com/images/media/team/badge/f08ex91690264922.png",
  talleresremedios: "https://r2.thesportsdb.com/images/media/team/badge/f08ex91690264922.png",
  talleresremediosdeescalada:
    "https://r2.thesportsdb.com/images/media/team/badge/f08ex91690264922.png",
  // Deportivo Camioneros
  deportivocamioneros: "https://r2.thesportsdb.com/images/media/team/badge/cn9o0z1775838733.png",
  atleticocamioneros: "https://r2.thesportsdb.com/images/media/team/badge/cn9o0z1775838733.png",
  camioneros: "https://r2.thesportsdb.com/images/media/team/badge/cn9o0z1775838733.png",
  // Deportivo Armenio
  deportivoarmenio: "https://r2.thesportsdb.com/images/media/team/badge/7m7dub1677993920.png",
  armenio: "https://r2.thesportsdb.com/images/media/team/badge/7m7dub1677993920.png",
};

const DIRECT_TEAM_BADGES: Record<string, string> = {
  // EuroLeague/Liga U club without a crest on the provider CDN.
  casademontzaragoza: "https://upload.wikimedia.org/wikipedia/en/b/bc/Casademont_Zaragoza.svg",
  // ESPN team IDs serve stable club crests as transparent PNGs.
  lafc: "https://a.espncdn.com/i/teamlogos/soccer/500/18966.png",
  losangelesfc: "https://a.espncdn.com/i/teamlogos/soccer/500/18966.png",
  lagalaxy: "https://a.espncdn.com/i/teamlogos/soccer/500/187.png",
  losangelesgalaxy: "https://a.espncdn.com/i/teamlogos/soccer/500/187.png",
  newyorkrb: "https://a.espncdn.com/i/teamlogos/soccer/500/190.png",
  newyorkredbulls: "https://a.espncdn.com/i/teamlogos/soccer/500/190.png",
  redbullnewyork: "https://a.espncdn.com/i/teamlogos/soccer/500/190.png",
  nyrb: "https://a.espncdn.com/i/teamlogos/soccer/500/190.png",
  rbny: "https://a.espncdn.com/i/teamlogos/soccer/500/190.png",
  newengland: "https://a.espncdn.com/i/teamlogos/soccer/500/189.png",
  newenglandrevolution: "https://a.espncdn.com/i/teamlogos/soccer/500/189.png",
  revolution: "https://a.espncdn.com/i/teamlogos/soccer/500/189.png",
  interbogota: "https://a.espncdn.com/i/teamlogos/soccer/500/7445.png",
  interdebogota: "https://a.espncdn.com/i/teamlogos/soccer/500/7445.png",
  interbogotafc: "https://a.espncdn.com/i/teamlogos/soccer/500/7445.png",
  internacionalbogota: "https://a.espncdn.com/i/teamlogos/soccer/500/7445.png",
  internacionaldebogota: "https://a.espncdn.com/i/teamlogos/soccer/500/7445.png",
  clubinternacionalbogota: "https://a.espncdn.com/i/teamlogos/soccer/500/7445.png",
  // Liga BetPlay (ESPN col.1) — covers every club so no fixture falls back to
  // a provider logo lookup that may return nothing.
  deportivocali: "https://a.espncdn.com/i/teamlogos/soccer/500/2672.png",
  atleticobucaramanga: "https://a.espncdn.com/i/teamlogos/soccer/500/6137.png",
  millonarios: "https://a.espncdn.com/i/teamlogos/soccer/500/5484.png",
  americadecali: "https://a.espncdn.com/i/teamlogos/soccer/500/8109.png",
  atleticojunior: "https://a.espncdn.com/i/teamlogos/soccer/500/4815.png",
  juniorfc: "https://a.espncdn.com/i/teamlogos/soccer/500/4815.png",
  juniorsdebarranquilla: "https://a.espncdn.com/i/teamlogos/soccer/500/4815.png",
  atleticojuniorfc: "https://a.espncdn.com/i/teamlogos/soccer/500/4815.png",
  atleticonacional: "https://a.espncdn.com/i/teamlogos/soccer/500/5264.png",
  boyacachico: "https://a.espncdn.com/i/teamlogos/soccer/500/5480.png",
  boyacachicofc: "https://a.espncdn.com/i/teamlogos/soccer/500/5480.png",
  cucutadeportivo: "https://a.espncdn.com/i/teamlogos/soccer/500/6101.png",
  deportestolima: "https://a.espncdn.com/i/teamlogos/soccer/500/5489.png",
  deportivopasto: "https://a.espncdn.com/i/teamlogos/soccer/500/5485.png",
  deportivopereira: "https://a.espncdn.com/i/teamlogos/soccer/500/5486.png",
  fortalezaceif: "https://a.espncdn.com/i/teamlogos/soccer/500/4928.png",
  fortalezafc: "https://a.espncdn.com/i/teamlogos/soccer/500/4928.png",
  independientemedellin: "https://a.espncdn.com/i/teamlogos/soccer/500/2690.png",
  dim: "https://a.espncdn.com/i/teamlogos/soccer/500/2690.png",
  independientesantafe: "https://a.espncdn.com/i/teamlogos/soccer/500/5488.png",
  independientessantafe: "https://a.espncdn.com/i/teamlogos/soccer/500/5488.png",
  jaguaresdecorodoba: "https://a.espncdn.com/i/teamlogos/soccer/500/10309.png",
  jaguaresdecordoba: "https://a.espncdn.com/i/teamlogos/soccer/500/10309.png",
  llanerosfc: "https://a.espncdn.com/i/teamlogos/soccer/500/7915.png",
  llaneros: "https://a.espncdn.com/i/teamlogos/soccer/500/7915.png",
  oncecaldas: "https://a.espncdn.com/i/teamlogos/soccer/500/2919.png",
  alianzar: "https://a.espncdn.com/i/teamlogos/soccer/500/9761.png",
  alianzarfc: "https://a.espncdn.com/i/teamlogos/soccer/500/9761.png",
  alianza: "https://a.espncdn.com/i/teamlogos/soccer/500/9761.png",
  alianzafc: "https://a.espncdn.com/i/teamlogos/soccer/500/9761.png",
  aguilasdoradas: "https://a.espncdn.com/i/teamlogos/soccer/500/9762.png",
  // Local files sourced from each club's official identity assets.
  deportivolacoruna: "/badges/deportivo-a-coruna.svg",
  deportivodelacoruna: "/badges/deportivo-a-coruna.svg",
  deportivoacoruna: "/badges/deportivo-a-coruna.svg",
  rcdeportivo: "/badges/deportivo-a-coruna.svg",
  realclubdeportivodelacoruna: "/badges/deportivo-a-coruna.svg",
  hortaleza: "/badges/sporting-hortaleza.png",
  sportinghortaleza: "/badges/sporting-hortaleza.png",
  sportingdehortaleza: "/badges/sporting-hortaleza.png",
  adsportinghortaleza: "/badges/sporting-hortaleza.png",
  adsportingdehortaleza: "/badges/sporting-hortaleza.png",
  // NBA crests from the league's official CDN (primary logo, SVG).
  atlannahawks: "https://cdn.nba.com/logos/nba/1610612737/primary/L/logo.svg",
  bostonceltics: "https://cdn.nba.com/logos/nba/1610612738/primary/L/logo.svg",
  celtics: "https://cdn.nba.com/logos/nba/1610612738/primary/L/logo.svg",
  brooklynnets: "https://cdn.nba.com/logos/nba/1610612751/primary/L/logo.svg",
  nets: "https://cdn.nba.com/logos/nba/1610612751/primary/L/logo.svg",
  charlottehornets: "https://cdn.nba.com/logos/nba/1610612766/primary/L/logo.svg",
  hornets: "https://cdn.nba.com/logos/nba/1610612766/primary/L/logo.svg",
  chicagobulls: "https://cdn.nba.com/logos/nba/1610612741/primary/L/logo.svg",
  bulls: "https://cdn.nba.com/logos/nba/1610612741/primary/L/logo.svg",
  clevelandcavaliers: "https://cdn.nba.com/logos/nba/1610612739/primary/L/logo.svg",
  cavaliers: "https://cdn.nba.com/logos/nba/1610612739/primary/L/logo.svg",
  cavs: "https://cdn.nba.com/logos/nba/1610612739/primary/L/logo.svg",
  dallasmavericks: "https://cdn.nba.com/logos/nba/1610612742/primary/L/logo.svg",
  mavericks: "https://cdn.nba.com/logos/nba/1610612742/primary/L/logo.svg",
  mavs: "https://cdn.nba.com/logos/nba/1610612742/primary/L/logo.svg",
  denvernuggets: "https://cdn.nba.com/logos/nba/1610612743/primary/L/logo.svg",
  nuggets: "https://cdn.nba.com/logos/nba/1610612743/primary/L/logo.svg",
  detroitpistons: "https://cdn.nba.com/logos/nba/1610612765/primary/L/logo.svg",
  pistons: "https://cdn.nba.com/logos/nba/1610612765/primary/L/logo.svg",
  goldenstatewarriors: "https://cdn.nba.com/logos/nba/1610612744/primary/L/logo.svg",
  warriors: "https://cdn.nba.com/logos/nba/1610612744/primary/L/logo.svg",
  houstonrockets: "https://cdn.nba.com/logos/nba/1610612745/primary/L/logo.svg",
  rockets: "https://cdn.nba.com/logos/nba/1610612745/primary/L/logo.svg",
  indianapacers: "https://cdn.nba.com/logos/nba/1610612754/primary/L/logo.svg",
  pacers: "https://cdn.nba.com/logos/nba/1610612754/primary/L/logo.svg",
  losangelesclippers: "https://cdn.nba.com/logos/nba/1610612746/primary/L/logo.svg",
  lac: "https://cdn.nba.com/logos/nba/1610612746/primary/L/logo.svg",
  clippers: "https://cdn.nba.com/logos/nba/1610612746/primary/L/logo.svg",
  losangeleslakers: "https://cdn.nba.com/logos/nba/1610612747/primary/L/logo.svg",
  lalakers: "https://cdn.nba.com/logos/nba/1610612747/primary/L/logo.svg",
  lakers: "https://cdn.nba.com/logos/nba/1610612747/primary/L/logo.svg",
  memphisgrizzlies: "https://cdn.nba.com/logos/nba/1610612763/primary/L/logo.svg",
  grizzlies: "https://cdn.nba.com/logos/nba/1610612763/primary/L/logo.svg",
  miamiheat: "https://cdn.nba.com/logos/nba/1610612748/primary/L/logo.svg",
  heat: "https://cdn.nba.com/logos/nba/1610612748/primary/L/logo.svg",
  milwaukeebucks: "https://cdn.nba.com/logos/nba/1610612749/primary/L/logo.svg",
  bucks: "https://cdn.nba.com/logos/nba/1610612749/primary/L/logo.svg",
  minnesotatimberwolves: "https://cdn.nba.com/logos/nba/1610612750/primary/L/logo.svg",
  timberwolves: "https://cdn.nba.com/logos/nba/1610612750/primary/L/logo.svg",
  wolves: "https://cdn.nba.com/logos/nba/1610612750/primary/L/logo.svg",
  neworleanspelicans: "https://cdn.nba.com/logos/nba/1610612740/primary/L/logo.svg",
  pelicans: "https://cdn.nba.com/logos/nba/1610612740/primary/L/logo.svg",
  newyorkknicks: "https://cdn.nba.com/logos/nba/1610612752/primary/L/logo.svg",
  nyknicks: "https://cdn.nba.com/logos/nba/1610612752/primary/L/logo.svg",
  knicks: "https://cdn.nba.com/logos/nba/1610612752/primary/L/logo.svg",
  oklahomacitythunder: "https://cdn.nba.com/logos/nba/1610612760/primary/L/logo.svg",
  okcthunder: "https://cdn.nba.com/logos/nba/1610612760/primary/L/logo.svg",
  thunder: "https://cdn.nba.com/logos/nba/1610612760/primary/L/logo.svg",
  orlandomagic: "https://cdn.nba.com/logos/nba/1610612753/primary/L/logo.svg",
  magic: "https://cdn.nba.com/logos/nba/1610612753/primary/L/logo.svg",
  philadelphia76ers: "https://cdn.nba.com/logos/nba/1610612755/primary/L/logo.svg",
  "76ers": "https://cdn.nba.com/logos/nba/1610612755/primary/L/logo.svg",
  sixers: "https://cdn.nba.com/logos/nba/1610612755/primary/L/logo.svg",
  phoenixsuns: "https://cdn.nba.com/logos/nba/1610612756/primary/L/logo.svg",
  suns: "https://cdn.nba.com/logos/nba/1610612756/primary/L/logo.svg",
  portlandtrailblazers: "https://cdn.nba.com/logos/nba/1610612757/primary/L/logo.svg",
  trailblazers: "https://cdn.nba.com/logos/nba/1610612757/primary/L/logo.svg",
  blazers: "https://cdn.nba.com/logos/nba/1610612757/primary/L/logo.svg",
  sacramentokings: "https://cdn.nba.com/logos/nba/1610612758/primary/L/logo.svg",
  kings: "https://cdn.nba.com/logos/nba/1610612758/primary/L/logo.svg",
  sanantoniospurs: "https://cdn.nba.com/logos/nba/1610612759/primary/L/logo.svg",
  spurs: "https://cdn.nba.com/logos/nba/1610612759/primary/L/logo.svg",
  torontoraptors: "https://cdn.nba.com/logos/nba/1610612761/primary/L/logo.svg",
  raptors: "https://cdn.nba.com/logos/nba/1610612761/primary/L/logo.svg",
  utahjazz: "https://cdn.nba.com/logos/nba/1610612762/primary/L/logo.svg",
  jazz: "https://cdn.nba.com/logos/nba/1610612762/primary/L/logo.svg",
  washingtonwizards: "https://cdn.nba.com/logos/nba/1610612764/primary/L/logo.svg",
  wizards: "https://cdn.nba.com/logos/nba/1610612764/primary/L/logo.svg",
  // UEFA Europa League + Conference League crests (ESPN soccer CDN, 500px PNG).
  afcbournemouth: "https://a.espncdn.com/i/teamlogos/soccer/500/349.png",
  bournemouth: "https://a.espncdn.com/i/teamlogos/soccer/500/349.png",
  az: "https://a.espncdn.com/i/teamlogos/soccer/500/140.png",
  azalkmaar: "https://a.espncdn.com/i/teamlogos/soccer/500/140.png",
  araratarmenia: "https://a.espncdn.com/i/teamlogos/soccer/500/20024.png",
  ararat: "https://a.espncdn.com/i/teamlogos/soccer/500/20024.png",
  nkcelje: "https://a.espncdn.com/i/teamlogos/soccer/500/3362.png",
  celje: "https://a.espncdn.com/i/teamlogos/soccer/500/3362.png",
  jagielloniabiaystok: "https://a.espncdn.com/i/teamlogos/soccer/500/11505.png",
  jagielloniabialystok: "https://a.espncdn.com/i/teamlogos/soccer/500/11505.png",
  jagiellonia: "https://a.espncdn.com/i/teamlogos/soccer/500/11505.png",
  lillestrm: "https://a.espncdn.com/i/teamlogos/soccer/500/987.png",
  lillestrom: "https://a.espncdn.com/i/teamlogos/soccer/500/987.png",
  nec: "https://a.espncdn.com/i/teamlogos/soccer/500/147.png",
  necnijmegen: "https://a.espncdn.com/i/teamlogos/soccer/500/147.png",
  ofi: "https://a.espncdn.com/i/teamlogos/soccer/500/1010.png",
  oficrete: "https://a.espncdn.com/i/teamlogos/soccer/500/1010.png",
  olympiquelyonnais: "https://a.espncdn.com/i/teamlogos/soccer/500/167.png",
  lyon: "https://a.espncdn.com/i/teamlogos/soccer/500/167.png",
  olympiquemarseille: "https://a.espncdn.com/i/teamlogos/soccer/500/176.png",
  olympiquedemarseille: "https://a.espncdn.com/i/teamlogos/soccer/500/176.png",
  marseille: "https://a.espncdn.com/i/teamlogos/soccer/500/176.png",
  omonianicosia: "https://a.espncdn.com/i/teamlogos/soccer/500/617.png",
  omonia: "https://a.espncdn.com/i/teamlogos/soccer/500/617.png",
  rbsalzburg: "https://a.espncdn.com/i/teamlogos/soccer/500/2790.png",
  salzburg: "https://a.espncdn.com/i/teamlogos/soccer/500/2790.png",
  redbullsalzburg: "https://a.espncdn.com/i/teamlogos/soccer/500/2790.png",
  spartapraha: "https://a.espncdn.com/i/teamlogos/soccer/500/433.png",
  spartaprague: "https://a.espncdn.com/i/teamlogos/soccer/500/433.png",
  spartapraga: "https://a.espncdn.com/i/teamlogos/soccer/500/433.png",
  unionstgilloise: "https://a.espncdn.com/i/teamlogos/soccer/500/5807.png",
  unionsaintgilloise: "https://a.espncdn.com/i/teamlogos/soccer/500/5807.png",
  unionsg: "https://a.espncdn.com/i/teamlogos/soccer/500/5807.png",
  agf: "https://a.espncdn.com/i/teamlogos/soccer/500/7853.png",
  aarhus: "https://a.espncdn.com/i/teamlogos/soccer/500/7853.png",
  aarhusgf: "https://a.espncdn.com/i/teamlogos/soccer/500/7853.png",
  boracbanjaluka: "https://a.espncdn.com/i/teamlogos/soccer/500/20710.png",
  borac: "https://a.espncdn.com/i/teamlogos/soccer/500/20710.png",
  skbrann: "https://a.espncdn.com/i/teamlogos/soccer/500/620.png",
  brann: "https://a.espncdn.com/i/teamlogos/soccer/500/620.png",
  brightonhovealbion: "https://a.espncdn.com/i/teamlogos/soccer/500/331.png",
  brighton: "https://a.espncdn.com/i/teamlogos/soccer/500/331.png",
  cskasofia: "https://a.espncdn.com/i/teamlogos/soccer/500/10834.png",
  cskasofiya: "https://a.espncdn.com/i/teamlogos/soccer/500/10834.png",
  csucraiova: "https://a.espncdn.com/i/teamlogos/soccer/500/8089.png",
  craiova: "https://a.espncdn.com/i/teamlogos/soccer/500/8089.png",
  universitateacraiova: "https://a.espncdn.com/i/teamlogos/soccer/500/8089.png",
  redstarbelgrade: "https://a.espncdn.com/i/teamlogos/soccer/500/2290.png",
  crvenazvezda: "https://a.espncdn.com/i/teamlogos/soccer/500/2290.png",
  estrellaroja: "https://a.espncdn.com/i/teamlogos/soccer/500/2290.png",
  egnatiarrogozhine: "https://a.espncdn.com/i/teamlogos/soccer/500/21943.png",
  egnatia: "https://a.espncdn.com/i/teamlogos/soccer/500/21943.png",
  kaagent: "https://a.espncdn.com/i/teamlogos/soccer/500/3611.png",
  gent: "https://a.espncdn.com/i/teamlogos/soccer/500/3611.png",
  hajduksplit: "https://a.espncdn.com/i/teamlogos/soccer/500/489.png",
  hajduk: "https://a.espncdn.com/i/teamlogos/soccer/500/489.png",
  hnkhajduksplit: "https://a.espncdn.com/i/teamlogos/soccer/500/489.png",
  heartofmidlothian: "https://a.espncdn.com/i/teamlogos/soccer/500/262.png",
  hearts: "https://a.espncdn.com/i/teamlogos/soccer/500/262.png",
  interdescaldes: "https://a.espncdn.com/i/teamlogos/soccer/500/20703.png",
  interclubdescaldes: "https://a.espncdn.com/i/teamlogos/soccer/500/20703.png",
  interclubdescales: "https://a.espncdn.com/i/teamlogos/soccer/500/20703.png",
  interdescales: "https://a.espncdn.com/i/teamlogos/soccer/500/20703.png",
  jablonec: "https://a.espncdn.com/i/teamlogos/soccer/500/7922.png",
  fkjablonec: "https://a.espncdn.com/i/teamlogos/soccer/500/7922.png",
  kaunozalgiris: "https://a.espncdn.com/i/teamlogos/soccer/500/20028.png",
  zalgiris: "https://a.espncdn.com/i/teamlogos/soccer/500/20028.png",
  kupskuopio: "https://a.espncdn.com/i/teamlogos/soccer/500/8169.png",
  kups: "https://a.espncdn.com/i/teamlogos/soccer/500/8169.png",
  kuopio: "https://a.espncdn.com/i/teamlogos/soccer/500/8169.png",
  fckbenhavn: "https://a.espncdn.com/i/teamlogos/soccer/500/909.png",
  fccopenhagen: "https://a.espncdn.com/i/teamlogos/soccer/500/909.png",
  kbenhavn: "https://a.espncdn.com/i/teamlogos/soccer/500/909.png",
  kobenhavn: "https://a.espncdn.com/i/teamlogos/soccer/500/909.png",
  copenhagen: "https://a.espncdn.com/i/teamlogos/soccer/500/909.png",
  lincolnredimps: "https://a.espncdn.com/i/teamlogos/soccer/500/17856.png",
  lincoln: "https://a.espncdn.com/i/teamlogos/soccer/500/17856.png",
  fclubano: "https://a.espncdn.com/i/teamlogos/soccer/500/7672.png",
  lugano: "https://a.espncdn.com/i/teamlogos/soccer/500/7672.png",
  fcmidtjylland: "https://a.espncdn.com/i/teamlogos/soccer/500/572.png",
  midtjylland: "https://a.espncdn.com/i/teamlogos/soccer/500/572.png",
  asmonaco: "https://a.espncdn.com/i/teamlogos/soccer/500/174.png",
  monaco: "https://a.espncdn.com/i/teamlogos/soccer/500/174.png",
  fcnordsjlland: "https://a.espncdn.com/i/teamlogos/soccer/500/3101.png",
  nordsjlland: "https://a.espncdn.com/i/teamlogos/soccer/500/3101.png",
  fcnordsjaelland: "https://a.espncdn.com/i/teamlogos/soccer/500/3101.png",
  nordsjaelland: "https://a.espncdn.com/i/teamlogos/soccer/500/3101.png",
  panathinaikos: "https://a.espncdn.com/i/teamlogos/soccer/500/443.png",
  pafos: "https://a.espncdn.com/i/teamlogos/soccer/500/22281.png",
  paphos: "https://a.espncdn.com/i/teamlogos/soccer/500/22281.png",
  rigafc: "https://a.espncdn.com/i/teamlogos/soccer/500/19246.png",
  riga: "https://a.espncdn.com/i/teamlogos/soccer/500/19246.png",
  sinttruidense: "https://a.espncdn.com/i/teamlogos/soccer/500/936.png",
  sinttruiden: "https://a.espncdn.com/i/teamlogos/soccer/500/936.png",
  sttruiden: "https://a.espncdn.com/i/teamlogos/soccer/500/936.png",
  struiden: "https://a.espncdn.com/i/teamlogos/soccer/500/936.png",
  braga: "https://a.espncdn.com/i/teamlogos/soccer/500/2994.png",
  sportingbraga: "https://a.espncdn.com/i/teamlogos/soccer/500/2994.png",
  sportingdebraga: "https://a.espncdn.com/i/teamlogos/soccer/500/2994.png",
  fcthun: "https://a.espncdn.com/i/teamlogos/soccer/500/3024.png",
  thun: "https://a.espncdn.com/i/teamlogos/soccer/500/3024.png",
  trabzonspor: "https://a.espncdn.com/i/teamlogos/soccer/500/997.png",
  fctwente: "https://a.espncdn.com/i/teamlogos/soccer/500/152.png",
  twente: "https://a.espncdn.com/i/teamlogos/soccer/500/152.png",
  iberia1999: "https://a.espncdn.com/i/teamlogos/soccer/500/20025.png",
  iberia: "https://a.espncdn.com/i/teamlogos/soccer/500/20025.png",
};
const TEAM_SEARCH_ALIASES: Record<string, string> = {
  "celtadevigo": "Celta Vigo",
  "racingsantander": "Racing de Santander",
  "gimnasialaplata": "Gimnasia y Esgrima de La Plata",
  "gimnasiamendoza": "Gimnasia y Esgrima de Mendoza",
  "gimnasiadejujuy": "Gimnasia y Esgrima de Jujuy",
  "gimnasiajujuy": "Gimnasia y Esgrima de Jujuy",
  "brightonhovealbion": "Brighton and Hove Albion",
  "mainz05": "1. FSV Mainz 05",
  "realsociedadii": "Real Sociedad B",
  "karlsruhersc": "Karlsruher SC",
  "nurnberg": "1. FC Nurnberg",
  "tallerescordoba": "Talleres de Cordoba",
  "borussiamgladbach": "Borussia Monchengladbach",
  "unionsantafe": "Unión de Santa Fe",
  "cdguadalajara": "Guadalajara",
  "losangelesfc": "Los Angeles FC",
  "cfmontreal": "CF Montréal",
  "sjearthquakes": "San Jose Earthquakes",
  "sportingkc": "Sporting Kansas City",
  "dcunited": "DC United",
  "newengland": "New England Revolution",
  "orlandocitysc": "Orlando City",
  "dallas": "FC Dallas",
  "seattlesoundersfc": "Seattle Sounders",
  "atlantaunited": "Atlanta United",
  "stlouiscity": "STL City",
  "intermilan": "Inter Milan",
  "intermilano": "Inter Milan",
  "internazionale": "Inter Milan",
  "acmilan": "AC Milan",
  "sscnapoli": "Napoli",
  "asroma": "Roma",
  "sslazio": "Lazio",
  "sportinggijon": "Sporting de Gijon",
  "puertomontt": "Deportes Puerto Montt",
  "deportespuertomontt": "Deportes Puerto Montt",
  "medellin": "Independiente Medellin",
  "ohleuven": "Oud-Heverlee Leuven",
  "oudheverleeleuven": "Oud-Heverlee Leuven",
  "leuven": "Oud-Heverlee Leuven",
  // MLS teams
  "lagalaxy": "LA Galaxy",
  "losangeles": "LA Galaxy",
  "losangelesgalaxy": "LA Galaxy",
  "nycfc": "New York City FC",
  "newyorkcity": "New York City FC",
  "intermiami": "Inter Miami",
  "miamifc": "Inter Miami",
  "miami": "Inter Miami",
  "columbus": "Columbus Crew",
  "columbuscrew": "Columbus Crew",
  "seattle": "Seattle Sounders",
  "seattlesounders": "Seattle Sounders",
  "sounders": "Seattle Sounders",
  "atlanta": "Atlanta United",
  "toronto": "Toronto FC",
  "torontofc": "Toronto FC",
  "philadelphia": "Philadelphia Union",
  "philadelphiaunion": "Philadelphia Union",
  "revolution": "New England Revolution",
  "houston": "Houston Dynamo",
  "houstondynamo": "Houston Dynamo",
  "dynamo": "Houston Dynamo",
  "fcdallas": "FC Dallas",
  "realsaltlake": "Real Salt Lake",
  "rsl": "Real Salt Lake",
  "colorado": "Colorado Rapids",
  "coloradorapids": "Colorado Rapids",
  "vancouver": "Vancouver Whitecaps",
  "vancouverwhitecaps": "Vancouver Whitecaps",
  "portland": "Portland Timbers",
  "portlandtimbers": "Portland Timbers",
  "timbers": "Portland Timbers",
  "kansascity": "Sporting Kansas City",
  "minnesota": "Minnesota United",
  "minnesotaunited": "Minnesota United",
  "austin": "Austin FC",
  "austinfc": "Austin FC",
  "charlotte": "Charlotte FC",
  "cincinnati": "FC Cincinnati",
  "fccincinnati": "FC Cincinnati",
  "nashville": "Nashville SC",
  "nashvillesc": "Nashville SC",
  "orlando": "Orlando City",
  "orlandocity": "Orlando City",
  "sanjose": "San Jose Earthquakes",
  "sanjoseearthquakes": "San Jose Earthquakes",
  "earthquakes": "San Jose Earthquakes",
  "dc": "DC United",
  "montreal": "CF Montréal",
  "chicago": "Chicago Fire",
  "chicagofire": "Chicago Fire",
  "fire": "Chicago Fire",
  // MLS specific mappings for better SportsDB matching
  "la": "LA Galaxy",
  "newyorkcityfc": "New York City FC",
  "vancouverwhitecapsfc": "Vancouver Whitecaps FC",
  "houstondynamofc": "Houston Dynamo FC",
  "minnesotaunitedfc": "Minnesota United FC",
  "real_saltlake": "Real Salt Lake",
  "nationalteams": "National Teams",
  "republicadominicana": "Dominican Republic",
  "repdominicana": "Dominican Republic",
  "dominicanrepublic": "Dominican Republic",
  "curazao": "Curaçao",
  "curacao": "Curaçao",
  "costarica": "Costa Rica",
  "nicaragua": "Nicaragua",
  "noruega": "Norway",
  "dinamarca": "Denmark",
  "gales": "Wales",
  "wales": "Wales",
  "lituania": "Lithuania",
  "paisesbajos": "Netherlands",
  "netherlands": "Netherlands",
  "holanda": "Netherlands",
  "alemania": "Germany",
  "germany": "Germany",
  "irlanda": "Ireland",
  "ireland": "Ireland",
  "republicofireland": "Ireland",
  "republicofirlanda": "Ireland",
  "repdelirlanda": "Ireland",
  "republicadeirlanda": "Ireland",
  "república": "Ireland",
  "kosovo": "Kosovo",
  "elsalvador": "El Salvador",
  "el salvador": "El Salvador",
  "martinica": "Martinique",
  "martinique": "Martinique",
};

// Country flags mapping for national teams using flagcdn.com (more reliable)
const COUNTRY_FLAGS: Record<string, string> = {
  "Portugal": "https://flagcdn.com/w160/pt.png",
  "Liechtenstein": "https://flagcdn.com/w160/li.png",
  "Austria": "https://flagcdn.com/w160/at.png",
  "Israel": "https://flagcdn.com/w160/il.png",
  "Wales": "https://flagcdn.com/w160/gb-wls.png",
  "Lithuania": "https://flagcdn.com/w160/lt.png",
  "Netherlands": "https://flagcdn.com/w160/nl.png",
  "Germany": "https://flagcdn.com/w160/de.png",
  "Dominican Republic": "https://flagcdn.com/w160/do.png",
  "Curaçao": "https://flagcdn.com/w160/cw.png",
  "Costa Rica": "https://flagcdn.com/w160/cr.png",
  "Nicaragua": "https://flagcdn.com/w160/ni.png",
  "Norway": "https://flagcdn.com/w160/no.png",
  "Denmark": "https://flagcdn.com/w160/dk.png",
  "Italy": "https://flagcdn.com/w160/it.png",
  "Italia": "https://flagcdn.com/w160/it.png",
  "Belgium": "https://flagcdn.com/w160/be.png",
  "Bélgica": "https://flagcdn.com/w160/be.png",
  "Belgica": "https://flagcdn.com/w160/be.png",
  "Spain": "https://flagcdn.com/w160/es.png",
  "España": "https://flagcdn.com/w160/es.png",
  "Espana": "https://flagcdn.com/w160/es.png",
  "Escocia": "https://flagcdn.com/w160/gb-sct.png",
  "Scotland": "https://flagcdn.com/w160/gb-sct.png",
  "Inglaterra": "https://flagcdn.com/w160/gb-eng.png",
  "England": "https://flagcdn.com/w160/gb-eng.png",
  "Andorra": "https://flagcdn.com/w160/ad.png",
  "Malta": "https://flagcdn.com/w160/mt.png",
  "Ireland": "https://flagcdn.com/w160/ie.png",
  "Republic of Ireland": "https://flagcdn.com/w160/ie.png",
  "República de Irlanda": "https://flagcdn.com/w160/ie.png",
  "REPÚBLICA DE IRLANDA": "https://flagcdn.com/w160/ie.png",
  "republicadeirlanda": "https://flagcdn.com/w160/ie.png",
  "repdelirlanda": "https://flagcdn.com/w160/ie.png",
  "Armenia": "https://flagcdn.com/w160/am.png",
  "Poland": "https://flagcdn.com/w160/pl.png",
  "Bosnia and Herzegovina": "https://flagcdn.com/w160/ba.png",
  "Montenegro": "https://flagcdn.com/w160/me.png",
  "Cyprus": "https://flagcdn.com/w160/cy.png",
  "Chipre": "https://flagcdn.com/w160/cy.png",
  "Latvia": "https://flagcdn.com/w160/lv.png",
  "Letonia": "https://flagcdn.com/w160/lv.png",
  "Hungary": "https://flagcdn.com/w160/hu.png",
  "Hungría": "https://flagcdn.com/w160/hu.png",
  "Sweden": "https://flagcdn.com/w160/se.png",
  "Suecia": "https://flagcdn.com/w160/se.png",
  "Turkey": "https://flagcdn.com/w160/tr.png",
  "Turquía": "https://flagcdn.com/w160/tr.png",
  "Ukraine": "https://flagcdn.com/w160/ua.png",
  "Ucrania": "https://flagcdn.com/w160/ua.png",
  "Romania": "https://flagcdn.com/w160/ro.png",
  "Rumania": "https://flagcdn.com/w160/ro.png",
  "France": "https://flagcdn.com/w160/fr.png",
  "Francia": "https://flagcdn.com/w160/fr.png",
  "Kosovo": "https://flagcdn.com/w160/xk.png",
  "El Salvador": "https://flagcdn.com/w160/sv.png",
  "Martinique": "https://flagcdn.com/w160/mq.png",
  "Iceland": "https://flagcdn.com/w160/is.png",
  "Islandia": "https://flagcdn.com/w160/is.png",
  "Finland": "https://flagcdn.com/w160/fi.png",
  "Finlandia": "https://flagcdn.com/w160/fi.png",
  "Croatia": "https://flagcdn.com/w160/hr.png",
  "Croacia": "https://flagcdn.com/w160/hr.png",
  "Czech Republic": "https://flagcdn.com/w160/cz.png",
  "República Checa": "https://flagcdn.com/w160/cz.png",
  "Republica Checa": "https://flagcdn.com/w160/cz.png",
  "Kazakhstan": "https://flagcdn.com/w160/kz.png",
  "Kazajistán": "https://flagcdn.com/w160/kz.png",
  "Kazajstan": "https://flagcdn.com/w160/kz.png",
  "Kazajstán": "https://flagcdn.com/w160/kz.png",
  "Faroe Islands": "https://flagcdn.com/w160/fo.png",
  "Islas Feroe": "https://flagcdn.com/w160/fo.png",
  "Serbia": "https://flagcdn.com/w160/rs.png",
  "Greece": "https://flagcdn.com/w160/gr.png",
  "Grecia": "https://flagcdn.com/w160/gr.png",
  "Switzerland": "https://flagcdn.com/w160/ch.png",
  "Suiza": "https://flagcdn.com/w160/ch.png",
  "Albania": "https://flagcdn.com/w160/al.png",
  "Slovakia": "https://flagcdn.com/w160/sk.png",
  "Eslovaquia": "https://flagcdn.com/w160/sk.png",
  "Slovenia": "https://flagcdn.com/w160/si.png",
  "Eslovenia": "https://flagcdn.com/w160/si.png",
  "North Macedonia": "https://flagcdn.com/w160/mk.png",
  "Macedonia del Norte": "https://flagcdn.com/w160/mk.png",
  "Bulgaria": "https://flagcdn.com/w160/bg.png",
  "Luxemburgo": "https://flagcdn.com/w160/lu.png",
  "Luxembourg": "https://flagcdn.com/w160/lu.png",
  "Moldova": "https://flagcdn.com/w160/md.png",
  "Moldavia": "https://flagcdn.com/w160/md.png",
  "Belarus": "https://flagcdn.com/w160/by.png",
  "Bielorrusia": "https://flagcdn.com/w160/by.png",
  "Estonia": "https://flagcdn.com/w160/ee.png",
  "Azerbaijan": "https://flagcdn.com/w160/az.png",
  "Azerbaiyán": "https://flagcdn.com/w160/az.png",
  "Trinidad and Tobago": "https://flagcdn.com/w160/tt.png",
  "Trinidad y Tobago": "https://flagcdn.com/w160/tt.png",
};

const NATIONAL_TEAM_BADGES: Record<string, string> = {
  brasil: "https://upload.wikimedia.org/wikipedia/commons/d/d4/Brazil_National_Football_Team_%28no_stars%29.svg",
  brazil: "https://upload.wikimedia.org/wikipedia/commons/d/d4/Brazil_National_Football_Team_%28no_stars%29.svg",
  brasilnationalteam: "https://upload.wikimedia.org/wikipedia/commons/d/d4/Brazil_National_Football_Team_%28no_stars%29.svg",
  brazilnationalfootballteam: "https://upload.wikimedia.org/wikipedia/commons/d/d4/Brazil_National_Football_Team_%28no_stars%29.svg",
  southkorea: "https://r2.thesportsdb.com/images/media/team/badge/a8nqfs1589564916.png",
  southkoreanationalfootballteam: "https://r2.thesportsdb.com/images/media/team/badge/a8nqfs1589564916.png",
  korearepublic: "https://r2.thesportsdb.com/images/media/team/badge/a8nqfs1589564916.png",
  korearepublicnationalfootballteam: "https://r2.thesportsdb.com/images/media/team/badge/a8nqfs1589564916.png",
  coreadelsur: "https://r2.thesportsdb.com/images/media/team/badge/a8nqfs1589564916.png",
  coreadelsurnationalfootballteam: "https://r2.thesportsdb.com/images/media/team/badge/a8nqfs1589564916.png",
  bermuda: "https://upload.wikimedia.org/wikipedia/en/b/bb/Bermuda_FA_logo.svg",
  bermudas: "https://upload.wikimedia.org/wikipedia/en/b/bb/Bermuda_FA_logo.svg",
  bermudanationalteam: "https://upload.wikimedia.org/wikipedia/en/b/bb/Bermuda_FA_logo.svg",
  bermudanationalfootballteam: "https://upload.wikimedia.org/wikipedia/en/b/bb/Bermuda_FA_logo.svg",
  bermudafootballassociation: "https://upload.wikimedia.org/wikipedia/en/b/bb/Bermuda_FA_logo.svg",
  trinidadandtobago: "https://r2.thesportsdb.com/images/media/team/badge/x0uq8u1598135774.png",
  trinidadytobago: "https://r2.thesportsdb.com/images/media/team/badge/x0uq8u1598135774.png",
  trinidad: "https://r2.thesportsdb.com/images/media/team/badge/x0uq8u1598135774.png",
  georgia: "https://upload.wikimedia.org/wikipedia/en/9/9c/Georgia_national_football_team_crest.svg",
  georgianationalfootballteam: "https://upload.wikimedia.org/wikipedia/en/9/9c/Georgia_national_football_team_crest.svg",
  northernireland: "https://upload.wikimedia.org/wikipedia/en/2/25/Irish_Football_Association_logo.svg",
  irlandadelnorte: "https://upload.wikimedia.org/wikipedia/en/2/25/Irish_Football_Association_logo.svg",
  armenia: "https://flagcdn.com/w160/am.png",
  armenianationalfootballteam: "https://flagcdn.com/w160/am.png",
  poland: "https://flagcdn.com/w160/pl.png",
  polandnationalfootballteam: "https://flagcdn.com/w160/pl.png",
  bosniaandherzegovina: "https://flagcdn.com/w160/ba.png",
  bosniaherzegovina: "https://flagcdn.com/w160/ba.png",
  bosniaandherzegovinanationalfootballteam: "https://flagcdn.com/w160/ba.png",
  montenegro: "https://flagcdn.com/w160/me.png",
  montenegronationalfootballteam: "https://flagcdn.com/w160/me.png",
  cyprus: "https://flagcdn.com/w160/cy.png",
  cyprusnationalfootballteam: "https://flagcdn.com/w160/cy.png",
  chipre: "https://flagcdn.com/w160/cy.png",
  chiprenationalfootballteam: "https://flagcdn.com/w160/cy.png",
  latvia: "https://flagcdn.com/w160/lv.png",
  latvianationalfootballteam: "https://flagcdn.com/w160/lv.png",
  letonia: "https://flagcdn.com/w160/lv.png",
  letonianationalfootballteam: "https://flagcdn.com/w160/lv.png",
  hungary: "https://flagcdn.com/w160/hu.png",
  hungarnationalfootballteam: "https://flagcdn.com/w160/hu.png",
  hungria: "https://flagcdn.com/w160/hu.png",
  sweden: "https://flagcdn.com/w160/se.png",
  swedennationalfootballteam: "https://flagcdn.com/w160/se.png",
  suecia: "https://flagcdn.com/w160/se.png",
  turkey: "https://flagcdn.com/w160/tr.png",
  turkishnationalfootballteam: "https://flagcdn.com/w160/tr.png",
  turquia: "https://flagcdn.com/w160/tr.png",
  ukraine: "https://flagcdn.com/w160/ua.png",
  ukrainenationalfootballteam: "https://flagcdn.com/w160/ua.png",
  ucrania: "https://flagcdn.com/w160/ua.png",
  romania: "https://flagcdn.com/w160/ro.png",
  romanianationalfootballteam: "https://flagcdn.com/w160/ro.png",
  rumania: "https://flagcdn.com/w160/ro.png",
  france: "https://flagcdn.com/w160/fr.png",
  francesnationalfootballteam: "https://flagcdn.com/w160/fr.png",
  francia: "https://flagcdn.com/w160/fr.png",
  martinique: "https://assets.football-logos.cc/logos/martinique/700x700/martinique-national-team.a617bfc4.png",
  martiniqunationalfootballteam: "https://assets.football-logos.cc/logos/martinique/700x700/martinique-national-team.a617bfc4.png",
  martinica: "https://assets.football-logos.cc/logos/martinique/700x700/martinique-national-team.a617bfc4.png",
  kosovo: "https://flagcdn.com/w160/xk.png",
  kosovonationalfootballteam: "https://flagcdn.com/w160/xk.png",
  elsalvador: "https://flagcdn.com/w160/sv.png",
  elsalvadornationalfootballteam: "https://flagcdn.com/w160/sv.png",
  unitedstates: "https://r2.thesportsdb.com/images/media/team/badge/21f0oi1597948195.png",
  usa: "https://r2.thesportsdb.com/images/media/team/badge/21f0oi1597948195.png",
  eeuu: "https://r2.thesportsdb.com/images/media/team/badge/21f0oi1597948195.png",
  estadosunidos: "https://r2.thesportsdb.com/images/media/team/badge/21f0oi1597948195.png",
  unitedstatesnationalfootballteam: "https://r2.thesportsdb.com/images/media/team/badge/21f0oi1597948195.png",
  // CONCACAF Nations
  islasvirgenesbritanicas: "https://r2.thesportsdb.com/images/media/team/badge/1lr4nx1600955147.png",
  britishvirginislands: "https://r2.thesportsdb.com/images/media/team/badge/1lr4nx1600955147.png",
  islasturcasycaicos: "https://r2.thesportsdb.com/images/media/team/badge/icn4271600976540.png",
  turksandcaicosislands: "https://r2.thesportsdb.com/images/media/team/badge/icn4271600976540.png",
  guayanafrancesa: "https://r2.thesportsdb.com/images/media/team/badge/cj10ax1600962180.png",
  frenchguiana: "https://r2.thesportsdb.com/images/media/team/badge/cj10ax1600962180.png",
  sintmaarten: "https://r2.thesportsdb.com/images/media/team/badge/5a2vju1600974345.png",
  anguila: "https://r2.thesportsdb.com/images/media/team/badge/e4sbaf1607457641.png",
  anguilla: "https://r2.thesportsdb.com/images/media/team/badge/e4sbaf1607457641.png",
  aruba: "https://r2.thesportsdb.com/images/media/team/badge/fjly6d1600953875.png",
  belice: "https://r2.thesportsdb.com/images/media/team/badge/ijxlzb1600954411.png",
  belize: "https://r2.thesportsdb.com/images/media/team/badge/ijxlzb1600954411.png",
  sanvicentegranadinas: "https://r2.thesportsdb.com/images/media/team/badge/ok8hqd1728750207.png",
  sanvicenteygranadinas: "https://r2.thesportsdb.com/images/media/team/badge/ok8hqd1728750207.png",
  saintvincentandthegrenadines: "https://r2.thesportsdb.com/images/media/team/badge/ok8hqd1728750207.png",
  stvincentandthegrenadines: "https://r2.thesportsdb.com/images/media/team/badge/ok8hqd1728750207.png",
  // Faroe Islands
  faroeislands: "https://r2.thesportsdb.com/images/media/team/badge/pjs0io1552936544.png",
  islasferoe: "https://r2.thesportsdb.com/images/media/team/badge/pjs0io1552936544.png",
  feroe: "https://r2.thesportsdb.com/images/media/team/badge/pjs0io1552936544.png",
  // Kazakhstan
  kazakhstan: "https://r2.thesportsdb.com/images/media/team/badge/h3wfj01552944956.png",
  kazajstan: "https://r2.thesportsdb.com/images/media/team/badge/h3wfj01552944956.png",
  kazajistan: "https://r2.thesportsdb.com/images/media/team/badge/h3wfj01552944956.png",
  // Iceland
  iceland: "https://r2.thesportsdb.com/images/media/team/badge/xc6kuy1742982312.png",
  islandia: "https://r2.thesportsdb.com/images/media/team/badge/xc6kuy1742982312.png",
  // Finland
  finland: "https://r2.thesportsdb.com/images/media/team/badge/wgvfd21730303889.png",
  finlandia: "https://r2.thesportsdb.com/images/media/team/badge/wgvfd21730303889.png",
  // Czech Republic
  czechrepublic: "https://r2.thesportsdb.com/images/media/team/badge/1o0cx31654205806.png",
  republicacheca: "https://r2.thesportsdb.com/images/media/team/badge/1o0cx31654205806.png",
  republicacheca2: "https://r2.thesportsdb.com/images/media/team/badge/1o0cx31654205806.png",
  // Croatia: use the valid country flag until the official crest URL is available again.
  croatia: "https://flagcdn.com/w160/hr.png",
  croacia: "https://flagcdn.com/w160/hr.png",
  // San Marino
  sanmarino: "/san-marino.png",
  // Other missing European teams
  serbia: "https://flagcdn.com/w160/rs.png",
  greece: "https://flagcdn.com/w160/gr.png",
  grecia: "https://flagcdn.com/w160/gr.png",
  switzerland: "https://flagcdn.com/w160/ch.png",
  suiza: "https://flagcdn.com/w160/ch.png",
  albania: "https://flagcdn.com/w160/al.png",
  slovakia: "https://flagcdn.com/w160/sk.png",
  eslovaquia: "https://flagcdn.com/w160/sk.png",
  slovenia: "https://flagcdn.com/w160/si.png",
  eslovenia: "https://flagcdn.com/w160/si.png",
  northmacedonia: "https://flagcdn.com/w160/mk.png",
  macedoniadelnorte: "https://flagcdn.com/w160/mk.png",
  bulgaria: "https://flagcdn.com/w160/bg.png",
  moldova: "https://flagcdn.com/w160/md.png",
  moldavia: "https://flagcdn.com/w160/md.png",
  belarus: "https://flagcdn.com/w160/by.png",
  bielorrusia: "https://flagcdn.com/w160/by.png",
  estonia: "https://flagcdn.com/w160/ee.png",
  azerbaijan: "https://flagcdn.com/w160/az.png",
  azerbaiyan: "https://flagcdn.com/w160/az.png",
};

function getSearchVariations(name: string): string[] {
  const words = name.split(/\s+/);
  const variations: string[] = [name];

  if (words.length > 2) {
    const filtered = words.filter(
      (w) => !/^(de|del|la|las|el|los|fc|sc|cf|cd|ac|rc|rr|sd|ud|sv|ii|iii|iv)$/i.test(w)
    );
    if (filtered.length >= 1 && filtered.join(" ").toLowerCase() !== name.toLowerCase()) {
      variations.push(filtered.join(" "));
    }
  }

  const seen = new Set<string>();
  return variations
    .filter((v) => {
      const key = normalize(v);
      if (!key || key.length < 2 || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 2);
}

async function searchTeam(query: string): Promise<SportsDBTeam[] | null> {
  const base = sportsDbBase();
  const key = sportsDbKey();
  if (!base || !key) return null;
  const url = `${base}/${key}/searchteams.php?t=${encodeURIComponent(query)}`;
  await acquireSearchSlot();
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });

        if (res.status === 429 || res.status >= 500) {
          if (attempt < 2) {
            await sleep(1000 * (attempt + 1));
            continue;
          }
          return null;
        }
        if (!res.ok) return null;
        const data: SportsDBResponse = await res.json();
        return data.teams ?? [];
      } catch {
        if (attempt < 2) {
          await sleep(1000 * (attempt + 1));
          continue;
        }
        return null;
      }
    }
    return null;
  } finally {
    await sleep(SEARCH_DELAY_MS);
    releaseSearchSlot();
  }
}

export async function getTeamLogo(teamName: string, country?: string): Promise<string> {
  const known = peekTeamLogo(teamName, country);
  if (known !== null) return known;
  const key = normalize(teamName);
  if (!key) return "";
  const cacheKey = country ? `${key}-${normalize(country)}` : key;
  const cached = logoCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const negExpiry = negativeCache.get(cacheKey);
  if (negExpiry !== undefined && Date.now() < negExpiry) {
    return NATIONAL_TEAM_BADGES[key] || "";
  }

  const pending = pendingLookups.get(cacheKey);
  if (pending) return pending;

  const promise = (async () => {
    try {
      const mappedAliasKey = TEAM_SEARCH_ALIASES[key];
      let searchName = mappedAliasKey || teamName;

      // Disambiguate Liverpool
      if (key === "liverpool" && country === "Uruguay") {
        searchName = "Liverpool Montevideo";
      }

      const variations = getSearchVariations(searchName);
      let unavailable = false;

      for (const query of variations) {
        const teams = await searchTeam(query);
        if (teams === null) { unavailable = true; continue; }
        if (teams.length === 0) continue;

        const match = findBestMatch(teams, teamName) || (mappedAliasKey ? findBestMatch(teams, mappedAliasKey) : null) || (key === "liverpool" ? findBestMatch(teams, "Liverpool Montevideo") : null);
        if (match?.strBadge) {
          logoCache.set(cacheKey, match.strBadge);
          negativeCache.delete(cacheKey);
          return match.strBadge;
        }
      }

      if (!unavailable) negativeCache.set(cacheKey, Date.now() + NEGATIVE_CACHE_TTL_MS);
      return NATIONAL_TEAM_BADGES[key] || "";
    } catch {
      return NATIONAL_TEAM_BADGES[key] || "";
    } finally {
      pendingLookups.delete(cacheKey);
    }
  })();

  pendingLookups.set(cacheKey, promise);
  return promise;
}

export function peekTeamLogo(teamName: string, country?: string): string | null {
  const key = normalize(teamName);

  // The local badge catalog contains a generic "Racing" entry (and Racing
  // Santander). International fixtures using "Racing Club" refer to the
  // Argentine club, so resolve it before the generic catalog lookup.
  if ((key === "racing" || key === "racingclub") && country === "Internacional") {
    return PROMIEDOS_BADGES.racingclub ?? null;
  }

  const localBadge = getLocalTeamBadge(teamName, country);
  if (localBadge) return localBadge;
  if (!key) return null;

  if (key === "liverpool" && country === "Uruguay") {
    return "https://r2.thesportsdb.com/images/media/team/badge/0xat6f1678717839.png";
  }

  // Country-scoped Argentine club badges must resolve before the generic
  // promiedos/SportsDB lookups, which would hand "Arsenal" the English crest.
  if (country === "Argentina") {
    const argentinaBadge = ARGENTINA_CLUB_BADGES[key];
    if (argentinaBadge) return argentinaBadge;
  }

  const directBadge = DIRECT_TEAM_BADGES[key];
  if (directBadge) return directBadge;

  const espnBadge = BASKETBALL_ESPN_BADGES[BASKETBALL_NAME_ALIASES[key] ?? key];
  if (espnBadge) return espnBadge;

  const aliasKey = PROMIEDOS_ALIASES[key];
  const apiFootballUrl = apiFootballBadge(aliasKey || key);
  if (apiFootballUrl && /(?:academy|^cr)/i.test(teamName)) return apiFootballUrl;
  const promiedosUrl = PROMIEDOS_BADGES[aliasKey || key] || PROMIEDOS_BADGES[teamName.toLowerCase()];
  if (promiedosUrl) return promiedosUrl;

  const populatedUrl = POPULATED_BADGES[aliasKey || key] || POPULATED_BADGES[key];
  if (populatedUrl) return populatedUrl;


  const nationalTeamBadge = NATIONAL_TEAM_BADGES[key];
  if (nationalTeamBadge) return nationalTeamBadge;

  if (key === "irland" || key === "ireland" || key === "republicofireland") {
    return "https://flagcdn.com/w160/ie.png";
  }

  // "Recoleta" is two clubs: Deportes Recoleta (Chile, Primera B) and
  // Recoleta FC (Paraguay). Both fixtures can be on the same day, and giving
  // the Chilean card the asunceno badge made it read as the Paraguayan match.
  // The country of the competition decides.
  if (key === "recoleta" || key === "deportivorecoleta" || key === "deportesrecoleta") {
    return country === "Chile"
      ? "https://r2.thesportsdb.com/images/media/team/badge/q0tu3t1697646634.png"
      : "https://r2.thesportsdb.com/images/media/team/badge/v68cg01735661603.png";
  }

  const CLUB_OVERRIDES: Record<string, string> = {
    "antofagasta": "https://r2.thesportsdb.com/images/media/team/badge/01yji51602188105.png",
    "deportesantofagasta": "https://r2.thesportsdb.com/images/media/team/badge/01yji51602188105.png",
    "roma": "https://r2.thesportsdb.com/images/media/team/badge/jwro2s1760820674.png",
    "asroma": "https://r2.thesportsdb.com/images/media/team/badge/jwro2s1760820674.png",
  };
  if (CLUB_OVERRIDES[key]) return CLUB_OVERRIDES[key];

  const flag = Object.entries(COUNTRY_FLAGS).find(([name]) => normalize(name) === key)?.[1];
  if (flag) return flag;

  const cacheKey = country ? `${key}-${normalize(country)}` : key;
  const cached = logoCache.get(cacheKey);
  if (cached !== undefined && cached !== "") return cached;

  return null;
}
