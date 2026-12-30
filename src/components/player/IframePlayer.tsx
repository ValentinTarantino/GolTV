"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Maximize, X, Info } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import FootballLoader from "@/components/ui/FootballLoader";
import WarpGuide, { useWarpActive } from "@/components/ui/WarpGuide";
import { useIframeChannelBridge, type IframeChannelBridgeProps } from "./useIframeChannelBridge";

interface IframePlayerProps extends IframeChannelBridgeProps {
  url: string;
  title?: string;
  /** Called when the in-player fullscreen button is pressed. The watch page
   *  wires this to the theater's video-only fullscreen so it works on all
   *  devices (including iPhone) and hides the provider's white border. */
  onFullscreen?: () => void;
}

export default function IframePlayer(props: IframePlayerProps) {
  return <IframeSession key={props.url} {...props} />;
}

function IframeSession({ url, title, channel, onChannels, onFullscreen }: IframePlayerProps) {
  const { t } = useLanguage();
  const isPrimaryFeed = channel?.provider === "primary-feed";
  const isPlayerFive = channel?.provider === "player-five";
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [showTip, setShowTip] = useState(true);
  const [timedOut, setTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const warpActive = useWarpActive(hasError || timedOut || isPrimaryFeed);

  
  // Keep the provider's published URL intact. Rewriting every iframe through
  // our origin turns nested player pages into localhost frames, which Firefox
  // and some providers then reject. Only the two legacy exceptions need the
  // compatibility proxy.
  const getProxyUrl = (originalUrl: string) => {
    // Already an internal route (/api/frame, /api/proxy, /api/combat/frame,
    // /p4): the provider URL was sealed server-side, so there is nothing left
    // to wrap — and wrapping it again would break.
    if (originalUrl.startsWith("/api/") || originalUrl.startsWith("/p4/")) {
      return originalUrl;
    }
    // Already same-origin through the combat frame proxy — wrapping it again
    // in /api/proxy would fetch a relative path as a URL and break the frame.
    if (originalUrl.startsWith("/api/combat/frame/")) {
      return originalUrl;
    }
    const htmlProxyHosts = (process.env.NEXT_PUBLIC_HTML_PROXY_HOSTS ?? "")
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    if (htmlProxyHosts.some((host) => originalUrl.toLowerCase().includes(host))) {
      return `/api/proxy?url=${encodeURIComponent(originalUrl)}`;
    }
    return originalUrl;
  };
  
  const proxiedUrl = getProxyUrl(url);
  const frame = useIframeChannelBridge(proxiedUrl, { channel, onChannels }, attempt);

  // Preconnect to the provider origin before the iframe mounts — speeds up
  // the TLS handshake on slow mobile connections.
  useEffect(() => {
    if (isPrimaryFeed) return;
    try {
      const origin = new URL(proxiedUrl, window.location.href).origin;
      if (origin === window.location.origin) return;
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = origin;
      link.crossOrigin = "anonymous";
      document.head.appendChild(link);
      return () => link.remove();
    } catch { /* ignore malformed URLs */ }
  }, [isPrimaryFeed, proxiedUrl]);

  useEffect(() => {
    if (isPrimaryFeed) return;
    if (!isLoading) return;
    const timeout = 15000;
    const timer = setTimeout(() => {
      setIsLoading(false);
      setTimedOut(true);
    }, timeout);
    return () => clearTimeout(timer);
  }, [isPrimaryFeed, isLoading, attempt, proxiedUrl]);

  // Background recovery: while the error/timeout notice is up, remount the
  // frame every 20s — a recovered embed clears the notice on its own.
  useEffect(() => {
    if (isPrimaryFeed || (!timedOut && !hasError)) return;
    const id = setInterval(() => {
      setHasError(false);
      setTimedOut(false);
      setIsLoading(true);
      setAttempt((value) => value + 1);
    }, 20_000);
    return () => clearInterval(id);
  }, [isPrimaryFeed, timedOut, hasError]);

  const dismissTip = () => {
    setShowTip(false);
  };

  return (
    <>
      {showTip && (
        <div data-player-tip className="flex items-center justify-between gap-2 px-3 py-2 mb-2 bg-accent-secondary border-2 border-black shadow-brutal-sm">
          <div className="flex items-center gap-2 min-w-0">
            <Info size={14} strokeWidth={3} className="shrink-0 text-white" />
            <span className="text-xs sm:text-sm font-bold text-white truncate">
              {t.player.adBlockerTip}
            </span>
          </div>
          <button
            type="button"
            onClick={dismissTip}
            className="shrink-0 flex h-6 w-6 items-center justify-center text-white hover:text-black transition-colors"
          >
            <X size={14} strokeWidth={3} />
          </button>
        </div>
      )}

      {isPrimaryFeed && (
        <div className="relative w-full aspect-video bg-black overflow-hidden flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-center px-6">
            <AlertCircle size={40} className="text-accent-red" />
            <span className="text-sm font-medium text-text-primary">
              {warpActive ? t.player.warpErrorActive : t.player.warpError}
            </span>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <WarpGuide className="border-2 border-white bg-white px-3 py-1 text-xs font-black uppercase text-black" />
            </div>
          </div>
        </div>
      )}

      {!isPrimaryFeed && (timedOut || hasError) && (
        <div role="status" className="mb-2 flex flex-wrap items-center gap-3 border-2 border-white bg-black p-3 text-sm text-white">
          <span>{warpActive ? t.player.warpErrorActive : t.player.warpError}</span>
          <button type="button" className="border-2 border-white px-3 py-1" onClick={() => {
            setHasError(false);
            setTimedOut(false);
            setIsLoading(true);
            setAttempt((value) => value + 1);
          }}>{t.player.retry}</button>
          <WarpGuide className="border-2 border-white px-3 py-1 text-xs font-black uppercase" />
        </div>
      )}
      {!isPrimaryFeed && (
        <div className={`group relative w-full aspect-video bg-black overflow-hidden ${isPrimaryFeed || channel?.provider === "player-one" ? "" : "border-4 border-white player-plate"}`}>
        {!isPrimaryFeed && isLoading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/60 z-10">
            <div className="flex flex-col items-center gap-3">
              <FootballLoader size={56} />
              <span className="text-sm text-text-secondary">{t.player.loadingStream}</span>
            </div>
          </div>
        )}

        {!isPrimaryFeed && hasError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/80 z-20">
            <div className="pointer-events-auto flex flex-col items-center gap-3 text-center px-6">
              <AlertCircle size={40} className="text-accent-red" />
              <span className="text-sm font-medium text-text-primary">
                {warpActive ? t.player.warpErrorActive : t.player.warpError}
              </span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setHasError(false);
                    setIsLoading(true);
                    setAttempt((value) => value + 1);
                  }}
                  className="bg-accent-primary px-3 py-1.5 text-xs font-black uppercase text-black border-2 border-black"
                >
                  {t.player.retry}
                </button>
                <WarpGuide className="bg-white px-3 py-1.5 text-xs font-black uppercase text-black border-2 border-black" />
              </div>
            </div>
          </div>
        )}

        {title && !isPrimaryFeed && !isLoading && (
          <div className="pointer-events-none absolute top-0 left-0 right-0 p-3 z-10 bg-gradient-to-b from-black/60 to-transparent">
            <span className="text-xs font-medium text-white/90">{title}</span>
          </div>
        )}

        <iframe
          ref={frame}
          key={attempt}
          src={proxiedUrl}
          referrerPolicy={isPlayerFive ? "strict-origin-when-cross-origin" : "no-referrer"}
          className="w-full h-full border-0"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write; accelerometer; gyroscope; geolocation; microphone; camera"
          allowFullScreen
          onLoad={() => {
            if (!isPrimaryFeed) {
              setIsLoading(false);
              setTimedOut(false);
            }
          }}
          onError={() => {
            if (!isPrimaryFeed) {
              setIsLoading(false);
              setHasError(true);
            }
          }}
          title={title || "Stream"}
        />
        {/* Green square fullscreen button — covers the provider's own
            fullscreen button (bottom-right) and triggers the theater
            video-only mode which works on Android/iPhone and hides the
            provider's white border. */}
        <button
          type="button"
          onClick={() => onFullscreen?.()}
          aria-label="Fullscreen"
          className="absolute bottom-2 right-2 z-30 flex h-9 w-9 items-center justify-center rounded-md bg-accent-primary text-black shadow-brutal-sm transition-transform hover:scale-105 active:scale-95 sm:bottom-3 sm:right-3 sm:h-10 sm:w-10"
          id="iframe-player-fullscreen"
        >
          <Maximize size={18} strokeWidth={3} />
        </button>
        </div>
      )}
    </>
  );
}
