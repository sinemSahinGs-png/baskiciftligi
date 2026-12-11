import type { RaporPlayStep, RaporProductRow } from "@/domain/trendyol/rapor";

const SEASON_YILBASI =
  /y[ıi]lba[sş][ıi]|noel|christmas|new\s*year|çam\s*a[gğ]ac|kar\s*küre|santa|pine\s*tree|hediyelik\s*y[ıi]l|y[ıi]lba[sş][ıi]\s*hediye|y[ıi]lba[sş][ıi]\s*süs/i;

const EVERGREEN_HINT =
  /biblo|masaüstü|masa\s*üstü|ofis|kalemlik|figür|dragon|ejder|fil\b|bayku[sş]|dekor|hediye(?!\s*y[ıi]l)|sevgili|anneler|babalar|doğum\s*günü|minimal/i;

export type SeasonTag = "yilbasi" | "evergreen" | "unknown";

export type SeasonProductRow = {
  barcode: string;
  productName: string;
  tag: SeasonTag;
  unitCount: number;
  stockQty: number | null;
  saleTry: number | null;
  risk: "likide" | "reklam_kes" | "stok_ertele" | "izle";
  note: string;
};

export type SeasonSnapshot = {
  phase: "peak_yilbasi" | "wind_down" | "january_reset" | "normal";
  phaseLabel: string;
  headline: string;
  detail: string;
  seasonalUnits: number;
  seasonalSharePct: number;
  seasonalProducts: SeasonProductRow[];
  addIdeas: string[];
  steps: RaporPlayStep[];
};

export function tagSeason(name: string): SeasonTag {
  if (SEASON_YILBASI.test(name)) return "yilbasi";
  if (EVERGREEN_HINT.test(name)) return "evergreen";
  return "unknown";
}

function istanbulMonthDay(nowMs: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const month = Number(parts.find((p) => p.type === "month")?.value ?? 1);
  const day = Number(parts.find((p) => p.type === "day")?.value ?? 1);
  return { month, day };
}

export function resolveSeasonPhase(nowMs = Date.now()): SeasonSnapshot["phase"] {
  const { month, day } = istanbulMonthDay(nowMs);
  // Aralık 1–26: peak, 27–31: wind_down, Ocak 1–20: january_reset
  if (month === 12 && day <= 26) return "peak_yilbasi";
  if (month === 12) return "wind_down";
  if (month === 1 && day <= 20) return "january_reset";
  return "normal";
}

