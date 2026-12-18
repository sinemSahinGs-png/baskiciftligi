export type PrinterKind = "bambu" | "moonraker" | "elegoo" | "generic";

export type PrinterRunStatus =
  | "printing"
  | "finished"
  | "idle"
  | "offline"
  | "paused"
  | "error";

export type PrinterGroup = "bambu-a1" | "bambu-mini" | "ender" | "elegoo-saturn" | "other";

export type BambuModelLabel = "A1 mini" | "A1" | "A1 Combo" | "Bambu";

export type PrinterLiveJob = {
  jobId: string;
  title: string;
  /**
   * Raw printer path / MQTT gcode_file / local Trendyol fileName.
   * Prefer this over pretty `title` when matching plate previews.
   */
  sourceFile?: string | null;
  progressPct: number;
  remainingSec: number | null;
  startedAt: string | null;
  imageUrl: string;
  /** Maps to workshop-stock variantKey when set (bc:… / sku:…). */
  variantKey: string | null;
  barcode: string | null;
  sku: string | null;
  quantity: number;
};

export type FarmPrinter = {
  id: string;
  /** Display name (Studio’daki isim / elle verdiğin ad). */
  name: string;
  kind: PrinterKind;
  group: PrinterGroup;
  modelLabel: BambuModelLabel | "";
  /** When true, auto AMS/serial classify must not overwrite modelLabel/group. */
  modelLocked: boolean;
  /** LAN host or IP, e.g. 192.168.1.50 or printer.local */
  host: string;
  port: number;
  enabled: boolean;
  /**
   * Auth secret: Moonraker API key, or Bambu LAN access code (yazıcı ekranı / Studio).
   */
  token: string;
  /** Bambu device serial (MQTT topic). Empty for non-Bambu. */
  serial: string;
  status: PrinterRunStatus;
  lastSeenAt: string | null;
  lastError: string | null;
  job: PrinterLiveJob | null;
  /** Last successfully stocked job id (idempotent). */
  lastStockedJobId: string | null;
};

export type PrinterFarmState = {
  updatedAt: string;
  printers: FarmPrinter[];
  /** serial → Studio display name overrides */
  studioNames: Record<string, string>;
  stockEvents: Array<{
    id: string;
    at: string;
    printerId: string;
    jobId: string;
    variantKey: string;
    quantity: number;
    ok: boolean;
    detail: string;
  }>;
};

export type PrinterFarmSnapshot = {
  state: PrinterFarmState;
  totals: {
    total: number;
    printing: number;
    finished: number;
    idle: number;
    offline: number;
    paused: number;
    error: number;
  };
  groups: Array<{
    id: PrinterGroup;
    label: string;
    printers: FarmPrinter[];
  }>;
  trendyolFiles?: Array<{ name: string; size: number; mtimeMs: number }>;
};
