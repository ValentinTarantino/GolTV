import { LIVE_STATUSES, FINISHED_STATUSES, UPCOMING_STATUSES } from "./constants";
import type { MatchStatusShort } from "./types";
import { localeFor, type Language } from "@/i18n/dictionaries";

export function isLive(status: MatchStatusShort): boolean {
  return LIVE_STATUSES.includes(status);
}

export function isFinished(status: MatchStatusShort): boolean {
  return FINISHED_STATUSES.includes(status);
}

export function isUpcoming(status: MatchStatusShort): boolean {
  return UPCOMING_STATUSES.includes(status);
}

export function isViewable(status: MatchStatusShort, timestamp: number): boolean {
  if (isLive(status)) return true;
  if (!isUpcoming(status)) return false;
  return Date.now() / 1000 >= timestamp - 30 * 60;
}

export function formatTime(dateStr: string, lang: Language = "es", timeZone?: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString(localeFor(lang), {
    hour: "2-digit",
    minute: "2-digit",
    hour12: lang === "en",
    ...(timeZone ? { timeZone } : {}),
  });
}

export function formatDateISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getCountdown(timestamp: number, lang: Language = "es"): string {
  const now = Date.now() / 1000;
  const diff = timestamp - now;
  if (diff <= 0) return lang === "en" ? "Starting..." : "Comenzando...";

  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const seconds = Math.floor(diff % 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function getStatusLabel(status: MatchStatusShort, elapsed: number | string | null, lang: Language = "es"): string {
  const liveLabel = lang === "es" ? "EN VIVO" : lang === "pt" ? "AO VIVO" : "LIVE";
  if (isLive(status)) {
    if (status === "HT") return lang === "en" ? "HT" : "ET";
    if (status === "1H" || status === "2H") return elapsed ? `${elapsed}'` : liveLabel;
    if (status === "ET") return elapsed ? `${elapsed}' (ET)` : lang === "es" ? "Extra" : lang === "pt" ? "Prorrogação" : "AET";
    return liveLabel;
  }
  if (isFinished(status)) return lang === "en" ? "FT" : "Final";
  if (status === "SUSP") return lang === "en" ? "Suspended" : "Susp.";
  if (status === "PST") return lang === "es" ? "Posterg." : lang === "pt" ? "Adiado" : "Postponed";
  if (status === "CANC") return lang === "en" ? "Cancelled" : "Canc.";
  return "";
}



