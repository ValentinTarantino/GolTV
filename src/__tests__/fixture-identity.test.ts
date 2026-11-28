/** @jest-environment node */
import { canonicalTeamForDedup, fixtureTeamPair, isPlaceholderTeam } from "@/lib/fixture-identity";
import { TEAM_DISPLAY_NAMES } from "@/lib/constants";
import { cleanAgendaText, cleanAgendaTeamName, stripMatchStageSuffix } from "@/lib/agenda-text";
import { parseStrapiAgenda } from "@/lib/agenda-source";
import { parseAgendaHTML } from "@/lib/event-source";

describe("fixture identity", () => {
  it.each(Object.entries(TEAM_DISPLAY_NAMES))("uses the same identity for display variants %s / %s", (full, short) => {
    expect(canonicalTeamForDedup(full, 0)).toBe(canonicalTeamForDedup(short, 0));
  });

  it.each([
    [268, "Racing", "Racing de Montevideo"],
    [268, "Wanderers", "Montevideo Wanderers"],
    [930, "Racing Club de Montevideo", "Racing"],
    [78, "Bayern München", "Bayern Múnich"],
    [128, "Talleres Córdoba", "Talleres de Córdoba"],
    [143, "A.E. Prat", "Prat"],
    [39, "Brighton &amp;amp; Hove Albion", "Brighton"],
    [268, "Herediano", "CS Herediano"],
    [268, "Herediano", "C.S. Herediano"],
    [239, "C\u00facuta", "C\u00facuta Deportivo"],
    [0, "Turqu\u00eda", "T\u00fcrkiye"],
    [0, "Moldova", "Moldavia"],
    [0, "Kazakhstan", "Kazajist\u00e1n"],
    [0, "Scotland", "Escocia"],
    [0, "North Macedonia", "FYR Macedonia"],
    [0, "EE. UU.", "Estados Unidos"],
    [0, "United States", "USA"],
    [0, "RB Bragantino", "Red Bull Bragantino"],
    [0, "Bragantino", "Red Bull Bragantino"],
    [78, "Greuther Fürth", "SpVgg Greuther Fürth"],
    [78, "Bochum", "VfL Bochum"],
    [265, "Everton", "Everton de Viña del Mar"],
    [265, "Universidad Chile", "Universidad de Chile"],
    [265, "Univ. Concepción", "Universidad de Concepción"],
    [265, "U. Católica", "Universidad Católica"],
    [265, "La Serena", "Deportes La Serena"],
    [39, "Vitória", "Vitoria"],
    [332, "SJ Earthquakes", "San Jose Earthquakes"],
    [332, "Earthquakes", "San Jose Earthquakes"],
    [332, "San Jose", "San Jose Earthquakes"],
    [2, "Sporting CP", "Sporting de Lisboa"],
    [2, "Sporting CP", "Sporting Lisboa"],
    [2, "Manchester United", "Man Utd"],
    [2, "Manchester United", "Man United"],
    [141, "Colón", "Deportivo Colonia"],
    [141, "Colón", "Club Atlético Colón"],
  ])("canonicalizes provider names in league %s: %s / %s", (league, first, second) => {
    expect(canonicalTeamForDedup(first, league)).toBe(canonicalTeamForDedup(second, league));
  });

  it.each([
    [140, "Real Sociedad", "Real Sociedad II"],
    [140, "Celta de Vigo", "Celta de Vigo II"],
    [39, "Manchester City", "Manchester United"],
    [265, "Santiago Wanderers", "Montevideo Wanderers"],
    [128, "Racing Club", "Racing de Montevideo"],
    [39, "Arsenal", "Arsenal Academy"],
    [2, "Sporting CP", "Sporting Gijón"],
    [141, "Colón", "Plaza Colonia"],
  ])("preserves distinct teams in league %s: %s / %s", (league, first, second) => {
    expect(canonicalTeamForDedup(first, league)).not.toBe(canonicalTeamForDedup(second, league));
  });

  it("handles reversed home/away ordering without depending on a source slug", () => {
    expect(fixtureTeamPair("Tottenham Hotspur", "Crystal Palace", 39))
      .toBe(fixtureTeamPair("Crystal Palace", "Tottenham", 39));
  });
});

describe("agenda text ingestion", () => {
  it("strips the competition stage that providers append to a team name", () => {
    expect(stripMatchStageSuffix("Boca Juniors - Final")).toBe("Boca Juniors");
    expect(stripMatchStageSuffix("Real Madrid - Semifinales")).toBe("Real Madrid");
    expect(stripMatchStageSuffix("River Plate - Cuartos de final")).toBe("River Plate");
    expect(stripMatchStageSuffix("Boca Juniors")).toBe("Boca Juniors");
    // Providers also separate the stage with a pipe ("Estudiantes | Final").
    expect(stripMatchStageSuffix("Estudiantes | Final")).toBe("Estudiantes");
    expect(stripMatchStageSuffix("Palmeiras | Final de la Libertadores")).toBe("Palmeiras");
  });
  it("keeps a stage suffix out of the parsed team identity", () => {
    const parsed = parseStrapiAgenda([{
      id: 1, diary_description: "Copa Sudamericana: Atlético Mineiro vs Boca Juniors - Final",
      date_diary: "2026-11-21", diary_hour: "19:30:00",
    }]);
    expect(parsed[0].awayTeam).toBe("Boca Juniors");
    expect(parsed[0].homeTeam).toBe("Atlético Mineiro");
  });
  it("removes only repeated labels of the actual competition", () => {
    expect(cleanAgendaTeamName("Copa do Brasil: Copa do Brasil: Palmeiras", "Copa do Brasil")).toBe("Palmeiras");
    expect(cleanAgendaTeamName("Other: Palmeiras", "Copa do Brasil")).toBe("Other: Palmeiras");
    expect(cleanAgendaTeamName("Palmeiras", "Copa do Brasil")).toBe("Palmeiras");
  });
  it("decodes named, numeric, repeated entities and whitespace", () => {
    expect(cleanAgendaText("  Atl&eacute;tico&nbsp; de  Madrid &#38; Brighton &amp;amp; Hove "))
      .toBe("Atlético de Madrid & Brighton & Hove");
  });

  it("decodes both original provider formats before classification and badge lookup", () => {
    const primary = parseStrapiAgenda([{
      id: 1, diary_description: "Premier League: Manchester City vs Brighton &amp; Hove Albion",
      date_diary: "2026-10-31", diary_hour: "10:00:00",
    }]);
    const event = parseAgendaHTML(`<div class="source-agenda-event" data-source-instant="2026-10-31T15:00:00Z">
      <span class="source-agenda-eventtext"><strong><span class="source-agenda-competition">Premier League:</span>
      Manchester City vs Brighton &amp;amp; Hove Albion</strong></span>
      </div><div class="channels-title">Channels</div>`);
    expect(primary[0].awayTeam).toBe("Brighton & Hove Albion");
    expect(event[0].awayTeam).toBe(primary[0].awayTeam);
    expect(new Date(event[0].dateISO).getTime()).toBe(new Date(primary[0].dateISO).getTime());
  });

  it("recognises an unresolved opponent as a placeholder", () => {
    for (const name of ["TBD", "TBA", "Por definir", "A definir", "Por confirmar"]) {
      expect(isPlaceholderTeam(name)).toBe(true);
    }
    for (const name of ["Nashville SC", "Cincinnati", "Boca Juniors"]) {
      expect(isPlaceholderTeam(name)).toBe(false);
    }
  });
});
