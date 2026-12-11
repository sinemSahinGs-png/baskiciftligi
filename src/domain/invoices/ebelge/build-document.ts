import { splitGrossByVat, sumKurus, tryToKurus } from "@/domain/invoices/ebelge/money";
import type {
  EBelgeDocumentType,
  EBelgeIssueRequest,
  EBelgeLineInput,
  EBelgeParty,
  InvoicePackageDetail,
} from "@/domain/invoices/ebelge/types";

export type SellerProfile = {
  name: string;
  taxOrNationalId: string;
  taxOffice?: string | null;
  addressLines: string[];
  city?: string | null;
  district?: string | null;
  phone?: string | null;
  email?: string | null;
  webSite?: string | null;
};

export function resolveDocumentType(buyer: {
  taxOrNationalId: string | null;
  isCompany: boolean;
}): EBelgeDocumentType {
  const id = (buyer.taxOrNationalId || "").replace(/\D/g, "");
  // VKN = 10 digits → e-Fatura candidate; TCKN 11 → e-Arşiv (integrator may still validate Gib).
  if (buyer.isCompany || id.length === 10) return "EFATURA";
  return "EARSIVFATURA";
}

export function buildLinesFromPackage(detail: InvoicePackageDetail): {
  lines: EBelgeLineInput[];
  payableGrossKurus: number;
  mismatch: string | null;
} {
  const lines: EBelgeLineInput[] = detail.lines.map((line) => {
    const qty = Math.max(1, Math.round(line.quantity));
    const lineGross =
      line.lineGrossTry != null
        ? tryToKurus(line.lineGrossTry)
        : tryToKurus((line.unitPriceGrossTry ?? 0) * qty);
    const unitGross = Math.round(lineGross / qty);
    const vatRate = line.vatRatePercent ?? 20;
    return {
      name: line.name,
      quantity: qty,
      unitPriceGrossKurus: unitGross,
      vatRatePercent: vatRate,
      barcode: line.barcode || undefined,
      sku: line.sku || undefined,
    };
  });

  const sumLines = sumKurus(
    lines.map((line) => line.unitPriceGrossKurus * line.quantity),
  );
  const packageGross = tryToKurus(detail.packageGrossTry ?? 0);
  const delta = Math.abs(sumLines - packageGross);
  // Allow 1 kuruş rounding drift; larger gaps block issue.
  const mismatch =
    packageGross > 0 && delta > 1
      ? `Kalem toplamı (${sumLines}) paket tutarıyla (${packageGross}) kuruş uyuşmuyor.`
      : null;

  return {
    lines,
    payableGrossKurus: packageGross > 0 ? packageGross : sumLines,
    mismatch,
  };
}

export function summarizeVat(lines: EBelgeLineInput[]): Array<{
  vatRatePercent: number;
  netKurus: number;
  vatKurus: number;
  grossKurus: number;
}> {
  const byRate = new Map<number, { net: number; vat: number; gross: number }>();
  for (const line of lines) {
    const gross = line.unitPriceGrossKurus * line.quantity;
    const split = splitGrossByVat(gross, line.vatRatePercent);
    const prev = byRate.get(line.vatRatePercent) ?? { net: 0, vat: 0, gross: 0 };
    prev.net += split.netKurus;
    prev.vat += split.vatKurus;
    prev.gross += split.grossKurus;
    byRate.set(line.vatRatePercent, prev);
  }
  return [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([vatRatePercent, row]) => ({
      vatRatePercent,
      netKurus: row.net,
      vatKurus: row.vat,
      grossKurus: row.gross,
    }));
}

export function buildEBelgeIssueRequest(input: {
  detail: InvoicePackageDetail;
  seller: SellerProfile;
  idempotencyKey: string;
  issueDateIso?: string;
}): { request: EBelgeIssueRequest | null; error: string | null } {
  const built = buildLinesFromPackage(input.detail);
  if (built.mismatch) return { request: null, error: built.mismatch };
  if (!built.lines.length) return { request: null, error: "Fatura kalemi yok." };

  const buyer: EBelgeParty = {
    name: input.detail.buyerName || "Alıcı",
    taxOrNationalId: (input.detail.buyerTaxOrNationalId || "").replace(/\D/g, "") || "11111111111",
    taxOffice: input.detail.buyerTaxOffice,
    addressLines: input.detail.addressLines.length
      ? input.detail.addressLines
      : ["Adres belirtilmedi"],
    city: input.detail.city,
    district: input.detail.district,
    country: input.detail.country || "Türkiye",
    email: input.detail.email,
    phone: input.detail.phone,
    isCompany: input.detail.buyerIsCompany,
  };

  const seller: EBelgeParty = {
    name: input.seller.name,
    taxOrNationalId: input.seller.taxOrNationalId.replace(/\D/g, ""),
    taxOffice: input.seller.taxOffice,
    addressLines: input.seller.addressLines,
    city: input.seller.city,
    district: input.seller.district,
    country: "Türkiye",
    email: input.seller.email,
    phone: input.seller.phone,
    isCompany: true,
  };

  if (seller.taxOrNationalId.length < 10) {
    return {
      request: null,
      error: "Satıcı VKN/TCKN tanımlı değil (EBELGE_SELLER_VKN).",
    };
  }

  const documentType = resolveDocumentType(buyer);
  const request: EBelgeIssueRequest = {
    idempotencyKey: input.idempotencyKey,
    orderNumber: input.detail.orderNumber,
    shipmentPackageId: input.detail.packageId,
    documentType,
    issueDateIso: input.issueDateIso ?? new Date().toISOString(),
    currency: "TRY",
    seller,
    buyer,
    lines: built.lines,
    payableGrossKurus: built.payableGrossKurus,
    shipment: {
      carrierTitle: input.detail.cargoProviderName,
      shipDateIso: null,
      webSite: input.seller.webSite ?? "trendyol.com",
      paymentMeans: "KREDIKARTI/BANKAKARTI",
      paymentDateIso: input.detail.orderDateIso.slice(0, 10),
    },
    notes: [
      "Bu satış internet üzerinden yapılmıştır.",
      "e-Arşiv/e-Fatura izni kapsamında elektronik ortamda iletilmiştir.",
    ],
  };

  return { request, error: null };
}
