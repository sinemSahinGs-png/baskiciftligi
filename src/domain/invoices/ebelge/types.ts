/** Kurus-integer money — never float TL for totals. */
export type MoneyKurus = number;

export type EBelgeDocumentType = "EFATURA" | "EARSIVFATURA";

export type EBelgeLineInput = {
  name: string;
  quantity: number;
  /** Unit price including VAT, kuruş. */
  unitPriceGrossKurus: number;
  vatRatePercent: number;
  barcode?: string;
  sku?: string;
};

export type EBelgeParty = {
  name: string;
  taxOrNationalId: string;
  taxOffice?: string | null;
  addressLines: string[];
  city?: string | null;
  district?: string | null;
  country?: string | null;
  email?: string | null;
  phone?: string | null;
  isCompany: boolean;
};

export type EBelgeShipmentMeta = {
  carrierTitle?: string | null;
  carrierTaxId?: string | null;
  shipDateIso?: string | null;
  webSite?: string | null;
  paymentMeans?: string | null;
  paymentDateIso?: string | null;
};

export type EBelgeIssueRequest = {
  /** Idempotency for provider — order/package scoped. */
  idempotencyKey: string;
  orderNumber: string;
  shipmentPackageId: string;
  documentType: EBelgeDocumentType;
  issueDateIso: string;
  currency: "TRY";
  seller: EBelgeParty;
  buyer: EBelgeParty;
  lines: EBelgeLineInput[];
  /** Gross payable kuruş (VAT included). */
  payableGrossKurus: MoneyKurus;
  shipment?: EBelgeShipmentMeta;
  notes?: string[];
};

export type EBelgeIssueResult = {
  ok: boolean;
  providerInvoiceId: string | null;
  invoiceNumber: string | null;
  ettn: string | null;
  documentType: EBelgeDocumentType | null;
  status: "issued" | "pending" | "failed" | "already_issued";
  pdfReady: boolean;
  error: string | null;
};

export type EBelgeStatusResult = {
  ok: boolean;
  providerInvoiceId: string;
  invoiceNumber: string | null;
  ettn: string | null;
  status: "issued" | "pending" | "failed" | "already_issued";
  pdfReady: boolean;
  error: string | null;
};

export type EBelgePdfResult = {
  ok: boolean;
  bytes: Uint8Array | null;
  contentType: string;
  error: string | null;
};

export type EBelgeXmlResult = {
  ok: boolean;
  bytes: Uint8Array | null;
  contentType: string;
  error: string | null;
};

export type EBelgeProviderId = "sandbox" | "generic_http" | "none";

export type EBelgeProvider = {
  id: EBelgeProviderId;
  displayName: string;
  configured: boolean;
  /** Live issuance allowed only when env + provider agree. */
  canIssueLive: boolean;
  issue(request: EBelgeIssueRequest): Promise<EBelgeIssueResult>;
  getStatus(providerInvoiceId: string): Promise<EBelgeStatusResult>;
  downloadPdf(providerInvoiceId: string): Promise<EBelgePdfResult>;
  downloadXml?(providerInvoiceId: string): Promise<EBelgeXmlResult>;
};

export type InvoicePackageDetail = {
  packageId: string;
  orderNumber: string;
  trendyolStatus: string;
  invoiceStatus: string | null;
  invoiceLink: string | null;
  orderDateIso: string;
  buyerName: string;
  buyerTaxOrNationalId: string | null;
  buyerTaxOffice: string | null;
  buyerIsCompany: boolean;
  addressLines: string[];
  city: string | null;
  district: string | null;
  country: string | null;
  email: string | null;
  phone: string | null;
  cargoProviderName: string | null;
  cargoTrackingNumber: string | null;
  lines: Array<{
    name: string;
    quantity: number;
    unitPriceGrossTry: number | null;
    lineGrossTry: number | null;
    vatRatePercent: number | null;
    barcode: string;
    sku: string;
  }>;
  packageGrossTry: number | null;
  storeFrontCode: string | null;
  missingFields: string[];
};
