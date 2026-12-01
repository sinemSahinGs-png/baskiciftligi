import type { Filament, WorkshopStockState } from "@/domain/workshop-stock/types";

export type ShopFilamentSeed = {
  id: string;
  colorName: string;
  colorHex: string;
  imagePath?: string;
};

/** Atölyede kullanılan PLA renkleri — marka detayı yok. */
export const SHOP_PLA_FILAMENTS: ShopFilamentSeed[] = [
  { id: "octo-pla-siyah", colorName: "Siyah", colorHex: "#1a1a1a", imagePath: "/images/admin/filaments/siyah.png" },
  { id: "octo-pla-beyaz", colorName: "Beyaz", colorHex: "#f4f7f7", imagePath: "/images/admin/filaments/beyaz.png" },
  { id: "octo-pla-kahverengi", colorName: "Kahverengi", colorHex: "#6b3f2a", imagePath: "/images/admin/filaments/kahverengi.png" },
  { id: "octo-pla-fildisi", colorName: "Fildişi", colorHex: "#f3e6c8", imagePath: "/images/admin/filaments/fildisi.png" },
  { id: "octo-pla-kirmizi", colorName: "Kırmızı", colorHex: "#c62828", imagePath: "/images/admin/filaments/kirmizi.png" },
  { id: "octo-pla-haki", colorName: "Haki", colorHex: "#6b7a3a", imagePath: "/images/admin/filaments/haki.png" },
  { id: "octo-pla-mavi", colorName: "Mavi", colorHex: "#1e88e5", imagePath: undefined },
  { id: "octo-pla-mavi-pembe", colorName: "Mavi Pembe Karışık", colorHex: "#7a6bb8", imagePath: "/images/admin/filaments/mavi-pembe.png" },
  { id: "octo-pla-mor-siyah", colorName: "Mor Siyah Karışık", colorHex: "#4a2a5a", imagePath: "/images/admin/filaments/mor-siyah.png" },
  { id: "octo-pla-acik-kahve", colorName: "Açık Kahve", colorHex: "#b08968", imagePath: "/images/admin/filaments/acik-kahve.png" },
  { id: "octo-pla-altin", colorName: "Altın", colorHex: "#c9a227", imagePath: "/images/admin/filaments/altin.png" },
  { id: "octo-pla-pembe", colorName: "Pembe", colorHex: "#e891b2", imagePath: "/images/admin/filaments/pembe.png" },
  { id: "octo-pla-mermer", colorName: "Mermer", colorHex: "#d9d2c5", imagePath: undefined },
];

/** Operatör sayımı — kapalı makara adedi (1 makara = 1000 g). */
export const SHOP_PLA_SEALED_COUNTS: Record<string, number> = {
  "octo-pla-siyah": 4,
  "octo-pla-kahverengi": 5,
  "octo-pla-fildisi": 5,
  "octo-pla-beyaz": 3,
  "octo-pla-pembe": 1,
  "octo-pla-mermer": 3,
  "octo-pla-haki": 2,
};

/** Ek sayım — kırmızı / geçiş / açık kahve / altın (v1’i ezmez). */
export const SHOP_PLA_SEALED_COUNTS_EXTRA: Record<string, number> = {
  "octo-pla-kirmizi": 3,
  "octo-pla-mavi-pembe": 3,
  "octo-pla-mor-siyah": 3,
  "octo-pla-haki": 2,
  "octo-pla-acik-kahve": 1,
  "octo-pla-altin": 3,
};

/** Düz mavi makara (kurabiye düğmesi vb.). */
export const SHOP_PLA_SEALED_COUNTS_MAVI: Record<string, number> = {
  "octo-pla-mavi": 1,
};

export const SHOP_PLA_COUNT_IMPORT_ID = "shop-pla-sealed-2026-12-01";
export const SHOP_PLA_COUNT_IMPORT_ID_EXTRA = "shop-pla-sealed-2026-12-01-extra";
export const SHOP_PLA_COUNT_IMPORT_ID_MAVI = "shop-pla-sealed-2026-12-01-mavi";

/** Normalize color for merge — keep "açık kahve" distinct from "kahve". */
export function filamentColorKey(value: string) {
  let key = value.trim().toLocaleLowerCase("tr-TR");
  key = key.replaceAll("haki yeşil", "haki").replaceAll("haki yesil", "haki");
  if (key.includes("açık") || key.includes("acik")) {
    return key.replaceAll("kahverengi", "kahve");
  }
  return key.replaceAll("kahverengi", "kahve");
}

