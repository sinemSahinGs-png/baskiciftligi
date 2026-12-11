import type { FilamentRateKind } from "@/domain/workshop-stock/costing";
import { filamentCostFromGrams } from "@/domain/workshop-stock/costing";

export type RecipePackComponent = {
  id: string;
  label: string;
  role: "large" | "small" | "pair" | "single" | "unknown";
  colorHint: string;
  grams: number | null;
  minutes: number | null;
  rateKind: FilamentRateKind;
};

export type RecipePackEntry = {
  seedId: string;
  label: string;
  /** Preferred barcode/SKU keys (ASCII + Turkish ı variants). First verified catalog hit wins. */
  matchKeys: string[];
  /** Name hints for review only — never auto-bind alone. */
  nameHints: string[];
  colorLabelHints: string[];
  components: RecipePackComponent[];
  minutesPerUnit: number | null;
  mappingRequiresVerification: boolean;
  historicalSellingPriceTl: number | null;
  historicalNotes: string[];
  /** Unassigned draft — no live product attach. */
  unassigned?: boolean;
  /** Exclude from active inventory / forecasts (e.g. Katana). */
  excludeActive?: boolean;
};

function c(
  partial: Omit<RecipePackComponent, "rateKind"> & { rateKind?: FilamentRateKind },
): RecipePackComponent {
  return { rateKind: "solid", ...partial };
}

/**
 * Workshop production recipe pack — filament costs only.
 * Does not write live marketplace prices.
 */
