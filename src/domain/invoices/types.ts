export type InvoiceQueueFilter =
  | "kesilmemis"
  | "all"
  | "yukleme_bekliyor"
  | "tamamlanan";

/** Durable local + reconciled workflow state. */
export type InvoiceWorkflowStatus =
  | "kesilmemis"
  | "durum_dogrulanamadi"
  | "kesiliyor"
  | "fatura_kesildi"
  | "yukleme_bekliyor"
  | "trendyol_yuklendi"
  | "yukleme_basarisiz";

export type InvoiceAuditEvent = {
  at: string;
  action: string;
  detail: string;
  actor: "admin" | "system" | "sandbox";
};

export type InvoiceRecord = {
  /** Stable grouping key — orderNumber when provider groups by order. */
  idempotencyKey: string;
  orderNumber: string;
  packageIds: string[];
  buyerName: string;
  orderDate: string;
  amountTry: number | null;
  status: InvoiceWorkflowStatus;
  trendyolInvoiceStatus: string | null;
  provider: "robom" | "sandbox" | "ebelge" | "none";
  providerInvoiceId: string | null;
  invoiceNumber: string | null;
  invoiceLink: string | null;
  /** Relative or absolute path hint for stored official PDF (admin download). */
  pdfArtifactKey?: string | null;
  ettn?: string | null;
  issuedAt: string | null;
  uploadedAt: string | null;
  lastError: string | null;
  audit: InvoiceAuditEvent[];
  updatedAt: string;
};

export type InvoiceQueueRow = {
  id: string;
  idempotencyKey: string;
  orderNumber: string;
  packageId: string;
  packageIds: string[];
  buyerName: string;
  orderDate: string;
  amountTry: number | null;
  status: InvoiceWorkflowStatus;
  statusLabel: string;
  trendyolInvoiceStatus: string | null;
  providerInvoiceId: string | null;
  invoiceNumber: string | null;
  invoiceLink: string | null;
  lastError: string | null;
  canRetryUpload: boolean;
  canDownloadPdf: boolean;
  canDownloadXml: boolean;
  canOpenRobom: boolean;
  /** Start Fatura Kes / önizleme (UI köprüsü veya API). */
  canIssueLive: boolean;
  /** UI köprüsü ile taslak önizleme mümkün. */
  canPreviewViaUiBridge: boolean;
  robomUrl: string;
  /** Liste kaynağı etiketi (ör. "Robom taslağı"). */
  sourceLabel?: string | null;
};

export type InvoiceStoreFile = {
  updatedAt: string;
  records: InvoiceRecord[];
};
