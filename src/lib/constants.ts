import type { LeagueConfig } from "./types";

export const LEAGUE_LOGOS: Record<number, string> = {
  9901: "https://www.messicup.com/media/mc-2026-title.svg",
  9902: "/supercopa-argentina-dark.png",
  57: "https://media.api-sports.io/football/leagues/57.png",
  128: "https://media.api-sports.io/football/leagues/128.png",
  129: "/primera-nacional.png",
  1032: "https://media.api-sports.io/football/leagues/1032.png",
  1034: "/supercopa-argentina-dark.png",
  130: "https://r2.thesportsdb.com/images/media/league/badge/welbig1655924428.png",
  255: "/copa-primera-oficial.png",
  265: "https://media.api-sports.io/football/leagues/265.png",
  267: "https://media.api-sports.io/football/leagues/267.png",
  239: "https://media.api-sports.io/football/leagues/239.png",
  240: "https://media.api-sports.io/football/leagues/240.png",
  71: "https://media.api-sports.io/football/leagues/71.png",
  73: "https://media.api-sports.io/football/leagues/73.png",
  281: "https://media.api-sports.io/football/leagues/281.png",
  503: "https://media.api-sports.io/football/leagues/503.png",
  504: "https://media.api-sports.io/football/leagues/504.png",
  501: "https://media.api-sports.io/football/leagues/501.png",
  268: "https://r2.thesportsdb.com/images/media/league/badge/3p98xv1740672448.png",
  930: "https://media.api-sports.io/football/leagues/930.png",
  13: "https://media.api-sports.io/football/leagues/13.png",
  11: "https://media.api-sports.io/football/leagues/11.png",
  2: "https://media.api-sports.io/football/leagues/2.png",
  3: "https://media.api-sports.io/football/leagues/3.png",
  848: "https://media.api-sports.io/football/leagues/848.png",
  140: "https://media.api-sports.io/football/leagues/140.png",
  143: "https://media.api-sports.io/football/leagues/143.png",
  39: "https://media.api-sports.io/football/leagues/39.png",
  78: "https://media.api-sports.io/football/leagues/78.png",
  80: "https://media.api-sports.io/football/leagues/80.png",
  135: "https://r2.thesportsdb.com/images/media/league/badge/67q3q21679951383.png",
  137: "https://media.api-sports.io/football/leagues/137.png",
  332: "https://assets.football-logos.cc/logos/usa/256x256/mls.138cdca5.png",
  235: "https://media.api-sports.io/football/leagues/235.png",
  5: "https://media.api-sports.io/football/leagues/5.png",
  18: "https://upload.wikimedia.org/wikipedia/commons/d/da/CONCACAF_Champions_Cup.png",
  34: "https://a.espncdn.com/i/leaguelogos/soccer/500/2288.png",
  6: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQRekCc8DUZqEyM2shv_jyJrNoJ65Ao6ybVRgZQ1-sn6Q&s",
  431: "https://media.api-sports.io/football/leagues/431.png",
  10: "https://media.api-sports.io/football/leagues/10.png",
  536: "/copa-intercontinental.png",
  537: "/recopa-sudamericana.png",
};

export function getLeagueLogo(leagueId: number): string {
  return LEAGUE_LOGOS[leagueId] || "";
}

export function getLeagueIdByName(name: string): number {
  const league = SUPPORTED_LEAGUES.find(
    (l) => l.name.toLowerCase() === name.toLowerCase()
  );
  if (league) return league.id;
  return /^messi cup(?:\s|$)/i.test(name.trim()) ? MESSI_CUP_LEAGUE.id : 0;
}

const MESSI_CUP_LEAGUE: LeagueConfig = {
  id: 9901,
  name: "Messi Cup",
  country: "Internacional",
  countryFlag: "🌎",
  slug: "messi-cup",
  season: 2026,
};

/**
 * Agenda acotada: primeras + copas de AR/CL/BR/PE/PY/UY,
 * Libertadores/Sudamericana, y top Europa (Champions, Europa, La Liga, Premier).
 */
