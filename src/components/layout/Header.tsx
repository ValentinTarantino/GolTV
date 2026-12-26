"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { memo, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Trophy, Play, Activity, Flag, Clock, CalendarDays, type LucideIcon } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import LpfPlayMark from "@/components/lpf/LpfPlayMark";
import SearchBar from "@/components/search/SearchBar";
import MobileMenu from "@/components/search/MobileMenu";
import TimeZoneSelect from "@/components/layout/TimeZoneSelect";
import MoreSportsMenu from "@/components/layout/MoreSportsMenu";
import DiscordIcon from "@/components/icons/DiscordIcon";
import XIcon from "@/components/icons/XIcon";

const SOCIAL_LINKS = [
  { href: "https://discord.gg/kMz7ZrPqBD", label: "Discord", Icon: DiscordIcon },
  { href: "https://x.com/GOLTVLIBRE", label: "X", Icon: XIcon },
] as const;

/** Live scoreboard items served by /api/ticker (ESPN). */
interface TickerMatch {
  kind: "live" | "ft" | "today" | "tomorrow";
  home: string;
  away: string;
  homeLogo: string | null;
  awayLogo: string | null;
  homeScore: number | null;
  awayScore: number | null;
  homePen: number | null;
  awayPen: number | null;
  clock: string | null;
  time: string | null;
}

type TickerSegment = [string, boolean];
type TickerEntry = {
  homeLogo: string | null;
  awayLogo: string | null;
  /** "Home vs Away" — shown as tooltip since names leave the marquee. */
  title: string;
  /** Score (live/ft) or kickoff time (scheduled), highlighted. */
  mid: TickerSegment[];
  /** Running clock for live items ("48'"), empty otherwise. */
  tail: string;
};

type TickerSection = {
  kind: TickerMatch["kind"];
  label: string;
  icon: LucideIcon;
  entries: TickerEntry[];
};

/** Repeating sine-ish wave for the ticker backdrop — 60 segments of 24px
 *  units, so translating the SVG by half its width loops seamlessly. */
const TICKER_WAVE_PATH = (() => {
  const W = 1440;
  const SEG = 24;
  const CY = 26;
  const AMP = 10;
  let d = `M0 ${CY} Q${SEG / 2} ${CY - AMP} ${SEG} ${CY}`;
  for (let x = SEG * 2; x <= W; x += SEG) d += ` T${x} ${CY}`;
  return d;
})();

