"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Bricolage_Grotesque } from "next/font/google";

import { LilDiscCase } from "@/components/lil-disc/lil-disc-case";
import { CEP_ALBUM_SECOND_HALF_LABEL } from "@/domain/commerce/cart-pricing";
import {
  LIL_DISC_HERO_POSTER,
  LIL_DISC_HERO_VIDEO,
  LIL_DISC_HERO_VIDEO_FALLBACK,
  LIL_DISC_INSTAGRAM_URL,
  type ProjectDestination,
} from "@/domain/project-destinations/catalog";
import type { Product } from "@/domain/catalog/types";
import { selectCartCount, useCartStore } from "@/stores/cart-store";
import "./lil-disc-shop.css";

const lilDisplay = Bricolage_Grotesque({
  subsets: ["latin", "latin-ext"],
  weight: "800",
  variable: "--font-lil-display",
  display: "swap",
});

const LIL_DISC_SLEEVE = "/images/lil-disc-sleeve.webp";
const CAMPAIGN_COPY = "İkinci ürün %50 indirimli";
const CAMPAIGN_ACTIVE = Boolean(CEP_ALBUM_SECOND_HALF_LABEL);

function priceLabel(priceMinor: number) {
  return `${Math.round(priceMinor / 100)} TL`;
}

function useDetailPane() {
  const [pane, setPane] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 361px) and (max-width: 899px)");
    const sync = () => setPane(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return pane;
}

