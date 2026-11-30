export const industrialAssets = {
  heroWireframeVase: "/images/home-industrial/hero-wireframe-vase.png",
  pathIdeaDragon: "/images/home-industrial/path-idea-dragon.png",
  pathReadyModel: "/images/home-industrial/path-ready-model.png",
  pathUploadObject: "/images/home-industrial/path-upload-object.png",
  archiveMain: "/images/home-industrial/archive-main.png",
  archiveThumb01: "/images/home-industrial/archive-thumb-01.png",
  archiveThumb02: "/images/home-industrial/archive-thumb-02.png",
  featuredProduct: "/images/home-industrial/featured-product.png",
  productionTunnel: "/images/home-industrial/production-tunnel.png",
  materialPla: "/images/home-industrial/material-pla.png",
  materialPetg: "/images/home-industrial/material-petg.png",
  materialTpu: "/images/home-industrial/material-tpu.png",
  printerFarm: "/images/home-industrial/printer-farm.png",
} as const;

export const mineralCutouts = {
  portalVaseWire: "/images/home-industrial/portal-vase-wire.webp",
  portalVaseFinish: "/images/home-industrial/portal-vase-finish.webp",
  wholesaleDragon: "/images/home-industrial/wholesale-dragon-embed.webp",
  pathReadyModel: "/images/home-industrial/path-ready-model.webp",
  filmStlPreview: "/images/home-industrial/film-stl-preview.png",
  filmMonitor: "/images/home-industrial/film-monitor.png",
  startFilePhoto: "/images/octo-atelier-v2/dosyam-hazir.webp",
  startFindPhoto: "/images/octo-atelier-v2/hazir-modeller.webp",
  wholesaleBanner: "/images/octo-atelier-v2/toptan.webp",
} as const;

export const RESIN_SPECIMEN_SRC = "/images/home-industrial/material-resin.png";

export type IndustrialAssetPath =
  (typeof industrialAssets)[keyof typeof industrialAssets];

export const industrialAssetPaths = Object.values(industrialAssets);

export const industrialMaterialSrc = {
  pla: industrialAssets.materialPla,
  petg: industrialAssets.materialPetg,
  tpu: industrialAssets.materialTpu,
} as const;

/** Shared 1920×1080 cave atmosphere behind atelier panels. Not a product card. */
export const ATELIER_CAVE_BG = "/images/home-atelier/cave-sand-bg.webp";

/** Temporary stand-ins until GPT stills land in /images/home-atelier/. */
export const atelierMedia = {
  startUpload: industrialAssets.heroWireframeVase,
  startReady: industrialAssets.pathReadyModel,
  startShop: industrialAssets.featuredProduct,
  startWholesale: industrialAssets.pathUploadObject,
  stepHero: industrialAssets.featuredProduct,
  stepPrinter: industrialAssets.printerFarm,
  packBox: industrialAssets.pathUploadObject,
  detailFilament: industrialAssets.materialPla,
  detailNozzle: industrialAssets.productionTunnel,
  personal: industrialAssets.featuredProduct,
  corporate: industrialAssets.archiveMain,
} as const;

export const ATELIER_GPT_FILES = [
  "public/images/hero/octo-sand-field.webp",
  "public/images/home-atelier/cave-sand-bg.webp",
  "public/images/home-atelier/start-upload.webp",
  "public/images/home-atelier/start-ready.webp",
  "public/images/home-atelier/start-shop.webp",
  "public/images/home-atelier/start-wholesale.webp",
  "public/images/home-atelier/step-hero.webp",
  "public/images/home-atelier/step-printer.webp",
  "public/images/home-atelier/step-pack.webp",
  "public/images/home-atelier/select-hero.webp",
  "public/images/home-atelier/detail-filament.webp",
  "public/images/home-atelier/detail-nozzle.webp",
  "public/images/home-atelier/split-personal.webp",
  "public/images/home-atelier/split-corporate.webp",
] as const;
