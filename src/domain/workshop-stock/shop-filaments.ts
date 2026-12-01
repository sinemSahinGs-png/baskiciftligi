import type { Filament, WorkshopStockState } from "@/domain/workshop-stock/types";

export type ShopFilamentSeed = {
  id: string;
  colorName: string;
  colorHex: string;
};

/** Atölyede kullanılan PLA renkleri — marka detayı yok. */
export const SHOP_PLA_FILAMENTS: ShopFilamentSeed[] = [
  { id: "octo-pla-siyah", colorName: "Siyah", colorHex: "#1a1a1a" },
  { id: "octo-pla-beyaz", colorName: "Beyaz", colorHex: "#f4f7f7" },
  { id: "octo-pla-kahverengi", colorName: "Kahverengi", colorHex: "#6b3f2a" },
  { id: "octo-pla-fildisi", colorName: "Fildişi", colorHex: "#f3e6c8" },
  { id: "octo-pla-kirmizi", colorName: "Kırmızı", colorHex: "#c62828" },
  { id: "octo-pla-haki", colorName: "Haki", colorHex: "#6b7a3a" },
  { id: "octo-pla-mavi-pembe", colorName: "Mavi Pembe Karışık", colorHex: "#7a6bb8" },
  { id: "octo-pla-mor-siyah", colorName: "Mor Siyah Karışık", colorHex: "#4a2a5a" },
  { id: "octo-pla-acik-kahve", colorName: "Açık Kahve", colorHex: "#b08968" },
  { id: "octo-pla-altin", colorName: "Altın", colorHex: "#c9a227" },
  { id: "octo-pla-pembe", colorName: "Pembe", colorHex: "#e891b2" },
];

function seedToFilament(seed: ShopFilamentSeed): Filament {
  return {
    id: seed.id,
    material: "PLA",
    colorName: seed.colorName,
    colorHex: seed.colorHex,
    spoolSku: seed.id.toUpperCase(),
    brand: "",
    productLine: "",
    sealedSpools: 0,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    openCapacityGrams: null,
    grams: 0,
    purchaseTotalTry: null,
    costPerGramTry: null,
    rateKind: "solid",
    purchaseLots: [],
  };
}

/** Eksik shop PLA renklerini 0 g ile ekler; mevcut gramajlara dokunmaz. */
export function ensureShopFilaments(state: WorkshopStockState): WorkshopStockState {
  const byId = new Map(state.filaments.map((item) => [item.id, item]));
  let changed = false;
  const next = [...state.filaments];
  for (const seed of SHOP_PLA_FILAMENTS) {
    if (byId.has(seed.id)) continue;
    // Aynı renk adı + PLA varsa shop id’ye bağlama; yalnızca yoksa ekle.
    const sameColor = state.filaments.find(
      (item) =>
        item.material.trim().toLocaleLowerCase("tr-TR") === "pla" &&
        item.colorName.trim().toLocaleLowerCase("tr-TR") ===
          seed.colorName.trim().toLocaleLowerCase("tr-TR"),
    );
    if (sameColor) continue;
    next.push(seedToFilament(seed));
    changed = true;
  }
  if (!changed) return state;
  return { ...state, filaments: next };
}

export function filamentDisplayName(item: Pick<Filament, "colorName" | "material">): string {
  const color = item.colorName.trim() || "Renk";
  const material = item.material.trim() || "PLA";
  return `${color} ${material}`;
}