export const WORKSHOP_RECIPE_PACK: RecipePackEntry[] = [
  {
    seedId: "fil-ikili-kahve-fildisi",
    label: "İkili Fil Biblo · Fildişi + Kahve",
    matchKeys: ["ndd-01-khv", "octo-fil-001-fdf", "octo-fıl-001-fdf"],
    nameHints: ["İkili Fil", "Fil Biblo", "2'li", "Kahverengi", "Fildişi", "Kahve"],
    colorLabelHints: ["Kahverengi & Fildişi", "Fildişi & Kahve", "Kahve"],
    mappingRequiresVerification: false,
    minutesPerUnit: 300,
    historicalSellingPriceTl: 120,
    historicalNotes: ["Büyük fildişi 71 g · küçük kahve 43 g."],
    components: [
      c({
        id: "large",
        label: "Büyük parça",
        role: "large",
        colorHint: "Fildişi",
        grams: 71,
        minutes: null,
        rateKind: "solid",
      }),
      c({
        id: "small",
        label: "Küçük parça",
        role: "small",
        colorHint: "Kahverengi",
        grams: 43,
        minutes: null,
        rateKind: "solid",
      }),
    ],
  },
  {
    seedId: "fil-ikili-siyah-beyaz",
    label: "İkili Fil Biblo · Beyaz + Siyah",
    matchKeys: ["octo-fıl-2lı-001", "octo-fil-2li-001", "octo-fil-2lı-001", "ndd01-syhbyz"],
    nameHints: ["İkili Fil", "Siyah & Beyaz", "Beyaz"],
    colorLabelHints: ["Siyah & Beyaz", "Siyah Beyaz", "Beyaz"],
    mappingRequiresVerification: false,
    minutesPerUnit: 300,
    historicalSellingPriceTl: 120,
    historicalNotes: ["Büyük beyaz 71 g · küçük siyah 43 g."],
    components: [
      c({
        id: "large",
        label: "Büyük parça",
        role: "large",
        colorHint: "Beyaz",
        grams: 71,
        minutes: null,
      }),
      c({
        id: "small",
        label: "Küçük parça",
        role: "small",
        colorHint: "Siyah",
        grams: 43,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "fil-ikili-mermer-siyah",
    label: "İkili Fil Biblo · Mermer + Siyah",
    matchKeys: ["octo-fıl-001-khv", "octo-fil-001-khv", "octo-fil-001-mrm", "fil-gri", "fil_gri"],
    nameHints: ["İkili Fil", "Mermer", "Siyah", "Kahve & Fildişi Mermer", "Gri Mermer"],
    colorLabelHints: ["Mermer", "Kahve & Fildişi Mermer", "Gri Mermer Görünüm & Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: 300,
    historicalSellingPriceTl: 120,
    historicalNotes: ["Büyük mermer 71 g · küçük siyah 43 g."],
    components: [
      c({
        id: "large",
        label: "Büyük parça",
        role: "large",
        colorHint: "Mermer",
        grams: 71,
        minutes: null,
      }),
      c({
        id: "small",
        label: "Küçük parça",
        role: "small",
        colorHint: "Siyah",
        grams: 43,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "fil-ikili-haki-beyaz",
    label: "İkili Fil Biblo · Haki + Beyaz",
    matchKeys: ["ndd-01-hak", "octo-fıl-001-hak", "octo-fil-001-hak"],
    nameHints: ["İkili Fil", "Haki", "Beyaz"],
    colorLabelHints: ["Haki", "Haki & Beyaz"],
    mappingRequiresVerification: false,
    minutesPerUnit: 300,
    historicalSellingPriceTl: 120,
    historicalNotes: ["Büyük haki 71 g · küçük beyaz 43 g."],
    components: [
      c({
        id: "large",
        label: "Büyük parça",
        role: "large",
        colorHint: "Haki",
        grams: 71,
        minutes: null,
      }),
      c({
        id: "small",
        label: "Küçük parça",
        role: "small",
        colorHint: "Beyaz",
        grams: 43,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "geyik-ikili-kahve-fildisi",
    label: "İkili Geyik · Kahverengi + Fildişi",
    matchKeys: ["yka-01-gyk"],
    nameHints: ["İkili Geyik", "Geyik", "Yılbaşı"],
    colorLabelHints: ["Bej", "Kahverengi", "Fildişi"],
    mappingRequiresVerification: false,
    minutesPerUnit: 600,
    historicalSellingPriceTl: 228,
    historicalNotes: ["Büyük 75 g + küçük 46 g = 121 g / set.", "Tarihsel satış 228 TL."],
    components: [
      c({
        id: "large",
        label: "Büyük parça",
        role: "large",
        colorHint: "Kahverengi",
        grams: 75,
        minutes: 360,
      }),
      c({
        id: "small",
        label: "Küçük parça",
        role: "small",
        colorHint: "Fildişi",
        grams: 46,
        minutes: 240,
      }),
    ],
  },
  {
    seedId: "zurafa-ikili-draft",
    label: "İkili Zürafa",
    matchKeys: ["oct-grf-001-sy", "oct-grf-002", "oct-grf-003", "oct-grf-004"],
    nameHints: ["İkili Zürafa", "Zürafa"],
    colorLabelHints: [],
    mappingRequiresVerification: true,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "İlk renk büyük parçaya, ikinci renk küçük parçaya aittir.",
      "Gram ve süre girilene kadar otomatik düşüm yok.",
    ],
    components: [
      c({
        id: "large",
        label: "Büyük parça",
        role: "large",
        colorHint: "",
        grams: null,
        minutes: null,
      }),
      c({
        id: "small",
        label: "Küçük parça",
        role: "small",
        colorHint: "",
        grams: null,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "cam-agaci-4lu-haki-beyaz",
    label: "Haki + Beyaz Çam Ağacı Seti — 4 adet",
    // yka-01-noel = Noel Baba anahtarlık — çam ağacı setine bağlama.
    matchKeys: ["yka-01-hdy", "vrg01-yesbyz", "vrg-01-yesbyz"],
    nameHints: ["Çam", "Ağaç", "Yılbaşı", "4'lü", "VRG", "Beyaz - Yeşil"],
    colorLabelHints: ["Haki", "Beyaz", "Beyaz - Yeşil"],
    mappingRequiresVerification: false,
    minutesPerUnit: 330,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "4’lü set: 2 haki 80 g + 2 beyaz 58 g = 138 g toplam.",
      "80/58 ikişer ağacı kapsar; sete tekrar ×2 yapılmaz.",
    ],
    components: [
      c({
        id: "khaki-pair",
        label: "İki haki ağaç",
        role: "pair",
        colorHint: "Haki",
        grams: 80,
        minutes: 180,
      }),
      c({
        id: "white-pair",
        label: "İki beyaz ağaç",
        role: "pair",
        colorHint: "Beyaz",
        grams: 58,
        minutes: 150,
      }),
    ],
  },
  {
    seedId: "kurabiye-adam-4renk",
    label: "Kurabiye Adam · Kahve + Beyaz + Kırmızı + Mavi",
    matchKeys: ["yka-01-krby"],
    nameHints: ["Kurabiye", "Kurabiye Adam", "Yılbaşı", "Gingerbread"],
    colorLabelHints: ["Kurabiye Adam", "Kahverengi"],
    mappingRequiresVerification: false,
    minutesPerUnit: 31,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "Bambu A1 · 10’lu dilim Total (model+purge+tower) 68,82 g / 5s 7dk.",
      "Adet: kahve 5,94 + beyaz 0,39 + kırmızı 0,30 + mavi 0,26 ≈ 6,89 g.",
    ],
    components: [
      c({
        id: "body",
        label: "Gövde",
        role: "single",
        colorHint: "Kahverengi",
        grams: 5.94,
        minutes: 27,
      }),
      c({
        id: "icing",
        label: "Beyaz detay",
        role: "single",
        colorHint: "Beyaz",
        grams: 0.39,
        minutes: 1,
      }),
      c({
        id: "hat",
        label: "Kırmızı şapka",
        role: "single",
        colorHint: "Kırmızı",
        grams: 0.3,
        minutes: 1,
      }),
      c({
        id: "buttons",
        label: "Mavi düğme",
        role: "single",
        colorHint: "Mavi",
        grams: 0.26,
        minutes: 1,
      }),
    ],
  },
  {
    seedId: "yilbasi-anahtarlik-36li-kahve",
    label: "Yılbaşı Anahtarlık 36'lı · Kahverengi (12 Geyik + 12 Noel Baba + 12 Kurabiye)",
    matchKeys: ["bc-yb-3lu-002", "bc_yb_3lu_002", "yb-3lu-002"],
    nameHints: ["Yılbaşı", "36'lı", "36li", "Anahtarlık", "Kahverengi"],
    colorLabelHints: ["Kahverengi"],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "Satış birimi 1 paket = 36 anahtarlık: 12 Geyik + 12 Noel Baba + 12 Kurabiye Adam.",
      "Kurabiye adet gramları bilinen reçeteden ×12; Geyik/Noel Baba anahtarlık gramı operatör onayı bekliyor.",
      "Paketleme talebi kit-contents ile parçalara ayrılır.",
    ],
    components: [
      c({
        id: "kurabiye-x12",
        label: "12× Kurabiye Adam (kahve gövde)",
        role: "pair",
        colorHint: "Kahverengi",
        grams: 5.94 * 12,
        minutes: 27 * 12,
      }),
      c({
        id: "kurabiye-white-x12",
        label: "12× Kurabiye beyaz detay",
        role: "pair",
        colorHint: "Beyaz",
        grams: 0.39 * 12,
        minutes: 12,
      }),
      c({
        id: "kurabiye-red-x12",
        label: "12× Kurabiye kırmızı",
        role: "pair",
        colorHint: "Kırmızı",
        grams: 0.3 * 12,
        minutes: 12,
      }),
      c({
        id: "kurabiye-blue-x12",
        label: "12× Kurabiye mavi",
        role: "pair",
        colorHint: "Mavi",
        grams: 0.26 * 12,
        minutes: 12,
      }),
      c({
        id: "geyik-x12",
        label: "12× Geyik anahtarlık",
        role: "pair",
        colorHint: "Kahverengi",
        grams: null,
        minutes: null,
      }),
      c({
        id: "noel-x12",
        label: "12× Noel Baba anahtarlık",
        role: "pair",
        colorHint: "Kahverengi",
        grams: null,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "anne-figuru",
    label: "Anne Figürü",
    matchKeys: ["elan-emb-01-bakır", "elan-emb-01-bakir"],
    nameHints: ["Anne Figürü", "Anne"],
    colorLabelHints: ["Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: 210,
    historicalSellingPriceTl: null,
    historicalNotes: ["Siyah PLA. Gram operatör onayı bekliyor (eski kayıt 119 g) — Anne Figürü."],
    components: [
      c({
        id: "single",
        label: "Figür",
        role: "single",
        colorHint: "Siyah",
        grams: 119,
        minutes: 210,
      }),
    ],
  },
  {
    seedId: "kedi-anne-figuru",
    label: "Kedi Anne Figürü",
    matchKeys: ["oct-kedı-001-bkr", "oct-kedi-001-bkr", "oct-kedi-001"],
    nameHints: ["Kedi Anne", "Kedi Figürü", "Kedi"],
    colorLabelHints: ["Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: ["Siyah PLA 130 g / adet."],
    components: [
      c({
        id: "single",
        label: "Figür",
        role: "single",
        colorHint: "Siyah",
        grams: 130,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "sakli-yuz",
    label: "Saklı Yüz",
    matchKeys: ["sakli-yuz", "saklı-yüz", "hidden-face"],
    nameHints: ["Saklı Yüz", "Sakli Yuz", "Hidden Face"],
    colorLabelHints: ["Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: ["Siyah PLA 128 g / adet."],
    components: [
      c({
        id: "single",
        label: "Figür",
        role: "single",
        colorHint: "Siyah",
        grams: 128,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "tavsan-ikili",
    label: "İkili Tavşan",
    matchKeys: [],
    nameHints: ["İkili Tavşan", "Tavşan"],
    colorLabelHints: [],
    mappingRequiresVerification: true,
    minutesPerUnit: 360,
    historicalSellingPriceTl: null,
    historicalNotes: ["Varyant/renk eşleşmesi bulunamadı — taslak."],
    unassigned: true,
    components: [
      c({
        id: "a",
        label: "Birinci parça",
        role: "large",
        colorHint: "",
        grams: 100,
        minutes: 180,
      }),
      c({
        id: "b",
        label: "İkinci parça",
        role: "small",
        colorHint: "",
        grams: 60,
        minutes: 180,
      }),
    ],
  },
  {
    seedId: "kuzgun",
    label: "Kuzgun",
    matchKeys: ["kzg01-syh", "kzg-01-gms"],
    nameHints: ["Kuzgun"],
    colorLabelHints: ["Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: 380,
    historicalSellingPriceTl: null,
    historicalNotes: ["Siyah PLA. Gram operatör onayı bekliyor (eski kayıt 124 g)."],
    components: [
      c({
        id: "single",
        label: "Kuzgun",
        role: "single",
        colorHint: "Siyah",
        grams: 124,
        minutes: 380,
      }),
    ],
  },
  {
    seedId: "ejderha-gradient-mor-siyah",
    label: "Ejderha · Mor–Siyah geçiş",
    matchKeys: ["drg-01-msyh"],
    nameHints: ["Ejderha", "Hareketli", "Mor Siyah", "Beyaz Mor Siyah"],
    colorLabelHints: ["Mor Siyah Karışık", "Mor Siyah Geçiş", "Gradient"],
    mappingRequiresVerification: false,
    minutesPerUnit: 328,
    historicalSellingPriceTl: 156,
    historicalNotes: ["Geçişli PLA 68 g / adet.", "Tarihsel satış 156 TL."],
    components: [
      c({
        id: "single",
        label: "Ejderha",
        role: "single",
        colorHint: "Mor Siyah Karışık",
        grams: 68,
        minutes: 328,
        rateKind: "gradient",
      }),
    ],
  },
  {
    seedId: "ejderha-gradient-mavi-pembe",
    label: "Ejderha · Mavi–Pembe geçiş",
    matchKeys: ["drg-01-mvpm", "drg-01-mpmb", "drg-mavi-pembe"],
    nameHints: ["Ejderha", "Mavi Pembe", "Hareketli"],
    colorLabelHints: ["Mavi Pembe Karışık", "Mavi Pembe Geçiş"],
    mappingRequiresVerification: false,
    minutesPerUnit: 328,
    historicalSellingPriceTl: null,
    historicalNotes: ["Geçişli PLA 68 g / adet."],
    components: [
      c({
        id: "single",
        label: "Ejderha",
        role: "single",
        colorHint: "Mavi Pembe Karışık",
        grams: 68,
        minutes: 328,
        rateKind: "gradient",
      }),
    ],
  },
  {
    seedId: "ejderha-mavi",
    label: "Ejderha · Mavi",
    matchKeys: ["drg-01-mavi", "drg-01-mavı", "drg01-mavi"],
    nameHints: ["Ejderha", "Mavi", "Mavi Yeşil", "Hareketli"],
    colorLabelHints: ["Mavi", "Mavi Yeşil"],
    mappingRequiresVerification: false,
    minutesPerUnit: 328,
    historicalSellingPriceTl: null,
    historicalNotes: ["Diğer ejderhalarla aynı kalıp: 68 g / adet."],
    components: [
      c({
        id: "single",
        label: "Ejderha",
        role: "single",
        colorHint: "Mavi",
        grams: 68,
        minutes: 328,
        rateKind: "solid",
      }),
    ],
  },
  {
    seedId: "ejderha-siyah",
    label: "Ejderha · Siyah",
    matchKeys: ["drg01-syh", "drg-01-syh", "drg01-siyah"],
    nameHints: ["Ejderha", "Siyah", "Hareketli"],
    colorLabelHints: ["Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: 328,
    historicalSellingPriceTl: null,
    historicalNotes: ["Diğer ejderhalarla aynı kalıp: 68 g / adet."],
    components: [
      c({
        id: "single",
        label: "Ejderha",
        role: "single",
        colorHint: "Siyah",
        grams: 68,
        minutes: 328,
        rateKind: "solid",
      }),
    ],
  },
  {
    seedId: "ejderha-altin",
    label: "Ejderha · Altın",
    matchKeys: ["drg-01-alt", "drg-01-altin", "drg-gold"],
    nameHints: ["Ejderha", "Altın", "Gold"],
    colorLabelHints: ["Altın"],
    mappingRequiresVerification: false,
    minutesPerUnit: 328,
    historicalSellingPriceTl: null,
    historicalNotes: ["Altın PLA 68 g / adet."],
    components: [
      c({
        id: "single",
        label: "Ejderha",
        role: "single",
        colorHint: "Altın",
        grams: 68,
        minutes: 328,
        rateKind: "solid",
      }),
    ],
  },
  {
    // Legacy alias — kept so old seedId lookups still resolve during sync/import.
    seedId: "ejderha-gradient",
    label: "Ejderha · Mor–Siyah geçiş",
    matchKeys: ["drg-01-msyh"],
    nameHints: ["Ejderha", "Hareketli", "Mor Siyah"],
    colorLabelHints: ["Mor Siyah Karışık", "Mor Siyah Geçiş", "Gradient"],
    mappingRequiresVerification: false,
    minutesPerUnit: 328,
    historicalSellingPriceTl: 156,
    historicalNotes: ["Alias → ejderha-gradient-mor-siyah. Geçişli PLA 68 g."],
    components: [
      c({
        id: "single",
        label: "Ejderha",
        role: "single",
        colorHint: "Mor Siyah Karışık",
        grams: 68,
        minutes: 328,
        rateKind: "gradient",
      }),
    ],
  },
  {
    seedId: "gozlukluk",
    label: "Gözlüklük",
    matchKeys: ["gzs01-kss", "gzs01-ks", "gzs01-be", "gzs01-pmb", "gzs01-khv"],
    nameHints: ["Gözlüklük", "Gözlük"],
    colorLabelHints: [],
    mappingRequiresVerification: true,
    minutesPerUnit: 60,
    historicalSellingPriceTl: null,
    historicalNotes: ["Birden fazla Gözlük SKU’su var — operatör net varyantı seçmeli."],
    components: [
      c({
        id: "single",
        label: "Gözlüklük",
        role: "single",
        colorHint: "",
        grams: 26,
        minutes: 60,
      }),
    ],
  },
  {
    seedId: "siyah-vazo",
    label: "Siyah Vazo",
    matchKeys: [
      "bakir",
      "octo-gothıc-rose-01",
      "octo-gothic-rose-01",
      "octo-gothıc-rose-01syh",
      "octo-gothic-rose-01syh",
    ],
    nameHints: ["Siyah Vazo", "Vazo", "Gotik Gül", "Gothic Rose"],
    colorLabelHints: ["Siyah", "Gümüş"],
    mappingRequiresVerification: false,
    minutesPerUnit: 480,
    historicalSellingPriceTl: null,
    historicalNotes: ["Siyah PLA 175 g / adet. Gotik gül vazo aynı kalıp/gram."],
    components: [
      c({
        id: "single",
        label: "Vazo",
        role: "single",
        colorHint: "Siyah",
        grams: 175,
        minutes: 480,
      }),
    ],
  },
  {
    seedId: "kopek-organizer-siyah",
    label: "Köpek Organizer · Siyah",
    matchKeys: ["dogorg01-syh", "dog-org-01-syh"],
    nameHints: ["Köpek", "Organizer", "DOG-ORG"],
    colorLabelHints: ["Siyah"],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: ["Operatör: 130 g / adet."],
    components: [
      c({
        id: "single",
        label: "Organizer",
        role: "single",
        colorHint: "Siyah",
        grams: 130,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "kopek-organizer-mermer",
    label: "Köpek Organizer · Mermer",
    matchKeys: ["grimermer", "grımermer", "dogorg01-mrm"],
    nameHints: ["Köpek", "Organizer", "Gri Mermer"],
    colorLabelHints: ["Gri Mermer Görünüm", "Mermer"],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: ["Operatör: 130 g / adet (mermer)."],
    components: [
      c({
        id: "single",
        label: "Organizer",
        role: "single",
        colorHint: "Mermer",
        grams: 130,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "maymun-eklemli",
    label: "Maymun · Kahve + Açık Kahve + Fildişi + Siyah",
    matchKeys: ["loli-03-3", "lolı-03-3", "loli-02", "lolı-02"],
    nameHints: ["Maymun", "Mini Hareketli", "LOLI"],
    colorLabelHints: ["Kahverengi"],
    mappingRequiresVerification: false,
    minutesPerUnit: 176,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "Bambu A1 · 2’li dilim Total (model+purge+tower) 93,07 g ≈ 95 g.",
      "Adet: kahve 35,86 + açık kahve 9,61 + fildişi 0,87 + siyah 0,20 ≈ 46,5 g.",
    ],
    components: [
      c({
        id: "body",
        label: "Gövde",
        role: "single",
        colorHint: "Kahverengi",
        grams: 35.86,
        minutes: 150,
      }),
      c({
        id: "accent",
        label: "Açık kahve detay",
        role: "single",
        colorHint: "Açık Kahve",
        grams: 9.61,
        minutes: 20,
      }),
      c({
        id: "face",
        label: "Fildişi yüz/göbek",
        role: "single",
        colorHint: "Fildişi",
        grams: 0.87,
        minutes: 4,
      }),
      c({
        id: "eyes",
        label: "Siyah göz",
        role: "single",
        colorHint: "Siyah",
        grams: 0.2,
        minutes: 2,
      }),
    ],
  },
  {
    seedId: "keci-kirmizi",
    label: "Yılbaşı Keçi · Kırmızı",
    matchKeys: ["fgt27-krm", "fgt-27-krm"],
    nameHints: ["Keçi", "Goat", "FGT-27", "Yılbaşı"],
    colorLabelHints: ["Kırmızı"],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: ["Operatör: 98 g / adet."],
    components: [
      c({
        id: "single",
        label: "Keçi",
        role: "single",
        colorHint: "Kırmızı",
        grams: 98,
        minutes: null,
      }),
    ],
  },
  {
    seedId: "anahtarlik-draft",
    label: "Anahtarlık (taslak)",
    matchKeys: [],
    nameHints: ["Anahtarlık"],
    colorLabelHints: [],
    mappingRequiresVerification: true,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "Kayıtlı baskı süresi 360 dk — parti boyutu ve varyant belirsiz; tek adet varsayılmaz.",
      "Tarihsel filament maliyeti 14 TL; gram bilinmiyor. Otomatik düşüm yok.",
    ],
    unassigned: true,
    components: [
      c({
        id: "unknown",
        label: "Bilinmeyen parti",
        role: "unknown",
        colorHint: "",
        grams: null,
        minutes: 360,
      }),
    ],
  },
  {
    seedId: "mini-urun-draft",
    label: "Mini Ürün (atanmamış)",
    matchKeys: [],
    nameHints: ["Mini Ürün"],
    colorLabelHints: [],
    mappingRequiresVerification: true,
    minutesPerUnit: 180,
    historicalSellingPriceTl: null,
    historicalNotes: [
      "45 g · 180 dk · tahmini filament 24,75 TL (katı PLA).",
      "Ürün/varyant/filament eşleşmesi yok — canlı listeye bağlanmaz.",
    ],
    unassigned: true,
    components: [
      c({
        id: "single",
        label: "Mini",
        role: "single",
        colorHint: "",
        grams: 45,
        minutes: 180,
      }),
    ],
  },
  {
    seedId: "katana-excluded",
    label: "Katana (satıştan kaldırıldı)",
    matchKeys: ["ktn-01-syh", "ktn-byz", "ktn-01-ysl", "ktn01-mvsh"],
    nameHints: ["Katana", "Katlanabilir"],
    colorLabelHints: [],
    mappingRequiresVerification: false,
    minutesPerUnit: null,
    historicalSellingPriceTl: null,
    historicalNotes: ["Satıştan kaldırıldı — aktif listeden ve yeni otomatik tüketimden hariç."],
    excludeActive: true,
    components: [],
  },
];

export function packFilamentReferenceCost(entry: RecipePackEntry): number | null {
  let total = 0;
  let any = false;
  for (const component of entry.components) {
    const cost = filamentCostFromGrams(component.grams, component.rateKind);
    if (cost == null) continue;
    any = true;
    total += cost;
  }
  return any ? Math.round(total * 100) / 100 : null;
}

export function normalizeCatalogKey(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase("tr-TR")
    .normalize("NFC")
    .replace(/^bc:/, "")
    .replace(/^sku:/, "");
}

/** Map ASCII i/I in codes to Turkish ı for barcode compare helpers. */
export function barcodeKeyAliases(value: string): string[] {
  const base = normalizeCatalogKey(value);
  const ascii = base.replaceAll("ı", "i").replaceAll("İ", "i");
  const turkish = base.replaceAll("i", "ı");
  return [...new Set([base, ascii, turkish])];
}
