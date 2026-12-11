import {
  nextCourierAtMs,
  remainingLabel,
} from "@/domain/shipping-labels/istanbul-clock";
import type { PrintStatus } from "@/domain/shipping-labels/types";

export type PrepTone = "red" | "orange" | "amber" | "green";
export type PrepFilter = "all" | "acil" | "hazirlanacak" | "kargo-hazir" | "barkod-basildi";

export type PrepLine = {
  name: string;
  quantity: number;
  sku: string;
  barcode: string;
  color: string;
  variant: string;
  imageUrl: string;
  shortName: string;
  imageSource: "catalog" | "trendyol" | "line" | "";
  imageMiss: "barcode" | "sku" | "image" | "";
};

export type PrepPackage = {
  packageId: string;
  orderNumber: string;
  items: PrepLine[];
  cargoTrackingNumber: string;
  cargoProviderName: string;
  trendyolStatus: string;
  orderDate: string;
  lastDispatchAt: string | null;
  origin: "trendyol" | "demo";
  buyerName: string;
  buyerAddressLine?: string;
  invoiceStatus?: string | null;
  invoiceLink?: string | null;
  totalPriceTry?: number | null;
};

export type PrepCard = PrepPackage & {
  cargoReady: boolean;
  cargoReadyAt: string | null;
  printStatus: PrintStatus | null;
  barcodePrinted: boolean;
  tone: PrepTone;
  reasons: string[];
  lastDispatchLabel: string;
  lastDispatchRemaining: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const ORANGE_MS = 36 * 60 * 60 * 1000;

export function isBarcodePrinted(status: PrintStatus | null | undefined) {
  return status === "printed";
}

export function classifyPrepPackage(input: {
  cargoReady: boolean;
  lastDispatchAt: string | null;
  nowMs: number;
  nextCourierMs: number;
}): { tone: PrepTone; reasons: string[] } {
  const { cargoReady, lastDispatchAt, nowMs, nextCourierMs } = input;
  if (cargoReady) {
    const reasons: string[] = ["Kargo hazır"];
    if (lastDispatchAt) {
      const due = Date.parse(lastDispatchAt);
      if (Number.isFinite(due) && due < nowMs) reasons.push("Gecikti");
    }
    return { tone: "green", reasons };
  }

  if (!lastDispatchAt) {
    return {
      tone: "amber",
      reasons: ["Son gönderim tarihi yok", "Hazırlanacak"],
    };
  }

  const due = Date.parse(lastDispatchAt);
  if (!Number.isFinite(due)) {
    return {
      tone: "amber",
      reasons: ["Son gönderim tarihi yok", "Hazırlanacak"],
    };
  }

  const remaining = due - nowMs;
  const reasons: string[] = [];
  let red = false;

  if (remaining < 0) {
    red = true;
    reasons.push("Gecikti");
  }
  if (remaining >= 0 && remaining < DAY_MS) {
    red = true;
    reasons.push("Son gönderime 24 saatten az kaldı");
  }
  if (due <= nextCourierMs) {
    red = true;
    reasons.push("Sonraki kuryeyi bekleyemez");
  }

  if (red) {
    return { tone: "red", reasons };
  }

  if (remaining <= ORANGE_MS) {
    return {
      tone: "orange",
      reasons: ["Geri sayım yaklaşıyor", "Hazırlanacak"],
    };
  }

  return { tone: "amber", reasons: ["Hazırlanacak"] };
}

export function decoratePrepCard(
  pkg: PrepPackage,
  extras: {
    cargoReady: boolean;
    cargoReadyAt: string | null;
    printStatus: PrintStatus | null;
    nowMs: number;
  },
): PrepCard {
  const nextCourierMs = nextCourierAtMs(extras.nowMs);
  const { tone, reasons } = classifyPrepPackage({
    cargoReady: extras.cargoReady,
    lastDispatchAt: pkg.lastDispatchAt,
    nowMs: extras.nowMs,
    nextCourierMs,
  });
  const dueMs = pkg.lastDispatchAt ? Date.parse(pkg.lastDispatchAt) : NaN;
  return {
    ...pkg,
    cargoReady: extras.cargoReady,
    cargoReadyAt: extras.cargoReadyAt,
    printStatus: extras.printStatus,
    barcodePrinted: isBarcodePrinted(extras.printStatus),
    tone,
    reasons,
    lastDispatchLabel: pkg.lastDispatchAt
      ? remainingLabel(dueMs - extras.nowMs)
      : "Son gönderim tarihi yok",
    lastDispatchRemaining: pkg.lastDispatchAt && Number.isFinite(dueMs)
      ? remainingLabel(dueMs - extras.nowMs)
      : null,
  };
}

function groupRank(card: PrepCard) {
  if (!card.cargoReady && card.tone === "red") return 0;
  if (!card.cargoReady) return 1;
  return 2;
}

export function sortPrepCards(cards: PrepCard[]): PrepCard[] {
  return [...cards].sort((a, b) => {
    const group = groupRank(a) - groupRank(b);
    if (group !== 0) return group;
    const aDue = a.lastDispatchAt ? Date.parse(a.lastDispatchAt) : Number.POSITIVE_INFINITY;
    const bDue = b.lastDispatchAt ? Date.parse(b.lastDispatchAt) : Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.packageId.localeCompare(b.packageId, "en", { numeric: true });
  });
}

export function countPrepCards(cards: PrepCard[]) {
  return {
    acil: cards.filter((card) => !card.cargoReady && card.tone === "red").length,
    hazirlanacak: cards.filter((card) => !card.cargoReady).length,
    kargoHazir: cards.filter((card) => card.cargoReady).length,
    barkodBasildi: cards.filter((card) => card.barcodePrinted).length,
  };
}

export function filterPrepCards(cards: PrepCard[], filter: PrepFilter) {
  switch (filter) {
    case "acil":
      return cards.filter((card) => !card.cargoReady && card.tone === "red");
    case "hazirlanacak":
      return cards.filter((card) => !card.cargoReady);
    case "kargo-hazir":
      return cards.filter((card) => card.cargoReady);
    case "barkod-basildi":
      return cards.filter((card) => card.barcodePrinted);
    default:
      return cards;
  }
}
