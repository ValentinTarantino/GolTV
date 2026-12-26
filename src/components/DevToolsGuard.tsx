"use client";

import { useEffect, useState } from "react";

const POLL_MS = 400;
// A pause at our own `debugger` statement only happens while a debugger is
// attached, so it blanks straight away — no confirmation window. The two
// performance.now() readings sit microseconds apart, so a long task would
// have to land inside that tiny window to fake a pause.
const DEBUGGER_THRESHOLD_MS = 120;
// The size signal is *relative*: it only fires once the viewport shrinks more
// than this against the smallest layout seen so far (i.e. the window with
// DevTools closed). Absolute thresholds were the source of the old false
// positives — browser chrome, page zoom and window scaling all shift
// outer/inner divergence by themselves.
const SIZE_DELTA_PX = 120;
// Docking DevTools fires `resize`, so the fast confirmation below is what the
// visitor actually experiences: still long enough to ride out a single
// animation frame, short enough to feel instant. The longer window only
// applies to size changes observed by the plain poll.
const RESIZE_CONFIRM_MS = 150;
const RESIZE_WINDOW_MS = 1_000;
const SIZE_CONFIRM_MS = 600;
// Time to rebuild the DevTools-closed baseline after a zoom/scale change.
const SIZE_RECALIBRATION_MS = 1_500;
const FULLSCREEN_GRACE_MS = 1_500;
// Give /api/admin/session time to answer before the first probe: an admin
// that loads the page with DevTools already open must be exempted first.
const STARTUP_GRACE_MS = 1_500;
const SESSION_RETRY_MS = [1_000, 3_000, 7_000];

// Built through `new Function` so minification can't strip the statement
// (SWC drops a literal `debugger;` from production bundles).
let debuggerProbe: (() => void) | null = null;
let evalBlocked = false;

function debuggerPauseMs(): number {
  try {
    if (!debuggerProbe && !evalBlocked) debuggerProbe = new Function("debugger") as () => void;
  } catch {
    // CSP without 'unsafe-eval': fall back to the size signal alone.
    evalBlocked = true;
    return 0;
  }
  if (!debuggerProbe) return 0;
  const start = performance.now();
  try {
    debuggerProbe();
  } catch {
    return 0;
  }
  return performance.now() - start;
}

/**
 * Wipes what the curious visitor can see in their own DevTools.
 * Only touches that browser tab: console output and resource timings.
 * The Network panel itself is browser-owned and cannot be cleared from JS.
 */
function scrubDevToolsTraces() {
  try {
    console.clear();
    performance.clearResourceTimings?.();
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      console[level] = () => {};
    }
  } catch {
    // best effort only
  }
}

/**
 * Blanks regular visitors who open DevTools: swallows F12 and the classic
 * DevTools shortcuts, scrubs console/resource traces, covers the page, then
 * navigates the tab to about:blank so the Network panel empties too.
 * Admins (valid /api/admin/session) are exempt, and the guard is armed even
 * when that request fails — a flaky session check must not disable it.
 * This is deterrence, not a security boundary — the markup is still served.
 */