function colorKey(value: string) {
  return filamentColorKey(value);
}

function seedToFilament(seed: ShopFilamentSeed): Filament {
  return {
    id: seed.id,
    material: "PLA",
    colorName: seed.colorName,
    colorHex: seed.colorHex,
    spoolSku: seed.id.toUpperCase(),
    brand: "",
    productLine: "",
    imagePath: seed.imagePath,
    sealedSpools: 0,
    gramsPerSealedSpool: 1000,
    openGrams: 0,
    openCapacityGrams: null,
    grams: 0,
    purchaseTotalTry: null,
    costPerGramTry: null,
    rateKind: seed.colorName === "Mermer" || seed.colorName.includes("Karışık") ? "gradient" : "solid",
    purchaseLots: [],
  };
}

function syncGrams(filament: Filament): Filament {
  const sealed = Math.max(0, Math.round(filament.sealedSpools));
  const per = Math.max(1, Math.round(filament.gramsPerSealedSpool || 1000));
  const open = Math.max(0, Math.round(filament.openGrams));
  return { ...filament, sealedSpools: sealed, gramsPerSealedSpool: per, openGrams: open, grams: sealed * per + open };
}

/** Eksik shop PLA renklerini ekler; görselleri günceller. */
export function ensureShopFilaments(state: WorkshopStockState): WorkshopStockState {
  const byId = new Map(state.filaments.map((item) => [item.id, item]));
  let changed = false;
  let next = state.filaments.map((item) => {
    const seed = SHOP_PLA_FILAMENTS.find((row) => row.id === item.id);
    if (!seed) return item;
    if (seed.imagePath && item.imagePath !== seed.imagePath) {
      changed = true;
      return { ...item, imagePath: seed.imagePath, colorHex: item.colorHex || seed.colorHex };
    }
    return item;
  });

  for (const seed of SHOP_PLA_FILAMENTS) {
    if (byId.has(seed.id)) continue;
    const sameColor = next.find(
      (item) =>
        item.material.trim().toLocaleLowerCase("tr-TR") === "pla" &&
        colorKey(item.colorName) === colorKey(seed.colorName),
    );
    if (sameColor) {
      // Prefer stable shop id: rename in place if legacy random id.
      if (!sameColor.id.startsWith("octo-pla-")) {
        next = next.map((item) =>
          item.id === sameColor.id
            ? syncGrams({
                ...item,
                id: seed.id,
                colorName: seed.colorName,
                colorHex: seed.colorHex,
                imagePath: seed.imagePath ?? item.imagePath,
                spoolSku: seed.id.toUpperCase(),
              })
            : item,
        );
        changed = true;
      }
      continue;
    }
    next = [...next, seedToFilament(seed)];
    changed = true;
  }
  if (!changed) return state;
  return { ...state, filaments: next };
}

/** Operatör makara sayımını shop PLA id’lerine yazar; aynı renkteki eski kayıtları sıfırlar. */
export function applyShopFilamentSealedCounts(
  state: WorkshopStockState,
  counts: Record<string, number> = SHOP_PLA_SEALED_COUNTS,
): WorkshopStockState {
  const base = ensureShopFilaments(state);
  const countedColors = new Set(
    Object.keys(counts)
      .map((id) => base.filaments.find((item) => item.id === id)?.colorName)
      .filter(Boolean)
      .map((name) => colorKey(String(name))),
  );
  const filaments = base.filaments.map((item) => {
    if (item.id in counts) {
      const sealed = Math.max(0, Math.round(counts[item.id] ?? 0));
      return syncGrams({
        ...item,
        sealedSpools: sealed,
        openGrams: 0,
        gramsPerSealedSpool: item.gramsPerSealedSpool || 1000,
      });
    }
    if (countedColors.has(colorKey(item.colorName))) {
      return syncGrams({ ...item, sealedSpools: 0, openGrams: 0 });
    }
    return item;
  });
  return { ...base, filaments };
}

