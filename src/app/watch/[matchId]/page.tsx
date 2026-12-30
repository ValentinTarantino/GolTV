"use client";

import { useState, useEffect, use, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import RetryImage from "@/components/ui/RetryImage";
import Link from "next/link";
import { ArrowLeft, Maximize2, PictureInPicture2, Tv } from "lucide-react";
import VideoPlayer from "@/components/player/VideoPlayer";
import WatchTheater, { type WatchTheaterHandle } from "@/components/player/WatchTheater";
import ChannelSelector from "@/components/player/ChannelSelector";
import ChatBox from "@/components/chat/ChatBox";
import LiveBadge from "@/components/matches/LiveBadge";
import ViewerBadge from "@/components/matches/ViewerBadge";
import SiteViewerBadge from "@/components/matches/SiteViewerBadge";
import { withMatchParam } from "@/lib/viewer-id";
import { matchPlLeague } from "@/lib/constants";
import { PlayerSkeleton } from "@/components/ui/Skeleton";
import NetworkNotice from "@/components/ui/NetworkNotice";
import NetworkModal from "@/components/ui/NetworkModal";
import KickoffCountdown from "@/components/ui/KickoffCountdown";
import { isLive, isUpcoming, isViewable, isFinished } from "@/lib/utils";
import type { Match, Channel } from "@/lib/types";
import { useLanguage } from "@/contexts/LanguageContext";
import { translateLeague } from "@/i18n/dictionaries";

const EMPTY_SEARCH_PARAMS = new URLSearchParams();

function WatchPageInner({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const { matchId } = use(params);
  const searchParams = useSearchParams() ?? EMPTY_SEARCH_PARAMS;
  const { t, language } = useLanguage();
  const [match, setMatch] = useState<Match | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  // The theater owns fullscreen/native-Fullscreen-API state; this page only
  // renders the trigger next to "volver a partidos".
  const theaterRef = useRef<WatchTheaterHandle>(null);
  // Honor ?player=N in the URL (shared links / reloads) — anything else falls
  // back to the default player.
  const playerParam = searchParams.get("player");
  // Primera Nacional (Argentina) defaults to Reproductor 6 (mode "5", the
  // label visitors see) even when the link does not carry ?player= — the
  // fixture cards set it via _preferredPlayer, this covers shared/direct URLs.
  const leagueParam = (searchParams.get("league") ?? "").trim().toLowerCase();
  const isPrimeraNacional = /^(primera (b )?nacional|liga de reserva)$/.test(leagueParam);
  const [playerMode, setPlayerMode] = useState<"0" | "1" | "2" | "3" | "5" | "6" | "8">(
    playerParam === "0" || playerParam === "1" || playerParam === "2" || playerParam === "3" || playerParam === "5" || playerParam === "6" || playerParam === "8"
      ? playerParam
      : isPrimeraNacional
        ? "5"
        : "6"
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);

    const fetchMatch = async () => {
      setIsLoading(true);
      setLoadError(false);
      try {
        const sp = new URLSearchParams(searchParams.toString());
        sp.set("player", playerMode);
        if (retryAttempt > 0) sp.set("refresh", "1");
        const qs = sp.toString();
        const url = `/api/matches/${matchId}${qs ? `?${qs}` : ""}`;
        const res = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && !controller.signal.aborted) {
            if (data.match) {
              setMatch(data.match);
              setActiveChannel(data.match.channels[0] ?? null);
              // Liga Profesional defaults to Reproductor 0 even on links
              // without ?player= — the fixture card carries it via
              // _preferredPlayer, this covers shared/direct URLs. The league
              // name goes through the agenda classifier because provider
              // labels vary ("Liga Profesional 2026", etc.).
              const leagueId =
                data.match.league?.id ||
                matchPlLeague(data.match.league?.name ?? "")?.id ||
                0;
              if (!playerParam && leagueId === 128 && playerMode !== "0") {
                setPlayerMode("0");
              }
            } else {
              setLoadError(true);
            }
          }
        } else if (res.status !== 404) {
          if (!cancelled) setLoadError(true);
        }
      } catch {
        if (!cancelled && !controller.signal.aborted) setLoadError(true);
      } finally {
        clearTimeout(timeout);
        if (!cancelled) setIsLoading(false);
      }
    };

    fetchMatch();
    return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
  }, [matchId, searchParams, playerMode, retryAttempt]);

  // Player-zero streams can die mid-watch when the vault rotates to a bad
  // epoch or a CDN token expires: the player asks for this on fatal error
  // and we re-resolve the lineup with ?refresh=1, which bypasses the vault
  // cache so a fresh manifest/key set can reach the player in seconds.
  const refreshActiveChannel = () => {
    const sp = new URLSearchParams(searchParams.toString());
    sp.set("player", playerMode);
    sp.set("refresh", "1");
    fetch(`/api/matches/${matchId}?${sp.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const channels: Channel[] | undefined = data?.match?.channels;
        if (!channels?.length) return;
        setMatch((prev) => (prev ? { ...prev, channels } : prev));
        setActiveChannel((prev) =>
          prev ? channels.find((c) => c.id === prev.id) ?? prev : prev
        );
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!isLoading) {
      if (match) {
        document.title = `${match.homeTeam.name} vs ${match.awayTeam.name} - ${match.league.name} | GolTV`;
      } else {
        document.title = "GolTV";
      }
    } else {
      document.title = "GolTV";
    }
  }, [isLoading, match]);

  if (isLoading && !match) {
    return (
      <div className="mx-auto max-w-5xl px-3 sm:px-4 md:px-6 py-4 sm:py-6">
        <PlayerSkeleton />
      </div>
    );
  }

  if (!match && loadError) {
    return (
      <div className="mx-auto max-w-5xl px-3 sm:px-4 md:px-6 py-12 sm:py-20 text-center">
        <div className="text-4xl sm:text-5xl mb-3 sm:mb-4">📡</div>
        <h1 className="text-lg sm:text-xl font-bold text-text-primary">{t.watch.loadError}</h1>
        <p className="mt-2 text-sm text-text-muted">{t.watch.loadErrorDesc}</p>
        <button
          onClick={() => setRetryAttempt((a) => a + 1)}
          className="bg-accent-primary text-black font-black uppercase px-4 sm:px-5 py-2 sm:py-2.5 border-[3px] border-black shadow-btn transition-all hover:-translate-y-0.5 hover:-translate-x-0.5 hover:shadow-btn-primary-hover mt-4 sm:mt-6 inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm"
        >
          {t.watch.retryStream}
        </button>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="mx-auto max-w-5xl px-3 sm:px-4 md:px-6 py-12 sm:py-20 text-center">
        <div className="text-4xl sm:text-5xl mb-3 sm:mb-4">😕</div>
        <h1 className="text-lg sm:text-xl font-bold text-text-primary">{t.watch.notFound}</h1>
        <p className="mt-2 text-sm text-text-muted">{t.watch.notFoundDesc}</p>
        <Link
          href="/"
          className="bg-accent-primary text-black font-black uppercase px-4 sm:px-5 py-2 sm:py-2.5 border-[3px] border-black shadow-btn transition-all hover:-translate-y-0.5 hover:-translate-x-0.5 hover:shadow-btn-primary-hover mt-4 sm:mt-6 inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm"
        >
          <ArrowLeft size={14} strokeWidth={3} />
          {t.watch.backHome}
        </Link>
      </div>
    );
  }

  const live = isLive(match.status.short);
  const upcoming = isUpcoming(match.status.short);
  const viewable = isViewable(match.status.short, match.timestamp);
  const finished = isFinished(match.status.short);

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-4 md:px-6 py-4 sm:py-6" id="watch-page">
      <div className="mb-3 flex flex-wrap items-center gap-2 sm:mb-4">
        <Link
          href="/"
          className="inline-flex shrink-0 items-center gap-1.5 border-2 border-white bg-bg-card px-2.5 py-1 text-[10px] font-black uppercase text-white shadow-btn transition-all hover:-translate-y-0.5 hover:border-black hover:bg-accent-primary hover:text-black sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-xs"
          id="watch-back-btn"
        >
          <ArrowLeft size={12} strokeWidth={3} />
          {t.watch.backMatches}
        </Link>
      </div>

      <WatchTheater ref={theaterRef} externalFullscreenEntry title={`${match.homeTeam.name} vs ${match.awayTeam.name}`} chat={<ChatBox matchId={matchId} />}
        toolbarBadge={<><ViewerBadge matchId={matchId} active={live} /><SiteViewerBadge /></>}
        hideVideoOnlyExit={activeChannel?.kind === "iframe"}
        header={
          <div
            data-theater-hide
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-accent-primary border-3 sm:border-4 border-black p-3 sm:p-4 shadow-brutal-white"
            id="watch-league-header"
          >
            <div className="flex items-center gap-3 sm:gap-4">
              <div className={`relative isolate h-10 w-10 flex-shrink-0 border-2 border-black shadow-brutal-sm sm:h-12 sm:w-12 md:h-14 md:w-14 ${match.league.id === 9901 || match.league.id === 9902 || match.league.id === 268 || match.league.id === 57 || match.league.id === 1034 || match.league.id === 130 ? "bg-black" : "bg-white"}`}>
              {match.league.logo ? (
                <div className="absolute inset-1">
                  <RetryImage
                    src={match.league.logo}
                    alt={match.league.name}
                    fill
                    unoptimized
                    className="object-contain"
                    sizes="48px"
                  />
                </div>
              ) : (
                <div className="relative z-10 flex h-full w-full items-center justify-center text-base font-black text-accent-primary sm:text-lg">
                  ⚽
                </div>
              )}
              </div>
              <h2 className="text-base sm:text-xl md:text-2xl font-black text-black uppercase tracking-tight">
                {translateLeague(match.league.name, language)}
              </h2>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              <ViewerBadge matchId={matchId} active={live} />
              {live && <LiveBadge />}
            </div>
          </div>
        }>

          <div className="watch-theater-main animate-fade-in">
            <div data-theater-hide><NetworkNotice /></div>
            <div data-theater-hide className="mb-3 flex items-center justify-start gap-2 sm:mb-4" id="watch-fullscreen-entry">
              <button
                type="button"
                onClick={() => void theaterRef.current?.toggleFullscreen()}
                className="inline-flex items-center gap-1.5 border-2 border-accent-primary bg-accent-primary px-3 py-2 text-[10px] font-black uppercase text-black shadow-btn transition-all hover:-translate-y-0.5 hover:border-white hover:bg-white sm:gap-2 sm:px-4 sm:text-xs"
              >
                <Maximize2 size={14} strokeWidth={3} />
                {t.watch.fullscreenWithChat}
              </button>
              <button
                type="button"
                onClick={() => void theaterRef.current?.toggleVideoOnly()}
                className="inline-flex items-center gap-1.5 border-2 border-white bg-black px-3 py-2 text-[10px] font-black uppercase text-white transition-all hover:-translate-y-0.5 hover:border-accent-primary hover:text-accent-primary sm:gap-2 sm:px-4 sm:text-xs"
              >
                <PictureInPicture2 size={14} strokeWidth={3} />
                <span className="sm:hidden">{t.watch.fullscreenVideoShort}</span>
                <span className="hidden sm:inline">{t.watch.fullscreenVideo}</span>
              </button>
            </div>
            <div data-theater-hide className="mb-3 flex flex-wrap gap-2" id="player-mode-selector">
              {/* Display numbers are independent of the existing provider IDs. */}
              {([
                { mode: "0", label: t.player.playerZero },
                { mode: "1", label: t.player.playerZeroHalf },
                { mode: "6", label: t.player.playerTwoB },
                // Display order: P2 = grid source (mode "3"), P3 = old P2
                // (mode "8"), P4 = old P3 (mode "2").
                { mode: "3", label: t.player.playerSix },
                { mode: "8", label: t.player.playerTwo },
                { mode: "2", label: t.player.playerThree },
                { mode: "5", label: t.player.playerFive },
                // Player 4 stays reachable via ?player=4 but is hidden from the
                // selector; RBTV (mode "7") is hidden for the same reason —
                // its CDN/P2P delivery is unreliable.
              ] as const).map(({ mode, label }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    if (mode !== playerMode) {
                      setMatch((current) => current ? { ...current, channels: [] } : current);
                      setActiveChannel(null);
                      setPlayerMode(mode);
                    }
                  }}
                  className={`border-2 px-3 py-1.5 text-xs font-black uppercase transition-all ${
                    playerMode === mode
                      ? "border-black bg-accent-primary text-black shadow-btn"
                      : "border-white bg-bg-card text-white hover:border-accent-primary hover:text-accent-primary"
                  }`}
                  aria-pressed={playerMode === mode}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="watch-theater-playback">
            {isLoading ? <PlayerSkeleton /> : activeChannel ? (
              <VideoPlayer
                url={withMatchParam(activeChannel.url, matchId)}
                title={`${match.homeTeam.name} vs ${match.awayTeam.name}`}
                headers={activeChannel.headers}
                kind={activeChannel.kind}
                channel={activeChannel}
                clearKey={activeChannel.clearKey}
                clearKeys={activeChannel.clearKeys}
                onStreamRefresh={playerMode === "0" ? refreshActiveChannel : undefined}
                borderlessFullscreen={false}
                onFullscreen={() => void theaterRef.current?.toggleVideoOnly()}
              />
            ) : (
              <div className="relative w-full aspect-video bg-black overflow-hidden border-3 sm:border-4 border-white player-plate flex flex-col items-center justify-center gap-2 sm:gap-3 p-4 sm:p-6 text-center">
                {finished ? (
                  <>
                    <Tv size={32} strokeWidth={3} className="text-accent-secondary" />
                    <p className="text-base sm:text-lg font-black uppercase text-white">Partido Finalizado</p>
                    <p className="text-[10px] sm:text-xs text-text-muted max-w-xs sm:max-w-md">
                      Este partido terminó ({match.score.home ?? 0} - {match.score.away ?? 0}).
                      Las señales en directo se desactivan una vez finalizado el encuentro.
                    </p>
                  </>
                ) : playerMode === "2" && upcoming ? (
                  <>
                    <Tv size={24} strokeWidth={3} className="text-text-muted" />
                    <KickoffCountdown timestamp={match.timestamp} />
                  </>
                ) : upcoming && viewable ? (
                  <>
                    <Tv size={24} strokeWidth={3} className="text-accent-primary" />
                    <p className="text-xs sm:text-sm font-medium text-text-primary">{t.watch.previewAvailable}</p>
                    <p className="text-[10px] sm:text-xs text-text-muted">{t.watch.chooseChannelPreview}</p>
                  </>
                ) : upcoming ? (
                  <>
                    <Tv size={24} strokeWidth={3} className="text-text-muted" />
                    <p className="text-xs sm:text-sm text-text-muted">{t.watch.streamAvailableSoon}</p>
                  </>
                ) : (
                  <>
                    <Tv size={24} strokeWidth={3} className="text-accent-primary" />
                    <p className="text-xs sm:text-sm font-black uppercase text-white">{t.watch.noStreams}</p>
                    <p className="max-w-xs text-xs font-medium leading-relaxed text-gray-300 sm:max-w-md sm:text-sm">{t.watch.noStreamsDesc}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setRetryAttempt((value) => value + 1);
                      }}
                      className="mt-1.5 sm:mt-2 bg-accent-primary text-black font-black uppercase text-[10px] sm:text-xs px-3 sm:px-4 py-1.5 sm:py-2 border-2 border-black shadow-btn hover:-translate-y-0.5 transition-all"
                      id="watch-retry-stream"
                    >
                      {t.watch.retryStream}
                    </button>
                  </>
                )}
              </div>
            )}
            </div>
          </div>

          {match.channels.length > 0 && (
            <div data-theater-hide className="mt-4 sm:mt-5 animate-slide-up" style={{ animationDelay: "0.1s" }}>
              <ChannelSelector
                channels={match.channels}
                activeChannelId={activeChannel?.id ?? ""}
                onChannelChange={setActiveChannel}
              />
            </div>
          )}
      </WatchTheater>

      <NetworkModal key={matchId} />
    </div>
  );
}

export default function WatchPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
          <PlayerSkeleton />
        </div>
      }
    >
      <WatchPageInner params={params} />
    </Suspense>
  );
}
