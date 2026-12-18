"use client";

import { useEffect, useRef, useState } from "react";

import { isFestiveSeason } from "@/lib/festive-season";

import "@/styles/new-year-festive.css";

const DISMISS_KEY = "octo-ny-dismiss-2026";

function SantaHat({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 56" aria-hidden>
      <path
        d="M8 38c6-18 18-30 32-32 2 10 6 18 14 24-10 2-20 4-34 2-4 0-8 2-12 6Z"
        fill="#c41e3a"
      />
      <path d="M6 38h40c2 6-2 12-10 12H16c-8 0-12-6-10-12Z" fill="#f4f1ea" />
      <circle cx="52" cy="28" r="7" fill="#f4f1ea" />
      <circle cx="10" cy="42" r="5" fill="#f4f1ea" />
    </svg>
  );
}

function Reindeer({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 64" aria-hidden>
      <path
        d="M22 40c2-10 10-16 20-16 6 0 10 2 14 6l6-10 4 8 8-6 2 8c8 2 14 8 16 16-8 2-18 2-28 0-2 6-6 10-12 12-8 2-16 0-22-6-4 4-10 6-16 4 2-6 4-12 8-16Z"
        fill="#5b3a29"
      />
      <path d="M34 18c-2-8 2-14 8-16 0 6-2 10-4 14M44 16c2-8 8-12 14-12-2 6-4 10-6 14" stroke="#5b3a29" strokeWidth="3" fill="none" strokeLinecap="round" />
      <circle cx="28" cy="34" r="2.2" fill="#f5b301" />
      <path d="M18 48c4 6 2 12-2 14M30 50c2 6 0 12-4 14M48 48c4 6 4 12 0 14M60 46c4 8 2 14-2 16" stroke="#5b3a29" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function NewYearOverlay() {
  const [active, setActive] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isFestiveSeason()) return;
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") {
        setDismissed(true);
        return;
      }
    } catch {
      /* ignore */
    }
    setActive(true);
  }, []);

  useEffect(() => {
    if (!active || dismissed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let w = 0;
    let h = 0;
    const flakes = Array.from({ length: reduceMotion ? 28 : 90 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 2.2,
      s: 0.15 + Math.random() * 0.55,
      drift: -0.15 + Math.random() * 0.3,
    }));

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (const f of flakes) {
        f.y += f.s * 0.35;
        f.x += f.drift * 0.35;
        if (f.y > 1.05) {
          f.y = -0.05;
          f.x = Math.random();
        }
        if (f.x < -0.05) f.x = 1.05;
        if (f.x > 1.05) f.x = -0.05;
        ctx.beginPath();
        ctx.arc(f.x * w, f.y * h, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = window.requestAnimationFrame(draw);
    };

    resize();
    draw();
    window.addEventListener("resize", resize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [active, dismissed]);

  if (!active || dismissed) return null;

  return (
    <div className="ny-root" aria-hidden>
      <canvas ref={canvasRef} className="ny-canvas" />
      <div className="ny-lights" />
      <SantaHat className="ny-hat" />
      <SantaHat className="ny-hat ny-hat-tr" />
      <p className="ny-banner">Mutlu yıllar · OCTO STUDIO</p>
      <div className="ny-reindeer-lane">
        <Reindeer className="ny-reindeer" />
        <Reindeer className="ny-reindeer is-b" />
      </div>
      <button
        type="button"
        className="ny-dismiss"
        onClick={() => {
          try {
            sessionStorage.setItem(DISMISS_KEY, "1");
          } catch {
            /* ignore */
          }
          setDismissed(true);
        }}
      >
        Karı kapat
      </button>
    </div>
  );
}
