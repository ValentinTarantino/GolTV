/** Fullscreen entry/exit shared by the in-page players.
 *
 * Mobile browsers give three different answers to "go fullscreen":
 *  - desktop / Android Chrome: `Element.requestFullscreen` — but the call
 *    still rejects inside WebViews (in-app browsers) and iframed pages
 *    without `allowfullscreen`,
 *  - iPhone Safari: element fullscreen does not exist at all; only the
 *    native video player does (`video.webkitEnterFullscreen`), and other
 *    iOS browsers (WKWebView) hide even that,
 *  - older WebKit / Android: the prefixed `webkitRequestFullscreen`.
 *
 * Every step treats "missing", "throws" and "rejects" as "try the next
 * one", so a single refused call can no longer strand the button.
 */

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => void | Promise<void>;
};

type NativeFullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
};

/** Element currently in fullscreen, standard or legacy WebKit flavour. */
export function activeFullscreenElement(): Element | null {
  const doc = document as FullscreenDoc;
  return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/** Leaves fullscreen if any flavour of it is active. Never throws. */
export function leaveFullscreen(): void {
  const doc = document as FullscreenDoc;
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => {});
  } else {
    doc.webkitExitFullscreen?.();
  }
}

/** iOS last resort: browsers that hide `webkitEnterFullscreen` (Chrome,
 *  Firefox, WKWebView) still hand playback to the native fullscreen player
 *  when `playsinline` is off. Restored when that fullscreen ends, or after
 *  a safety timeout if the event never fires. */
function enterFullscreenByDroppingPlaysInline(video: HTMLVideoElement): void {
  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isIOS) return;
  video.removeAttribute("playsinline");
  const restore = () => {
    video.setAttribute("playsinline", "");
    video.removeEventListener("webkitendfullscreen", restore);
  };
  video.addEventListener("webkitendfullscreen", restore);
  setTimeout(restore, 30_000);
  void video.play().catch(() => {});
}

/** Native video fullscreen — the only path iPhone Safari implements.
 *  It throws when the video has no data yet, so the failure falls
 *  through to the iOS hack above instead of dying in the handler. */
function enterNativeVideoFullscreen(video: HTMLVideoElement | null): void {
  if (!video) return;
  const nativeVideo = video as NativeFullscreenVideo;
  if (typeof nativeVideo.webkitEnterFullscreen === "function") {
    try {
      nativeVideo.webkitEnterFullscreen();
      return;
    } catch {
      // No metadata yet (or API hidden) — keep going.
    }
  }
  enterFullscreenByDroppingPlaysInline(video);
}

/** Tries one element-fullscreen entrypoint; missing, throwing or
 *  rejecting hands over to `onUnavailable`. A legacy synchronous
 *  `webkitRequestFullscreen` returns undefined — that counts as success. */
function tryElementFullscreen(container: HTMLElement, onUnavailable: () => void): void {
  const element = container as FullscreenElement;
  let enter: (() => void | Promise<void>) | undefined;
  if (typeof container.requestFullscreen === "function") {
    enter = container.requestFullscreen.bind(container);
  } else if (typeof element.webkitRequestFullscreen === "function") {
    enter = element.webkitRequestFullscreen.bind(element);
  }
  if (!enter) {
    onUnavailable();
    return;
  }
  let result: void | Promise<void>;
  try {
    result = enter();
  } catch {
    onUnavailable();
    return;
  }
  if (result && typeof (result as Promise<void>).catch === "function") {
    void (result as Promise<void>).catch(() => onUnavailable());
  }
}

/** Enters fullscreen for a player container, falling back across every
 *  API flavour the platform ships. The native video path runs last — it
 *  is the only one iPhone Safari implements. */
export function enterPlayerFullscreen(container: HTMLElement, video: HTMLVideoElement | null): void {
  tryElementFullscreen(container, () => enterNativeVideoFullscreen(video));
}

/** Fullscreen toggle for the in-page players: exit when some element is
 *  already fullscreen (ours or not), enter otherwise. */
export function togglePlayerFullscreen(container: HTMLElement, video: HTMLVideoElement | null): void {
  if (activeFullscreenElement()) {
    leaveFullscreen();
    return;
  }
  enterPlayerFullscreen(container, video);
}
