"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Trophy, Play, Signal, MousePointerClick, Gift, CalendarClock, LayoutGrid, Users } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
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

/** One icon per ticker phrase, in dictionary order (ES and EN share it). */
const TICKER_ICONS = [
  Trophy,          // FÚTBOL EN VIVO EN TODAS LAS LIGAS
  Signal,          // SEÑALES HD SIN CORTES NI PAGOS
  MousePointerClick, // UN SOLO CLICK LLEGA AL PARTIDO
  Gift,            // GRATIS SIN REGISTRO NI TRAMPA
  CalendarClock,   // AGENDA DEL DÍA AL MINUTO
  LayoutGrid,      // LPF, COPAS Y AMISTOSOS EN UN SOLO LUGAR
  Users,           // EL FÚTBOL ES DE TODOS
] as const;

export default function Header() {
  const { language, setLanguage, t } = useLanguage();
  const tickerItems = t.header.ticker;
  const pathname = usePathname();
  const isActive = (href: string) => pathname === href || pathname?.startsWith(`${href}/`) === true;
  const [tickerHidden, setTickerHidden] = useState(false);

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

  return (
    <div className="sticky top-0 z-50">
      {/* Brutalist Top Marquee / Ticker — skewed lime plate with italic
          scorebug type. Collapses smoothly (height transition) when
          scrolling down. */}
      <div
        className={`ticker-bar relative w-full overflow-hidden border-b-2 border-white bg-black text-white select-none transition-[height] duration-300 ease-out shadow-[inset_0_1px_0_rgba(255,255,255,0.07)] [clip-path:polygon(14px_0,100%_0,calc(100%-14px)_100%,0_100%)] ${
          tickerHidden ? "h-0 border-b-0" : "h-[42px]"
        }`}
      >
        <div aria-hidden className="ticker-texture pointer-events-none absolute inset-0" />
        <div aria-hidden className="ticker-belt pointer-events-none absolute inset-y-0 left-0 w-[calc(100%+24px)]" />
        <div className="absolute inset-0 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_30px,black_calc(100%_-_30px),transparent)]">
          <div className="animate-marquee flex h-full w-max items-center whitespace-nowrap font-black italic text-[11px] uppercase tracking-[0.14em] sm:text-[13px]">
            {[...tickerItems, ...tickerItems, ...tickerItems, ...tickerItems].map((item, idx) => {
              const Icon = TICKER_ICONS[idx % TICKER_ICONS.length];
              return (
                <span key={idx} className="flex items-center gap-6 px-6">
                  <span className="flex items-center gap-2.5">
                    <Icon size={13} strokeWidth={2.5} className="shrink-0 text-accent-primary" />
                    <span>
                      {(item as [string, boolean][]).map(([text, hot], segIdx) =>
                        hot ? (
                          <span key={segIdx} className="text-accent-primary">{text}</span>
                        ) : (
                          <span key={segIdx}>{text}</span>
                        )
                      )}
                    </span>
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <header className="bg-bg-primary border-b-4 border-white">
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
            </div>
          </div>

          {/* Mobile: Hamburger */}
          <MobileMenu />
        </div>
      </header>
    </div>
  );
}


