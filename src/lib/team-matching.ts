import { PROMIEDOS_ALIASES } from "./constants";

const TEAM_STOPWORDS = new Set([
  "fc", "cf", "sc", "ac", "afc", "cfc", "club", "de", "la", "el", "los", "las",
  "the", "united", "city", "real", "sporting", "deportivo", "atletico", "athletico", "cd", "ud", "ca",
  "sa", "as", "ss", "fk", "sk", "bk", "if", "vs", "fa", "eindhoven", "brugge", "brujas",
  "praha", "ebbenhouten", "rotterdam", "amsterdam", "groningen", "enschede",
]);

function normalize(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "").trim();
}

function significantTokens(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !TEAM_STOPWORDS.has(t));
}

/**
 * Core team matching logic used by all stream providers.
 * Returns true if teams are considered the same match.
 */
export function teamsMatch(a: string, b: string): boolean {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  // Check with aliases (e.g., "river" -> "riverplate")
  const aliasA = PROMIEDOS_ALIASES[na];
  const aliasB = PROMIEDOS_ALIASES[nb];
  const tokensA = significantTokens(a);
  const tokensB = significantTokens(b);
  // Aliases may target a single token of a longer name ("greece" inside
  // "Greece U17"), not just the full normalized string.
  if (aliasA && (aliasA === nb || tokensB.includes(aliasA))) return true;
  if (aliasB && (aliasB === na || tokensA.includes(aliasB))) return true;
  if (aliasA && aliasB && aliasA === aliasB) return true;

  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 5 && longer.includes(shorter)) return true;
  // Truncated single-word names ("Eiba" for "Eibar"): a 4+ char prefix still
  // identifies the club when the full token is unique enough.
  if (shorter.length >= 4 && longer.startsWith(shorter)) return true;

  if (tokensA.length === 0 || tokensB.length === 0) return false;

  let hits = 0;
  for (const ta of tokensA) {
    for (const tb of tokensB) {
      if (ta === tb) {
        hits++;
        break;
      }
      if (ta.length >= 5 && tb.length >= 5 && (ta.includes(tb) || tb.includes(ta))) {
        hits++;
        break;
      }
    }
  }

  const needed = Math.min(tokensA.length, tokensB.length) >= 2 ? 2 : 1;
  return hits >= needed;
}

/**
 * Match a pair of teams (home/away) allowing for swapped sides.
 */
export function matchTeamsPair(
  homeA: string,
  awayA: string,
  homeB: string,
  awayB: string
): boolean {
  return (
    (teamsMatch(homeA, homeB) && teamsMatch(awayA, awayB)) ||
    (teamsMatch(homeA, awayB) && teamsMatch(awayA, homeB))
  );
}
