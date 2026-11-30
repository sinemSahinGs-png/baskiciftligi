"use client";

import { useEffect, useId, useState } from "react";

import {
  lilDiscCaseArt,
  type LilDiscCaseFixture,
} from "@/components/lil-disc/lil-disc-art";
import type { Product } from "@/domain/catalog/types";

function CaseBody({
  cover,
  inner,
  disc,
  canOpen,
}: {
  cover: string;
  inner: string;
  disc: string;
  canOpen: boolean;
}) {
  return (
    <span className="lil-rig">
      <span className="lil-hardware" aria-hidden="true">
        <span className="lil-ring" />
        <span className="lil-chain">
          <span />
          <span />
        </span>
      </span>
      <span className="lil-jewel">
        <span className="lil-tray">
          {canOpen ? (
            <span className="lil-tray-well">
              <img className="lil-disc" src={disc} alt="" />
            </span>
          ) : null}
        </span>
        <span className="lil-lid">
          <span className="lil-lid-face lil-lid-front">
            <img src={cover} alt="" />
          </span>
          {canOpen ? (
            <span className="lil-lid-face lil-lid-inner">
              <img src={inner} alt="" />
            </span>
          ) : null}
        </span>
      </span>
    </span>
  );
}

function imageLoads(src: string) {
  return new Promise<boolean>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0);
    image.onerror = () => resolve(false);
    image.src = src;
  });
}

export function LilDiscCase({
  album,
  open,
  onOpenChange,
  forceOpen = false,
  lockClosed = false,
}: {
  album: Product;
  open: boolean;
  onOpenChange?: (next: boolean) => void;
  forceOpen?: boolean;
  lockClosed?: boolean;
}) {
  const [fixture, setFixture] = useState<LilDiscCaseFixture | null>(null);
  const [assetsOk, setAssetsOk] = useState(false);
  const art = lilDiscCaseArt(album, fixture);
  const canOpen = art.canOpen && assetsOk;
  const labelId = useId();
  const shownOpen = canOpen && !lockClosed && (forceOpen || open);
  const expanded = canOpen && (forceOpen || open);

  useEffect(() => {
    const next = window.__LIL_DISC_E2E_CASE__;
    if (next?.productId === album.id && next.inner && next.disc) {
      setFixture(next);
    }
  }, [album.id]);

  useEffect(() => {
    if (!art.canOpen) {
      setAssetsOk(false);
      return;
    }
    let cancelled = false;
    setAssetsOk(false);
    void Promise.all([imageLoads(art.inner), imageLoads(art.disc)]).then(([innerOk, discOk]) => {
      if (!cancelled) setAssetsOk(innerOk && discOk);
    });
    return () => {
      cancelled = true;
    };
  }, [art.canOpen, art.inner, art.disc]);

  if (!art.cover) return null;

  const body = (
    <CaseBody cover={art.cover} inner={art.inner} disc={art.disc} canOpen={canOpen} />
  );

  return (
    <div className="lil-case">
      <div
        className="lil-scene"
        data-can-open={canOpen ? "true" : "false"}
        data-open={shownOpen ? "true" : "false"}
      >
        {body}
      </div>
      {canOpen && !forceOpen ? (
        <button
          type="button"
          className="lil-peek"
          aria-expanded={expanded}
          aria-labelledby={labelId}
          onClick={() => onOpenChange?.(!open)}
        >
          <span id={labelId} className="sr-only">
            {expanded ? `${album.name} kutusunu kapat` : `${album.name} kutusunun içini gör`}
          </span>
          {expanded ? "Kapat" : "İçini gör"}
        </button>
      ) : null}
    </div>
  );
}
