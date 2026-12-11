import type { FunnelSnapshot } from "@/domain/trendyol/rapor-funnel";
import type { PriceBaremAdvice } from "@/domain/trendyol/rapor-pricing";
import type { SeasonSnapshot } from "@/domain/trendyol/rapor-season";
import type { TerminSnapshot } from "@/domain/trendyol/rapor-termin";
import {
  viewBandLabel,
  type ProductPageSignal,
} from "@/domain/trendyol/rapor-signals";
import type {
  RaporAdvice,
  RaporPlayStep,
  RaporProductRow,
  RaporSnapshot,
} from "@/domain/trendyol/rapor";

export type ExpertNarrative = {
  id: string;
  tone: "opportunity" | "risk" | "ops" | "growth" | "trust";
  headline: string;
  thesis: string;
  evidence: string[];
  moves: RaporPlayStep[];
  impact: "yüksek" | "orta" | "düşük";
  horizonDays: number;
};

export type ExpertBrief = {
  executiveSummary: string;
  progressScore: number;
  progressLabel: string;
  narratives: ExpertNarrative[];
  weeklyPlan: Array<{ day: string; focus: string; why: string }>;
};

function severityRank(s: RaporAdvice["severity"]) {
  switch (s) {
    case "critical":
      return 4;
    case "high":
      return 3;
    case "medium":
      return 2;
    default:
      return 1;
  }
}

