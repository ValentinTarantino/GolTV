"use client";

import { useState } from "react";
import { WifiOff, X } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import WarpGuide from "./WarpGuide";

/**
 * Popup on the watch page: if the stream shows a black screen or won't load,
 * Cloudflare 1.1.1.1 (a free DNS resolver) usually fixes it. Shows every time
 * a match page mounts — dismissed state is never persisted, so it reappears
 * on reloads and when navigating between matches.
 */
export default function NetworkModal() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(true);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="netmodal-title"
      onClick={() => setOpen(false)}
    >
      <div
        className="relative w-full max-w-sm border-4 border-black bg-bg-card p-5 text-center shadow-brutal sm:p-6"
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

        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center border-2 border-black bg-accent-primary shadow-brutal-sm">
          <WifiOff size={22} strokeWidth={2.5} className="text-black" />
        </div>

        <h2
          id="netmodal-title"
          className="mb-2 text-sm font-black uppercase tracking-tight text-white sm:text-base"
        >
          {t.watch.netModalTitle}
        </h2>
        <p className="mb-2 text-xs font-medium leading-relaxed text-text-muted sm:text-sm">
          {t.watch.netModalBody}
        </p>
        <p className="mb-4 border-2 border-accent-primary/60 bg-accent-primary/10 px-2 py-1.5 text-[10px] font-black uppercase tracking-wide text-accent-primary sm:text-[11px]">
          {t.watch.netModalSafe}
        </p>

        <div className="flex flex-col gap-2">
          <a
            href="https://one.one.one.one/"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="inline-flex w-full items-center justify-center border-[3px] border-black bg-accent-primary px-4 py-2.5 text-xs font-black uppercase text-black shadow-brutal transition-all hover:-translate-y-0.5 hover:shadow-brutal-hover"
          >
            {t.watch.netModalCta}
          </a>
          <WarpGuide className="inline-flex w-full items-center justify-center border-[3px] border-black bg-white px-4 py-2.5 text-xs font-black uppercase text-black shadow-brutal transition-all hover:-translate-y-0.5 hover:shadow-brutal-hover" />
        </div>
      </div>
    </div>
  );
}
