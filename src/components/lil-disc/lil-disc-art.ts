import type { Product, ProductMedia } from "@/domain/catalog/types";

const PACK = "/images/lil-disc-webp";

const LIL_DISC_PACK: Record<
  string,
  { cover: string; inner?: string; disc?: string }
> = {
  "gece-dansi": {
    cover: `${PACK}/manifest/cover.webp`,
    inner: `${PACK}/manifest/inner.webp`,
    disc: `${PACK}/manifest/disc.webp`,
  },
  nevermind: {
    cover: `${PACK}/nevermind/cover.webp`,
    inner: `${PACK}/nevermind/inner.webp`,
    disc: `${PACK}/nevermind/disc.webp`,
  },
  "master-of-puppets": {
    cover: `${PACK}/master-of-puppets/cover.webp`,
    inner: `${PACK}/master-of-puppets/inner.webp`,
    disc: `${PACK}/master-of-puppets/disc.webp`,
  },
  fallen: {
    cover: `${PACK}/fallen/cover.webp`,
    inner: `${PACK}/fallen/inner.webp`,
    disc: `${PACK}/fallen/disc.webp`,
  },
  "beton-beat": {
    cover: `${PACK}/17/cover.webp`,
    inner: `${PACK}/17/inner.webp`,
    disc: `${PACK}/17/disc.webp`,
  },
  "gecelerin-sarkisi": {
    cover: `${PACK}/kadin/cover.webp`,
  },
  "deri-ceket": {
    cover: `${PACK}/kolaj-kapak/cover.webp`,
    inner: `${PACK}/kolaj-kapak/inner.webp`,
    disc: `${PACK}/kolaj-kapak/disc.webp`,
  },
};

export type LilDiscCaseArt = {
  cover: string;
  inner: string;
  disc: string;
  canOpen: boolean;
};

export type LilDiscCaseFixture = {
  productId: string;
  inner: string;
  disc: string;
};

declare global {
  interface Window {
    __LIL_DISC_E2E_CASE__?: LilDiscCaseFixture;
  }
}

function withoutQuery(url: string) {
  return url.split("?")[0] ?? url;
}

function sameAsset(a: string, b: string) {
  return withoutQuery(a) === withoutQuery(b);
}

function pickInner(media: ProductMedia[], cover: string) {
  const byRole = media.find((item) => item.role === "detail")?.url ?? "";
  if (byRole && !sameAsset(byRole, cover)) return byRole;
  const byName = media.find((item) => /-inner\./i.test(withoutQuery(item.url)))?.url ?? "";
  if (byName && !sameAsset(byName, cover)) return byName;
  return "";
}

function pickDisc(media: ProductMedia[], cover: string) {
  const byRole = media.find((item) => item.role === "hover")?.url ?? "";
  if (byRole && !sameAsset(byRole, cover)) return byRole;
  const byName = media.find((item) => /-disc\./i.test(withoutQuery(item.url)))?.url ?? "";
  if (byName && !sameAsset(byName, cover)) return byName;
  return "";
}

function albumKey(album: Product) {
  return album.id.replace(/^proj-cep-album-/, "");
}

export function lilDiscCaseArt(
  album: Product,
  fixture?: LilDiscCaseFixture | null,
): LilDiscCaseArt {
  const pack = LIL_DISC_PACK[albumKey(album)];
  const cover =
    pack?.cover ||
    album.media.find((item) => item.role === "cover" || item.role === "primary")?.url ||
    album.media[0]?.url ||
    "";
  const inner =
    fixture?.productId === album.id && fixture.inner
      ? fixture.inner
      : pack?.inner || pickInner(album.media, cover);
  const disc =
    fixture?.productId === album.id && fixture.disc
      ? fixture.disc
      : pack?.disc || pickDisc(album.media, cover);
  return {
    cover,
    inner,
    disc,
    canOpen: Boolean(
      cover && inner && disc && !sameAsset(inner, cover) && !sameAsset(disc, cover),
    ),
  };
}