export function buildExpertBrief(input: {
  totals: RaporSnapshot["totals"];
  products: RaporProductRow[];
  advice: RaporAdvice[];
  pricing: PriceBaremAdvice[];
  termin: TerminSnapshot;
  signals: ProductPageSignal[];
  periodLabel: string;
  season?: SeasonSnapshot;
  funnel?: FunnelSnapshot;
}): ExpertBrief {
  const { totals, products, pricing, termin, signals, periodLabel, season, funnel } =
    input;
  const narratives: ExpertNarrative[] = [];
  let nid = 0;
  const nextId = () => `exp-${++nid}`;

  const signalByBarcode = new Map(
    signals.map((s) => [s.barcode.toLocaleLowerCase("tr-TR"), s]),
  );

  const coldNoRating = products.filter((p) => {
    if (p.unitCount > 0) return false;
    const sig = signalByBarcode.get(p.barcode.toLocaleLowerCase("tr-TR"));
    const ratingCount = sig?.ratingCount ?? 0;
    const rating = sig?.rating;
    return (rating == null || ratingCount === 0) && (p.onSale !== false);
  });

  const lowViewProxy = products
    .map((p) => {
      const sig = signalByBarcode.get(p.barcode.toLocaleLowerCase("tr-TR"));
      return { product: p, sig };
    })
    .filter(
      (row) =>
        row.sig &&
        (row.sig.viewBand === "cok_dusuk" || row.sig.viewBand === "dusuk") &&
        row.product.onSale !== false,
    )
    .slice(0, 6);

  const highEngagementLowSale = products
    .map((p) => {
      const sig = signalByBarcode.get(p.barcode.toLocaleLowerCase("tr-TR"));
      return { product: p, sig };
    })
    .filter(
      (row) =>
        row.sig &&
        (row.sig.favoriteCount ?? 0) >= 40 &&
        row.product.unitCount <= 1 &&
        row.product.tier !== "hot",
    )
    .slice(0, 5);

  // --- Progress score ---
  let progress = 48;
  if ((totals.unitTrendPct ?? 0) > 15) progress += 14;
  else if ((totals.unitTrendPct ?? 0) < -15) progress -= 16;
  if (totals.unitsPerDay >= 8) progress += 10;
  else if (totals.unitsPerDay < 2) progress -= 10;
  if (products.filter((p) => p.tier === "hot").length >= 2) progress += 8;
  if (termin.action === "lengthen" || termin.overdue > 0) progress -= 12;
  if (termin.action === "shorten") progress += 6;
  const raiseCount = pricing.filter((p) => p.action === "raise").length;
  const cutCount = pricing.filter((p) => p.action === "cut").length;
  if (raiseCount > 0) progress += 4;
  if (cutCount >= 3) progress -= 4;
  if (coldNoRating.length >= 5) progress -= 8;
  progress = Math.max(8, Math.min(96, Math.round(progress)));

  const progressLabel =
    progress >= 72
      ? "Ölçeklenebilir momentum"
      : progress >= 52
        ? "Stabilize + seçici büyüme"
        : progress >= 35
          ? "Onarım öncelikli"
          : "Acil müdahale";

  // --- Narratives ---
  if (totals.unitTrendPct != null && totals.unitTrendPct <= -20) {
    narratives.push({
      id: nextId(),
      tone: "risk",
      headline: "Satış hızı düşüyor",
      thesis: `Adet %${totals.unitTrendPct}. Trafik, fiyat/termin veya puan — hangisi kırıldı?`,
      evidence: [
        `Önceki dönem ${totals.priorAdet} adet → şimdi ${totals.satilanAdet} adet`,
        `Sipariş trendi ${totals.orderTrendPct ?? "n/a"}%`,
        termin.withPromise > 0
          ? `Termin: ${termin.overdue} gecikme / ${termin.tight} sıkışık`
          : "Termin sözü ölçülemiyor — ops kör noktası",
      ],
      moves: [
        {
          step: 1,
          title: "Huni ayırımı (48 saat)",
          detail:
            "Hot ürünlerde reklam CTR düştüyse trafik; CTR stabil sipariş düştüyse fiyat/termin/stok. Soft ürünlerde önce içerik+puan.",
        },
        {
          step: 2,
          title: "Tek vitrin hamlesi",
          detail:
            "En güçlü 3 SKU’yu mağaza vitrinine al; kalan soft’lara aynı anda dokunma — sinyal kirlenir.",
        },
        {
          step: 3,
          title: "Fiyat barem + termin kilidi",
          detail:
            "Aşağıdaki barem ve termin bölümündeki önerileri aynı gün uygula; 5 gün sonra trendi yeniden oku.",
        },
      ],
      impact: "yüksek",
      horizonDays: 7,
    });
  } else if (totals.unitsPerDay < 3 && totals.satilanAdet > 0) {
    narratives.push({
      id: nextId(),
      tone: "growth",
      headline: "Hacim düşük — odaklan",
      thesis: `${totals.unitsPerDay}/gün. 2 ürüne yığ, sepet eşiğini düşür.`,
      evidence: [
        `${products.filter((p) => p.tier === "hot").length} sıcak ürün taşıyor`,
        `${coldNoRating.length} satışsız + puansız vitrin ürünü`,
        `${lowViewProxy.length} düşük görünürlük proxy’si`,
      ],
      moves: [
        {
          step: 1,
          title: "2 ürün kuralı",
          detail:
            "Bütçe ve görsel emeğini en yüksek paylı 2 ürüne yığ; üçüncüye geçmeden 7 gün bekle.",
        },
        {
          step: 2,
          title: "Sepet eşiğini düşür",
          detail:
            "Soft/cold’ta bir alt barem + ‘aynı gün kargo’ mesajı; hot’ta baremi yükseltme marjı al.",
        },
        {
          step: 3,
          title: "Favori→satış sızıntısı",
          detail:
            "Favorisi yüksek satmayan SKU’larda fiyat veya kargo vaadi sızıntıdır; önce onları düzelt.",
        },
      ],
      impact: "yüksek",
      horizonDays: 14,
    });
  }

  if (lowViewProxy.length > 0) {
    const names = lowViewProxy
      .slice(0, 3)
      .map((r) => r.product.shortName)
      .join(", ");
    narratives.push({
      id: nextId(),
      tone: "opportunity",
      headline: "Görünürlük düşük — önce trafik",
      thesis: "Düşük bant + satışsızlık = vitrin/SEO. Fiyat indirmek yetmez.",
      evidence: lowViewProxy.slice(0, 4).map((r) => {
        const band = r.sig ? viewBandLabel(r.sig.viewBand) : "?";
        const est = r.sig?.estimatedDailyViews;
        return `${r.product.shortName}: görünürlük ${band}${est != null ? ` (~${est}/gün tahmini)` : ""} · ${r.product.unitCount} satış`;
      }),
      moves: [
        {
          step: 1,
          title: "Başlık + kategori kelimesi",
          detail: `${names} için aranan renk/ölçü/malzeme kelimelerini başlığın ilk 60 karakterine koy.`,
        },
        {
          step: 2,
          title: "Kapak görseli A/B",
          detail:
            "Aynı ürünü 5 gün yeni kapakla izle; tıklama (proxy: favori artışı) yoksa görseli tekrar değiştir.",
        },
        {
          step: 3,
          title: "Düşük bütçeli reklam testi",
          detail:
            "Sadece stokta ve onSale olan düşük-bant SKU’ya 3 gün sabit bütçe; sipariş maliyeti hot’un 1.5× üstündeyse kes.",
        },
      ],
      impact: "yüksek",
      horizonDays: 10,
    });
  }

  if (coldNoRating.length > 0) {
    narratives.push({
      id: nextId(),
      tone: "trust",
      headline: "Puansız ürün tuzağı",
      thesis: `${coldNoRating.length} ürün satışsız + puansız. Önce güven, sonra reklam.`,
      evidence: coldNoRating.slice(0, 5).map((p) => {
        const stock = p.stockQty != null ? `stok ${p.stockQty}` : "stok ?";
        return `${p.shortName} · ${stock} · ${p.onSale === false ? "satışta değil" : "satışta"}`;
      }),
      moves: [
        {
          step: 1,
          title: "İlk 5 yorum stratejisi",
          detail:
            "Organik ilk siparişleri kuponla çek; alıcıdan doğal yorum iste (zorlama yasak). 5+ puan yorumu olmadan agresif reklam açma.",
        },
        {
          step: 2,
          title: "İçerikle güven",
          detail:
            "Ölçü tablosu, malzeme, kargo süresi ve ‘kutuda ne var’ görselleri; soru-cevap şablonunu önceden doldur.",
        },
        {
          step: 3,
          title: "Pasif stok ayıkla",
          detail:
            "30+ gündür 0 satış + 0 puan + yüksek stoksa pasife al veya set ürününe bağla; vitrin skorunu kirletmesin.",
        },
      ],
      impact: "orta",
      horizonDays: 21,
    });
  }

  if (highEngagementLowSale.length > 0) {
    narratives.push({
      id: nextId(),
      tone: "opportunity",
      headline: "Favori var, satış yok",
      thesis: "İlgi sızıyor: fiyat, termin veya varyantı düzelt.",
      evidence: highEngagementLowSale.map((r) => {
        const fav = r.sig?.favoriteCount ?? 0;
        return `${r.product.shortName}: ${fav} favori · ${r.product.unitCount} satış · tier ${r.product.tier}`;
      }),
      moves: [
        {
          step: 1,
          title: "Bir alt barem + 7 gün",
          detail:
            "Fiyat bölümündeki cut önerisini uygula; favori artışı devam edip satış gelmezse termin/kargo metnini sıkılaştır.",
        },
        {
          step: 2,
          title: "Varyant netliği",
          detail:
            "Renk/ölçü seçiminde ‘stokta yok’ gölgesi varsa satış ölür; tek satılabilir varyanta indir.",
        },
        {
          step: 3,
          title: "Sepet ortalaması paketi",
          detail:
            "Bu SKU’yu hot ürünün ‘birlikte al’ önerisine bağla; tek başına dönüşmeyen ilgiyi sepete taşı.",
        },
      ],
      impact: "yüksek",
      horizonDays: 7,
    });
  }

  const cargoFixes = pricing.filter((p) => p.action === "fix_cargo" || p.campaignTrap).slice(0, 6);
  const raise = pricing.filter((p) => p.action === "raise").slice(0, 4);
  const cut = pricing.filter((p) => p.action === "cut" || p.action === "anchor").slice(0, 5);

  if (cargoFixes.length) {
    narratives.push({
      id: nextId(),
      tone: "risk",
      headline: "200₺ altı kampanya tuzağı",
      thesis: "249→199 kargo bandını bozar. 219/249’a çek.",
      evidence: cargoFixes.map(
        (p) => `${p.productName}: ${p.saleTry}→${p.suggestedSaleTry}₺ (${p.baremCode})`,
      ),
      moves: [
        {
          step: 1,
          title: "199 kampanyasını kapat",
          detail: "Satışı 219/229/249 baremine al; listeyi sahte indirim yapma.",
        },
        {
          step: 2,
          title: "Kargo bandını koru",
          detail: "Yeni indirim asla 200 altına inmesin.",
        },
        {
          step: 3,
          title: "Favori sızıntısını ölç",
          detail: "Panel Excel yükle — sepet/görüntülenme ile doğrula.",
        },
      ],
      impact: "yüksek",
      horizonDays: 2,
    });
  }

  if (raise.length || cut.length) {
    narratives.push({
      id: nextId(),
      tone: "growth",
      headline: "Barem: yükselt / indir",
      thesis: "Hot+dar → yüksel. Soft → 200 üstü alt barem.",
      evidence: [
        ...raise.map(
          (p) => `↑ ${p.productName}: ${p.saleTry}→${p.suggestedSaleTry}₺`,
        ),
        ...cut.map(
          (p) =>
            `${p.action === "anchor" ? "◎" : "↓"} ${p.productName}: ${p.saleTry}→${p.suggestedSaleTry}₺`,
        ),
      ].slice(0, 6),
      moves: [
        {
          step: 1,
          title: "Önce cargo fix, sonra raise/cut",
          detail: "200 altını düzeltmeden indirim açma.",
        },
        {
          step: 2,
          title: "5–7 gün ölç",
          detail: "Adet artmazsa sorun fiyatta değil trafiktedir.",
        },
        {
          step: 3,
          title: "Reklam senkron",
          detail: "Raise sonrası ROAS; cut sonrası CPC düşmezse reklamı kıs.",
        },
      ],
      impact: "yüksek",
      horizonDays: 7,
    });
  }

  if (season && season.phase !== "normal") {
    narratives.push({
      id: nextId(),
      tone: season.phase === "peak_yilbasi" ? "growth" : "risk",
      headline: season.headline,
      thesis: season.detail,
      evidence: [
        `${season.phaseLabel} · yılbaşı pay %${season.seasonalSharePct}`,
        ...season.seasonalProducts
          .filter((p) => p.tag === "yilbasi")
          .slice(0, 4)
          .map((p) => `${p.productName}: ${p.unitCount} adet · ${p.risk}`),
        ...season.addIdeas.slice(0, 2),
      ],
      moves: season.steps,
      impact: "yüksek",
      horizonDays: season.phase === "peak_yilbasi" ? 14 : 7,
    });
  }

  if (funnel && funnel.source === "panel-excel" && funnel.insights.length) {
    narratives.push({
      id: nextId(),
      tone: "opportunity",
      headline: "Panel hunisi — gerçek görüntülenme/sepet",
      thesis: `${funnel.productCount} SKU · ${funnel.totals.sellerViews} satıcı görüntülenme · ${funnel.totals.addToCart} sepet`,
      evidence: funnel.insights.slice(0, 5).map((i) => `${i.title}: ${i.productName}`),
      moves: [
        {
          step: 1,
          title: "Sepette kayıpları düzelt",
          detail: "cart_no_order → kargo/termin/200₺ bandı.",
        },
        {
          step: 2,
          title: "Görülüp sepete girmeyenler",
          detail: "view_no_cart → kapak + fiyat eşiği.",
        },
        {
          step: 3,
          title: "Yüksek dönüşüme bütçe",
          detail: "high_convert SKU’lara reklam kaydır.",
        },
      ],
      impact: "yüksek",
      horizonDays: 5,
    });
  } else if (!funnel || funnel.source === "none") {
    narratives.push({
      id: nextId(),
      tone: "ops",
      headline: "Favori & Görüntülenme yükle",
      thesis: "Panel → Rapor → Favori & Görüntülenme → Excel/CSV buraya.",
      evidence: [
        "Integration API görüntülenme vermez",
        "Sepet/favori olmadan tavsiye kör kalır",
      ],
      moves: [
        {
          step: 1,
          title: "Panelden Excel indir",
          detail: "partner.trendyol.com → Rapor → Favori & Görüntülenme",
        },
        {
          step: 2,
          title: "CSV kaydet veya yapıştır",
          detail: "Arena’daki Panel Hunisi kutusuna yükle.",
        },
        {
          step: 3,
          title: "Yenile",
          detail: "Görüntülenme→sepet→sipariş quest’leri açılır.",
        },
      ],
      impact: "orta",
      horizonDays: 1,
    });
  }

  narratives.push({
    id: nextId(),
    tone: "ops",
    headline: termin.headline,
    thesis: termin.detail,
    evidence: [
      `Sözü olan paket: ${termin.withPromise}`,
      `Gecikme ${termin.overdue} · sıkışık ${termin.tight} · tamam ${termin.ok}`,
      termin.medianPromisedHours != null
        ? `Medyan vaat ${termin.medianPromisedHours} sa · öneri ${termin.recommendPromisedHours ?? "—"} sa`
        : "Medyan vaat hesaplanamadı",
      `Aksiyon: ${termin.action}`,
    ],
    moves: termin.steps,
    impact: termin.action === "lengthen" || termin.overdue > 0 ? "yüksek" : "orta",
    horizonDays: 5,
  });

  const hot = products.filter((p) => p.tier === "hot").slice(0, 3);
  if (hot.length > 0 && (totals.unitTrendPct ?? 0) >= -10) {
    narratives.push({
      id: nextId(),
      tone: "growth",
      headline: "Hot ürünleri ölçekle",
      thesis: "İlerleme soft’tan değil hot stok/reklamdan gelir.",
      evidence: hot.map(
        (p) =>
          `${p.shortName}: pay %${p.sharePct} · ${p.unitsPerDay}/gün · stok ${p.stockQty ?? "?"}`,
      ),
      moves: [
        {
          step: 1,
          title: "7 günlük üretim tamponu",
          detail: `${hot.map((h) => h.shortName).join(", ")} için stock-out’u önle.`,
        },
        {
          step: 2,
          title: "Reklam payını kaydır",
          detail: "Soft’tan kesilen bütçenin %70’ini hot’a ver; %30 rising testine.",
        },
        {
          step: 3,
          title: "Set / ikinci ürün",
          detail: "Hot siparişine düşük maliyetli aksesuar bağla; adet/sipariş’i büyüt.",
        },
      ],
      impact: "yüksek",
      horizonDays: 14,
    });
  }

  // Deduplicate by headline similarity — keep order, cap
  const unique = narratives.slice(0, 8);

  const executiveSummary = [
    `${totals.siparisSayisi} sipariş · ${totals.satilanAdet} adet`,
    totals.unitTrendPct != null
      ? `%${totals.unitTrendPct > 0 ? "+" : ""}${totals.unitTrendPct}`
      : null,
    `XP ${progress} · ${progressLabel}`,
    cargoFixes.length ? `${cargoFixes.length} kargo-fix` : null,
    raise.length || cut.length ? `${raise.length}↑ ${cut.length}↓ barem` : null,
    season ? season.phaseLabel : null,
    `termin ${termin.action}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const weeklyPlan = [
    {
      day: "Pzt",
      focus: cargoFixes.length ? "200₺ altı fiyat düzelt" : "Termin + Picking",
      why: cargoFixes.length
        ? `${cargoFixes.length} SKU 199 tuzağında.`
        : termin.overdue > 0
          ? "Geciken paketleri temizle."
          : "Söz–fiili farkı ölç.",
    },
    {
      day: "Sal",
      focus: season?.phase === "peak_yilbasi" ? "Yılbaşı stok tavanı" : "Barem raise/cut",
      why: season?.phase === "peak_yilbasi"
        ? "Ocak için fazla basma."
        : raise.length || cut.length
          ? `${raise.length + cut.length} barem aksiyonu.`
          : "Hot/soft fiyat tara.",
    },
    {
      day: "Çar",
      focus: funnel?.source === "panel-excel" ? "Huni sızıntı fix" : "Panel Excel yükle",
      why:
        funnel?.source === "panel-excel"
          ? `${funnel.insights.length} huni insight.`
          : "Favori & Görüntülenme olmadan körsün.",
    },
    {
      day: "Per",
      focus:
        season && season.phase !== "normal"
          ? "Ocak / evergreen vitrin"
          : "Puansız ürün güveni",
      why:
        season && season.phase !== "normal"
          ? season.addIdeas[0] ?? "Evergreen öne al."
          : coldNoRating.length
            ? `${coldNoRating.length} puansız.`
            : "Q&A boşalt.",
    },
    {
      day: "Cum",
      focus: "Hot ölçek + reklam kaydır",
      why: "Yılbaşı reklamını evergreen’e kaydır.",
    },
    {
      day: "Cmt–Paz",
      focus: "Ölç + sonraki sprint",
      why: "Adet, huni, barem, sezon payı.",
    },
  ];

  // Merge top advice titles into evidence if thin
  if (unique.length < 3) {
    for (const adv of [...input.advice].sort(
      (a, b) => severityRank(b.severity) - severityRank(a.severity),
    ).slice(0, 2)) {
      unique.push({
        id: nextId(),
        tone: adv.severity === "critical" || adv.severity === "high" ? "risk" : "growth",
        headline: adv.title,
        thesis: adv.why,
        evidence: [`Kaynak: otomatik tavsiye · ${adv.severity}`],
        moves: adv.steps,
        impact: adv.severity === "critical" ? "yüksek" : "orta",
        horizonDays: 7,
      });
    }
  }

  return {
    executiveSummary,
    progressScore: progress,
    progressLabel,
    narratives: unique.slice(0, 8),
    weeklyPlan,
  };
}
