"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, Download, X } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";

/**
 * Whether Cloudflare WARP (1.1.1.1) is connected right now. Cloudflare's own
 * trace endpoint reports `warp=on|off`; when the check fails we answer
 * `false` so error screens keep the default install message. Probed lazily —
 * only when `enabled` flips true (i.e. an error screen is showing).
 */
export function useWarpActive(enabled: boolean): boolean {
  const [active, setActive] = useState(false);
  const [probed, setProbed] = useState(false);

  // Reset when the probe gets disabled: adjusting state during render is
  // the sanctioned pattern for state that must follow a prop.
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (wasEnabled !== enabled) {
    setWasEnabled(enabled);
    if (!enabled) {
      setActive(false);
      setProbed(false);
    }
  }

  useEffect(() => {
    if (!enabled || probed || typeof fetch !== "function") return;
    let cancelled = false;
    // 1.1.1.1's trace answers ACAO:* (engage.cloudflareclient.com does not)
    // and reports warp=on only for requests that left through the WARP
    // tunnel, so the browser sees its own connection state.
    fetch("https://1.1.1.1/cdn-cgi/trace", {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    })
      .then((res) => (res.ok ? res.text() : ""))
      .then((body) => {
        if (!cancelled) setActive(/warp=on/.test(body));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setProbed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, probed]);

  return active;
}

/**
 * "Guía" button + install card for Cloudflare 1.1.1.1. Used on player error
 * screens and on the network warning banners: many streams are geo/IP
 * blocked upstream, and 1.1.1.1 (WARP) usually restores them instantly.
 * The card renders through a portal so player containers with transforms or
 * overflow can never clip or bury it under the channel selector.
 */
export default function WarpGuide({ className = "" }: { className?: string }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={className}
      >
        <BookOpen size={12} strokeWidth={3} className="inline-block -mt-0.5 mr-1" />
        {t.player.warpGuide}
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="warpguide-title"
            onClick={() => setOpen(false)}
          >
            <div
              className="relative w-full max-w-sm border-4 border-black bg-bg-card p-5 text-left shadow-brutal sm:p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="absolute right-2 top-2 border-2 border-black bg-white p-1 text-black transition-colors hover:bg-accent-primary"
              >
                <X size={14} strokeWidth={3} />
              </button>

              <h2
                id="warpguide-title"
                className="mb-3 text-sm font-black uppercase tracking-tight text-white sm:text-base"
              >
                {t.player.warpGuideTitle}
              </h2>

              <ol className="mb-3 flex flex-col gap-2">
                <li className="border-2 border-black bg-white/5 p-2.5 text-xs font-bold leading-relaxed text-white sm:text-sm">
                  {t.player.warpStep1}
                </li>
                <li className="border-2 border-black bg-white/5 p-2.5 text-xs font-bold leading-relaxed text-white sm:text-sm">
                  {t.player.warpStep2}
                </li>
              </ol>

              <p className="mb-4 border-2 border-accent-primary/60 bg-accent-primary/10 px-2 py-1.5 text-[10px] font-black uppercase tracking-wide text-accent-primary sm:text-[11px]">
                {t.player.warpExtra}
              </p>

              <a
                href="https://one.one.one.one/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
                className="inline-flex w-full items-center justify-center gap-1.5 border-[3px] border-black bg-accent-primary px-4 py-2.5 text-xs font-black uppercase text-black shadow-brutal transition-all hover:-translate-y-0.5 hover:shadow-brutal-hover"
              >
                <Download size={14} strokeWidth={3} />
                {t.player.warpDownload}
              </a>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
