"use client";

import { useEffect, useRef } from "react";

/**
 * Seasonal snowfall overlay. Fixed canvas above page content but below the
 * expanded theater (z-1000), pointer-events none so it never blocks clicks.
 * Flakes are skipped inside any [data-snow-exclude] region — the watch
 * theater marks itself so snow never covers the player or the chat.
 */

const FLAKE_DENSITY = 9000; // px² per flake
const MIN_FLAKES = 36;
const MAX_FLAKES = 140;

type Flake = {
  x: number;
  y: number;
  r: number;
  speed: number;
  drift: number;
  phase: number;
  alpha: number;
};

function spawn(w: number, h: number, anywhere = false): Flake {
  return {
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : -8,
    r: 0.8 + Math.random() * 1.8,
    speed: 18 + Math.random() * 26, // px/s downward
    drift: 8 + Math.random() * 18, // px/s horizontal sway amplitude factor
    phase: Math.random() * Math.PI * 2,
    alpha: 0.35 + Math.random() * 0.55,
  };
}

export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let flakes: Flake[] = [];
    let raf = 0;
    let last = performance.now();
    let w = 0;
    let h = 0;
    let excludeEls: HTMLElement[] = [];
    let frames = 0;

    // The theater mounts/unmounts with navigation, so re-query periodically
    // instead of every frame; rects are still read fresh each frame.
    const refreshExclusions = () => {
      excludeEls = Array.from(document.querySelectorAll<HTMLElement>("[data-snow-exclude]"));
    };

    const excluded = () =>
      excludeEls
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.max(
        MIN_FLAKES,
        Math.min(MAX_FLAKES, Math.round((w * h) / FLAKE_DENSITY))
      );
      flakes = Array.from({ length: count }, () => spawn(w, h, true));
    };

    const insideExcluded = (x: number, y: number, rects: DOMRect[]) =>
      rects.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const t = now / 1000;
      if (++frames % 30 === 0) refreshExclusions();
      const rects = excluded();

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";

      for (const f of flakes) {
        f.y += f.speed * dt;
        f.x += Math.sin(t * 0.9 + f.phase) * f.drift * dt;
        if (f.y > h + 8 || f.x < -8 || f.x > w + 8) Object.assign(f, spawn(w, h));

        if (insideExcluded(f.x, f.y, rects)) continue;

        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      raf = requestAnimationFrame(tick);
    };

    refreshExclusions();
    resize();
    window.addEventListener("resize", resize);
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60]"
    />
  );
}
