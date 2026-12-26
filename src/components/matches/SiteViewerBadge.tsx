"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useIsAdmin } from "@/hooks/useIsAdmin";

const COUNT_POLL_MS = 30_000;

/**
 * Site-wide presence counter (everyone on the site, any page). Admin-only.
 * Mirrors OnlineCounter's /api/presence read so the toolbar in theater
 * fullscreen can show it next to the per-match ViewerBadge.
 */
export default function SiteViewerBadge() {
  const { t } = useLanguage();
  const isAdmin = useIsAdmin();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!isAdmin) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hidden = false;

    const onVisibility = () => {
      hidden = document.hidden;
    };
    document.addEventListener("visibilitychange", onVisibility);

    const poll = async () => {
      if (hidden) {
        timer = setTimeout(poll, COUNT_POLL_MS);
        return;
      }
      try {
        const res = await fetch("/api/presence", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && typeof data.count === "number") setCount(data.count);
        }
      } catch {
        // transient network error — keep the last known count
      } finally {
        if (!cancelled) timer = setTimeout(poll, COUNT_POLL_MS);
      }
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isAdmin]);

  if (!isAdmin || count === null || count === 0) return null;

  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-black uppercase tracking-wider bg-black text-white border-2 border-white shadow-badge w-fit"
      title={t.watch.viewers}
    >
      <Users size={13} strokeWidth={3} />
      <span data-testid="site-viewer-count">{count}</span>
      <span className="hidden sm:inline">{t.watch.viewers}</span>
    </span>
  );
}
