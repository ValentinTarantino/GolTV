"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { AlertCircle, Check, Gauge, Maximize, Pause, Play, RefreshCw, Settings, Volume1, Volume2, VolumeX } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { fetchLiveEdgeWall } from "@/lib/live-edge";
import FootballLoader from "@/components/ui/FootballLoader";
import WarpGuide, { useWarpActive } from "@/components/ui/WarpGuide";
import { togglePlayerFullscreen } from "./fullscreen";

interface DashPlayerProps {
  url: string;
  title?: string;
  /** ClearKey of an encrypted channel; the browser decrypts CENC with it. */
  clearKey?: { kid: string; key: string } | null;
  /** Multi-KID ClearKey table for streams that rotate several key IDs. */
  clearKeys?: Record<string, string> | null;
  /**
   * Asks the page to re-resolve the stream server-side (fresh vault token).
   * Fired once per stream on fatal error, alongside the built-in retries.
   */
  onStreamRefresh?: () => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const VOLUME_STORAGE_KEY = "goltv-volume";

/** Saved volume (0..1). Without a stored value the player starts at full. */
function readSavedVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return 1;
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) return 1;
    return Math.min(1, Math.max(0, parsed));
  } catch {
    return 1;
  }
}

function saveVolume(volume: number): void {
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, volume.toFixed(2));
  } catch {
    /* ignore */
  }
}

function speedLabel(rate: number): string {
  return `${Number.isInteger(rate) ? rate : rate.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}×`;
}

/** Minimal shape of the Shaka player we drive, so the import stays dynamic. */
interface ShakaPlayer {
  attach: (mediaElement: HTMLMediaElement) => Promise<void>;
  load: (uri: string) => Promise<void>;
  destroy: () => Promise<void>;
  unload: () => Promise<void>;
  addEventListener: (name: string, listener: (event: { type: string }) => void) => void;
  getVariantTracks: () => DashVariantTrack[];
  selectVariantTrack: (track: DashVariantTrack, clearBuffer?: boolean) => void;
  setPlaybackRate?: (rate: number) => void;
  configure: {
    (config: Record<string, unknown>): void;
    (path: string, value: unknown): void;
  };
}

interface DashVariantTrack {
  id: number;
  height: number | null;
  bandwidth: number | null;
  active: boolean;
}

function qualityLabel(track: DashVariantTrack): string {
  if (track.height && track.height > 0) return `${track.height}p`;
  if (track.bandwidth && track.bandwidth > 0) return `${(track.bandwidth / 1_000_000).toFixed(1)} Mbps`;
  return `Calidad ${track.id}`;
}
/**
 * DASH player for the "Canales" section.
 *
 * The sports channels of the upstream catalog are MPEG-DASH manifests, so
 * hls.js cannot play them. Shaka Player handles the manifest, the segment
 * requests and the ABR; every request goes through the site relay, which is
 * why the manifest URL is a same-origin `/api/canales/stream` reference.
 */
