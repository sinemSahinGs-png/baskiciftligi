"use client";

import { Package } from "lucide-react";
import { useState } from "react";

import { lobbyDisplaySrc } from "@/lib/shipping-labels/lobby-image-src";
import { cn } from "@/lib/utils";

export function SafeThumb({
  src,
  className,
}: {
  src?: string | null;
  className?: string;
}) {
  const url = lobbyDisplaySrc(src);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(url) && failedSrc !== url;

  return (
    <span className={cn("lobby-thumb", !showImage && "is-empty", className)} aria-hidden>
      <Package className="lobby-thumb-fallback size-3.5" />
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={url}
          className="lobby-thumb-img"
          src={url}
          alt=""
          onLoad={(event) => {
            if (event.currentTarget.naturalWidth === 0) setFailedSrc(url);
          }}
          onError={() => setFailedSrc(url)}
        />
      ) : null}
    </span>
  );
}
