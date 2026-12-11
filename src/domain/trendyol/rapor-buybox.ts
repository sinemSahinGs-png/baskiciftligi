export type BuyboxEventKind = "rival" | "lost" | "won" | "still_out";

export type BuyboxAlert = {
  id: string;
  kind: BuyboxEventKind;
  barcode: string;
  productName: string;
  order: number | null;
  previousOrder: number | null;
  buyboxPrice: number | null;
  yourSaleTry: number | null;
  secondBuyboxPrice: number | null;
  hasMultipleSeller: boolean;
  headline: string;
  detail: string;
};

export type BuyboxSnapshot = {
  checkedAt: string;
  checkedCount: number;
  holdingCount: number;
  contestedHolding: number;
  lostCount: number;
  multiSellerCount: number;
  alerts: BuyboxAlert[];
  note: string;
};

export type BuyboxStateRow = {
  barcode: string;
  productName: string;
  saleTry: number | null;
  buyboxOrder: number | null;
  buyboxPrice: number | null;
  hasMultipleSeller: boolean;
  secondBuyboxPrice: number | null;
};

export type BuyboxPrevRow = {
  barcode: string;
  buyboxOrder: number | null;
};

function isHolding(order: number | null) {
  return order === 1;
}

function priceGapLine(yourSaleTry: number | null, buyboxPrice: number | null) {
  if (yourSaleTry == null || buyboxPrice == null) return null;
  const gap = Math.round((yourSaleTry - buyboxPrice) * 100) / 100;
  if (gap > 0) return `sen +${gap}₺`;
  if (gap < 0) return `sen ${gap}₺ ucuz`;
  return "fiyat eşit";
}

export function buildBuyboxSnapshot(input: {
  current: BuyboxStateRow[];
  previous: BuyboxPrevRow[];
  nowMs?: number;
}): BuyboxSnapshot {
  const nowMs = input.nowMs ?? Date.now();
  const prevMap = new Map(
    input.previous.map((row) => [row.barcode.toLocaleLowerCase("tr-TR"), row]),
  );

  const alerts: BuyboxAlert[] = [];
  let holdingCount = 0;
  let contestedHolding = 0;
  let lostCount = 0;
  let multiSellerCount = 0;

  for (const row of input.current) {
    const key = row.barcode.toLocaleLowerCase("tr-TR");
    const prev = prevMap.get(key);
    const order = row.buyboxOrder;
    const holding = isHolding(order);
    const prevOrder = prev?.buyboxOrder ?? null;
    const hadPrev = prev != null;
    const wasHolding = isHolding(prevOrder);
    const gap = priceGapLine(row.saleTry, row.buyboxPrice);

    if (holding) {
      holdingCount += 1;
      if (row.hasMultipleSeller) contestedHolding += 1;
    } else if (order != null && order > 1) {
      lostCount += 1;
    }

    // Asıl liste: başka satıcı olan ürünler (buybox kazanmak önemli değil)
    if (row.hasMultipleSeller) {
      multiSellerCount += 1;
      let kind: BuyboxEventKind = "rival";
      let headline = `Rakip satıcı · ${row.productName}`;
      if (hadPrev && wasHolding && !holding && order != null) {
        kind = "lost";
        headline = `Buybox kaybettin · ${row.productName}`;
      } else if (hadPrev && !wasHolding && holding) {
        kind = "won";
        headline = `Buybox sende (rakip var) · ${row.productName}`;
      } else if (!holding && order != null && order > 1) {
        kind = "still_out";
        headline = `Rakip önde · ${row.productName}`;
      }

      alerts.push({
        id: `rival:${row.barcode}`,
        kind,
        barcode: row.barcode,
        productName: row.productName,
        order,
        previousOrder: prevOrder,
        buyboxPrice: row.buyboxPrice,
        yourSaleTry: row.saleTry,
        secondBuyboxPrice: row.secondBuyboxPrice,
        hasMultipleSeller: true,
        headline,
        detail: [
          holding ? "sıra 1 (sende)" : order != null ? `sıra ${order}` : "sıra ?",
          row.buyboxPrice != null ? `buybox ${row.buyboxPrice}₺` : null,
          gap,
          row.secondBuyboxPrice != null ? `2. ${row.secondBuyboxPrice}₺` : null,
          row.saleTry != null ? `sen ${row.saleTry}₺` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      });
      continue;
    }

    // Tek satıcı ama yakın zamanda kayıp/kazanç olduysa yine göster
    if (hadPrev && wasHolding && !holding && order != null) {
      lostCount += 1;
      alerts.push({
        id: `lost:${row.barcode}`,
        kind: "lost",
        barcode: row.barcode,
        productName: row.productName,
        order,
        previousOrder: prevOrder,
        buyboxPrice: row.buyboxPrice,
        yourSaleTry: row.saleTry,
        secondBuyboxPrice: row.secondBuyboxPrice,
        hasMultipleSeller: false,
        headline: `Buybox kaybettin · ${row.productName}`,
        detail: [`Sıra ${order} (önce 1)`, gap, row.buyboxPrice != null ? `buybox ${row.buyboxPrice}₺` : null]
          .filter(Boolean)
          .join(" · "),
      });
    }
  }

  const rank = (k: BuyboxEventKind) =>
    k === "lost" ? 0 : k === "still_out" ? 1 : k === "rival" ? 2 : 3;
  alerts.sort(
    (a, b) =>
      rank(a.kind) - rank(b.kind) ||
      (a.order ?? 99) - (b.order ?? 99) ||
      a.productName.localeCompare(b.productName, "tr"),
  );

  return {
    checkedAt: new Date(nowMs).toISOString(),
    checkedCount: input.current.length,
    holdingCount,
    contestedHolding,
    lostCount,
    multiSellerCount,
    alerts: alerts.slice(0, 40),
    note:
      multiSellerCount === 0
        ? "Başka satıcılı ürün yok — hepsi tek satıcı."
        : `${multiSellerCount} üründe rakip satıcı · ${lostCount} buybox dışarıda · ${contestedHolding} elde ama rekabetli`,
  };
}

export const EMPTY_BUYBOX: BuyboxSnapshot = {
  checkedAt: "",
  checkedCount: 0,
  holdingCount: 0,
  contestedHolding: 0,
  lostCount: 0,
  multiSellerCount: 0,
  alerts: [],
  note: "Buybox henüz kontrol edilmedi.",
};