export default function DashPlayer({ url, title, clearKey, clearKeys, onStreamRefresh }: DashPlayerProps) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<{
    destroy: () => Promise<void>;
    unload: () => Promise<void>;
    setPlaybackRate?: (rate: number) => void;
    configure?: {
      (config: Record<string, unknown>): void;
      (path: string, value: unknown): void;
    };
  } | null>(null);
  /**
   * Teardown of the previous channel. Destroying a Shaka player is async and
   * it detaches the media element when it finishes; if the next channel
   * attaches before that, the old detach leaves the new player without a
   * source. The next channel waits for this promise first.
   */
  const teardownRef = useRef<Promise<void> | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [retryToken, setRetryToken] = useState(0);
  // Live-edge manifest/segment fetches fail intermittently on this CDN; a
  // manual reload always fixes it, so the player retries by itself a few
  // times before giving up and showing the error screen.
  const autoRetriesRef = useRef(0);
  const autoRetryKeyRef = useRef("");
  // One server-side re-resolve per stream: if the vault rotated to a bad
  // epoch or the CDN token died, the refresh swaps in a fresh manifest and
  // the url change restarts this whole effect with a new retry budget.
  const streamRefreshKeyRef = useRef("");
  // Ref so the load effect always calls the latest callback without
  // retriggering on every parent render.
  const onStreamRefreshRef = useRef(onStreamRefresh);
  useEffect(() => {
    onStreamRefreshRef.current = onStreamRefresh;
  }, [onStreamRefresh]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [qualityTracks, setQualityTracks] = useState<DashVariantTrack[]>([]);
  const [autoQuality, setAutoQuality] = useState(true);
  const [selectedQualityId, setSelectedQualityId] = useState<number | null>(null);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [liveDelay, setLiveDelay] = useState<number | null>(null);
  const speedRef = useRef(playbackRate);
  const warpActive = useWarpActive(hasError);

  useEffect(() => {
    if (!showQualityMenu) return;
    const closeMenu = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setShowQualityMenu(false);
      }
    };
    document.addEventListener("mousedown", closeMenu);
    return () => document.removeEventListener("mousedown", closeMenu);
  }, [showQualityMenu]);

  useEffect(() => {
    if (!showSpeedMenu) return;
    const closeMenu = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setShowSpeedMenu(false);
      }
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowSpeedMenu(false);
    };
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", onEscape);
    };
  }, [showSpeedMenu]);

  useEffect(() => {
    const updateFullscreen = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", updateFullscreen);
    updateFullscreen();
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let instance: ShakaPlayer | null = null;
    let fatalHandled = false;

    // A new stream gets a fresh auto-retry budget; retries of the same
    // stream keep counting so a dead channel still ends on the error UI.
    const streamKey = `${url}|${clearKey?.kid ?? ""}|${clearKeys ? Object.keys(clearKeys).length : 0}`;
    if (autoRetryKeyRef.current !== streamKey) {
      autoRetryKeyRef.current = streamKey;
      autoRetriesRef.current = 0;
      streamRefreshKeyRef.current = "";
      // Speed is per-source: a different channel/reproductor always starts
      // at 1× (retries of the same stream keep the viewer's rate).
      speedRef.current = 1;
      setPlaybackRate(1);
    }

    const onFatal = () => {
      if (fatalHandled || cancelled) return;
      fatalHandled = true;
      if (streamRefreshKeyRef.current !== streamKey) {
        streamRefreshKeyRef.current = streamKey;
        onStreamRefreshRef.current?.();
      }
      if (autoRetriesRef.current < 3) {
        autoRetriesRef.current++;
        const delay = 1200 * autoRetriesRef.current;
        setTimeout(() => {
          if (!cancelled) setRetryToken((n) => n + 1);
        }, delay);
        return;
      }
      setHasError(true);
      setIsLoading(false);
    };

    setIsLoading(true);
    setHasError(false);
    setQualityTracks([]);
    setAutoQuality(true);
    setSelectedQualityId(null);
    setShowQualityMenu(false);

    (async () => {
      try {
        const shaka = (await import("shaka-player/dist/shaka-player.compiled.js")).default;
        if (cancelled) return;

        // The previous channel must be fully detached before this one attaches
        // to the same <video>, or its late detach kills this stream.
        const pending = teardownRef.current;
        teardownRef.current = null;
        if (pending) await pending.catch(() => {});

        if (cancelled) return;
        if (!shaka.Player.isBrowserSupported()) {
          setHasError(true);
          setIsLoading(false);
          return;
        }

        const player = new shaka.Player();
        instance = player as unknown as ShakaPlayer;
        playerRef.current = player as unknown as { destroy: () => Promise<void>; unload: () => Promise<void> };
        if (process.env.NODE_ENV === "development") {
          (window as unknown as { __dashPlayer?: unknown }).__dashPlayer = player;
        }
        // Mirrors the streaming config of the channel's own player: live
        // feeds need stall skipping and aggressive retries, otherwise the
        // decoder stalls on partial live-edge segments and shows corrupt
        // frames (purple/green blocks) until the next clean segment arrives.
        const RETRY = { maxAttempts: 5, baseDelay: 500, backoffFactor: 2, fuzzFactor: 0.5, timeout: 30000 };
        instance.configure({
          preferredAudio: [{ language: "es" }],
          preferredText: [{ language: "es" }],
          streaming: {
            bufferingGoal: 25,
            rebufferingGoal: 2,
            bufferBehind: 20,
            // Live-edge target: the megacable feeds run ~6s segments, so a
            // 12s target latency lands ~2 segments behind reality instead of
            // Shaka's default ~3. Playback rate adjusts gently to hold it and
            // panic mode jumps back if drift exceeds 20s.
            liveSync: {
              enabled: true,
              targetLatency: 12,
              targetLatencyTolerance: 2,
              maxPlaybackRate: 1.05,
              panicMode: true,
              panicThreshold: 20,
            },
            stallEnabled: true,
            stallThreshold: 1,
            stallSkip: 0.1,
            retryParameters: RETRY,
          },
          manifest: { retryParameters: RETRY },
          drm: { retryParameters: RETRY },
          abr: {
            enabled: true,
            switchInterval: 2,
          },
        });

        // The player document of the channel ships its ClearKey; with it the
        // browser decrypts the CENC segments without a license server. The
        // manifests only advertise Widevine/PlayReady UUIDs, so every license
        // key system is mapped onto ClearKey — the only CDM that can use the
        // shipped keys.
        const keyTable = { ...(clearKeys ?? {}), ...(clearKey ? { [clearKey.kid]: clearKey.key } : {}) };
        if (Object.keys(keyTable).length > 0) {
          instance.configure("drm.clearKeys", keyTable);
          instance.configure("drm.keySystemsMapping", {
            "urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed": "org.w3.clearkey",
            "urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95": "org.w3.clearkey",
            "com.apple.streamingkeydelivery": "org.w3.clearkey",
          });
        }

        // TEMP DEBUG: capture the exact headers Shaka puts on wire requests.
        try {
          const eng = (shaka as unknown as {
            net?: { NetworkingEngine?: { registerRequestFilter?: (f: (t: number, r: { uri: string; method: string; headers: unknown }) => unknown) => void } };
          }).net?.NetworkingEngine;
          eng?.registerRequestFilter?.((_type, request) => {
            try {
              const headers: Record<string, string> = {};
              const h = request.headers as { forEach?: (cb: (v: string, k: string) => void) => void } | undefined;
              h?.forEach?.((v, k) => { headers[k] = v; });
              void fetch("/api/eme-test", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ dbg: "req", uri: request.uri, method: request.method, headers }),
              }).catch(() => {});
            } catch {
              /* debug only */
            }
            return request;
          });
        } catch {
          /* debug only */
        }

        instance.addEventListener("error", (event: { type: string; detail?: unknown }) => {
          const detail =
            event.detail && typeof event.detail === "object"
              ? {
                  name: (event.detail as Error).name,
                  message: (event.detail as Error).message,
                  code: (event.detail as { code?: unknown }).code,
                  severity: (event.detail as { severity?: unknown }).severity,
                  category: (event.detail as { category?: unknown }).category,
                  data: (event.detail as { data?: unknown }).data,
                }
              : event.detail;
          console.warn("[canales] dash player error:", event.type, detail ?? event);
          onFatal();
        });

        // Shaka 5 only knows the media element once it is attached.
        await instance.attach(video);
        await instance.load(url);
        // The cleanup of an abandoned run owns the teardown; destroying here
        // as well would race with the next channel.
        if (cancelled) return;

        const tracks = instance.getVariantTracks().filter((track) => track.height || track.bandwidth);
        setQualityTracks(tracks);
        setSelectedQualityId(tracks.find((track) => track.active)?.id ?? null);
        instance.addEventListener("adaptation", () => {
          if (!cancelled) {
            setSelectedQualityId(instance?.getVariantTracks().find((track) => track.active)?.id ?? null);
          }
        });

        setIsLoading(false);
        autoRetriesRef.current = 0;
        // Restore the viewer's speed choice on the fresh player: Shaka's
        // liveSync would otherwise fight a manual rate, so it stays off
        // until the viewer returns to 1×.
        const rate = speedRef.current;
        video.playbackRate = rate;
        // Shaka restores playbackRate from defaultPlaybackRate on every
        // manifest update (live playlists refresh every few seconds), so a
        // manual speed has to live in both places or it snaps back to 1×.
        video.defaultPlaybackRate = rate;
        instance.setPlaybackRate?.(rate);
        instance.configure?.("streaming.liveSync.enabled", rate === 1);
        // Volume is a user preference and survives channel changes.
        video.volume = readSavedVolume();
        video.play().catch(() => {
          // Autoplay with sound is blocked until the user interacts: retry
          // muted so the channel still starts instead of staying black.
          video.muted = true;
          setIsMuted(true);
          video.play().catch(() => {});
        });
      } catch (error) {
        const detail =
          error && typeof error === "object"
            ? {
                name: (error as Error).name,
                message: (error as Error).message,
                code: (error as { code?: unknown }).code,
                severity: (error as { severity?: unknown }).severity,
                category: (error as { category?: unknown }).category,
                data: (error as { data?: unknown }).data,
              }
            : String(error);
        console.error("[canales] dash player failed:", detail, error);
        onFatal();
      }
    })();

    return () => {
      cancelled = true;
      const instance = playerRef.current;
      playerRef.current = null;
      if (instance) teardownRef.current = instance.destroy().catch(() => {});
    };
  }, [url, clearKey, clearKeys, retryToken]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    // iOS native video fullscreen fires these instead of fullscreenchange.
    const onNativeFullscreenStart = () => setIsFullscreen(true);
    const onNativeFullscreenEnd = () => setIsFullscreen(false);
    // The icon follows the element, including the automatic mute that waits
    // for autoplay.
    const onVolumeChange = () => {
      setIsMuted(video.muted || video.volume === 0);
      setVolume(video.volume);
    };

    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("volumechange", onVolumeChange);
    video.addEventListener("webkitbeginfullscreen", onNativeFullscreenStart);
    video.addEventListener("webkitendfullscreen", onNativeFullscreenEnd);
    // The attach already restored the saved volume, but this listener did
    // not exist yet; a synthetic event brings the slider in sync.
    video.dispatchEvent(new Event("volumechange"));

    return () => {
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("volumechange", onVolumeChange);
      video.removeEventListener("webkitbeginfullscreen", onNativeFullscreenStart);
      video.removeEventListener("webkitendfullscreen", onNativeFullscreenEnd);
    };
  }, []);

  useEffect(() => {
    if (!isPlaying) return;
    let timeout: NodeJS.Timeout;
    const hide = () => {
      timeout = setTimeout(() => setShowControls(false), 3000);
    };
    hide();
    return () => clearTimeout(timeout);
  }, [isPlaying, showControls]);

  // Background recovery: while the error screen is up, keep probing every
  // 20s — transient upstream drops heal on their own and the error used to
  // stick forever until a manual tap. A successful reload clears hasError
  // and this interval tears itself down.
  useEffect(() => {
    if (!hasError) return;
    const id = setInterval(() => {
      autoRetriesRef.current = 0;
      setRetryToken((n) => n + 1);
    }, 20_000);
    return () => clearInterval(id);
  }, [hasError]);

  // Glass-to-glass delay: the relay serves the same playlist the player
  // loaded, so its PDT wall-clock marks the newest available picture. The
  // playhead's distance to the seekable live edge adds the rest. Feeds
  // without PDT (DASH, VOD) simply never show the badge.
  useEffect(() => {
    // The badge is gated by isPlaying/hasError at render time, so the stale
    // value can simply be left alone here.
    if (!isPlaying || hasError) return;
    let cancelled = false;
    const tick = async () => {
      const video = videoRef.current;
      if (!video || video.paused) return;
      const edgeWall = await fetchLiveEdgeWall(url);
      if (cancelled) return;
      let behindEdge = 0;
      try {
        const seekable = video.seekable;
        if (seekable.length > 0) {
          behindEdge = Math.max(0, seekable.end(seekable.length - 1) - video.currentTime);
        }
      } catch {
        /* seekable can throw while the source is swapping */
      }
      // Seconds of playable media ahead of the playhead. seekable.end runs
      // far ahead of the real buffer on live streams, so the buffer end is
      // the only honest distance to the wall.
      let bufferedAhead: number | null = null;
      try {
        const buffered = video.buffered;
        if (buffered.length > 0) {
          bufferedAhead = Math.max(0, buffered.end(buffered.length - 1) - video.currentTime);
        }
      } catch {
        /* buffered can throw while the source is swapping */
      }
      // PDT feeds get the true glass-to-glass delay; feeds without PDT fall
      // back to the playhead's distance behind the seekable live edge.
      const delay = edgeWall === null
        ? (video.seekable.length > 0 ? Math.round(behindEdge) : null)
        : Math.round(Math.max(0, (Date.now() - edgeWall) / 1000) + behindEdge);
      if (delay === null) {
        setLiveDelay(null);
        return;
      }
      setLiveDelay(delay);
      // A catch-up speed only exists to close the gap: the viewer wants the
      // rate to brake while ~5s of downloaded media still remain ahead, so
      // it returns to 1× (and liveSync back on) before touching the wall.
      if (bufferedAhead !== null && bufferedAhead <= 5 && speedRef.current > 1) {
        speedRef.current = 1;
        setPlaybackRate(1);
        video.playbackRate = 1;
        video.defaultPlaybackRate = 1;
        const player = playerRef.current;
        player?.setPlaybackRate?.(1);
        player?.configure?.("streaming.liveSync.enabled", true);
      }
    };
    void tick();
    // Every tick is a full playlist fetch (plus the variant one level down),
    // and the relay's edge TTL on /api/hls is shorter than this interval — so
    // a 3s tick was an origin round-trip on every single tick, per DASH viewer.
    // 10s keeps the badge honest (it only moves a few seconds at a time) while
    // cutting that traffic by two thirds.
    const id = setInterval(() => void tick(), 10_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [url, isPlaying, hasError]);

  const manualRetry = useCallback(() => {
    autoRetriesRef.current = 0;
    setRetryToken((n) => n + 1);
  }, []);

  const selectSpeed = useCallback((rate: number) => {
    speedRef.current = rate;
    setPlaybackRate(rate);
    const video = videoRef.current;
    if (video) {
      video.playbackRate = rate;
      video.defaultPlaybackRate = rate;
    }
    const player = playerRef.current;
    player?.setPlaybackRate?.(rate);
    // Shaka's liveSync continuously rewrites playbackRate to hold its target
    // latency — it would erase a manual speed. Off while the viewer chose
    // another rate; back on at 1×.
    player?.configure?.("streaming.liveSync.enabled", rate === 1);
    setShowSpeedMenu(false);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play();
    } else {
      video.pause();
    }
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    // Coming back from a full drop to zero restores a usable level, otherwise
    // unmuting would leave the picture silent.
    if (video.muted && video.volume === 0) {
      video.volume = 0.5;
      saveVolume(0.5);
    }
    video.muted = !video.muted;
    setIsMuted(video.muted || video.volume === 0);
  }, []);

  const handleVolumeChange = useCallback((percent: number) => {
    const video = videoRef.current;
    if (!video) return;
    const next = Math.min(1, Math.max(0, percent / 100));
    video.volume = next;
    // Dragging all the way down is the same as muting; any move above zero
    // also lifts a mute the browser applied for autoplay.
    video.muted = next === 0;
    setIsMuted(next === 0);
    setVolume(next);
    saveVolume(next);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    // Same shared chain as VideoPlayer: a refused element-fullscreen call
    // used to return here without any fallback, which left iPhone (native
    // video only) and Android WebViews with a dead button.
    togglePlayerFullscreen(container, videoRef.current);
  }, []);

  const selectQuality = useCallback((track: DashVariantTrack | null) => {
    const player = playerRef.current as (ShakaPlayer & { getVariantTracks: () => DashVariantTrack[] }) | null;
    if (!player) return;

    if (!track) {
      player.configure("abr.enabled", true);
      setAutoQuality(true);
      setSelectedQualityId(player.getVariantTracks().find((item) => item.active)?.id ?? null);
    } else {
      player.configure("abr.enabled", false);
      player.selectVariantTrack(track, true);
      setAutoQuality(false);
      setSelectedQualityId(track.id);
    }
    setShowQualityMenu(false);
  }, []);

  const volumePercent = Math.round(volume * 100);
  const VolumeIcon = isMuted || volumePercent === 0 ? VolumeX : volumePercent < 50 ? Volume1 : Volume2;

  return (
    <div
      ref={containerRef}
      className={`relative w-full aspect-video overflow-hidden bg-black group cursor-pointer ${
        isFullscreen ? "border-0 shadow-none" : "border-3 sm:border-4 border-white player-plate"
      }`}
      onMouseMove={() => setShowControls(true)}
      onPointerDown={() => setShowControls(true)}
      onClick={togglePlay}
      id="dash-player"
    >
      <video ref={videoRef} className="w-full h-full" playsInline autoPlay />

      <button
        onClick={(e) => {
          e.stopPropagation();
          manualRetry();
        }}
        className="absolute top-2 right-2 sm:top-3 sm:right-3 z-20 flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg bg-black/50 text-white/90 transition-colors hover:bg-white/20"
        id="dash-reload"
        title={t.player.reload}
      >
        <RefreshCw size={14} strokeWidth={3} />
      </button>

      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60">
          <div className="flex flex-col items-center gap-2 sm:gap-3">
            <FootballLoader size={48} />
            <span className="text-xs sm:text-sm text-text-secondary">{t.player.loadingStream}</span>
          </div>
        </div>
      )}

      {hasError && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 z-10">
          <div className="flex flex-col items-center gap-2 sm:gap-3 text-center px-4 sm:px-6">
            <AlertCircle size={32} strokeWidth={3} className="text-accent-red" />
            <span className="text-xs sm:text-sm font-medium text-text-primary">
              {warpActive ? t.player.warpErrorActive : t.player.warpError}
            </span>
            <div className="mt-1.5 sm:mt-2 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  manualRetry();
                }}
                className="bg-accent-primary text-black font-black uppercase text-[10px] sm:text-xs px-3 sm:px-4 py-1.5 sm:py-2 border-2 border-black shadow-btn hover:-translate-y-0.5 transition-all"
                id="dash-retry-btn"
              >
                {t.player.retry}
              </button>
              <WarpGuide className="bg-white text-black font-black uppercase text-[10px] sm:text-xs px-3 sm:px-4 py-1.5 sm:py-2 border-2 border-black shadow-btn hover:-translate-y-0.5 transition-all" />
            </div>
          </div>
        </div>
      )}

      <div
        className={`absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 transition-opacity duration-300 ${
          showControls || !isPlaying ? "opacity-100" : "opacity-0"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="absolute top-0 left-0 right-0 p-2 sm:p-4">
          <span className="text-xs sm:text-sm font-medium text-white/90">{title ?? ""}</span>
        </div>

        {!isPlaying && !isLoading && !hasError && (
          <button
            onClick={togglePlay}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex h-12 w-12 sm:h-16 sm:w-16 items-center justify-center rounded-full bg-accent-primary/90 text-black transition-all hover:scale-110 hover:bg-accent-primary"
            id="dash-play-btn"
          >
            <Play size={20} strokeWidth={3} className="ml-1" />
          </button>
        )}

        <div className="absolute bottom-0 left-0 right-0 flex items-center justify-between p-2 sm:p-3 md:p-4">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              onClick={togglePlay}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/10"
              id="dash-toggle-play"
            >
              {isPlaying ? <Pause size={14} strokeWidth={3} /> : <Play size={14} strokeWidth={3} />}
            </button>
            <button
              onClick={toggleMute}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/10"
              id="dash-toggle-mute"
              aria-label={isMuted ? t.player.unmute : t.player.mute}
              title={isMuted ? t.player.unmute : t.player.mute}
            >
              <VolumeIcon size={14} strokeWidth={3} />
            </button>

            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={volumePercent}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="volume-slider ml-0.5"
              style={{ "--volume-fill": `${volumePercent}%` } as CSSProperties}
              id="dash-volume"
              aria-label={t.player.volume}
              title={`${t.player.volume}: ${volumePercent}%`}
            />

            {isPlaying && (
              <div className="ml-1 sm:ml-2 flex items-center gap-1 sm:gap-1.5">
                <span className="h-1.5 w-1.5 sm:h-2 sm:w-2 rounded-full bg-accent-red animate-pulse" />
                <span className="text-[10px] sm:text-xs font-semibold text-white/80">{t.player.live}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setShowSpeedMenu((visible) => !visible);
                }}
                className="flex h-7 min-w-7 items-center justify-center gap-1 rounded-lg px-1 text-white/90 transition-colors hover:bg-white/10 sm:h-8 sm:min-w-8"
                id="dash-speed-btn"
                title={t.player.speed}
                aria-label={`${t.player.speed}: ${speedLabel(playbackRate)}`}
                aria-expanded={showSpeedMenu}
              >
                <Gauge size={14} strokeWidth={3} />
                <span className="hidden text-[10px] font-black uppercase sm:inline">{speedLabel(playbackRate)}</span>
              </button>

              {showSpeedMenu && (
                <div
                  className="absolute bottom-full right-0 mb-2 w-28 bg-black/95 border-2 border-white shadow-brutal z-30 py-1"
                  id="dash-speed-menu"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="border-b border-white/20 px-3 py-1 text-[10px] font-black uppercase text-white/50">
                    {t.player.speed}
                  </div>
                  {SPEEDS.map((rate) => {
                    const isActive = playbackRate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => selectSpeed(rate)}
                        className={`w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase transition-colors hover:bg-white/10 ${
                          isActive ? "text-accent-primary" : "text-white"
                        }`}
                        id={`dash-speed-${rate}`}
                      >
                        <span>{speedLabel(rate)}</span>
                        {isActive && <Check size={12} strokeWidth={3} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {liveDelay !== null && isPlaying && !hasError && (
              <span
                className="text-[10px] sm:text-xs font-bold text-white/70 tabular-nums"
                title={t.player.delay}
                id="dash-live-delay"
              >
                {liveDelay}s
              </span>
            )}
            {qualityTracks.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setShowQualityMenu((visible) => !visible);
                  }}
                  className="flex h-7 min-w-7 items-center justify-center gap-1 rounded-lg px-1 text-white/90 transition-colors hover:bg-white/10 sm:h-8 sm:min-w-8"
                  id="dash-quality-btn"
                  title={t.player.quality}
                  aria-expanded={showQualityMenu}
                >
                  <Settings size={14} strokeWidth={3} />
                  <span className="hidden text-[10px] font-black uppercase sm:inline">
                    {autoQuality ? t.player.autoQuality : qualityLabel(qualityTracks.find((track) => track.id === selectedQualityId) ?? qualityTracks[0])}
                  </span>
                </button>

                {showQualityMenu && (
                  <div className="absolute bottom-full right-0 z-30 mb-2 w-36 border-2 border-white bg-black/95 py-1 shadow-brutal" onClick={(event) => event.stopPropagation()}>
                    <div className="border-b border-white/20 px-3 py-1 text-[10px] font-black uppercase text-white/50">{t.player.quality}</div>
                    <button type="button" onClick={() => selectQuality(null)} className={`flex w-full items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase transition-colors hover:bg-white/10 ${autoQuality ? "text-accent-primary" : "text-white"}`}>
                      <span>{t.player.autoQuality}</span>
                      {autoQuality && <Check size={12} strokeWidth={3} />}
                    </button>
                    {[...qualityTracks].sort((a, b) => (b.height ?? 0) - (a.height ?? 0)).map((track) => {
                      const active = !autoQuality && selectedQualityId === track.id;
                      return (
                        <button key={track.id} type="button" onClick={() => selectQuality(track)} className={`flex w-full items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase transition-colors hover:bg-white/10 ${active ? "text-accent-primary" : "text-white"}`}>
                          <span>{qualityLabel(track)}</span>
                          {active && <Check size={12} strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            <button
              onClick={toggleFullscreen}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/10"
              id="dash-fullscreen"
            >
              <Maximize size={14} strokeWidth={3} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
