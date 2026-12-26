"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import RetryImage from "@/components/ui/RetryImage";
import { Trophy, ChevronRight } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { SUPPORTED_LEAGUES } from "@/lib/constants";
import type { StandingsTable, StandingsTab, BracketRound } from "@/lib/types";

const COUNTRY_ORDER = [
  { name: "Internacional", flag: "🌎" },
  { name: "Argentina", flag: "🇦🇷" },
  { name: "Brasil", flag: "🇧🇷" },
  { name: "Uruguay", flag: "🇺🇾" },
  { name: "Chile", flag: "🇨🇱" },
  { name: "Colombia", flag: "🇨🇴" },
  { name: "España", flag: "🇪🇸" },
  { name: "Inglaterra", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
  { name: "Alemania", flag: "🇩🇪" },
  { name: "Italia", flag: "🇮🇹" },
  { name: "Estados Unidos", flag: "🇺🇸" },
  { name: "Paraguay", flag: "🇵🇾" },
];

// Cup fixtures remain available on the home page, but knockout cups without
// regular league tables do not belong in the standings selector.
const LEAGUES_PAGE_EXCLUDED_IDS = new Set([143, 501, 281, 5, 6, 10, 1034, 141, 267, 240, 930, 34]);

// Promiedos emits Spanish stage names; the leagues UI is trilingual.
const BRACKET_PHASE_LABELS: Record<"en" | "pt", Record<string, string>> = {
  en: {
    "primera fase": "Phase 1",
    "segunda fase": "Phase 2",
    "tercera fase": "Phase 3",
    playoffs: "Playoffs",
    final: "Final",
    "fase de grupos": "Group Stage",
    grupos: "Group Stage",
    "octavos de final": "Round of 16",
    "cuartos de final": "Quarterfinals",
    semifinales: "Semifinals",
    "dieciseisavos de final": "Round of 32",
    "dieciseisavos": "Round of 32",
    "ronda de 64": "Round of 64",
    "ronda de 32": "Round of 32",
    "primera ronda": "First Round",
    "segunda ronda": "Second Round",
    "tercera ronda": "Third Round",
  },
  pt: {
    "primera fase": "Primeira Fase",
    "segunda fase": "Segunda Fase",
    "tercera fase": "Terceira Fase",
    playoffs: "Playoffs",
    final: "Final",
    "fase de grupos": "Fase de Grupos",
    grupos: "Fase de Grupos",
    "octavos de final": "Oitavas de Final",
    "cuartos de final": "Quartas de Final",
    semifinales: "Semifinais",
    "dieciseisavos de final": "Dezesseis Avos",
    "dieciseisavos": "Dezesseis Avos",
    "ronda de 64": "Fase de 64",
    "ronda de 32": "Fase de 32",
    "primera ronda": "Primeira Fase",
    "segunda ronda": "Segunda Fase",
    "tercera ronda": "Terceira Fase",
  },
};

function bracketPhaseLabel(name: string, language: string): string {
  if (language === "es") return name;
  const key = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return BRACKET_PHASE_LABELS[language as "en" | "pt"]?.[key] ?? name;
}


// Number of bottom teams marked with the red relegation badge. Leagues not
// listed keep the default of 3 (Brasileirão drops 4).
const RELEGATION_ZONE_SIZE: Record<number, number> = { 71: 4 };

function groupByCountry() {
  const groups: Record<string, typeof SUPPORTED_LEAGUES> = {};
  for (const league of SUPPORTED_LEAGUES) {
    if (LEAGUES_PAGE_EXCLUDED_IDS.has(league.id)) continue;
    if (!groups[league.country]) groups[league.country] = [];
    groups[league.country].push(league);
  }
  return groups;
}

function TrendDots({ trend }: { trend: number[] }) {
  if (!trend || trend.length === 0) return <span className="text-gray-600">-</span>;
  return (
    <div className="flex gap-0.5 justify-center">
      {trend.map((v, i) => (
        <span
          key={i}
          className={`inline-block w-2 h-2 rounded-full ${
            v === 1 ? "bg-green-500" : v === 2 ? "bg-yellow-400" : "bg-red-500"
          }`}
          title={v === 1 ? "G" : v === 2 ? "E" : "P"}
        />
      ))}
    </div>
  );
}

function StandingsTable({
  table,
  t,
  showTrend,
  relegationCount = 3,
}: {
  table: StandingsTable;
  t: ReturnType<typeof useLanguage>["t"];
  showTrend: boolean;
  relegationCount?: number;
}) {
  const rows = table.standings;

  return (
    <div className="overflow-x-auto -mx-2 sm:mx-0">
      <table className="w-full text-left border-collapse" style={{ minWidth: '280px' }}>
        <thead>
          <tr className="bg-white/5 border-b-2 border-white/20">
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 w-6 sm:w-8 text-center">#</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400">{t.leagues.team}</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-6 sm:w-8">{t.leagues.gp}</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-6 sm:w-8 hidden sm:table-cell">{t.leagues.g}</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-6 sm:w-8 hidden sm:table-cell">{t.leagues.e}</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-6 sm:w-8 hidden sm:table-cell">{t.leagues.p}</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-10 sm:w-12 hidden md:table-cell">{t.leagues.gol}</th>
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-6 sm:w-8 hidden md:table-cell">{t.leagues.gd}</th>
            {showTrend && (
              <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-16 hidden lg:table-cell">{t.leagues.form}</th>
            )}
            <th className="px-1 sm:px-2 py-2 sm:py-3 text-xs font-black uppercase tracking-wider text-gray-400 text-center w-8 sm:w-10 bg-white/5">{t.leagues.pts}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={row.team.name || i}
              className={`border-b border-white/5 hover:bg-white/5 transition-colors ${
                row.destinationColor ? "border-l-2" : ""
              }`}
              style={row.destinationColor ? { borderLeftColor: row.destinationColor } : undefined}
            >
              <td className="px-1 sm:px-2 py-2 text-center">
                <span
                  className={`inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 text-xs font-black ${
                    row.rank <= 3
                      ? "bg-accent-primary text-black"
                      : row.rank > rows.length - relegationCount
                      ? "bg-red-500/80 text-white"
                      : "bg-white/10 text-white"
                  }`}
                >
                  {row.rank}
                </span>
              </td>
              <td className="px-1 sm:px-2 py-2 max-w-[120px] sm:max-w-none">
                <span className="font-bold text-white text-xs sm:text-sm truncate block leading-tight">{row.team.name}</span>
              </td>
              <td className="px-1 sm:px-2 py-2 text-center text-xs sm:text-sm text-gray-300 font-bold">{row.played}</td>
              <td className="px-1 sm:px-2 py-2 text-center text-xs sm:text-sm text-green-400 font-bold hidden sm:table-cell">{row.won}</td>
              <td className="px-1 sm:px-2 py-2 text-center text-xs sm:text-sm text-yellow-400 font-bold hidden sm:table-cell">{row.drawn}</td>
              <td className="px-1 sm:px-2 py-2 text-center text-xs sm:text-sm text-red-400 font-bold hidden sm:table-cell">{row.lost}</td>
              <td className="px-1 sm:px-2 py-2 text-center text-xs sm:text-sm text-gray-300 font-bold hidden md:table-cell">
                {row.goalsFor}:{row.goalsAgainst}
              </td>
              <td className="px-1 sm:px-2 py-2 text-center text-xs sm:text-sm font-bold hidden md:table-cell">
                <span className={row.goalsDiff > 0 ? "text-green-400" : row.goalsDiff < 0 ? "text-red-400" : "text-gray-400"}>
                  {row.goalsDiff > 0 ? "+" : ""}{row.goalsDiff}
                </span>
              </td>
              {showTrend && (
                <td className="px-1 sm:px-2 py-2 text-center hidden lg:table-cell">
                  <TrendDots trend={row.trend} />
                </td>
              )}
              <td className="px-1 sm:px-2 py-2 text-center bg-white/5">
                <span className="font-black text-white text-xs sm:text-sm">{row.points}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BracketView({ rounds, t, language }: { rounds: BracketRound[]; t: ReturnType<typeof useLanguage>["t"]; language: string }) {
  if (rounds.length === 0) {
    return (
      <div className="p-8 text-center">
        <Trophy size={40} className="mx-auto text-gray-600 mb-3" />
        <p className="text-gray-400 font-bold text-sm uppercase tracking-wider">{t.leagues.noBracket}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 sm:space-y-4">
      {rounds.map((round) => (
        <div key={round.name} className="border-2 border-white/20">
          <div className="bg-white/5 px-3 sm:px-4 py-2 border-b-2 border-white/20">
            <h3 className="font-black text-accent-primary uppercase text-xs sm:text-sm tracking-wider">{bracketPhaseLabel(round.name, language)}</h3>
          </div>
          <div className="divide-y divide-white/10">
            {round.matches.map((match, i) => {
              const isTied = match.homeScore !== "" && match.awayScore !== "" && Number(match.homeScore) === Number(match.awayScore);
              const winnerName =
                match.winner === "home"
                  ? match.homeTeam
                  : match.winner === "away"
                    ? match.awayTeam
                    : null;
              const hasAggregate = Boolean(match.aggregateHomeScore && match.aggregateAwayScore);
              const showDecision = Boolean(isTied || match.decidedByPenalties || match.penalties || (winnerName && hasAggregate));

              return (
                <div key={i} className="px-2 sm:px-4 py-2 sm:py-3">
                  {/* Mobile: stacked layout */}
                  <div className="flex sm:hidden items-center gap-2">
                    <span className="font-bold text-white text-xs flex-1 truncate">{match.homeTeam}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {match.homeScore !== "" ? (
                        <>
                          <span className="font-black text-white text-sm bg-white/10 px-2 py-0.5 min-w-[1.5rem] text-center">{match.homeScore}</span>
                          <span className="text-gray-500 font-bold text-xs">-</span>
                          <span className="font-black text-white text-sm bg-white/10 px-2 py-0.5 min-w-[1.5rem] text-center">{match.awayScore}</span>
                        </>
                      ) : (
                        <span className="text-gray-500 font-bold text-xs px-1">vs</span>
                      )}
                    </div>
                    <span className="font-bold text-white text-xs flex-1 truncate text-right">{match.awayTeam}</span>
                  </div>
                  {/* Desktop: side-by-side layout */}
                  <div className="hidden sm:flex items-center justify-between gap-3">
                    <div className="flex-1 text-right">
                      <span className="font-bold text-white text-sm">{match.homeTeam}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {match.homeScore !== "" ? (
                        <>
                          <span className="font-black text-white text-lg bg-white/10 px-3 py-1 min-w-[2rem] text-center">{match.homeScore}</span>
                          <span className="text-gray-500 font-bold">-</span>
                          <span className="font-black text-white text-lg bg-white/10 px-3 py-1 min-w-[2rem] text-center">{match.awayScore}</span>
                        </>
                      ) : (
                        <span className="text-gray-500 font-bold text-sm px-2">vs</span>
                      )}
                    </div>
                    <div className="flex-1 text-left">
                      <span className="font-bold text-white text-sm">{match.awayTeam}</span>
                    </div>
                  </div>
                  {(hasAggregate || showDecision) && (
                    <div className="mt-2 flex flex-wrap justify-center gap-x-3 text-center text-[10px] sm:text-[11px] font-black uppercase tracking-wider text-accent-primary">
                      {hasAggregate && (
                        <span>{t.leagues.aggregate}: {match.aggregateHomeScore}-{match.aggregateAwayScore}</span>
                      )}
                      {isTied && <span>{t.leagues.draw}</span>}
                      {match.decidedByPenalties && <span>{t.leagues.decidedByPenalties}</span>}
                      {match.penalties && (
                        <span>{t.leagues.penalties}: {match.penalties.home ?? "-"}-{match.penalties.away ?? "-"}</span>
                      )}
                      {showDecision && winnerName && (
                        <span className="text-accent-gold">{t.leagues.winner}: {winnerName}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function TabButtons({
  tabs,
  activeTab,
  onSelect,
  generalLabel,
  tabNames,
}: {
  tabs: StandingsTab[];
  activeTab: number;
  onSelect: (i: number) => void;
  generalLabel: string;
  tabNames: Record<string, string>;
}) {
  if (tabs.length <= 1) return null;
  return (
    <div className="flex gap-1 px-2 sm:px-4 pt-3 pb-1 overflow-x-auto border-b-2 border-white/10">
      {tabs.map((tab, i) => (
        <button
          key={i}
          onClick={() => onSelect(i)}
          className={`px-3 py-1.5 text-xs font-black uppercase tracking-wider whitespace-nowrap transition-all ${
            activeTab === i
              ? "bg-accent-primary text-black border-2 border-black"
              : "text-gray-400 hover:text-white border-2 border-transparent"
          }`}
        >
          {tabNames[tab.name] || tab.name || generalLabel}
        </button>
      ))}
    </div>
  );
}

export default function LeaguesClient({ leagueLogos }: { leagueLogos: Record<string, string> }) {
  const { t, language } = useLanguage();
  const grouped = groupByCountry();
  const [selectedId, setSelectedId] = useState(128);
  const [data, setData] = useState<{ tabs: StandingsTab[]; brackets: BracketRound[] }>({ tabs: [], brackets: [] });
  const [activeTab, setActiveTab] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const fetchIdRef = useRef(0);

  const selectedLeague = SUPPORTED_LEAGUES.find((l) => l.id === selectedId);

  useEffect(() => {
    const currentFetchId = ++fetchIdRef.current;
    const controller = new AbortController();

    async function load() {
      try {
        const res = await fetch(`/api/standings?leagueId=${selectedId}`, { signal: controller.signal });
        const d = await res.json();
        if (currentFetchId === fetchIdRef.current) {
          let allTabs = d.tabs || [];
          
          // Process all tabs: translate "anual" and filter out "promedio"
          allTabs = allTabs
            .map((tab: { name: string; tables: { name: string }[] }) => {
              let name = tab.name;
              // Some tabs might be named "General" but have a specific table name inside
              if (name === "General" && tab.tables?.[0]?.name) {
                name = tab.tables[0].name;
              }
              // Translate anual tabs
              if (name.toLowerCase().includes("anual")) {
                name = t.leagues.anual;
              }
              return { ...tab, name };
            })
            // Filter out relegation average tables
            .filter((tab: { name: string }) => !tab.name.toLowerCase().includes("promedio"));

          // If we end up with a single generic "General" tab (e.g. Argentina), rename it to Anual
          if (allTabs.length === 1 && allTabs[0].name === "General") {
            allTabs[0].name = t.leagues.anual;
          }
          
          setData({ tabs: allTabs, brackets: d.brackets || [] });
          setActiveTab(0);
          setIsLoading(false);
        }
      } catch {
        if (currentFetchId === fetchIdRef.current) {
          setData({ tabs: [], brackets: [] });
          setActiveTab(0);
          setIsLoading(false);
        }
      }
    }

    load();

    return () => {
      controller.abort();
    };
  }, [selectedId, t.leagues.anual]);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 1024);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    if (sidebarOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [sidebarOpen]);

  const selectLeague = (id: number) => {
    setSelectedId(id);
    setSidebarOpen(false);
  };

  const currentTab = data.tabs[activeTab];
  const hasTabs = data.tabs.length > 0;
  const hasBrackets = data.brackets.length > 0;
  const hasStandings = hasTabs && currentTab?.tables.some((tbl) => tbl.standings.length > 0);
  const hasData = hasStandings || hasBrackets;

  const portalTarget = typeof document !== "undefined" ? document.body : null;

  return (
    <>
      {portalTarget && isMobile && createPortal(
        <>
          {sidebarOpen && <div className="fixed inset-0 bg-black/60 z-[55] lg:hidden" onClick={() => setSidebarOpen(false)} />}

          <aside
            className={`
              fixed top-0 left-0 z-[60]
              h-screen
              w-72
              bg-accent-primary
              border-4 border-black
              overflow-y-auto
              transition-transform duration-300
              ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
            `}
          >
            <div className="bg-accent-primary border-b-4 border-black p-3 flex items-center justify-between sticky top-0 z-10">
              <span className="font-black text-black uppercase text-sm tracking-wider">{t.leagues.countries}</span>
              <button onClick={() => setSidebarOpen(false)} className="flex items-center justify-center w-8 h-8 text-black border-2 border-sky-500 bg-white hover:bg-sky-500 hover:text-white font-black text-sm transition-colors">X</button>
            </div>
            <nav className="p-3 space-y-1">
              {COUNTRY_ORDER.map((country) => {
                const leagues = grouped[country.name];
                if (!leagues?.length) return null;
                return (
                  <div key={country.name} className="mb-3">
                    <div className="flex items-center gap-2 px-2 py-1.5 mb-1">
                      <span className="font-black text-black uppercase text-xs tracking-wider">
                        {t.leagues.countryNames[country.name as keyof typeof t.leagues.countryNames] || country.name}
                      </span>
                    </div>
                    {leagues.map((league) => (
                      <button
                        key={league.id}
                        onClick={() => selectLeague(league.id)}
                        className={`w-full text-left px-3 py-2.5 text-sm font-bold transition-all flex items-center gap-2 border-2 mb-2 ${
                          selectedId === league.id
                            ? "bg-black text-accent-primary border-black shadow-brutal-sm"
                            : "bg-transparent text-black border-black shadow-[3px_3px_0px_0px_#000] hover:bg-black/20"
                        }`}
                      >
                        <div className={`relative isolate h-8 w-8 flex-shrink-0 border-2 ${selectedId === league.id || league.id === 268 || league.id === 130 ? "border-white" : "border-black"} ${league.id === 9901 || league.id === 9902 || league.id === 268 || league.id === 57 || league.id === 1034 || league.id === 130 ? "bg-black" : "bg-white"}`}>
                          {leagueLogos[String(league.id)] ? (
                            <div className="absolute inset-0.5">
                              <RetryImage src={leagueLogos[String(league.id)]} alt={league.name} fill className="object-contain" sizes="32px" unoptimized />
                            </div>
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-sm font-black text-accent-primary">
                              ⚽
                            </div>
                          )}
                        </div>
                        <span className="truncate">{league.name}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </nav>
          </aside>
        </>,
        document.body
      )}

      <div className="min-h-screen bg-bg-primary">
        <div className="px-3 sm:px-4 md:px-6 py-4 sm:py-6">
          <div className="flex gap-0 items-start">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="lg:hidden fixed bottom-20 left-4 z-[70] bg-accent-primary text-black border-4 border-black shadow-brutal p-3 font-black"
            >
              <ChevronRight size={20} className={`transition-transform ${sidebarOpen ? "rotate-180" : ""}`} />
            </button>

            {/* Desktop sidebar (in normal flow) */}
            <aside
              className={`
                hidden lg:block sticky top-20 self-start
                w-64 xl:w-72
                bg-accent-primary
                border-t-4 border-b-4 border-r-4 border-black
                overflow-y-visible
                shrink-0
              `}
            >
              <nav className="p-3 space-y-1">
                {COUNTRY_ORDER.map((country) => {
                  const leagues = grouped[country.name];
                  if (!leagues?.length) return null;
                  return (
                    <div key={country.name} className="mb-3">
                      <div className="flex items-center gap-2 px-2 py-1.5 mb-1">
                        <span className="font-black text-black uppercase text-xs tracking-wider">
                          {t.leagues.countryNames[country.name as keyof typeof t.leagues.countryNames] || country.name}
                        </span>
                      </div>
                      {leagues.map((league) => (
                        <button
                          key={league.id}
                          onClick={() => selectLeague(league.id)}
                          className={`w-full text-left px-3 py-2.5 text-sm font-bold transition-all flex items-center gap-2 border-2 mb-2 ${
                            selectedId === league.id
                              ? "bg-black text-accent-primary border-white shadow-brutal-sm"
                              : "bg-transparent text-black border-black shadow-[3px_3px_0px_0px_#000] hover:bg-black/20"
                          }`}
                        >
                          <div className={`relative isolate h-8 w-8 flex-shrink-0 border-2 ${selectedId === league.id || league.id === 268 || league.id === 130 ? "border-white" : "border-black"} ${league.id === 9901 || league.id === 9902 || league.id === 268 || league.id === 57 || league.id === 1034 || league.id === 130 ? "bg-black" : "bg-white"}`}>
                            {leagueLogos[String(league.id)] ? (
                              <div className="absolute inset-0.5">
                                <RetryImage src={leagueLogos[String(league.id)]} alt={league.name} fill className="object-contain" sizes="32px" unoptimized />
                              </div>
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-sm font-black text-accent-primary">
                                ⚽
                              </div>
                            )}
                          </div>
                          <span className="truncate">{league.name}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </nav>
            </aside>

            <main className="flex-1 min-w-0">
            {selectedLeague && (
              <div className="bg-accent-primary border-4 border-black shadow-brutal p-4 sm:p-5 mb-4 sm:mb-6 flex items-center gap-3 sm:gap-4">
                <div className={`relative isolate h-12 w-12 flex-shrink-0 border-2 shadow-brutal-sm ${selectedLeague.id === 268 || selectedLeague.id === 130 ? "border-white" : "border-black"} ${selectedLeague.id === 9901 || selectedLeague.id === 9902 || selectedLeague.id === 268 || selectedLeague.id === 57 || selectedLeague.id === 1034 || selectedLeague.id === 130 ? "bg-black" : "bg-white"}`}>
                  {leagueLogos[String(selectedLeague.id)] ? (
                    <div className="absolute inset-0.5">
                      <RetryImage src={leagueLogos[String(selectedLeague.id)]} alt={selectedLeague.name} fill className="object-contain" sizes="48px" unoptimized priority />
                    </div>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xl font-black text-accent-primary">
                      ⚽
                    </div>
                  )}
                </div>
                <div>
                  <h1 className="font-black text-black uppercase text-lg sm:text-xl tracking-tight">{selectedLeague.name}</h1>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <Trophy size={20} className="text-black/40" />
                </div>
              </div>
            )}

            <div className="border-4 border-white bg-bg-card overflow-x-auto">
              {isLoading ? (
                <div className="p-8 text-center">
                  <div className="animate-spin inline-block w-8 h-8 border-4 border-accent-primary border-t-transparent rounded-full mb-3" />
                  <p className="text-gray-400 font-bold text-sm uppercase tracking-wider">{t.leagues.loading}</p>
                </div>
              ) : !hasData ? (
                <div className="p-8 text-center">
                  <Trophy size={40} className="mx-auto text-gray-600 mb-3" />
                  <p className="text-gray-400 font-bold text-sm uppercase tracking-wider">{t.leagues.noStandings}</p>
                  <p className="text-gray-500 text-xs mt-1">{t.leagues.noStandingsDesc}</p>
                </div>
              ) : (
                <>
                  {/* Tabs */}
                  {hasTabs && (
                    <TabButtons tabs={data.tabs} activeTab={activeTab} onSelect={setActiveTab} generalLabel={t.leagues.general} tabNames={t.leagues.tabNames} />
                  )}

                  <div className="p-1 sm:p-4 pb-20 lg:pb-4">
                    {/* Standings tables for current tab */}
                    {hasStandings && (
                      <div className="space-y-6">
                        {currentTab.tables.map((table) => (
                          <div key={table.name}>
                            {currentTab.tables.length > 1 && (
                              <div className="bg-white/5 px-4 py-2 mb-2 border-b-2 border-white/20">
                                <h2 className="font-black text-accent-primary uppercase text-sm tracking-wider">{table.name}</h2>
                              </div>
                            )}
                            <StandingsTable table={table} t={t} showTrend={true} relegationCount={RELEGATION_ZONE_SIZE[selectedId] ?? 3} />
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Brackets */}
                    {hasBrackets && (
                      <div className={hasStandings ? "mt-6 border-t-2 border-white/20 pt-4" : ""}>
                        <BracketView rounds={data.brackets} t={t} language={language} />
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

          </main>
        </div>
      </div>
    </div>
    </>
  );
}
