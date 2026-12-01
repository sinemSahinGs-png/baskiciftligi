"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

export function LobbyCapsule({
  imageSrc,
  title,
  detail,
}: {
  imageSrc: string;
  title: string;
  detail: string;
}) {
  const url = imageSrc.startsWith("/images/admin/trendyol-products/") ? imageSrc : "";
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(url) && failedSrc !== url;

  return (
    <>
      <div className="lobby-capsule-slot">
        <AnimatePresence initial={false}>
          {showImage ? (
            <motion.div
              key={url}
              className="grid h-full w-full place-items-center"
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{
                opacity: 1,
                y: 0,
                scale: 1,
                transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.12 } }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="lobby-capsule-art"
                src={url}
                alt=""
                onLoad={(event) => {
                  if (event.currentTarget.naturalWidth === 0) setFailedSrc(url);
                }}
                onError={() => setFailedSrc(url)}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>
        {showImage ? <span key={url} className="lobby-scan" /> : null}
      </div>
      <div className="lobby-nameplate">
        <strong>{title}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
    </>
  );
}