export const SUPPORTED_LEAGUES: LeagueConfig[] = [
  // Argentina
  { id: 128, name: "Liga Profesional", country: "Argentina", countryFlag: "🇦🇷", slug: "liga-argentina", season: 2026 },
  { id: 129, name: "Primera Nacional", country: "Argentina", countryFlag: "🇦🇷", slug: "primera-nacional", season: 2026 },
  { id: 130, name: "Copa Argentina", country: "Argentina", countryFlag: "🇦🇷", slug: "copa-argentina", season: 2026 },
  { id: 1034, name: "Supercopa Argentina", country: "Argentina", countryFlag: "🇦🇷", slug: "supercopa-argentina", season: 2026 },
  { id: 9902, name: "Trofeo de Campeones", country: "Argentina", countryFlag: "🇦🇷", slug: "trofeo-campeones", season: 2026 },
  // Brasil
  { id: 71, name: "Brasileirão Serie A", country: "Brasil", countryFlag: "🇧🇷", slug: "brasileirao", season: 2026 },
  { id: 73, name: "Copa do Brasil", country: "Brasil", countryFlag: "🇧🇷", slug: "copa-do-brasil", season: 2026 },
  // Uruguay
  { id: 268, name: "Liga AUF Uruguaya", country: "Uruguay", countryFlag: "🇺🇾", slug: "liga-auf-uruguaya", season: 2026 },
  { id: 930, name: "Copa Uruguay", country: "Uruguay", countryFlag: "🇺🇾", slug: "copa-uruguay", season: 2026 },
  // Chile
  { id: 265, name: "Campeonato Nacional", country: "Chile", countryFlag: "🇨🇱", slug: "liga-de-primera", season: 2026 },
  { id: 267, name: "Copa Chile", country: "Chile", countryFlag: "🇨🇱", slug: "copa-chile", season: 2026 },
  // Colombia
  { id: 239, name: "Liga BetPlay", country: "Colombia", countryFlag: "🇨🇴", slug: "liga-betplay", season: 2026 },
  { id: 240, name: "Copa Colombia", country: "Colombia", countryFlag: "🇨🇴", slug: "copa-colombia", season: 2026 },
  // Perú
  { id: 281, name: "Liga 1", country: "Perú", countryFlag: "🇵🇪", slug: "liga-1-peru", season: 2026 },
  // Ecuador
  { id: 57, name: "Liga Pro", country: "Ecuador", countryFlag: "🇪🇨", slug: "liga-pro-ecuador", season: 2026 },
  { id: 504, name: "Copa Ecuador", country: "Ecuador", countryFlag: "🇪🇨", slug: "copa-ecuador", season: 2026 },
  // Paraguay
  { id: 255, name: "Copa de Primera", country: "Paraguay", countryFlag: "🇵🇾", slug: "copa-de-primera", season: 2026 },
  { id: 501, name: "Copa Paraguay", country: "Paraguay", countryFlag: "🇵🇾", slug: "copa-paraguay", season: 2026 },
  // CONMEBOL
  { id: 13, name: "Copa Libertadores", country: "Internacional", countryFlag: "🌎", slug: "copa-libertadores", season: 2026 },
  { id: 11, name: "Copa Sudamericana", country: "Internacional", countryFlag: "🌎", slug: "copa-sudamericana", season: 2026 },
  // UEFA
  { id: 2, name: "Champions League", country: "Internacional", countryFlag: "🌎", slug: "champions-league", season: 2026 },
  { id: 3, name: "Europa League", country: "Internacional", countryFlag: "🌎", slug: "europa-league", season: 2026 },
  { id: 848, name: "Conference League", country: "Internacional", countryFlag: "🌎", slug: "conference-league", season: 2026 },
  { id: 140, name: "La Liga", country: "España", countryFlag: "🇪🇸", slug: "la-liga", season: 2026 },
  { id: 141, name: "Segunda División", country: "España", countryFlag: "🇪🇸", slug: "segunda-division", season: 2026 },
  { id: 143, name: "Copa del Rey", country: "España", countryFlag: "🇪🇸", slug: "copa-del-rey", season: 2026 },
  { id: 39, name: "Premier League", country: "Inglaterra", countryFlag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", slug: "premier-league", season: 2026 },
  { id: 78, name: "Bundesliga", country: "Alemania", countryFlag: "🇩🇪", slug: "bundesliga", season: 2026 },
  // Italia
  { id: 135, name: "Serie A", country: "Italia", countryFlag: "🇮🇹", slug: "serie-a-italia", season: 2026 },
  { id: 137, name: "Copa Italia", country: "Italia", countryFlag: "🇮🇹", slug: "copa-italia", season: 2026 },
  // USA / CONCACAF
  { id: 332, name: "MLS", country: "Estados Unidos", countryFlag: "🇺🇸", slug: "mls", season: 2026 },
  { id: 18, name: "CONCACAF Champions Cup", country: "Internacional", countryFlag: "🌎", slug: "concacaf-champions-cup", season: 2026 },
  // Selecciones (solo para fixture, no se muestran en sección de ligas)
  { id: 5, name: "UEFA Nations League", country: "Internacional", countryFlag: "🌍", slug: "uefa-nations-league", season: 2026 },
  { id: 6, name: "CONCACAF Nations League", country: "Internacional", countryFlag: "🌎", slug: "concacaf-nations-league", season: 2026 },
  { id: 10, name: "Amistosos Internacionales", country: "Internacional", countryFlag: "🌎", slug: "amistosos", season: 2026 },
  { id: 34, name: "Copa Mundial Sub-17", country: "Internacional", countryFlag: "🌎", slug: "copa-mundial-sub-17", season: 2026 },
  { id: 536, name: "Copa Intercontinental", country: "Internacional", countryFlag: "🌎", slug: "copa-intercontinental", season: 2026 },
  { id: 537, name: "Recopa Sudamericana", country: "Internacional", countryFlag: "🌎", slug: "recopa-sudamericana", season: 2027 },
];

export const API_FOOTBALL_BASE = (process.env.API_FOOTBALL_BASE?.trim() ?? "").replace(/\/+$/, "");
export const SPORTS_MEDIA_BASE = (process.env.SPORTS_MEDIA_BASE?.trim() ?? "").replace(/\/+$/, "");

export const LIVE_STATUSES = ["1H", "HT", "2H", "ET", "BT", "P", "INT", "LIVE"];
export const FINISHED_STATUSES = ["FT", "AET", "PEN", "AWD", "WO"];
export const UPCOMING_STATUSES = ["NS", "TBD"];

export const CHANNEL_SETS: Record<string, { id: string; name: string; url: string }[]> = {
  argentina: [
    { id: "tyc", name: "TyC Sports", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
    { id: "espn", name: "ESPN", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "dsports", name: "DSports", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
    { id: "tnt", name: "TNT Sports", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  brasil: [
    { id: "sporv", name: "SporTV", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "globo", name: "Globo", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
    { id: "premier", name: "Premiere", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  chile: [
    { id: "espn_cl", name: "ESPN", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "tnt_cl", name: "TNT Sports", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
    { id: "cdf", name: "CDF", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
  ],
  colombia: [
    { id: "win_co", name: "Win Sports", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "espn_co", name: "ESPN", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
    { id: "dsports_co", name: "DSports", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
  ],
  peru: [
    { id: "movistar_pe", name: "Movistar Deportes", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "latina", name: "Latina", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  ecuador: [
    { id: "goltv_ec", name: "GolTV", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "espn_ec", name: "ESPN", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
    { id: "direcTV_ec", name: "DirecTV Sports", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
  ],
  paraguay: [
    { id: "tigo_py", name: "Tigo Sports", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "espn_py", name: "ESPN", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  uruguay: [
    { id: "dsports_uy", name: "DSports", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "espn_uy", name: "ESPN", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  españa: [
    { id: "movistar", name: "Movistar Plus+", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "dazn_es", name: "DAZN", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
    { id: "espn_es", name: "ESPN", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  inglaterra: [
    { id: "sky_sports", name: "Sky Sports", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "tnt_sports", name: "TNT Sports", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
    { id: "prime", name: "Prime Video", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  internacional: [
    { id: "espn2", name: "ESPN 2", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "fox2", name: "Fox Sports 2", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
    { id: "dazn", name: "DAZN", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
  ],
  default: [
    { id: "ch1", name: "Canal 1", url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8" },
    { id: "ch2", name: "Canal 2", url: "https://cdn.jwplayer.com/manifests/pZxWPRg4.m3u8" },
    { id: "ch3", name: "Canal 3", url: "https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8" },
  ],
};

export function getChannelsForCountry(country: string): { id: string; name: string; url: string }[] {
  const key = country.toLowerCase();
  if (key.includes("argentina")) return CHANNEL_SETS.argentina;
  if (key.includes("brasil") || key.includes("brazil")) return CHANNEL_SETS.brasil;
  if (key.includes("chile")) return CHANNEL_SETS.chile;
  if (key.includes("colombia") || key.includes("colombian")) return CHANNEL_SETS.colombia;
  if (key.includes("perú") || key.includes("peru")) return CHANNEL_SETS.peru;
  if (key.includes("ecuador")) return CHANNEL_SETS.ecuador;
  if (key.includes("paraguay")) return CHANNEL_SETS.paraguay;
  if (key.includes("uruguay")) return CHANNEL_SETS.uruguay;
  if (key.includes("españa") || key.includes("spain")) return CHANNEL_SETS.españa;
  if (key.includes("inglaterra") || key.includes("england")) return CHANNEL_SETS.inglaterra;
  if (key.includes("estados unidos") || key.includes("united states") || key.includes("usa")) return CHANNEL_SETS.internacional;
  if (key.includes("mexico") || key.includes("méxico")) return CHANNEL_SETS.internacional;
  if (key.includes("italia") || key.includes("italy")) return CHANNEL_SETS.internacional;
  if (key.includes("internacional") || key.includes("europa")) return CHANNEL_SETS.internacional;
  return CHANNEL_SETS.default;
}

export const BROADCAST_CHANNELS: Record<number, string[]> = {
  128: ["TyC Sports", "ESPN", "TNT Sports", "DSports"],
  1032: ["TyC Sports Play", "ESPN"],
  130: ["TyC Sports", "ESPN"],
  265: ["ESPN", "TNT Sports", "CDF"],
  267: ["ESPN", "TNT Sports"],
  239: ["Win Sports", "ESPN", "DSports"],
  71: ["SporTV", "Premiere", "Globo"],
  73: ["SporTV", "Globo", "Premiere"],
  281: ["Latina Televisión", "Movistar Deportes"],
  503: ["Latina Televisión", "Movistar Deportes"],
  504: ["GolTV", "ESPN", "DirecTV Sports"],
  501: ["Tigo Sports", "ESPN"],
  268: ["DSports", "ESPN"],
  930: ["DSports", "ESPN"],
  13: ["ESPN", "Fox Sports", "DSports", "ESPN Premium"],
  11: ["ESPN", "Fox Sports", "DSports"],
  2: ["HBO Max", "ESPN", "Fox Sports", "DSports", "Movistar Plus+"],
  3: ["HBO Max", "ESPN", "Fox Sports", "DSports"],
  848: ["HBO Max", "ESPN", "Fox Sports", "DSports"],
  140: ["Movistar Plus+", "DAZN", "ESPN"],
  143: ["Movistar Plus+", "DAZN", "ESPN"],
  39: ["Sky Sports", "TNT Sports", "Prime Video"],
  135: ["ESPN", "DAZN", "Sky Sport"],
  137: ["ESPN", "DAZN", "Sky Sport"],
  332: ["Apple TV", "Fox Sports", "ESPN"],
  235: ["Fox Sports", "ESPN", "TUDN", "ViX"],
  18: ["Fox Sports", "TUDN", "ViX"],
  5: ["ESPN", "Fox Sports", "DAZN", "TNT Sports"],
  6: ["Fox Sports", "TUDN", "ViX"],
  10: ["ESPN", "TyC Sports", "DSports", "Fox Sports"],
  431: ["Apple TV", "Fox Sports", "TUDN"],
  255: ["Tigo Sports", "ESPN"],
};

export function getBroadcastChannels(leagueId: number): string[] {
  return BROADCAST_CHANNELS[leagueId] || ["TyC Sports", "ESPN", "Fox Sports"];
}

/* ─── Pelota Libre league name → SUPPORTED_LEAGUES mapping ─── */

const PL_LEAGUE_MAP: Record<string, number> = {
  "liga profesional": 128,
  "liga profesional argentina": 128,
  // LPF Play feeds second/third-tier Argentine competitions that have no
  // dedicated league card; they all live under Primera Nacional.
  "primera nacional": 129,
  "primera b nacional": 129,
  "primera b metropolitana": 129,
  "liga de reserva": 129,
  "copa de la liga": 1032,
  "copa de la liga profesional": 1032,
  "copa argentina": 130,
  "supercopa argentina": 1034,
  "supercopa": 1034,
  "trofeo de campeones": 9902,
  "trofeo de campeones de la superliga": 9902,
  "trofeo de campeones superliga": 9902,
  "liga de primera": 265,
  "campeonato nacional": 265,
  "liga de primera chile": 265,
  "primera division chile": 265,
  "chilean primera division": 265,
  "primera division de uruguay": 268,
  "primera division uruguay": 268,
  "clausura uruguay": 268,
  "apertura uruguay": 268,
  "campeonato uruguayo": 268,
  "primera division profesional de uruguay": 268,
  "copa chile": 267,
  "liga betplay": 239,
  "betplay": 239,
  "categoria primera a": 239,
  "primera a": 239,
  "primera a colombiana": 239,
  "liga colombiana": 239,
  "colombian primera": 239,
  "colombian primera division": 239,
  "colombia primera division": 239,
  "copa colombia": 240,
  "copa colombia 2026": 240,
  "brasileirão serie a": 71,
  "brasileirao serie a": 71,
  "brasileirão": 71,
  "copa do brasil": 73,
  "liga 1": 281,
  "liga 1 peru": 281,
  "liga 1 peruana": 281,
  "liga peruana": 281,
  "liga pro": 57,
  "liga pro ecuador": 57,
  "serie a ecuador": 57,
  "ecuadorian serie a": 57,
  "copa perú": 503,
  "copa peru": 503,
  "copa ecuador": 504,
  "copa de primera": 255,
  "primera division paraguay": 255,
  "primera division de paraguay": 255,
  "copa paraguay": 501,
  "copa paraguay 2026": 501,
  "liga auf uruguaya": 268,
  "liga uruguaya": 268,
  "copa uruguay": 930,
  "copa uruguay 2026": 930,
  "copa libertadores": 13,
  "copa conmebol libertadores": 13,
  "libertadores": 13,
  "copa sudamericana": 11,
  "copa conmebol sudamericana": 11,
  "sudamericana": 11,
  "champions league": 2,
  "uefa champions league": 2,
  "europa league": 3,
  "uefa europa league": 3,
  "conference league": 848,
  "uefa conference league": 848,
  "la liga": 140,
  "laliga": 140,
  "laliga ea sports": 140,
  "segunda division": 141,
  "segunda division espanola": 141,
  "segunda division espana": 141,
  "la liga 2": 141,
  "laliga 2": 141,
  "laliga2": 141,
  "copa del rey": 143,
  "copa del rey de espana": 143,
  "copa del rey espana": 143,
  "copa rey": 143,
  "copa mundial sub-17": 34,
  "copa mundial sub 17": 34,
  "mundial sub-17": 34,
  "mundial sub 17": 34,
  "copa del mundo sub-17": 34,
  "fifa u17 world cup": 34,
  "fifa world cup u17": 34,
  "copa intercontinental de la fifa": 536,
  "copa intercontinental": 536,
  "intercontinental de la fifa": 536,
  "fifa intercontinental cup": 536,
  "intercontinental cup": 536,
  "mundial de clubes de la fifa": 536,
  "mundial de clubes": 536,
  "fifa club world cup": 536,
  "club world cup": 536,
  "recopa sudamericana": 537,
  "conmebol recopa": 537,
  "recopa conmebol": 537,
  "recopa": 537,
  "premier league": 39,
  "premier": 39,
  "bundesliga": 78,
  "3. liga": 80,
  "3 liga": 80,
  "serie a": 135,
  "serie a italia": 135,
  "copa italia": 137,
  "copa de italia": 137,
  "coppa italia": 137,
  "coppa italia serie a": 137,
  "copa italia serie a": 137,
  "mls": 332,
  "major league soccer": 332,
  "major league": 332,
  "liga mx": 235,
  "concacaf champions cup": 18,
  "concacaf champions league": 18,
  "uefa nations league": 5,
  "nations league uefa": 5,
  // Some agendas shorten the UEFA competition to just "Nations League".
  // Keep the generic label on UEFA; explicit CONCACAF labels are listed below.
  "nations league": 5,
  "liga de naciones": 5,
  "liga de naciones de la concacaf": 6,
  "concacaf nations league": 6,
  "leagues cup": 431,
  "amistosos": 10,
  "amistoso": 10,
  "amistosos internacionales": 10,
  "amistosos de selecciones": 10,
  "friendlies": 10,
  "international friendlies": 10,
};

const PL_EXCLUDED_LEAGUES = [
  "serie b",
  "ekstraklasa",
  "eredivisie",
  "super lig",
  "ligue 1",
  "primeira liga",
  "liga mx femenil",
  "liga de expansión mx",
  "liga de expansion mx",
  "serie a panama",
  "liga panama",
  "sports",
  "sport",
  "nhl",
  "nba",
  "nfl",
  "mlb",
  "basketball",
  "baseball",
  "american football",
  "ice hockey",
  "tennis",
  "rugby",
  "cricket",
  "volleyball",
  "handball",
  "csgo",
  "valorant",
  "lol",
  "league of legends",
  "ufc",
  "canadian premier league",
  "canpl",
];

export const ECUADOR_SERIE_A_TEAMS = [
  "ldu quito", "barcelona sc", "emelec", "el nacional", "independiente del valle",
  "universidad católica", "aucas", "delfín", "mushuc runa", "deportivo cuenca",
  "guayaquil city", "libertad", "gualaceo", "orense", "tecnico universitario",
  "macará", "cumbayá", "imbabura", "leones del norte", "rc altoríz",
  "cuniburo", "vinotinto", "anta", "22 de julio", "politécnica",
  "manta", "manta fc",
];

const ITALIAN_SERIE_A_TEAMS = new Set([
  "atalanta", "atalanta bc", "atalanta bergamo", "bologna", "bologna fc", "cagliari", "cagliari calcio",
  "como", "como 1907", "fiorentina", "acf fiorentina", "frosinone", "frosinone calcio",
  "genoa", "genoa cfc", "inter", "inter milan", "internazionale", "internazionale milano",
  "juventus", "juventus fc", "lazio", "ss lazio", "lecce", "us lecce", "milan", "ac milan",
  "monza", "ac monza", "napoli", "ssc napoli", "parma", "parma calcio", "parma calcio 1913",
  "roma", "as roma", "sassuolo", "sassuolo calcio", "torino", "torino fc", "udinese",
  "udinese calcio", "venezia", "venezia fc",
].map((team) => team.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()));

export function isItalianSerieATeam(team: string): boolean {
  const normalized = team.toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return ITALIAN_SERIE_A_TEAMS.has(normalized);
}

/**
 * Whole-phrase team match inside a normalized "home away" string. Plain
 * substring matching misfires on short club names ("anta" inside
 * "Atalanta"), so boundaries are required on both ends.
 */
function teamNameAppearsInFixture(teamName: string, combinedTeams: string): boolean {
  const escaped = teamName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(combinedTeams);
}

const PANAMA_SERIE_A_TEAMS = [
  "tauro", "san francisco fc", "plaza amador", "club deportivo del este", "academia costa del este",
  "potros del este", "herrera", "arabe unido", "sporting san miguelito", "veraguas",
  "cocle", "santa gema", "chorrillo", "umate", "caldense"
];

const URUGUAY_TEAMS = [
  "peñarol", "penarol", "nacional", "club nacional", "danubio", "defensor sporting",
  "montevideo wanderers", "wanderers", "river plate", "progreso", "racing",
  "racing club", "racing montevideo", "liverpool", "cerro", "cerro largo",
  "fénix", "fenix", "rentistas", "juventud", "plaza colonia",
  "montevideo city torque", "boston river", "albion", "sud america",
  "rampla juniors", "central español", "deportivo maldonado",
];

const CHILE_TEAMS = [
  "audax italiano", "cobreloa", "cobresal", "colo colo", "coquimbo unido", "deportes concepcion",
  "deportes iquique", "deportes la serena", "deportes limache", "everton", "huachipato",
  "nublense", "o'higgins", "ohiggins", "palestino", "union la calera", "union espanola",
  "universidad catolica", "universidad de chile", "universidad de concepcion", "santiago wanderers",
  // Primera B de Chile: the provider labels this tier "Primera Nacional" too,
  // so these clubs must be recognised before the Argentine 129 card.
  "deportes copiapo", "copiapo", "deportes antofagasta", "antofagasta",
  "deportes temuco", "curico unido", "magallanes", "barnechea", "santiago morning",
  "deportes santa cruz", "union san felipe", "san marcos de arica", "deportes melipilla",
  "san luis de quillota", "rangers de talca",
];

const BOLIVIA_TEAMS = [
  "abb", "always ready", "aurora", "blooming", "bolivar", "club blooming", "guabira",
  "gv san jose", "independiente petrolero", "jorge wilstermann", "nacional potosi",
  "oriente petrolero", "real oruro", "real tomayapo", "royal pari", "san antonio bulo bulo",
  "the strongest", "totora real oruro", "universitario de vinto", "vaca diez", "wilstermann",
];

// National teams used by UEFA Nations League feeds that occasionally arrive
// with a generic or incorrectly tagged competition name.
const UEFA_NATIONS_TEAMS = [
  "albania", "andorra", "armenia", "austria", "azerbaijan", "belarus", "belgium",
  "bosnia and herzegovina", "bulgaria", "croatia", "cyprus", "czech republic", "czechia",
  "denmark", "england", "estonia", "faroe islands", "finland", "france", "georgia",
  "germany", "gibraltar", "greece", "hungary", "iceland", "ireland", "israel",
  "italy", "kazakhstan", "kosovo", "latvia", "liechtenstein", "lithuania", "luxembourg",
  "malta", "moldova", "montenegro", "netherlands", "north macedonia", "northern ireland",
  "norway", "poland", "portugal", "romania", "russia", "san marino", "scotland",
  "serbia", "slovakia", "slovenia", "spain", "sweden", "switzerland", "turkey",
  "ukraine", "wales", "armenia", "chipre", "turquia", "belgica", "espana", "francia",
];

const PARAGUAY_TEAMS = [
  "cerro porteño", "cerro porteno", "olimpia", "libertad", "guaraní", "guarani",
  "nacional (p)", "nacional de paraguay", "sportivo luqueño", "luqueno",
  "sportivo ameliano", "tacuary", "general caballero", "sportivo trinidense",
  "2 de mayo", "sol de américa", "sol de america", "sportivo san lorenzo",
  "deportivo recoleta", "recoleta", "rubio ñu", "rubio nu", "carapegua", "tembetary",
  "12 de octubre", "resistencia", "san lorenzo"
];

const COLOMBIA_TEAMS = [
  "atletico nacional", "atletico junior", "america de cali", "boca juniors de cali",
  "deportes quindio", "deportes tolima", "aguilas doradas", "envigado",
  "patriotas", "boyaca chico", "atletico bucaramanga", "once caldas",
  "deportivo pereira", "atletico huila", "fortaleza", "lanceo ali", "lanceo agu",
  "real santander", "dim", "independiente Medellin", "juniors de barranquilla"
];

/** True when either side is a known Paraguayan club. */
export function hasParaguayanClub(homeTeam?: string, awayTeam?: string): boolean {
  const normalizeText = (value: string) => value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const combined = normalizeText(`${homeTeam ?? ""} ${awayTeam ?? ""}`);
  return PARAGUAY_TEAMS.some((team) => combined.includes(normalizeText(team)));
}

// Saudi Pro League teams — used to prevent Saudi matches being categorized as Argentine Liga Profesional
const SAUDI_PRO_LEAGUE_TEAMS = [
  "al hilal", "al nassr", "al ittihad", "al ahli", "al shabab", "al ettifaq",
  "al qadsiah", "al quadisiya", "al qadisiyah", "al kholood", "al khaleej",
  "al feiha", "al fateh", "al wahda", "al hazem", "damac", "abha",
  "al riyadh", "al okhdood", "al orubah", "al akhdoud", "al taawoun",
  "al raed", "al batin", "al wehda", "al ittifaq", "al hamriyah",
];

export const TEAM_DISPLAY_NAMES: Record<string, string> = {
  "brighton & hove albion": "Brighton",
  "brighton & hove albion fc": "Brighton",
  "manchester united": "Man Utd",
  "manchester city": "Man City",
  "newcastle united": "Newcastle",
  "west ham united": "West Ham",
  "leicester city": "Leicester",
  "aston villa": "Aston Villa",
  "wolverhampton wanderers": "Wolves",
  "nottingham forest": "Nott'm Forest",
  "tottenham hotspur": "Tottenham",
  "sheffield united": "Sheffield Utd",
  "real betis balompié": "Real Betis",
  "real sociedad de fútbol": "Real Sociedad",
  "atlético de madrid": "Atlético Madrid",
  "rcd mallorca": "Mallorca",
  "real valladolid cf": "Valladolid",
  "deportivo alavés": "Alavés",
  "celta de vigo": "Celta Vigo",
  "getafe cf": "Getafe",
  "orca del norte": "Leones del Norte",
  "guayaquil city fc": "Guayaquil City",
  "inter milano": "Inter Milan",
  "inter de milán": "Inter Milan",
  "inter de milan": "Inter Milan",
  "internazionale milano": "Inter Milan",
  "internazionale": "Inter Milan",
  "fc internazionale": "Inter Milan",
  "oud-heverlee leuven": "OH Leuven",
  "oud heverlee leuven": "OH Leuven",
  // A provider renders Colón de Santa Fe as "Deportivo Colonia"; the card
  // should show the club's real name either way.
  "deportivo colonia": "Colón",
  "club atletico colon": "Colón",
  // Same Lisbon club under provider spellings.
  "sporting de lisboa": "Sporting CP",
  "sporting lisboa": "Sporting CP",
  "sporting clube de portugal": "Sporting CP",
  "manchester utd": "Man Utd",
  "man utd": "Man Utd",
  "man united": "Man Utd",
};

export function shortenTeamName(name: string): string {
  const displayName = TEAM_DISPLAY_NAMES[name.toLowerCase()] ?? name;
  return displayName.replace(/^cr\s+/i, "").replace(/\s+academy$/i, "");
}

function containsWomensFootballSignal(value: string): boolean {
  const normalized = value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return /\b(women|woman|female|females|femenil|femeniles|femenino|femenina|femeninos|femeninas|feminino|feminina|feminine|femmes|femme|femminile|frauen|damen|ladies|lady|nwsl|wsl)\b/.test(normalized)
    || /\bliga\s+f\b/.test(normalized)
    || /\b(?:u\d{2,3}\s+w|w\s+u\d{2,3}|[a-z]{2,}\s+w)\b/.test(normalized);
}

function isMlsLeagueLabel(normalized: string): boolean {
  return /^(?:(?:usa|united states) )?(?:mls|major league soccer)(?: \d{4})?(?: (?:regular season|playoffs?|eastern conference|western conference))?$/.test(normalized);
}

/**
 * Latin American baseball clubs that agenda providers file under generic
 * country buckets ("Liga Colombia", "Liga Venezuela"...). Team names alone
 * carry no "baseball" keyword, so they need an explicit list. Names are
 * normalized (lowercase, no accents) and matched as whole phrases — short
 * ambiguous ones like "patriotas" or "leones" are only blocked in their full
 * baseball form so football clubs (Patriotas Boyacá, Leones FC) survive.
 */
const NON_FOOTBALL_CLUB_NAMES = [
  // Liga Colombiana de Béisbol Profesional
  "toros de sincelejo", "toros sincelejo",
  "leones de barranquilla",
  "caimanes de barranquilla", "caimanes",
  "indios de cartagena",
  "bravos de margarita",
  "cangrejeros de puerto cabello", "cangrejeros",
  "vaqueros de monteria", "vaqueros",
  "patriotas de bogota",
  "piratas de campeche",
  // Liga de Béisbol Profesional Dominicano
  "aguilas cibarenas", "leones del escogido", "tigres del licey",
  // Liga Venezolana de Béisbol Profesional
  "navegantes del magallanes", "tigres de aragua", "leones del caracas",
  "cardenales de lara", "aguilas del zulia", "tiburones de la guaira",
  // Puerto Rico / Panamá
  "criollos de caguas", "toros de chiriqui",
];

const NON_FOOTBALL_CLUB_PATTERN = new RegExp(
  `\\b(?:${NON_FOOTBALL_CLUB_NAMES.join("|")})\\b`,
  "i"
);

function containsNonFootballClubSignal(value: string): boolean {
  const normalized = value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return NON_FOOTBALL_CLUB_PATTERN.test(normalized);
}

export function isMenFootballMatch(leagueName: string, homeTeam = "", awayTeam = ""): boolean {
  const teamsText = `${homeTeam} ${awayTeam}`;
  return isFootballLeagueName(leagueName)
    && !containsWomensFootballSignal(leagueName + " " + teamsText)
    && !containsNonFootballClubSignal(teamsText);
}

export function isFootballLeagueName(plLeagueName: string): boolean {
  const normalizeText = (value: string) => value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const normalized = normalizeText(plLeagueName ?? "");

  if (!normalized || containsWomensFootballSignal(normalized)) return false;

  if (normalized === "mls" || normalized === "major league soccer") return true;

  for (const excluded of PL_EXCLUDED_LEAGUES) {
    if (normalized === excluded || normalized.includes(excluded)) {
      return false;
    }
  }

  return true;
}

function containsNonFootballSignal(value?: string): boolean {
  const normalizeText = (input: string) => input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const text = normalizeText(value ?? "");
  if (!text) return false;

  const blocked = [
    "nhl",
    "nba",
    "nfl",
    "mlb",
    // "sport"/"sports" stay out: they already exclude league *labels* via
    // PL_EXCLUDED_LEAGUES, and as free tokens they kill real football clubs
    // like Sport Huancayo / Sport Boys (Peruvian Liga 1).
    "basketball",
    "baseball",
    "american football",
    "ice hockey",
    "tennis",
    "rugby",
    "cricket",
    "volleyball",
    "handball",
    "padel",
    "centre court",
    "center court",
    "csgo",
    "valorant",
    "lol",
    "league of legends",
    "ufc",
  ];

  // Word-boundary match: "sporting"/"esport" must not trip the "sport"
  // exclusion — that would silently drop every Sporting-named club.
  return blocked.some((token) => new RegExp(`\\b${token}\\b`).test(text));
}

export function matchPlLeague(plLeagueName: string, homeTeam?: string, awayTeam?: string): LeagueConfig | null {
  const normalizeText = (value: string) => value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const combinedText = `${plLeagueName ?? ""} ${homeTeam ?? ""} ${awayTeam ?? ""}`;
  if (containsNonFootballSignal(combinedText)) return null;

  const normalized = normalizeText(plLeagueName);

  if (!isFootballLeagueName(plLeagueName)) return null;

  // Pelota Libre sometimes emits only "Cup". Never let substring matching
  // reinterpret that generic label as CONCACAF Champions Cup.
  if (["cup", "championship", "tournament", "competition"].includes(normalized)) {
    return null;
  }

  // Fixture-only youth tournament: keep it out of the standings/API league list.
  if (normalized === "messi cup" || normalized.startsWith("messi cup ")) {
    return MESSI_CUP_LEAGUE;
  }

  if (isMlsLeagueLabel(normalized) || normalized === "major league") {
    return SUPPORTED_LEAGUES.find((league) => league.id === 332) ?? null;
  }

  for (const excluded of PL_EXCLUDED_LEAGUES) {
    if (normalized === excluded) return null;
  }

  const combinedTeams = normalizeText(`${homeTeam ?? ""} ${awayTeam ?? ""}`);
  const isUefaNationsFixture = normalized.includes("nations league")
    && UEFA_NATIONS_TEAMS.some((team) => combinedTeams.split(" ").join(" ").includes(team));
  if (isUefaNationsFixture) {
    return SUPPORTED_LEAGUES.find((league) => league.id === 5) ?? null;
  }
  const hasItalianSerieAClub = [homeTeam, awayTeam]
    .some((team) => typeof team === "string" && isItalianSerieATeam(team));
  const isMislabelledEcuadorLeague = normalized === "liga pro"
    || normalized.startsWith("liga pro ")
    || normalized === "serie a ecuador"
    || normalized.startsWith("serie a ecuador ")
    || normalized === "ecuadorian serie a"
    || normalized.startsWith("ecuadorian serie a ");
  if (
    hasItalianSerieAClub
    && isMislabelledEcuadorLeague
  ) {
    return SUPPORTED_LEAGUES.find((league) => league.id === 135) ?? null;
  }

  const isPanamaSerieA = (homeTeam || awayTeam)
    && PANAMA_SERIE_A_TEAMS.some((team) => combinedTeams.includes(normalizeText(team)));

  if (isPanamaSerieA) return null;

  const isUruguayLeague = [
    "liga auf uruguaya",
    "liga uruguaya",
    "primera division de uruguay",
    "primera division uruguay",
    "clausura uruguay",
    "apertura uruguay",
    "campeonato uruguayo",
    "primera division profesional de uruguay",
  ].includes(normalized);
  const hasChileanClub = [homeTeam, awayTeam]
    .filter((team): team is string => Boolean(team))
    .some((team) => CHILE_TEAMS.some((chileTeam) => normalizeText(team).includes(normalizeText(chileTeam))));
  if (isUruguayLeague && hasChileanClub) {
    return SUPPORTED_LEAGUES.find((league) => league.id === 265) ?? null;
  }
  const hasBolivianClub = [homeTeam, awayTeam]
    .filter((team): team is string => Boolean(team))
    .some((team) => BOLIVIA_TEAMS.some((boliviaTeam) => normalizeText(team) === normalizeText(boliviaTeam)));
  if (isUruguayLeague && hasBolivianClub) return null;

  // Resolve ambiguous Serie A fixtures from their clubs before applying the Italian default.
  let isEcuadorMatch = false;
  if (homeTeam || awayTeam) {
    isEcuadorMatch = ECUADOR_SERIE_A_TEAMS.some((team) => teamNameAppearsInFixture(normalizeText(team), combinedTeams));
    if (isEcuadorMatch && ["serie a", "serie a ecuador", "liga pro", "liga pro ecuador"].includes(normalized)) {
      return SUPPORTED_LEAGUES.find((league) => league.id === 57) ?? null;
    }
    // Veto only for foreign *domestic* labels: "Bundesliga" + an Ecuadorian
    // club is a provider mislabel and must drop. Country labels, cups and
    // continental competitions are exempt — Ecuadorian clubs legitimately
    // play there (Libertad's Paraguay/CONMEBOL fixtures were dying here).
    const ECUADOR_CLUB_OK =
      /paraguay|uruguay|uruguaya|chile|argentin|bolivia|colombia|peru|brasil|brazil|venezuel|panama|honduras|salvador|guatemala|costa rica|mexico|japan|korea|china|saudi|qatar|conmebol|concacaf|uefa|fifa|copa|champions|libertadores|sudamericana|mundial|olympic|nations league|club world/.test(normalized)
      || ["liga de primera", "primera division", "primera division profesional", "copa de primera"].some((l) => normalized.includes(l))
      || normalized.includes("division profesional");
    if (isEcuadorMatch && !ECUADOR_CLUB_OK) return null;
  }

  // Reject any match where teams are Saudi Pro League clubs — they must never appear under Argentine Liga Profesional
  if (homeTeam || awayTeam) {
    const isSaudiMatch = SAUDI_PRO_LEAGUE_TEAMS.some((team) => teamNameAppearsInFixture(normalizeText(team), combinedTeams));
    if (isSaudiMatch) return null;
  }

  // A league label naming Uruguay belongs to Liga AUF (268); the cup keeps
  // its own id via the map below. Checked before the ambiguous-tier block,
  // whose substring club matching misreads "Nacional" as Paraguayan.
  if ((normalized.includes("uruguay") || normalized.includes("uruguaya")) && !normalized.includes("copa")) {
    return SUPPORTED_LEAGUES.find((l) => l.id === 268) ?? null;
  }

  // If league name is ambiguous like "primera division", check teams to disambiguate
  const AMBIGUOUS_PRIMERA_LEAGUES = ["liga de primera", "primera division", "primera division profesional", "copa de primera"];
  const isAmbiguousLeague = AMBIGUOUS_PRIMERA_LEAGUES.some(l => normalized.includes(l));
  
  if (isAmbiguousLeague && (homeTeam || awayTeam)) {
    // A Chilean club takes precedence over generic Uruguay aliases such as
    // "Racing"; this prevents Colo-Colo vs Racing Club (Argentina) from
    // being routed to the Uruguayan competition.
    if (hasChileanClub) {
      return SUPPORTED_LEAGUES.find((l) => l.id === 265) ?? null;
    }

    const isParaguayMatch = PARAGUAY_TEAMS.some((team) => combinedTeams.includes(normalizeText(team)));
    if (isParaguayMatch) {
      return SUPPORTED_LEAGUES.find((l) => l.id === 255) ?? null;
    }
    
    const isUruguayMatch = URUGUAY_TEAMS.some((team) => combinedTeams.includes(normalizeText(team)));
    if (isUruguayMatch) {
      return SUPPORTED_LEAGUES.find((l) => l.id === 268) ?? null;
    }
  }

  if (normalized === "serie a") {
    return SUPPORTED_LEAGUES.find((l) => l.id === 135) ?? null;
  }

  // A label that names Chile together with a Chilean club is a Chilean
  // fixture whatever tier it mentions ("Primera B de Chile"): the site only
  // carries the Primera División card, so that is where it belongs. Cups keep
  // their own ids.
  if (hasChileanClub && normalized.includes("chile") && !normalized.includes("copa")) {
    return SUPPORTED_LEAGUES.find((l) => l.id === 265) ?? null;
  }

  // Paraguayan domestic league labels ("Liga Paraguay", "Division
  // Profesional Paraguay", "Primera B Paraguay"…) all belong to the
  // Paraguayan umbrella league; Copa Paraguay keeps its own id via the map.
  if (normalized.includes("paraguay") && !normalized.includes("copa paraguay")) {
    return SUPPORTED_LEAGUES.find((l) => l.id === 255) ?? null;
  }

  // Primera Nacional (129) is Argentine. The sources label Paraguayan and
  // Chilean second-tier fixtures exactly the same way ("Primera B", "Primera
  // Nacional"), so without this guard those matches show up under the
  // Argentine card. The club decides the country: "Recoleta" is the name of a
  // Paraguayan and a Chilean club, so the opponent breaks the tie — Recoleta
  // vs Guaraní is Paraguayan, Recoleta vs Santiago Wanderers is Chilean.
  const hasParaguayClub = PARAGUAY_TEAMS.some((team) => combinedTeams.includes(normalizeText(team)));
  const hasColombianClub = COLOMBIA_TEAMS.some((team) => combinedTeams.includes(normalizeText(team)));
  const relocateFromArgentina = (league: LeagueConfig | null): LeagueConfig | null => {
    if (league?.id !== 129) return league;
    if (hasChileanClub) return SUPPORTED_LEAGUES.find((l) => l.id === 265) ?? league;
    if (hasParaguayClub) return SUPPORTED_LEAGUES.find((l) => l.id === 255) ?? league;
    if (hasColombianClub) return SUPPORTED_LEAGUES.find((l) => l.id === 239) ?? league;
    return league;
  };

  const leagueId = PL_LEAGUE_MAP[normalized];
  if (leagueId) {
    return relocateFromArgentina(SUPPORTED_LEAGUES.find((l) => l.id === leagueId) ?? null);
  }

  // "División Profesional" is the Paraguayan top flight's official name and
  // sources emit it bare; only Paraguayan clubs get the 255 card. Every
  // other country's use of the same generic label resolves to null here —
  // and returning early also stops the fuzzy map loop below from stealing
  // it into "primera division profesional de uruguay" (268).
  if (normalized.includes("division profesional")) {
    return hasParaguayClub
      ? SUPPORTED_LEAGUES.find((l) => l.id === 255) ?? null
      : null;
  }

  // Sort keys by length descending to match longer, more specific names first (e.g. "supercopa argentina" before "copa argentina")
  const sortedMapEntries = Object.entries(PL_LEAGUE_MAP).sort((a, b) => b[0].length - a[0].length);
  // Ambiguous tier names ("primera division", "liga de primera"…) must never
  // match *inside* a longer key — "primera division" is a substring of
  // "primera division profesional de uruguay" and would hijack every
  // uncovered country's top flight into Liga AUF. Exact-map hits above are
  // unaffected; here only the "query contains key" direction is allowed.
  const blocksReverseMatch = AMBIGUOUS_PRIMERA_LEAGUES.some((l) => normalized.includes(l));
  for (const [key, id] of sortedMapEntries) {
    if (key.length > 3 && (normalized.includes(key) || (!blocksReverseMatch && key.includes(normalized)))) {
      return relocateFromArgentina(SUPPORTED_LEAGUES.find((l) => l.id === id) ?? null);
    }
  }
  return null;
}

export const PROMIEDOS_ALIASES: Record<string, string> = {
  "america": "clubamerica",
  "argentinos": "argentinosjuniors",
  "riverplateacademy": "riverplate",
  "ajaxacademy": "ajax",
  "afcajaxacademy": "ajax",
  "bocajuniorsacademy": "bocajuniors",
  "cornellaacademy": "uecornella",
  "fcbarcelonaacademy": "fcbarcelona",
  "arsenalacademy": "arsenal",
  "palmeirasacademy": "palmeiras",
  "newellsoldboysacademy": "newellsoldboys",
  "crflamengo": "flamengo",
  "crflamengoacademy": "flamengo",
  "intermilanacademy": "intermilan",
  "manchestercityacademy": "manchestercity",
  "manacor": "manacor",
  "recreativohuelva": "recreativodehuelva",
  "alcazar": "sportingalcazar",
  "torque": "montevideocitytorque",
  "montevideocity": "montevideocitytorque",
  "junior": "juniorfc",
  "junior de barranquilla": "juniorfc",
  "athleticbilbao": "athleticclub",
  "athleticopr": "athleticoparanaense",
  "atleticopr": "athleticoparanaense",
  "atleticoparanaense": "athleticoparanaense",
  "atleticomg": "atleticomineiro",
  "atleticomineiro": "atleticomineiro",
  "banfield": "banfield",
  "bayern": "bayernmunich",
  "bayernmunchen": "bayernmunich",
  "belgrano": "belgrano",
  "boca": "bocajuniors",
  "borussiamgladbach": "borussiamonchengladbach",
  "bvb": "borussiadortmund",
  "central": "rosariocentral",
  "cerroporteno": "cerroporteno",
  "chivas": "chivasdeguadalajara",
  "clubleon": "leon",
  "defensa": "defensayjusticia",
  "dortmund": "borussiadortmund",
  "estudiantes": "estudiantesdelaplata",
  "estudianteslp": "estudiantesdelaplata",
  "gimnasia": "gimnasialaplata",
  "godoy": "godoycruz",
  "godoycruz": "godoycruz",
  "guadalajara": "chivasdeguadalajara",
  "huracan": "huracan",
  "independiente": "independiente",
  "medellin": "independientemedellin",
  "independiente medellin": "independientemedellin",
  "dim": "independientemedellin",
  "inter": "intermilan",
  "intermilan": "intermilan",
  "intermilano": "intermilan",
  "interdemilan": "intermilan",
  "interdemilano": "intermilan",
  "internazionale milano": "intermilan",
  "internazionale": "intermilan",
  "internazionalemilano": "intermilan",
  "fcinternazionale": "intermilan",
  "genoa": "genoa",
  "genova": "genoa",
  "genoacfc": "genoa",
  "genovafc": "genoa",
  "lanus": "lanus",
  "libertad": "libertad",
  "mancity": "manchestercity",
  "manutd": "manchesterunited",
  "nacional": "nacional",
  "newcastle": "newcastleunited",
  "newells": "newellsoldboys",
  "nuevells": "newellsoldboys",
  "olimpia": "olimpia",
  "olympiakos": "olympiacos",
  "olympiakos piraeus": "olympiacos",
  "olympiakospiraeus": "olympiacos",
  "olympiacos piraeus": "olympiacos",
  "olympiacospiraeus": "olympiacos",
  "penarol": "penarol",
  "platense": "platense",
  "porto": "fcporto",
  "psv": "psveindhoven",
  // Feed short name for Paris Saint-Germain; ESPN spells it out.
  "psg": "parissaintgermain",
  "parissg": "parissaintgermain",
  "queretaro": "queretarofc",
  "racingclub": "racingclub",
  "racingavellaneda": "racingclub",
  "rayados": "monterrey",
  "river": "riverplate",
  "rosariocentral": "rosariocentral",
  "sanlorenzo": "sanlorenzo",
  "sanluis": "atleticosanluis",
  "spurs": "tottenham",
  "talleres": "talleresdecordoba",
  "tallerescordoba": "talleresdecordoba",
  "tigre": "tigre",
  "tigres": "uanltigres",
  "tigresuanl": "uanltigres",
  "tijuana": "clubtijuana",
  "tottenhamhotspur": "tottenham",
  "univconcepcion": "udeconcepcion",
  "universidaddeconcepcion": "udeconcepcion",
  "udec": "udeconcepcion",
  "unam": "pumas",
  "velez": "velezsarsfield",
  "wolves": "leedsunited",
  "xolos": "clubtijuana",
  "celtadevigoii": "celtadevigo",
  // ESPN lists the reserve side as "RC Celta Fortuna"; agendas call it
  // "Celta de Vigo II". Point both spellings at the II canonical so the
  // scoreboard matcher pairs them (the senior team must NOT match this).
  "rcceltafortuna": "celtadevigoii",
  "celtafortuna": "celtadevigoii",
  "celtadevigofortuna": "celtadevigoii",
  // UEFA feeds vs ESPN spellings that share no tokens: needed for live
  // score matching (findEspnEvent) in Champions/Europa/Conference League.
  "paphos": "pafos",
  "pafos": "paphos",
  "crvenazvezda": "redstarbelgrade",
  "redstarbelgrade": "crvenazvezda",
  "friburgo": "freiburg",
  "freiburg": "friburgo",
  "scfreiburg": "freiburg",
  "kbenhavn": "fccopenhagen",
  "fckbenhavn": "fccopenhagen",
  "fccopenhagen": "kbenhavn",
  "nordsjlland": "fcnordsjlland",
  "fcnordsjlland": "nordsjlland",
  "nordsjaelland": "fcnordsjaelland",
  "fcnordsjaelland": "nordsjaelland",
  "sttruiden": "sinttruidense",
  "sinttruiden": "sinttruidense",
  "sinttruidense": "sttruiden",
  "sportingbraga": "braga",
  "sportingdebraga": "braga",
  "braga": "sportingdebraga",
  "egnatirrogozhine": "egnatia",
  "egnatia": "egnatirrogozhine",
  "interclubdescaldes": "interdescaldes",
  "interdescaldes": "interclubdescaldes",
  "heartofmidlothian": "hearts",
  "hearts": "heartofmidlothian",
  "kaunozalgiris": "kauno",
  "kauno": "kaunozalgiris",
  // National teams: API-Football lists them in Spanish, ESPN in English.
  // Values are single tokens so they match inside names like "Greece U17".
  "alemania": "germany",
  "argelia": "algeria",
  "arabiasaudita": "saudi",
  "belgica": "belgium",
  "brasil": "brazil",
  "camerun": "cameroon",
  "catar": "qatar",
  "coreadelsur": "korea",
  "coreasur": "korea",
  "costademarfil": "ivory",
  "cotedivoire": "ivory",
  "croacia": "croatia",
  "dinamarca": "denmark",
  "egipto": "egypt",
  "espana": "spain",
  "fiyi": "fiji",
  "francia": "france",
  "grecia": "greece",
  "inglaterra": "england",
  "irlanda": "ireland",
  "italia": "italy",
  "japon": "japan",
  "marruecos": "morocco",
  "nuevacaledonia": "caledonia",
  "nuevazelanda": "zealand",
  "paisesbajos": "netherlands",
  "republicadominicana": "dominican",
  "republicairlanda": "ireland",
  "rumania": "romania",
  "tayikistan": "tajikistan",
  "uzbekistan": "uzbekistan",
  "gales": "wales",
};


export const PROMIEDOS_BADGES: Record<string, string> = {
  "recreativodehuelva": "https://www.footylogos.com/dls/logo/recreativo-huelva.png",
  "manacor": "/badges/manacor.jpg",
  "sportingalcazar": "/badges/sporting-alcazar.png",
  "ajax": "https://www.messicup.com/media/teams/ajax.webp",
  "uecornella": "https://www.messicup.com/media/teams/ue-cornella.webp",
  "instituto": "https://api.promiedos.com.ar/images/team/hchc/3",
  "defensayjusticia": "https://api.promiedos.com.ar/images/team/hcbh/3",
  "gimnasiademendoza": "https://api.promiedos.com.ar/images/team/bbjbf/3",
  "velezsarsfield": "https://api.promiedos.com.ar/images/team/ihc/3",
  "independiente": "https://api.promiedos.com.ar/images/team/ihe/3",
  "bocajuniors": "https://api.promiedos.com.ar/images/team/igg/3",
  "lanus": "https://api.promiedos.com.ar/images/team/igj/3",
  "newellsoldboys": "https://api.promiedos.com.ar/images/team/ihh/3",
  "uniondesantafe": "https://api.promiedos.com.ar/images/team/hcag/3",
  "sanlorenzo": "https://api.promiedos.com.ar/images/team/igf/3",
  "estudiantesdelaplata": "https://api.promiedos.com.ar/images/team/igh/3",
  "deportivoriestra": "https://api.promiedos.com.ar/images/team/bbjea/3",
  "platense": "https://api.promiedos.com.ar/images/team/hcah/3",
  "talleresdecordoba": "/talleres-cordoba.png",
  "centralcordobasde": "https://api.promiedos.com.ar/images/team/beafh/3",
  "argentinosjuniors": "https://api.promiedos.com.ar/images/team/ihb/3",
  "gimnasialaplata": "https://api.promiedos.com.ar/images/team/iia/3",
  "huracan": "https://api.promiedos.com.ar/images/team/iie/3",
  "sarmientojunin": "https://api.promiedos.com.ar/images/team/hbbh/3",
  "rosariocentral": "https://api.promiedos.com.ar/images/team/ihf/3",
  "independienterivadavia": "https://api.promiedos.com.ar/images/team/hcch/3",
  "belgrano": "https://api.promiedos.com.ar/images/team/fhid/3",
  "atleticotucuman": "https://api.promiedos.com.ar/images/team/gbfc/3",
  "riverplate": "https://api.promiedos.com.ar/images/team/igi/3",
  "tigre": "https://api.promiedos.com.ar/images/team/iid/3",
  "barracascentral": "https://api.promiedos.com.ar/images/team/jafb/3",
  "banfield": "https://api.promiedos.com.ar/images/team/ihi/3",
  "racingclub": "https://api.promiedos.com.ar/images/team/ihg/3",
  "estudiantesrc": "https://api.promiedos.com.ar/images/team/bheaf/3",
  "aldosivi": "https://api.promiedos.com.ar/images/team/hccd/3",
  "godoycruz": "https://api.promiedos.com.ar/images/team/ihd/3",
  "flamengo": "https://api.promiedos.com.ar/images/team/bcbf/3",
  "palmeiras": "https://api.promiedos.com.ar/images/team/bccc/3",
  "athleticoparanaense": "https://api.promiedos.com.ar/images/team/bcba/3",
  "bahia": "https://api.promiedos.com.ar/images/team/bhgh/3",
  "fluminense": "https://api.promiedos.com.ar/images/team/bcbg/3",
  "cruzeiro": "https://api.promiedos.com.ar/images/team/bcbd/3",
  "atleticomineiro": "https://api.promiedos.com.ar/images/team/bcaj/3",
  "santos": "https://api.promiedos.com.ar/images/team/bcce/3",
  "coritiba": "https://api.promiedos.com.ar/images/team/bcbc/3",
  "bragantino": "https://api.promiedos.com.ar/images/team/bchd/3",
  "saopaulo": "https://api.promiedos.com.ar/images/team/bccf/3",
  "botafogo": "https://api.promiedos.com.ar/images/team/bcbb/3",
  "vitoria": "https://api.promiedos.com.ar/images/team/bcci/3",
  "corinthians": "https://api.promiedos.com.ar/images/team/bcgh/3",
  "mirassol": "https://api.promiedos.com.ar/images/team/bcgj/3",
  "vascodagama": "https://api.promiedos.com.ar/images/team/bcch/3",
  "gremio": "https://api.promiedos.com.ar/images/team/bcbi/3",
  "internacional": "https://api.promiedos.com.ar/images/team/bcbj/3",
  "remo": "https://api.promiedos.com.ar/images/team/hdid/3",
  "chapecoense": "https://api.promiedos.com.ar/images/team/hdih/3",
  "colocolo": "https://api.promiedos.com.ar/images/team/bcdj/3",
  "universidadcatolica": "https://api.promiedos.com.ar/images/team/bcef/3",
  "universidaddechile": "https://api.promiedos.com.ar/images/team/ifeb/3",
  "everton": "https://api.promiedos.com.ar/images/team/bah/3",
  "palestino": "https://api.promiedos.com.ar/images/team/bcdi/3",
  "deporteslimache": "https://api.promiedos.com.ar/images/team/fbjie/3",
  "nublense": "https://api.promiedos.com.ar/images/team/bcee/3",
  "deportesconcepcion": "https://api.promiedos.com.ar/images/team/igcj/3",
  "deporteslaserena": "https://api.promiedos.com.ar/images/team/bcdh/3",
  "coquimbounido": "https://api.promiedos.com.ar/images/team/igcf/3",
  "audaxitaliano": "https://audax.dwos.cl/uploads/otros/escudos/2022.svg",
  "audax italiano": "https://audax.dwos.cl/uploads/otros/escudos/2022.svg",
  "huachipato": "https://api.promiedos.com.ar/images/team/bcdc/3",
  "ohiggins": "https://api.promiedos.com.ar/images/team/bcde/3",
  "deportescobresal": "https://api.promiedos.com.ar/images/team/bcdb/3",
  "udeconcepcion": "https://api.promiedos.com.ar/images/team/bceh/3",
  "ulacalera": "https://api.promiedos.com.ar/images/team/ieaj/3",
  "libertad": "https://api.promiedos.com.ar/images/team/bcig/3",
  "clubnacional": "https://api.promiedos.com.ar/images/team/bcia/3",
  "2demayo": "https://api.promiedos.com.ar/images/team/begec/3",
  "olimpia": "https://api.promiedos.com.ar/images/team/ifei/3",
  "sportivotrinidense": "https://api.promiedos.com.ar/images/team/begea/3",
  "clubguarani": "https://api.promiedos.com.ar/images/team/hhdj/3",
  "sportivoameliano": "https://api.promiedos.com.ar/images/team/fgfii/3",
  "cerroporteno": "https://api.promiedos.com.ar/images/team/bcje/3",
  "sportivoluqueno": "https://api.promiedos.com.ar/images/team/ihhi/3",
  "rubionu": "https://api.promiedos.com.ar/images/team/ihhe/3",
  "recoletafc": "https://api.promiedos.com.ar/images/team/fdcaj/3",
  "cssanlorenzo": "https://api.promiedos.com.ar/images/team/begde/3",
  "montevideocitytorque": "https://api.promiedos.com.ar/images/team/bcghf/3",
  "liverpoolfc": "https://api.promiedos.com.ar/images/team/idfi/3",
  "cerro": "https://api.promiedos.com.ar/images/team/hehh/3",
  "penarol": "https://api.promiedos.com.ar/images/team/hhgg/3",
  "juventud": "https://api.promiedos.com.ar/images/team/babjc/3",
  "racingclubmontevideo": "https://r2.thesportsdb.com/images/media/team/badge/rtsusv1473541178.png",
  "racingmontevideo": "https://r2.thesportsdb.com/images/media/team/badge/rtsusv1473541178.png",
  "racing": "https://r2.thesportsdb.com/images/media/team/badge/rtsusv1473541178.png",
  "deportivomaldonado": "https://api.promiedos.com.ar/images/team/beagc/3",
  "montevideowanderers": "https://api.promiedos.com.ar/images/team/igbe/3",
  "progreso": "https://api.promiedos.com.ar/images/team/babjb/3",
  "bostonriver": "https://api.promiedos.com.ar/images/team/bcghd/3",
  "nacional": "https://api.promiedos.com.ar/images/team/hehi/3",
  "cerrolargo": "https://api.promiedos.com.ar/images/team/igbi/3",
  "centralespanol": "https://api.promiedos.com.ar/images/team/babjd/3",
  "defensorsporting": "https://api.promiedos.com.ar/images/team/hgdj/3",
  "danubiofc": "https://api.promiedos.com.ar/images/team/igbb/3",
  "albion": "https://api.promiedos.com.ar/images/team/fbfcc/3",
  "independientemedellin": "https://api.promiedos.com.ar/images/team/iged/3",
  "puertomontt": "https://r2.thesportsdb.com/images/media/team/badge/k1wdah1677471408.png",
  "deportespuertomontt": "https://r2.thesportsdb.com/images/media/team/badge/k1wdah1677471408.png",
  "ohleuven": "https://r2.thesportsdb.com/images/media/team/badge/3ra01v1783527582.png",
  "oudheverleeleuven": "https://r2.thesportsdb.com/images/media/team/badge/3ra01v1783527582.png",
  "ohl": "https://r2.thesportsdb.com/images/media/team/badge/3ra01v1783527582.png",
  "leuven": "https://r2.thesportsdb.com/images/media/team/badge/3ra01v1783527582.png",
  "cuscofc": "https://api.promiedos.com.ar/images/team/jcjb/3",
  "deportestolima": "https://api.promiedos.com.ar/images/team/hgdf/3",
  "universitario": "https://api.promiedos.com.ar/images/team/hbgj/3",
  "bolivar": "https://api.promiedos.com.ar/images/team/hchi/3",
  "deportivolaguaira": "https://api.promiedos.com.ar/images/team/bdbeg/3",
  "barcelonasc": "https://api.promiedos.com.ar/images/team/jbda/3",
  "independientesantafe": "https://api.promiedos.com.ar/images/team/hgee/3",
  "sportingcristal": "https://api.promiedos.com.ar/images/team/ieca/3",
  "juniorfc": "https://api.promiedos.com.ar/images/team/hcae/3",
  "ligadequito": "https://api.promiedos.com.ar/images/team/bcic/3",
  "alwaysready": "https://api.promiedos.com.ar/images/team/efidc/3",
  "independientedelvalle": "https://api.promiedos.com.ar/images/team/jbec/3",
  "universidadcentralfc": "https://api.promiedos.com.ar/images/team/bdidi/3",
  "macara": "https://api.promiedos.com.ar/images/team/jbea/3",
  "americadecali": "https://api.promiedos.com.ar/images/team/igef/3",
  "alianzaatletico": "https://api.promiedos.com.ar/images/team/iebi/3",
  "cienciano": "https://api.promiedos.com.ar/images/team/iebc/3",
  "puertocabello": "https://api.promiedos.com.ar/images/team/cfffj/3",
  "millonarios": "https://api.promiedos.com.ar/images/team/igdh/3",
  "deportivocuenca": "https://api.promiedos.com.ar/images/team/hcib/3",
  "caracasfc": "https://api.promiedos.com.ar/images/team/igig/3",
  "independientepetrolero": "https://api.promiedos.com.ar/images/team/fdjie/3",
  "carabobofc": "https://api.promiedos.com.ar/images/team/igie/3",
  "blooming": "https://api.promiedos.com.ar/images/team/hdac/3",
  "psg": "https://api.promiedos.com.ar/images/team/eia/3",
  "bayernmunich": "https://api.promiedos.com.ar/images/team/ddb/3",
  "fcbarcelona": "https://api.promiedos.com.ar/images/team/bdc/3",
  "manchesterunited": "https://api.promiedos.com.ar/images/team/baf/3",
  "como": "https://api.promiedos.com.ar/images/team/gbbh/3",
  "sportingcp": "https://api.promiedos.com.ar/images/team/ija/3",
  "stuttgart": "https://api.promiedos.com.ar/images/team/ddi/3",
  "manchestercity": "https://api.promiedos.com.ar/images/team/bba/3",
  "astonvilla": "https://api.promiedos.com.ar/images/team/baj/3",
  "lens": "https://api.promiedos.com.ar/images/team/eib/3",
  "realbetis": "https://api.promiedos.com.ar/images/team/beg/3",
  "borussiadortmund": "https://api.promiedos.com.ar/images/team/deb/3",
  "liverpool": "https://api.promiedos.com.ar/images/team/bai/3",
  "realmadrid": "https://api.promiedos.com.ar/images/team/bdb/3",
  "arsenal": "https://api.promiedos.com.ar/images/team/bae/3",
  "aekatenas": "https://api.promiedos.com.ar/images/team/bace/3",
  "asroma": "https://api.promiedos.com.ar/images/team/ccf/3",
  "shakhtardonetsk": "https://api.promiedos.com.ar/images/team/bjff/3",
  "fenerbahce": "https://api.promiedos.com.ar/images/team/jeg/3",
  "psveindhoven": "https://api.promiedos.com.ar/images/team/hcf/3",
  "villarrealcf": "https://api.promiedos.com.ar/images/team/bdd/3",
  "brujas": "https://api.promiedos.com.ar/images/team/bbgj/3",
  "lille": "https://api.promiedos.com.ar/images/team/ehi/3",
  "slaviapraga": "https://api.promiedos.com.ar/images/team/bhij/3",
  "atleticodemadrid": "https://api.promiedos.com.ar/images/team/bde/3",
  "intermilan": "https://api.promiedos.com.ar/images/team/cce/3",
  "lasklinz": "https://api.promiedos.com.ar/images/team/bhed/3",
  "napoli": "https://api.promiedos.com.ar/images/team/cde/3",
  "galatasaray": "https://api.promiedos.com.ar/images/team/jef/3",
  "viking": "https://api.promiedos.com.ar/images/team/bjia/3",
  "fcporto": "https://api.promiedos.com.ar/images/team/iih/3",
  "rbleipzig": "https://api.promiedos.com.ar/images/team/hbhb/3",
  "feyenoord": "https://api.promiedos.com.ar/images/team/gjb/3",
  "sabah": "https://api.promiedos.com.ar/images/team/facab/3",
  "slovanbratislava": "https://api.promiedos.com.ar/images/team/cbbc/3",
  "bodoglimt": "https://api.promiedos.com.ar/images/team/bjhi/3",
  "juventus": "https://api.promiedos.com.ar/images/team/ccg/3",
  "crystalpalace": "https://api.promiedos.com.ar/images/team/ba/3",
  "spartapraga": "https://api.promiedos.com.ar/images/team/bhii/3",
  "besiktas": "https://api.promiedos.com.ar/images/team/jeh/3",
  "unionstgilloise": "https://api.promiedos.com.ar/images/team/bcae/3",
  "ferencvaros": "https://api.promiedos.com.ar/images/team/gaca/3",
  "benfica": "https://api.promiedos.com.ar/images/team/iii/3",
  "bayerleverkusen": "https://api.promiedos.com.ar/images/team/ddd/3",
  "oficrete": "https://api.promiedos.com.ar/images/team/badc/3",
  "bournemouth": "https://api.promiedos.com.ar/images/team/fa/3",
  "lyon": "https://api.promiedos.com.ar/images/team/egf/3",
  "torreense": "https://api.promiedos.com.ar/images/team/jcb/3",
  "olympiacos": "https://api.promiedos.com.ar/images/team/bacd/3",
  "redbullsalzburgo": "https://api.promiedos.com.ar/images/team/bhdj/3",
  "omonia": "https://api.promiedos.com.ar/images/team/ccgc/3",
  "sunderland": "https://api.promiedos.com.ar/images/team/bbh/3",
  "dinamozagreb": "https://api.promiedos.com.ar/images/team/ccef/3",
  "hapoelbeersheva": "https://api.promiedos.com.ar/images/team/fhj/3",
  "rennes": "https://api.promiedos.com.ar/images/team/ehh/3",
  "sturmgraz": "https://api.promiedos.com.ar/images/team/bheb/3",
  "jagiellonia": "https://api.promiedos.com.ar/images/team/ccca/3",
  "anderlecht": "https://api.promiedos.com.ar/images/team/bbhd/3",
  "lillestrom": "https://api.promiedos.com.ar/images/team/bjif/3",
  "realsociedad": "https://api.promiedos.com.ar/images/team/bfe/3",
  "azalkmaar": "https://api.promiedos.com.ar/images/team/gjj/3",
  "celtadevigo": "https://api.promiedos.com.ar/images/team/bfi/3",
  "levskisofia": "https://api.promiedos.com.ar/images/team/cchh/3",
  "celtic": "https://api.promiedos.com.ar/images/team/hfe/3",
  "acmilan": "https://api.promiedos.com.ar/images/team/cch/3",
  "nkcelje": "https://api.promiedos.com.ar/images/team/cdef/3",
  "hoffenheim": "https://api.promiedos.com.ar/images/team/dfb/3",
  "olympiquemarsella": "https://api.promiedos.com.ar/images/team/egj/3",
  "fcararatarmenia": "https://api.promiedos.com.ar/images/team/eiihj/3",
  "viktoriaplzen": "https://api.promiedos.com.ar/images/team/bhjg/3",
  "lechpoznan": "https://api.promiedos.com.ar/images/team/ccbb/3",
  "necnijmegen": "https://api.promiedos.com.ar/images/team/haa/3",
  "sevillafc": "https://api.promiedos.com.ar/images/team/bdf/3",
  "alaves": "https://api.promiedos.com.ar/images/team/bgi/3",
  "rcdeportivo": "https://api.promiedos.com.ar/images/team/bei/3",
  "athleticclub": "https://api.promiedos.com.ar/images/team/bee/3",
  "getafecf": "https://api.promiedos.com.ar/images/team/bea/3",
  "rayovallecano": "https://api.promiedos.com.ar/images/team/bhe/3",
  "osasuna": "https://api.promiedos.com.ar/images/team/bed/3",
  "rcdespanyol": "https://api.promiedos.com.ar/images/team/bdg/3",
  "racingdesantander": "https://api.promiedos.com.ar/images/team/bdh/3",
  "levanteud": "https://api.promiedos.com.ar/images/team/bfa/3",
  "elchecf": "https://api.promiedos.com.ar/images/team/bfg/3",
  "valenciacf": "https://api.promiedos.com.ar/images/team/bdj/3",
  "malagacf": "https://api.promiedos.com.ar/images/team/bfc/3",
  "brighton": "https://api.promiedos.com.ar/images/team/di/3",
  "brentford": "https://api.promiedos.com.ar/images/team/gd/3",
  "leedsunited": "https://api.promiedos.com.ar/images/team/dg/3",
  "hullcity": "https://api.promiedos.com.ar/images/team/bb/3",
  "newcastleunited": "https://api.promiedos.com.ar/images/team/bbg/3",
  "chelsea": "https://api.promiedos.com.ar/images/team/bag/3",
  "ipswich": "https://api.promiedos.com.ar/images/team/j/3",
  "nottinghamforest": "https://api.promiedos.com.ar/images/team/cj/3",
  "coventry": "https://api.promiedos.com.ar/images/team/ce/3",
  "fulham": "https://api.promiedos.com.ar/images/team/bca/3",
  "tottenham": "https://api.promiedos.com.ar/images/team/bbe/3",
  "friburgo": "https://api.promiedos.com.ar/images/team/dfe/3",
  "fcaugsburg": "https://api.promiedos.com.ar/images/team/dfi/3",
  "mainz05": "https://api.promiedos.com.ar/images/team/dfc/3",
  "sv07elversberg": "https://api.promiedos.com.ar/images/team/ebi/3",
  "werderbremen": "https://api.promiedos.com.ar/images/team/ddc/3",
  "eintrachtfrankfurt": "https://api.promiedos.com.ar/images/team/ddh/3",
  "schalke04": "https://api.promiedos.com.ar/images/team/ddf/3",
  "1fckoln": "https://api.promiedos.com.ar/images/team/dfa/3",
  "hamburgosv": "https://api.promiedos.com.ar/images/team/dde/3",
  "scpaderborn07": "https://api.promiedos.com.ar/images/team/dgg/3",
  "unionberlin": "https://api.promiedos.com.ar/images/team/djc/3",
  "borussiamonchengladbach": "https://api.promiedos.com.ar/images/team/dej/3",
  "lazio": "https://api.promiedos.com.ar/images/team/cdg/3",
  "cagliari": "https://api.promiedos.com.ar/images/team/ced/3",
  "frosinone": "https://api.promiedos.com.ar/images/team/cfe/3",
  "sassuolo": "https://api.promiedos.com.ar/images/team/cgg/3",
  "atalanta": "https://api.promiedos.com.ar/images/team/cdc/3",
  "lecce": "https://api.promiedos.com.ar/images/team/ceg/3",
  "parma": "https://api.promiedos.com.ar/images/team/ceb/3",
  "torino": "https://api.promiedos.com.ar/images/team/cdf/3",
  "udinese": "https://api.promiedos.com.ar/images/team/ccj/3",
  "monza": "https://api.promiedos.com.ar/images/team/cjd/3",
  "fiorentina": "https://api.promiedos.com.ar/images/team/cci/3",
  "bologna": "https://api.promiedos.com.ar/images/team/cef/3",
  "genoa": "https://api.promiedos.com.ar/images/team/cdb/3",
  "venezia": "https://api.promiedos.com.ar/images/team/dai/3",
  "toluca": "https://api.promiedos.com.ar/images/team/cahi/3",
  "chivasdeguadalajara": "https://api.promiedos.com.ar/images/team/bcfj/3",
  "clubamerica": "https://api.promiedos.com.ar/images/team/bcff/3",
  "cruzazul": "https://api.promiedos.com.ar/images/team/bcgb/3",
  "puebla": "https://api.promiedos.com.ar/images/team/bcfc/3",
  "atlas": "https://api.promiedos.com.ar/images/team/bcfi/3",
  "monterrey": "https://api.promiedos.com.ar/images/team/bcfh/3",
  "queretarofc": "https://api.promiedos.com.ar/images/team/fjje/3",
  "leon": "https://api.promiedos.com.ar/images/team/jddj/3",
  "clubtijuana": "https://api.promiedos.com.ar/images/team/ifai/3",
  "pumas": "https://api.promiedos.com.ar/images/team/bcej/3",
  "pachuca": "https://api.promiedos.com.ar/images/team/bcfa/3",
  "atleticosanluis": "https://api.promiedos.com.ar/images/team/bcga/3",
  "atlante": "https://api.promiedos.com.ar/images/team/caih/3",
  "necaxa": "https://api.promiedos.com.ar/images/team/bcgd/3",
  "uanltigres": "https://api.promiedos.com.ar/images/team/bcge/3",
  "santoslaguna": "https://api.promiedos.com.ar/images/team/bcfe/3",
  "juarez": "https://api.promiedos.com.ar/images/team/cfbej/3",
  "fcandorra": "https://r2.thesportsdb.com/images/media/team/badge/eyaka21639481902.png",
  "hannover96": "https://r2.thesportsdb.com/images/media/team/badge/tqpqqv1473454148.png",
  "stpauli": "https://r2.thesportsdb.com/images/media/team/badge/5qupxa1608237013.png",
  "valencia": "https://r2.thesportsdb.com/images/media/team/badge/dm8l6o1655594864.png",
  "laspalmas": "https://r2.thesportsdb.com/images/media/team/badge/mmhyb11616443601.png",
  "cdcastellon": "https://r2.thesportsdb.com/images/media/team/badge/ywibjw1733456820.png",
  "boyacachico": "https://r2.thesportsdb.com/images/media/team/badge/boe8tv1677602771.png",
  "atleticonacional": "https://r2.thesportsdb.com/images/media/team/badge/efl4o41576157720.png",
  "lduquito": "https://r2.thesportsdb.com/images/media/team/badge/5tf5ch1736404372.png",
  "gimnasiamendoza": "https://r2.thesportsdb.com/images/media/team/badge/h11mlf1677636958.png",
  "deportivogarcilaso": "https://r2.thesportsdb.com/images/media/team/badge/me11g41690449129.png",
  "jaguaresdecordoba": "https://r2.thesportsdb.com/images/media/team/badge/7ypl1y1629122579.png",
  "oncecaldas": "https://r2.thesportsdb.com/images/media/team/badge/nuh9kd1778085916.png",
  "alianzalima": "https://r2.thesportsdb.com/images/media/team/badge/y5wov41580040189.png",
  "atleticograu": "https://r2.thesportsdb.com/images/media/team/badge/ksemw91678411736.png",
  "intersancarlos": "https://r2.thesportsdb.com/images/media/team/badge/9doqdz1781200489.png",
  "alajuelense": "https://r2.thesportsdb.com/images/media/team/badge/zi9ft21707630526.png",
};