// Memoized: the ticker hide/show toggle re-renders Header on every scroll
// direction change — without this the ~800 marquee spans get reconciled each
// time and the collapse animation drops frames on mobile.
const TickerMarquee = memo(function TickerMarquee({ sections }: { sections: TickerSection[] }) {
  return (
    <div className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_30px,black_calc(100%_-_30px),transparent)]">
      <div className="animate-marquee flex h-full w-max items-center whitespace-nowrap font-black italic text-[11px] uppercase tracking-[0.14em] sm:text-[13px]">
        {[...sections, ...sections, ...sections, ...sections].map((section, idx) => (
          <span key={idx} className="flex items-center">
            <span className="mx-3 flex shrink-0 items-center gap-1.5 rounded-full border border-accent-primary/70 px-2 py-0.5 text-accent-primary sm:mx-6 sm:px-2.5">
              <section.icon size={13} strokeWidth={3} />
              {section.label}
            </span>
            {section.entries.map((entry, eIdx) => (
              <span
                key={eIdx}
                className="mx-4 flex items-center gap-2.5 text-white"
                title={entry.title}
              >
                {entry.homeLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={entry.homeLogo}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-[18px] w-[18px] shrink-0 object-contain"
                  />
                ) : null}
                <span>
                  {entry.mid.map(([text, hot], segIdx) =>
                    hot ? (
                      <span key={segIdx} className="text-[#ffd23f]">{text}</span>
                    ) : (
                      <span key={segIdx}>{text}</span>
                    )
                  )}
                </span>
                {entry.awayLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={entry.awayLogo}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-[18px] w-[18px] shrink-0 object-contain"
                  />
                ) : null}
                {entry.tail ? <span>{entry.tail}</span> : null}
              </span>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
});

export default function Header() {
  const { language, setLanguage, t } = useLanguage();
  const { timeZone } = useTimeZone();
  const tickerLabels = t.header.tickerLabels;
  const pathname = usePathname();
  // Instant paint: seed from the last /api/ticker response cached in
  // localStorage (same timezone, <10min old), then the effect refreshes it.
  const [tickerMatches, setTickerMatches] = useState<TickerMatch[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem("goltv-ticker");
      if (!raw) return [];
      const { at, tz, items } = JSON.parse(raw) as {
        at?: number;
        tz?: string;
        items?: TickerMatch[];
      };
      if (!at || !tz || tz !== timeZone) return [];
      if (Date.now() - at > 10 * 60_000) return [];
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  });

  // Live scoreboard for the ticker: ESPN results via /api/ticker, refreshed
  // every 30s so scores/clocks stay current, and re-fetched when the user
  // changes the timezone (kickoff times are rendered server-side in that
  // zone). Failures keep the last good list.
  useEffect(() => {
    let stop = false;
    const load = () => {
      fetch(`/api/ticker?tz=${encodeURIComponent(timeZone)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!stop && Array.isArray(data?.items)) {
            setTickerMatches(data.items);
            try {
              window.localStorage.setItem(
                "goltv-ticker",
                JSON.stringify({ at: Date.now(), tz: timeZone, items: data.items })
              );
            } catch {
              // Storage full/blocked — the ticker still works without it.
            }
          }
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 30_000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [timeZone]);
  const isActive = (href: string) => pathname === href || pathname?.startsWith(`${href}/`) === true;
  const [tickerHidden, setTickerHidden] = useState(false);
  // The localStorage seed only exists on the client — rendering it during
  // hydration mismatches the server HTML. useSyncExternalStore is the
  // hydration-safe mount check: server + first client render see `false`,
  // then React re-reads the client snapshot (`true`) — the seed still
  // paints instantly without a hydration error.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  // Hide the marquee ticker while scrolling down, bring it back on scroll up
  // or near the top — same pattern as mobile browser chrome.
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      // Require a real direction change (8px) — tiny deltas from URL-bar
      // collapse / scroll anchoring must not flip the ticker back and forth.
      if (y < 60) {
        setTickerHidden(false);
      } else if (delta > 8) {
        setTickerHidden(true);
      } else if (delta < -8) {
        setTickerHidden(false);
      }
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Live scoreboard entries from ESPN grouped into labeled sections
  // (EN VIVO / FINALIZADOS / HOY / MAÑANA). Empty until the first
  // /api/ticker response lands.
  const tickerSections: TickerSection[] = useMemo(() => {
    const entriesByKind = new Map<TickerMatch["kind"], TickerEntry[]>();
    for (const match of tickerMatches) {
      const entry: TickerEntry = {
        homeLogo: match.homeLogo,
        awayLogo: match.awayLogo,
        title: `${match.home} vs ${match.away}`,
        mid: [],
        tail: "",
      };
      if (match.kind === "live" || match.kind === "ft") {
        // Matches decided on penalties show the shootout score, not the
        // 0-0 regulation result.
        const onPens = match.homePen != null || match.awayPen != null;
        const score =
          onPens && match.homePen != null && match.awayPen != null
            ? `${match.homePen} - ${match.awayPen}`
            : match.homeScore != null && match.awayScore != null
              ? `${match.homeScore} - ${match.awayScore}`
              : null;
        entry.mid = score ? [[score, true]] : [];
        entry.tail =
          match.kind === "live" && match.clock
            ? `${match.clock}'`
            : onPens
              ? "PEN"
              : "";
      } else {
        entry.mid = [[(match.time ?? "").trim(), true]];
      }
      const list = entriesByKind.get(match.kind) ?? [];
      list.push(entry);
      entriesByKind.set(match.kind, list);
    }

    return (
      [
        { kind: "live", label: tickerLabels.live, icon: Activity },
        { kind: "ft", label: tickerLabels.final, icon: Flag },
        { kind: "today", label: tickerLabels.today, icon: Clock },
        { kind: "tomorrow", label: tickerLabels.tomorrow, icon: CalendarDays },
      ] as const
    )
      .map((s) => ({ ...s, entries: entriesByKind.get(s.kind) ?? [] }))
      .filter((s) => s.entries.length > 0);
  }, [tickerMatches, tickerLabels]);

  return (
    <div className="sticky top-0 z-50">
      {/* Brutalist Top Marquee / Ticker — skewed lime plate with italic
          scorebug type. Collapses smoothly (height transition) when
          scrolling down. */}
      <div
        className={`ticker-bar relative w-full overflow-hidden border-y-2 border-accent-primary text-white select-none transition-[height] duration-200 ease-out shadow-[inset_0_1px_0_rgba(192,223,0,0.14),inset_0_-1px_0_rgba(0,0,0,0.6)] [clip-path:polygon(16px_0,calc(100%_-_16px)_0,100%_100%,0_100%)] ${
          tickerHidden ? "h-0 border-y-0" : "h-[48px]"
        }`}
      >
        <div aria-hidden className="ticker-pitch pointer-events-none absolute inset-0" />
        {/* The wave animates on a plain div — CSS transforms on the root
            <svg> element are unreliable on mobile Safari and left the line
            frozen there. */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="ticker-wave flex h-full w-[200%] items-center">
            <svg
              viewBox="0 0 1440 52"
              preserveAspectRatio="none"
              className="h-12 w-full"
            >
              <path
                d={TICKER_WAVE_PATH}
                fill="none"
                stroke="rgba(75,145,50,0.45)"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </div>
        <TickerMarquee sections={mounted ? tickerSections : []} />
      </div>

      <header className="bg-bg-primary border-b-4 border-[#d4f527]">
        <div className="mx-auto flex h-14 min-w-0 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-4 md:px-6 xl:h-20">
          {/* Logo */}
          <Link
            href="/"
            className="group flex min-w-0 shrink items-center gap-1 font-black tracking-tight sm:gap-2"
            id="header-logo"
          >
            <LpfPlayMark className="h-8 w-[2.8rem] shrink-0 sm:h-12 sm:w-16 xl:h-16 xl:w-[5.35rem]" />
            <span className="relative translate-y-[1px] whitespace-nowrap text-xl font-black italic uppercase leading-none tracking-[-0.06em] sm:text-3xl sm:translate-y-[3px] xl:translate-y-[4px] xl:text-4xl">
              <span
                className="mr-0 inline-block overflow-visible bg-clip-text pr-[0.18em] text-transparent"
                style={{
                  backgroundImage: "linear-gradient(to bottom, #75AADB 0%, #75AADB 34%, #FFFFFF 34%, #FFFFFF 66%, #75AADB 66%, #75AADB 100%)",
                  WebkitBackgroundClip: "text",
                }}
              >
                G<span className="relative">O<span aria-hidden className="absolute left-[70%] top-1/2 h-[0.55em] w-[0.37em] -translate-x-1/2 -translate-y-1/2 skew-x-[-11.5deg] rounded-full bg-[#ffcc00]" /></span>LTV
              </span>
              <span className="text-accent-primary">LIBRE</span>
              <span
                aria-hidden
                className="absolute inset-x-0 -bottom-1 h-[3px] sm:h-1 origin-left scale-x-0 bg-accent-primary transition-transform duration-300 ease-out group-hover:scale-x-100 motion-reduce:transition-none"
              />
            </span>
            <span aria-hidden className="ml-1 inline-block translate-y-[2px] text-lg leading-none sm:ml-1.5 sm:text-2xl sm:translate-y-[4px] xl:text-3xl xl:translate-y-[5px]">🎄</span>
          </Link>

          {/* Desktop: Search + Leagues + Language */}
          <div className="hidden xl:flex items-center gap-2">
            <SearchBar />
            <Link
              href="/leagues"
              className={isActive("/leagues")
                ? "flex items-center gap-1.5 px-3 py-1.5 border-2 border-[#3b82f6] bg-black shadow-[4px_4px_0px_0px_#3b82f6] font-black text-xs sm:text-sm text-[#3b82f6] uppercase"
                : "flex items-center gap-1.5 px-3 py-1.5 border-2 border-white bg-black shadow-[4px_4px_0px_0px_#a3e635] font-black text-xs sm:text-sm text-white hover:text-[#3b82f6] hover:border-[#3b82f6] hover:shadow-[4px_4px_0px_0px_#3b82f6] transition-colors uppercase"}
            >
              <Trophy size={14} strokeWidth={3} />
              <span>{t.leagues?.title || "LIGAS"}</span>
            </Link>
            <Link
              href="/lpf"
              className={isActive("/lpf")
                ? "flex items-center gap-1.5 px-3 py-1.5 border-2 border-[#38bdf8] bg-black shadow-[4px_4px_0px_0px_#38bdf8] font-black text-xs sm:text-sm text-[#38bdf8] uppercase"
                : "flex items-center gap-1.5 px-3 py-1.5 border-2 border-white bg-black shadow-[4px_4px_0px_0px_#a3e635] font-black text-xs sm:text-sm text-white hover:text-[#38bdf8] hover:border-[#38bdf8] hover:shadow-[4px_4px_0px_0px_#38bdf8] transition-colors uppercase"}
              id="header-lpf"
            >
              <Play size={14} strokeWidth={3} fill="currentColor" />
              <span>{t.lpf?.nav || "LPF PLAY"}</span>
            </Link>
            <MoreSportsMenu />
            {SOCIAL_LINKS.map(({ href, label, Icon }) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                title={label}
                aria-label={label}
                className="flex items-center justify-center border-2 border-white bg-black p-1.5 text-white shadow-[4px_4px_0px_0px_#a3e635] transition-colors hover:bg-white hover:text-black hover:shadow-[4px_4px_0px_0px_#000]"
              >
                <Icon size={15} />
              </a>
            ))}
            <TimeZoneSelect />
            <div className="flex items-center border-2 border-[#a3e635] bg-black shadow-[4px_4px_0px_0px_#a3e635] font-black text-xs sm:text-sm">
              <button
                onClick={() => setLanguage('es')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 transition-colors ${
                  language === 'es' ? 'bg-[#a3e635] text-black' : 'text-white hover:text-[#a3e635]'
                }`}
              >
                ES
              </button>
              <button
                onClick={() => setLanguage('en')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 transition-colors ${
                  language === 'en' ? 'bg-[#a3e635] text-black' : 'text-white hover:text-[#a3e635]'
                }`}
              >
                EN
              </button>
              <button
                onClick={() => setLanguage('pt')}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 transition-colors ${
                  language === 'pt' ? 'bg-[#a3e635] text-black' : 'text-white hover:text-[#a3e635]'
                }`}
              >
                PT
              </button>
            </div>
          </div>

          {/* Mobile: Hamburger */}
          <MobileMenu />
        </div>
      </header>
    </div>
  );
}


