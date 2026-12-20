"use client";

import { useEffect, useState } from "react";

const POLL_MS = 1_500;
// Docked DevTools shrink the viewport; ~160px covers the default pane widths.
const SIZE_THRESHOLD_PX = 160;
// With DevTools closed the `debugger` statement is a no-op; open, it pauses.
const DEBUGGER_THRESHOLD_MS = 120;

function devtoolsLooksOpen(): boolean {
  if (
    window.outerWidth - window.innerWidth > SIZE_THRESHOLD_PX ||
    window.outerHeight - window.innerHeight > SIZE_THRESHOLD_PX
  ) {
    return true;
  }
  const start = performance.now();
  // new Function keeps the `debugger` statement alive through minification —
  // a literal `debugger;` gets stripped from production bundles. If a CSP
  // ever blocks eval, detection falls back to the size heuristic alone.
  try {
    new Function("debugger")();
  } catch {
    // eval blocked
  }
  return performance.now() - start > DEBUGGER_THRESHOLD_MS;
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
 * Admins (valid /api/admin/session) are exempt.
 * This is deterrence, not a security boundary — the markup is still served.
 */
export default function DevToolsGuard() {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let isAdmin = false;

    // Phones/tablets can't open DevTools at all (remote inspect needs a
    // desktop + cable), so the guard only produces false positives there:
    // the on-screen keyboard and collapsing browser chrome shrink the
    // viewport enough to trip the size heuristic and blank the tab.
    if (window.matchMedia("(pointer: coarse)").matches) return;
    // Dev builds skip the guard entirely — it false-positives on embedded
    // browsers and devtools-on-dev is a feature, not a leak.
    if (process.env.NODE_ENV !== "production") return;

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

    // Fullscreen enter/exit animates the window chrome, so inner/outer
    // dimensions diverge for a moment and would false-positive the size
    // heuristic — blanking the tab right when the user leaves fullscreen.
    let fullscreenGraceUntil = 0;
    const onFullscreenChange = () => {
      fullscreenGraceUntil = performance.now() + 1_500;
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    // Safari still fires the prefixed event.
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);

    // The size/debugger heuristic must hold continuously before blanking:
    // fullscreen restore, window snapping and browser-chrome animations can
    // keep inner/outer diverged for a couple of seconds after the grace
    // window, and a single poll during that tail used to blank the tab.
    let suspectSince = 0;
    const SUSPICION_MS = 3_000;

    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const check = () => {
      if (document.fullscreenElement || doc.webkitFullscreenElement || performance.now() < fullscreenGraceUntil) {
        suspectSince = 0;
        return;
      }
      if (devtoolsLooksOpen()) {
        if (!suspectSince) suspectSince = performance.now();
        if (performance.now() - suspectSince < SUSPICION_MS) return;
        scrubDevToolsTraces();
        setBlocked(true);
        if (timer) clearInterval(timer);
        window.removeEventListener("resize", check);
        // Navigate the tab itself to about:blank — a fresh document means
        // the Network panel empties and there is no DOM left to inspect.
        // Plain href (not replace) keeps the user's page in history, so
        // Back returns to it and re-triggers the guard while DevTools is open.
        try {
          window.location.href = "about:blank";
        } catch {
          // overlay above still covers the page
        }
      } else {
        suspectSince = 0;
      }
    };

    fetch("/api/admin/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { isAdmin?: boolean }) => {
        isAdmin = data.isAdmin === true;
        if (cancelled || isAdmin) return;
        timer = setInterval(check, POLL_MS);
        // Docking/undocking DevTools fires resize — check immediately.
        window.addEventListener("resize", check);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("resize", check);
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