export function LilDiscShop({
  destination,
  albums,
}: {
  destination: ProjectDestination;
  albums: Product[];
}) {
  const addLine = useCartStore((state) => state.addLine);
  const cartCount = useCartStore(selectCartCount);
  const cartHydrated = useCartStore((state) => state.hasHydrated);
  const [addedId, setAddedId] = useState<string | null>(null);
  const addedTimer = useRef<number>(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [tickerPaused, setTickerPaused] = useState(false);
  const detailPane = useDetailPane();

  function addAlbum(productId: string) {
    addLine({ productId, quantity: 1 });
    setAddedId(productId);
    window.clearTimeout(addedTimer.current);
    addedTimer.current = window.setTimeout(() => setAddedId(null), 1400);
  }

  useEffect(() => () => window.clearTimeout(addedTimer.current), []);

  useEffect(() => {
    if (window.location.hash === "#album-iste") setRequestOpen(true);
  }, []);

  const tickerItems = useMemo(() => Array.from({ length: 8 }, () => CAMPAIGN_COPY), []);

  function toggleAlbum(productId: string, next: boolean) {
    setOpenId(next ? productId : null);
  }

  function openRequest() {
    setRequestOpen(true);
  }

  return (
    <div className={`${lilDisplay.variable} lil-shop`} data-lil-shop="">
      <header className="lil-nav">
        <Link href={destination.href} className="lil-nav-brand">
          LIL’DISC
        </Link>
        <nav className="lil-nav-links" aria-label="LIL’DISC">
          <a href="#albumler">Albümler</a>
          <a href="#album-iste" onClick={openRequest}>
            Albüm iste
          </a>
          <Link href={"/sepet" as Route} className="lil-nav-cart">
            Sepet
            <span className="lil-nav-count">{cartHydrated ? cartCount : 0}</span>
          </Link>
        </nav>
      </header>

      <main id="ana-icerik">
        <section className="lil-hero" aria-labelledby="lil-hero-title">
          <LilHeroMedia poster={destination.heroPoster || LIL_DISC_HERO_POSTER} />
        </section>

        {CAMPAIGN_ACTIVE ? (
          <aside className="lil-ticker" data-paused={tickerPaused ? "true" : "false"}>
            <p className="lil-ticker-sr">{CAMPAIGN_COPY}</p>
            <button
              type="button"
              className="lil-ticker-toggle"
              aria-pressed={tickerPaused}
              onClick={() => setTickerPaused((value) => !value)}
            >
              {tickerPaused ? "Oynat" : "Durdur"}
            </button>
            <div className="lil-ticker-mask" aria-hidden="true">
              <div className="lil-ticker-track">
                {[0, 1].map((copy) => (
                  <div key={copy} className="lil-ticker-copy">
                    {tickerItems.map((text, index) => (
                      <span key={`${copy}-${index}`}>
                        {text}
                        <span className="lil-ticker-disc" />
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </aside>
        ) : null}

        <section className="lil-albums" id="albumler" aria-labelledby="lil-albums-title">
          <header className="lil-collection">
            <img src={LIL_DISC_SLEEVE} alt="" />
            <h2 id="lil-albums-title">Albümünü seç.</h2>
          </header>
          <AlbumGrid
            albums={albums}
            openId={openId}
            detailPane={detailPane}
            addedId={addedId}
            onToggle={toggleAlbum}
            onAdd={addAlbum}
          />
        </section>

        <AlbumRequestForm open={requestOpen} onOpen={openRequest} />
      </main>

      <footer className="lil-foot">
        {LIL_DISC_INSTAGRAM_URL ? (
          <a href={LIL_DISC_INSTAGRAM_URL} rel="noreferrer" target="_blank">
            Instagram
          </a>
        ) : null}
      </footer>
    </div>
  );
}

function AlbumGrid({
  albums,
  openId,
  detailPane,
  addedId,
  onToggle,
  onAdd,
}: {
  albums: Product[];
  openId: string | null;
  detailPane: boolean;
  addedId: string | null;
  onToggle: (productId: string, next: boolean) => void;
  onAdd: (productId: string) => void;
}) {
  const cols = detailPane ? 2 : 0;
  const nodes: Array<{ key: string; album: Product; kind: "card" | "detail" }> = [];

  albums.forEach((album, index) => {
    nodes.push({ key: album.id, album, kind: "card" });
    if (!detailPane) return;
    const rowStart = index - (index % cols);
    const rowEnd = Math.min(albums.length - 1, rowStart + cols - 1);
    if (index !== rowEnd) return;
    const opened = albums.slice(rowStart, rowEnd + 1).find((item) => item.id === openId);
    if (opened) {
      nodes.push({ key: `${opened.id}-detail`, album: opened, kind: "detail" });
    }
  });

  return (
    <ul className="lil-grid">
      {nodes.map((node) => {
        if (node.kind === "detail") {
          return (
            <li key={node.key} className="lil-detail">
              <LilDiscCase
                album={node.album}
                open
                forceOpen
                onOpenChange={(next) => onToggle(node.album.id, next)}
              />
            </li>
          );
        }
        const selected = openId === node.album.id;
        return (
          <li key={node.key} className="lil-card" data-open={selected ? "true" : "false"}>
            <LilDiscCase
              album={node.album}
              open={selected}
              lockClosed={detailPane}
              onOpenChange={(next) => onToggle(node.album.id, next)}
            />
            <div className="lil-card-meta">
              <h3>{node.album.name}</h3>
              <p>{priceLabel(node.album.priceMinor)}</p>
            </div>
            <button
              type="button"
              className="lil-buy"
              data-added={addedId === node.album.id ? "true" : "false"}
              onClick={() => onAdd(node.album.id)}
            >
              {addedId === node.album.id ? "Eklendi" : "Sepete ekle"}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function LilHeroMedia({ poster }: { poster: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [mode, setMode] = useState<"preferred" | "fallback" | "image" | "none">(
    "preferred",
  );

  function togglePause() {
    const node = videoRef.current;
    if (!node) return;
    if (node.paused) {
      void node.play();
      setPaused(false);
      return;
    }
    node.pause();
    setPaused(true);
  }

  const overlay = (
    <div className="lil-hero-overlay">
      <p className="lil-hero-kicker">NFC’Lİ MİNİ CD ANAHTARLIK</p>
      <h1 id="lil-hero-title">Albümün yanında.</h1>
      <p className="lil-hero-lede">Telefonuna yaklaştır, albümü dinle.</p>
      <a href="#albumler">Albümleri keşfet</a>
    </div>
  );
  const ledeBelow = (
    <p className="lil-hero-lede-below">Telefonuna yaklaştır, albümü dinle.</p>
  );

  if (mode === "none") {
    return (
      <>
        <div className="lil-hero-media">
          {overlay}
        </div>
        {ledeBelow}
      </>
    );
  }

  if (mode === "image") {
    return (
      <>
        <div className="lil-hero-media">
          <img src={poster} alt="" onError={() => setMode("none")} />
          {overlay}
        </div>
        {ledeBelow}
      </>
    );
  }

  return (
    <>
      <div className="lil-hero-media">
        <video
          key={mode}
          ref={videoRef}
          data-project-hero-video="lil-disc"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={poster}
          disablePictureInPicture
          controlsList="nofullscreen nodownload noremoteplayback"
          onError={() => setMode(mode === "preferred" ? "fallback" : "image")}
        >
          <source
            src={mode === "preferred" ? LIL_DISC_HERO_VIDEO : LIL_DISC_HERO_VIDEO_FALLBACK}
            type="video/mp4"
          />
        </video>
        <button type="button" className="lil-hero-pause" onClick={togglePause}>
          {paused ? "Oynat" : "Duraklat"}
        </button>
        {overlay}
      </div>
      {ledeBelow}
    </>
  );
}

function AlbumRequestForm({
  open,
  onOpen,
}: {
  open: boolean;
  onOpen: () => void;
}) {
  const [status, setStatus] = useState<"idle" | "sending" | "ok" | "error">("idle");
  const [message, setMessage] = useState("");
  const [artist, setArtist] = useState("");
  const [albumName, setAlbumName] = useState("");
  const [email, setEmail] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("sending");
    setMessage("");
    try {
      const response = await fetch("/api/hazir-modeller/consultation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "lil_disc",
          artist,
          albumName,
          customerEmail: email,
        }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) {
        setStatus("error");
        setMessage(payload.error ?? "İstek gönderilemedi.");
        return;
      }
      setStatus("ok");
      setMessage("Albüm isteğini aldık.");
    } catch {
      setStatus("error");
      setMessage("İstek gönderilemedi.");
    }
  }

  return (
    <section className="lil-request" id="album-iste" aria-labelledby="lil-request-title">
      <h2 id="lil-request-title">Aradığın albüm yok mu?</h2>
      <p className="lil-request-copy">Sanatçıyı ve albümü yaz, isteğini bize gönder.</p>
      {open ? (
        <form onSubmit={(event) => void onSubmit(event)}>
          <label>
            Sanatçı
            <input
              name="artist"
              required
              minLength={2}
              maxLength={120}
              value={artist}
              onChange={(event) => setArtist(event.target.value)}
            />
          </label>
          <label>
            Albüm adı
            <input
              name="albumName"
              required
              minLength={1}
              maxLength={200}
              value={albumName}
              onChange={(event) => setAlbumName(event.target.value)}
            />
          </label>
          <label>
            E-posta
            <input
              name="email"
              type="email"
              required
              maxLength={160}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <button type="submit" disabled={status === "sending"}>
            {status === "sending" ? "Gönderiliyor…" : "İstek gönder"}
          </button>
          {message ? (
            <p role="status" data-lil-request={status}>
              {message}
            </p>
          ) : null}
        </form>
      ) : (
        <button type="button" className="lil-request-open" onClick={onOpen}>
          Albüm iste
        </button>
      )}
    </section>
  );
}
