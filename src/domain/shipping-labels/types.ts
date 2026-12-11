export const LABEL_TEMPLATE_ID = "cargo-barcode-50x30";
export const LABEL_TEMPLATE_NAME = "50×30 kargo barkodu";

export const TRENDYOL_EXPRESS_PROVIDER = "Trendyol Express";

/** Satıcı paneli İşleme Alınanlar = API status Picking (ID eşleşmesiyle doğrulandı). */
export const PROCESSING_STAGE_STATUS = "Picking";
/** Satıcı paneli Yeni = API status Created. */
export const NEW_STAGE_STATUS = "Created";

export const PRINT_STATUSES = [
  "unprinted",
  "waiting_tracking",
  "queued",
  "printing",
  "printed",
  "needs_check",
  "cancelled",
] as const;

export type PrintStatus = (typeof PRINT_STATUSES)[number];

export type PrintMode = "auto" | "manual";

export type PackageLine = {
  name: string;
  quantity: number;
  sku?: string;
  barcode?: string;
  color?: string;
  variant?: string;
  imageUrl?: string;
  shortName?: string;
  imageSource?: "catalog" | "trendyol" | "line" | "";
  imageMiss?: "barcode" | "sku" | "image" | "";
};

export type PackageOrigin = "trendyol" | "demo";

export type ExpressPackage = {
  packageId: string;
  orderNumber: string;
  items: PackageLine[];
  cargoTrackingNumber: string;
  cargoProviderName: string;
  trendyolStatus: string;
  orderDate: string;
  origin: PackageOrigin;
  /** Verified Trendyol agreedDeliveryDate; null if the API omitted it. */
  lastDispatchAt: string | null;
  /** Authorized Trendyol shipment/invoice name when the API sends it. */
  buyerName: string;
  /** Compact delivery place for B1 labels, e.g. "Kadıköy / İstanbul". */
  buyerAddressLine?: string;
  /** 50×30 short product line, catalog-derived. */
  labelSummary?: string;
  /**
   * Trendyol package invoiceStatus when the API sends it:
   * NotInvoiced | Received | Rejected | Invoiced
   */
  invoiceStatus?: string | null;
  /** Populated when Trendyol already has an invoice link. */
  invoiceLink?: string | null;
  /** Package total TRY when present on the shipment payload. */
  totalPriceTry?: number | null;
};

export type ShippingDataSourceMode = "live" | "demo" | "error";

export type ShippingDataSource = {
  mode: ShippingDataSourceMode;
  label: "Canlı Trendyol" | "Demo" | "Trendyol bağlantı hatası";
  envFiles: string[];
  credentials: {
    sellerId: boolean;
    apiKey: boolean;
    apiSecret: boolean;
  };
  apiStatus: number | null;
  rawOrderCount: number | null;
  expressCount: number;
  processingCount: number | null;
  error: string | null;
  fresh: boolean;
  rateLimited: boolean;
};

export type TrackedPackage = ExpressPackage & {
  firstSeenAt: string;
  trackingFirstSeenAt: string | null;
  lastSeenAt: string;
  printStatus: PrintStatus;
  autoEligible: boolean;
  /** Present in the first poll after the panel opened; never auto-printed. */
  fromFirstSync: boolean;
  hadTrackingOnFirstSee: boolean;
  holdReason: string | null;
  holdUntil: number | null;
  /** Set only after B1/manual print outcome `printed`. Bulk/baseline marks are not verified. */
  printVerifiedAt: string | null;
};

export type PrintJob = {
  key: string;
  packageId: string;
  cargoTrackingNumber: string;
  mode: PrintMode;
  claimedBy: string | null;
  claimedUntil: number | null;
  /** Captured at enqueue so auto-print does not race React/package state. */
  buyerName?: string;
  buyerAddressLine?: string;
  productLine?: string;
};

export type ShippingLabelSettings = {
  autoPrintEnabled: boolean;
  autoPrintEnabledAt: string | null;
};

export type ShippingLabelState = {
  firstSyncCompleted: boolean;
  settings: ShippingLabelSettings;
  packages: TrackedPackage[];
  autoPrintedKeys: string[];
  jobs: PrintJob[];
  demoTick: number;
  /** İşleme Alınanlar paketleri otomatik açıldığı anda. */
  autoBaselineIds: string[];
  /** Otomatik açıldığı anda görülen sipariş numaraları. */
  autoBaselineOrderNumbers: string[];
  /** Otomatik açıkken Yeni (Created) olarak görülen sipariş numaraları. */
  watchedNewOrderNumbers: string[];
  /** Sıradaki paketi yazdır: bir sonraki paket ID. null = en yeniden başla. */
  sequentialNextId: string | null;
  sequentialDone: boolean;
  queuePaused: boolean;
  /** Local packing flag only. Never sent to Trendyol. */
  cargoReadyByPackageId: Record<string, string>;
};

export function printKey(packageId: string, cargoTrackingNumber: string): string {
  return `${packageId}:${cargoTrackingNumber}`;
}

export function printStatusLabel(status: PrintStatus): string {
  switch (status) {
    case "unprinted":
      return "Basılmadı";
    case "waiting_tracking":
      return "Takip bekleniyor";
    case "queued":
      return "Kuyrukta";
    case "printing":
      return "Basılıyor";
    case "printed":
      return "Basılı";
    case "needs_check":
      return "Kontrol gerekli";
    case "cancelled":
      return "İptal";
  }
}