export function buildSeasonSnapshot(
  products: RaporProductRow[],
  nowMs = Date.now(),
): SeasonSnapshot {
  const phase = resolveSeasonPhase(nowMs);
  const totalUnits = products.reduce((sum, p) => sum + p.unitCount, 0) || 1;

  const seasonalProducts: SeasonProductRow[] = products
    .map((p) => {
      const tag = tagSeason(`${p.name} ${p.shortName}`);
      let risk: SeasonProductRow["risk"] = "izle";
      let note = "Mevsim etkisi belirsiz.";
      if (tag === "yilbasi") {
        if (phase === "peak_yilbasi") {
          risk = p.stockQty != null && p.stockQty < 5 ? "stok_ertele" : "izle";
          note =
            p.unitCount > 0
              ? "Yılbaşı talebiyle satıyor — Ocak’ta düşecek; stok şişirme."
              : "Yılbaşı SKU, henüz satış yok — reklamı sınırlı tut.";
        } else if (phase === "wind_down") {
          risk = "reklam_kes";
          note = "26+ Aralık: yılbaşı reklamını kıs; kalan stoku 200+ baremde erit.";
        } else if (phase === "january_reset") {
          risk = (p.stockQty ?? 0) > 8 ? "likide" : "reklam_kes";
          note = "Ocak: yılbaşı talebi bitti. Reklamı kapat; stoku kontrollü likide et.";
        } else {
          risk = "stok_ertele";
          note = "Sezon dışı yılbaşı stoku — vitrinden indir veya pasife al.";
        }
      } else if (tag === "evergreen") {
        note =
          phase === "january_reset" || phase === "wind_down"
            ? "Evergreen — Ocak vitrinine ve reklama taşı."
            : "Sezon bağımsız — ölçek adayı.";
      }
      return {
        barcode: p.barcode,
        productName: p.shortName,
        tag,
        unitCount: p.unitCount,
        stockQty: p.stockQty,
        saleTry: p.saleTry,
        risk,
        note,
      };
    })
    .filter((row) => row.tag === "yilbasi" || (row.tag === "evergreen" && row.unitCount > 0));

  const yilbasi = seasonalProducts.filter((r) => r.tag === "yilbasi");
  const seasonalUnits = yilbasi.reduce((s, r) => s + r.unitCount, 0);
  const seasonalSharePct = Math.round((seasonalUnits / totalUnits) * 1000) / 10;

  const evergreenSold = products.filter(
    (p) => tagSeason(`${p.name} ${p.shortName}`) === "evergreen" && p.unitCount > 0,
  );

  const addIdeas: string[] =
    phase === "peak_yilbasi" || phase === "wind_down" || phase === "january_reset"
      ? [
          "Sevgililer (Şubat): çift/romantik biblo, kalp-minimal set — yılbaşı stokunu buna bağlama.",
          "Masaüstü evergreen: kalemlik, küçük figür, ofis dekor — Ocak arama niyeti buraya kayar.",
          "Hediye ama mevsimsiz: ‘hediye kutusu / sürpriz biblo’ — yılbaşı kelimesi olmadan.",
          evergreenSold[0]
            ? `Kanıtlı evergreen: “${evergreenSold[0].shortName}” varyant/renk çoğalt.`
            : "En çok satan non-season SKU’dan 2 yeni renk/ölçek çıkar.",
          "Set ürün: 2’li/3’lü evergreen demet — sepet ortalamasını Ocak’ta tutar.",
        ]
      : [
          "Mevsimsel takvim: bir sonraki olay (anneler/babalar) için 6–8 hafta önce içerik hazırla.",
          "Evergreen vitrini güçlendir; tek sezona bağımlı ciroyu azalt.",
        ];

  let headline = "Sezon dengeli";
  let detail = "Belirgin yılbaşı baskısı yok.";
  let phaseLabel = "Normal";
  let steps: RaporPlayStep[] = [
    { step: 1, title: "Evergreen stok", detail: "Hot non-season SKU tamponunu koru." },
    { step: 2, title: "Takvim", detail: "Bir sonraki hediye gününe 6 hafta kala içerik hazırla." },
    { step: 3, title: "Yılbaşı artığı", detail: "Kalan yılbaşı stokunu pasife al veya setle erit." },
  ];

  if (phase === "peak_yilbasi") {
    phaseLabel = "Yılbaşı peak";
    headline =
      seasonalSharePct >= 25
        ? `Satışların %${seasonalSharePct}’i yılbaşı — Ocak riski yüksek`
        : "Yılbaşı sezonu açık — stok şişirme";
    detail = `${yilbasi.length} yılbaşı SKU · ${seasonalUnits} adet. Şimdi satıyor diye Ocak’ta da satacağını sanma.`;
    steps = [
      {
        step: 1,
        title: "Yılbaşı stok tavanı",
        detail: "Kalan gün × günlük satış kadar bas; fazlasını üretme.",
      },
      {
        step: 2,
        title: "200₺ altı kampanyayı kapat",
        detail: "249→199 tuzaklarını 219/249’a çek; kargo bandını koru.",
      },
      {
        step: 3,
        title: "Ocak vitrinini şimdiden kur",
        detail: addIdeas[0] ?? "Evergreen + sevgililer hazırlığı.",
      },
    ];
  } else if (phase === "wind_down") {
    phaseLabel = "Yılbaşı kapanış";
    headline = "Yılbaşı bitiyor — reklamı kıs, stoku erit";
    detail = "27–31 Aralık: dönüşüm düşer. Yılbaşı reklam bütçesini evergreen’e kaydır.";
    steps = [
      { step: 1, title: "Yılbaşı reklamını %70 kes", detail: "Kalan tıklamayı evergreen’e ver." },
      { step: 2, title: "Likidasyon baremi", detail: "İndirim yap ama 200 altına inme (219/229)." },
      { step: 3, title: "Ocak listing", detail: addIdeas.slice(0, 2).join(" · ") },
    ];
  } else if (phase === "january_reset") {
    phaseLabel = "Ocak reset";
    headline = "Yılbaşı talebi bitti — vitrini yenile";
    detail = `${yilbasi.length} yılbaşı SKU hâlâ listede olabilir. Satılmayanları pasife al; evergreen öne çıkar.`;
    steps = [
      { step: 1, title: "Yılbaşı SKU pasif / arşiv", detail: "0 satış + stok varsa pasife al veya paketle." },
      { step: 2, title: "Evergreen reklam", detail: "Hot evergreen’e bütçe aç; yılbaşı kelimeli reklamı kapat." },
      { step: 3, title: "Yeni ürün", detail: addIdeas.slice(0, 3).join(" · ") },
    ];
  }

  return {
    phase,
    phaseLabel,
    headline,
    detail,
    seasonalUnits,
    seasonalSharePct,
    seasonalProducts: [
      ...yilbasi.sort((a, b) => b.unitCount - a.unitCount),
      ...seasonalProducts.filter((r) => r.tag === "evergreen").slice(0, 4),
    ].slice(0, 14),
    addIdeas: addIdeas.slice(0, 5),
    steps,
  };
}