/** Makara sayımını bir kez uygular; sonraki GET’lerde eldeki sayımı ezmez. */
export function applyShopFilamentSealedCountsOnce(state: WorkshopStockState): WorkshopStockState {
  let next = dedupeShopFilaments(state);
  const applied = next.appliedOpeningImports ?? [];

  if (!applied.includes(SHOP_PLA_COUNT_IMPORT_ID)) {
    next = applyShopFilamentSealedCounts(next, SHOP_PLA_SEALED_COUNTS);
    next = {
      ...next,
      appliedOpeningImports: [...(next.appliedOpeningImports ?? []), SHOP_PLA_COUNT_IMPORT_ID],
    };
  }

  if (!(next.appliedOpeningImports ?? []).includes(SHOP_PLA_COUNT_IMPORT_ID_EXTRA)) {
    next = applyShopFilamentSealedCounts(next, SHOP_PLA_SEALED_COUNTS_EXTRA);
    next = {
      ...next,
      appliedOpeningImports: [
        ...(next.appliedOpeningImports ?? []),
        SHOP_PLA_COUNT_IMPORT_ID_EXTRA,
      ],
    };
  }

  if (!(next.appliedOpeningImports ?? []).includes(SHOP_PLA_COUNT_IMPORT_ID_MAVI)) {
    next = applyShopFilamentSealedCounts(next, SHOP_PLA_SEALED_COUNTS_MAVI);
    next = {
      ...next,
      appliedOpeningImports: [
        ...(next.appliedOpeningImports ?? []),
        SHOP_PLA_COUNT_IMPORT_ID_MAVI,
      ],
    };
  }

  return dedupeShopFilaments(next);
}

export function filamentDisplayName(item: Pick<Filament, "colorName" | "material">): string {
  const color = item.colorName.trim() || "Renk";
  const material = item.material.trim() || "PLA";
  return `${color} ${material}`;
}

function remapFilamentId(
  state: WorkshopStockState,
  fromId: string,
  toId: string,
): WorkshopStockState {
  if (fromId === toId) return state;
  return {
    ...state,
    recipes: state.recipes.map((recipe) => ({
      ...recipe,
      lines: recipe.lines.map((line) =>
        line.filamentId === fromId ? { ...line, filamentId: toId } : line,
      ),
      components: recipe.components?.map((part) =>
        part.filamentId === fromId ? { ...part, filamentId: toId } : part,
      ),
    })),
    filamentReviewIds: (state.filamentReviewIds ?? []).map((id) => (id === fromId ? toId : id)),
  };
}

/**
 * Aynı renk PLA satırlarını tek shop kaydında birleştirir (Siyah×2, Kahve×3 vb.).
 */
export function dedupeShopFilaments(state: WorkshopStockState): WorkshopStockState {
  const base = ensureShopFilaments(state);
  const pla = base.filaments.filter(
    (item) => item.material.trim().toLocaleLowerCase("tr-TR") === "pla",
  );
  const other = base.filaments.filter(
    (item) => item.material.trim().toLocaleLowerCase("tr-TR") !== "pla",
  );
  const groups = new Map<string, Filament[]>();
  for (const item of pla) {
    const key = colorKey(item.colorName);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  let working = base;
  const kept: Filament[] = [];
  let changed = false;

  for (const [, rows] of groups) {
    if (rows.length === 1) {
      kept.push(rows[0]!);
      continue;
    }
    changed = true;
    const preferred =
      rows.find((item) => item.id.startsWith("octo-pla-")) ??
      [...rows].sort((a, b) => filamentAvailableGrams(b) - filamentAvailableGrams(a))[0]!;
    const seed = SHOP_PLA_FILAMENTS.find((row) => colorKey(row.colorName) === colorKey(preferred.colorName));
    const survivorId = seed?.id ?? preferred.id;
    let sealed = 0;
    let open = 0;
    let purchaseTotal = 0;
    let hasPurchase = false;
    for (const row of rows) {
      sealed += Math.max(0, Math.round(row.sealedSpools));
      open += Math.max(0, Math.round(row.openGrams));
      if (row.purchaseTotalTry != null && Number.isFinite(row.purchaseTotalTry)) {
        purchaseTotal += Number(row.purchaseTotalTry);
        hasPurchase = true;
      }
      if (row.id !== survivorId) {
        working = remapFilamentId(working, row.id, survivorId);
      }
    }
    kept.push(
      syncGrams({
        ...preferred,
        id: survivorId,
        colorName: seed?.colorName ?? preferred.colorName,
        colorHex: seed?.colorHex || preferred.colorHex,
        imagePath: seed?.imagePath ?? preferred.imagePath,
        spoolSku: survivorId.toUpperCase(),
        sealedSpools: sealed,
        openGrams: open,
        purchaseTotalTry: hasPurchase ? purchaseTotal : preferred.purchaseTotalTry,
      }),
    );
  }

  if (!changed && kept.length === pla.length) return base;
  return { ...working, filaments: [...kept, ...other] };
}

function filamentAvailableGrams(filament: Filament): number {
  return syncGrams(filament).grams;
}