export default function DevToolsGuard() {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    // Jest/jsdom: no DevTools and no meaningful window metrics.
    if (process.env.NODE_ENV === "test") return;

    let cancelled = false;
    let stopped = false;
    let isAdmin = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    const startedAt = performance.now();
    let probeGuardUntil = startedAt + STARTUP_GRACE_MS;
    let fullscreenGraceUntil = 0;
    let lastResizeAt = 0;
    let suspectsSince = 0;

    // Smallest divergence seen = the layout with DevTools closed; the size
    // signal only fires when the current one exceeds it. Seeded at mount so
    // the signal is usable immediately instead of after a calibration delay.
    let baseWidthDelta = window.outerWidth - window.innerWidth;
    let baseHeightDelta = window.outerHeight - window.innerHeight;
    let baseDpr = window.devicePixelRatio;
    let sizeReadyAt = startedAt;

    // Phones/tablets can't open DevTools on-device and their collapsing URL
    // bar shifts the viewport constantly, so they skip the size signal and
    // rely on the debugger probe + shortcut blocking — which still catch USB /
    // remote debugging, the only way to inspect them.
    const useSizeSignal =
      typeof window.matchMedia === "function"
        ? !window.matchMedia("(pointer: coarse)").matches
        : true;

    const blank = () => {
      if (stopped) return;
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = null;
      scrubDevToolsTraces();
      setBlocked(true);
      // Navigate the tab itself to about:blank — a fresh document means the
      // Network panel empties and there is no DOM left to inspect.
      // Plain href (not replace) keeps the user's page in history, so Back
      // returns to it and re-trigger the guard while DevTools is open.
      try {
        window.location.href = "about:blank";
      } catch {
        // overlay above still covers the page
      }
    };

    const doc = document as Document & { webkitFullscreenElement?: Element | null };

    const check = () => {
      if (stopped || cancelled || isAdmin) return;
      const now = performance.now();
      const inFullscreen = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      // Fullscreen enter/exit animates the window chrome and a hidden tab
      // reports stale dimensions — none of it is trustworthy input.
      const chromeChanging = inFullscreen || now < fullscreenGraceUntil || document.hidden;

      // Page zoom and monitor scaling move devicePixelRatio, which makes the
      // recorded baseline meaningless: rebuild it before trusting the size
      // signal again (the probe keeps working meanwhile).
      const dpr = window.devicePixelRatio;
      if (dpr !== baseDpr) {
        baseDpr = dpr;
        baseWidthDelta = window.outerWidth - window.innerWidth;
        baseHeightDelta = window.outerHeight - window.innerHeight;
        sizeReadyAt = now + SIZE_RECALIBRATION_MS;
      }

      if (!chromeChanging) {
        const widthDelta = window.outerWidth - window.innerWidth;
        const heightDelta = window.outerHeight - window.innerHeight;
        if (widthDelta < baseWidthDelta) baseWidthDelta = widthDelta;
        if (heightDelta < baseHeightDelta) baseHeightDelta = heightDelta;
      }

      if (chromeChanging || now < probeGuardUntil) {
        suspectsSince = 0;
        return;
      }

      // Size FIRST, and it must beat the probe: docking DevTools is a pure
      // geometry change, while the `debugger` probe pauses the page — which
      // is exactly what the visitor must not get to look at.
      const sizeSuspect =
        useSizeSignal &&
        now >= sizeReadyAt &&
        (window.outerWidth - window.innerWidth - baseWidthDelta > SIZE_DELTA_PX ||
          window.outerHeight - window.innerHeight - baseHeightDelta > SIZE_DELTA_PX);

      if (sizeSuspect) {
        if (!suspectsSince) suspectsSince = now;
        const confirmedAfter =
          now - lastResizeAt <= RESIZE_WINDOW_MS ? RESIZE_CONFIRM_MS : SIZE_CONFIRM_MS;
        // Pending blank: skip the probe on purpose so it never pauses.
        if (now - suspectsSince >= confirmedAfter) blank();
        return;
      }
      suspectsSince = 0;

      if (debuggerPauseMs() >= DEBUGGER_THRESHOLD_MS) blank();
    };

    // Swallow the usual DevTools shortcuts for regular visitors. Admins keep
    // them — the flag flips once /api/admin/session resolves.
    const onKeyDown = (e: KeyboardEvent) => {
      if (isAdmin) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const isDevToolsShortcut =
        e.key === "F12" ||
        (mod && e.shiftKey && (key === "i" || key === "j" || key === "c")) ||
        (mod && key === "u");
      if (isDevToolsShortcut) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);

    const onFullscreenChange = () => {
      fullscreenGraceUntil = performance.now() + FULLSCREEN_GRACE_MS;
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    // Safari still fires the prefixed event.
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);

    // Docking/undocking DevTools fires resize — check right away and re-check
    // the moment the fast confirmation window elapses, so "Inspect" blanks in
    // ~150ms instead of waiting for the next poll.
    const onResize = () => {
      lastResizeAt = performance.now();
      check();
      if (suspectsSince && !stopped) {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          check();
        }, RESIZE_CONFIRM_MS + 20);
      }
    };
    window.addEventListener("resize", onResize);

    // Armed by default: a visitor must be protected even if the session check
    // below never comes back. An admin only needs it to succeed once.
    const fetchSession = (attempt: number) => {
      if (cancelled || stopped) return;
      fetch("/api/admin/session", { cache: "no-store" })
        .then((res) => res.json())
        .then((data: { isAdmin?: boolean }) => {
          if (cancelled || stopped) return;
          if (data.isAdmin === true) {
            isAdmin = true;
            return;
          }
          // Regular visitor: protection stays on, detection just starts now
          // instead of waiting out the whole startup grace.
          probeGuardUntil = Math.min(probeGuardUntil, performance.now() + 300);
        })
        .catch(() => {
          if (cancelled || stopped || attempt >= SESSION_RETRY_MS.length) return;
          retryTimer = setTimeout(
            () => fetchSession(attempt + 1),
            SESSION_RETRY_MS[attempt]
          );
        });
    };
    fetchSession(0);

    timer = setInterval(check, POLL_MS);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (retryTimer) clearTimeout(retryTimer);
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
    };
  }, []);

  // While the page is blanked, keep wiping anything the browser logs natively.
  useEffect(() => {
    if (!blocked) return;
    const wipe = setInterval(() => console.clear(), 2_000);
    return () => clearInterval(wipe);
  }, [blocked]);

  if (!blocked) return null;
  return <div className="fixed inset-0 z-[2147483647] bg-white" aria-hidden="true" />;
}
