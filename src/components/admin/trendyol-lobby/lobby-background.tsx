"use client";

import { useEffect, useRef, useState } from "react";

const VIDEO_SRC = "/videos/admin/trendyol-packaging-lobby.mp4";
const POSTER_SRC = "/images/admin/trendyol-packaging-lobby-poster.jpg";

export function LobbyBackground() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const showVideo = !reduceMotion && !failed;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const node = videoRef.current;
    if (!showVideo || !node) return;
    const play = () => {
      void node.play().catch(() => setFailed(true));
    };
    play();
    return () => {
      node.pause();
    };
  }, [showVideo]);

  return (
    <div className="lobby-media" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lobby-poster" src={POSTER_SRC} alt="" />
      {showVideo ? (
        <video
          ref={videoRef}
          className="lobby-video"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={POSTER_SRC}
          tabIndex={-1}
          onError={() => setFailed(true)}
        >
          <source src={VIDEO_SRC} type="video/mp4" />
        </video>
      ) : null}
      <div className="lobby-veil" />
    </div>
  );
}
