"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

const MAX_SHIFT = 6;

export function AdminPanorama() {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!finePointer || reduceMotion) return;

    let frame = 0;
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;

    const onMove = (event: PointerEvent) => {
      const x = (event.clientX / window.innerWidth - 0.5) * 2;
      const y = (event.clientY / window.innerHeight - 0.5) * 2;
      targetX = x * MAX_SHIFT;
      targetY = y * MAX_SHIFT;
    };

    const tick = () => {
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      layer.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) scale(1.04)`;
      frame = window.requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className="admin-panorama" aria-hidden="true">
      <div ref={layerRef} className="admin-panorama-layer">
        <Image
          src="/images/admin/octo-underwater-background.png"
          alt=""
          fill
          priority
          sizes="100vw"
          quality={80}
          className="admin-panorama-image"
        />
      </div>
      <div className="admin-caustic" />
      <div className="admin-panorama-vignette" />
    </div>
  );
}
