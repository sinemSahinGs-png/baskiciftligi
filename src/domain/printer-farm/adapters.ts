import type {
  FarmPrinter,
  PrinterLiveJob,
  PrinterRunStatus,
} from "@/domain/printer-farm/types";

export type ProbeResult = {
  status: PrinterRunStatus;
  job: PrinterLiveJob | null;
  error: string | null;
  modelLabel?: import("@/domain/printer-farm/types").BambuModelLabel;
  group?: import("@/domain/printer-farm/types").PrinterGroup;
  hasAms?: boolean;
};

function filenameTitle(path: string) {
  const base = path.split(/[/\\]/).pop() || path;
  return base.replace(/\.(gcode|3mf|goo|zip)$/i, "").replace(/[_-]+/g, " ").trim() || "Baskı";
}

/** Pull barcode / SKU tokens from print filenames when operators name files that way. */
function identityFromFilename(path: string): {
  barcode: string | null;
  sku: string | null;
  variantKey: string | null;
} {
  const base = path.split(/[/\\]/).pop() || path;
  const stem = base.replace(/\.(gcode|3mf|goo|zip)$/i, "");
  const bc =
    stem.match(/(?:^|[_\-\s])(?:bc[:\-_]?|barkod[:\-_]?)(\d{8,14})(?:$|[_\-\s.])/i)?.[1] ||
    stem.match(/\b(\d{13})\b/)?.[1] ||
    null;
  if (bc) return { barcode: bc, sku: null, variantKey: `bc:${bc}` };
  const sku =
    stem.match(/(?:^|[_\-\s])(?:sku[:\-_])([A-Za-z0-9.\-]+)(?:$|[_\-\s.])/i)?.[1] ||
    stem.match(/\b(OCTO[-_][A-Z0-9.\-]+)\b/i)?.[1] ||
    null;
  if (sku) {
    const normalized = sku.replace(/_/g, "-");
    return { barcode: null, sku: normalized, variantKey: `sku:${normalized.toLocaleLowerCase("tr-TR")}` };
  }
  return { barcode: null, sku: null, variantKey: null };
}

function moonrakerStatus(state: string | undefined): PrinterRunStatus {
  const s = (state || "").toLowerCase();
  if (s === "printing") return "printing";
  if (s === "paused" || s === "pausing") return "paused";
  if (s === "complete" || s === "completed") return "finished";
  if (s === "error" || s === "cancelled") return "error";
  if (s === "standby" || s === "ready" || s === "") return "idle";
  return "idle";
}

/** Moonraker / Klipper (Ender etc.) */
export async function probeMoonraker(printer: FarmPrinter): Promise<ProbeResult> {
  const base = `http://${printer.host}:${printer.port || 7125}`;
  const url =
    `${base}/printer/objects/query` +
    `?print_stats&display_status&virtual_sdcard&webhooks`;
  const headers: HeadersInit = { Accept: "application/json" };
  if (printer.token) headers.Authorization = `Bearer ${printer.token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, { headers, cache: "no-store", signal: controller.signal });
    if (!res.ok) {
      return { status: "offline", job: null, error: `Moonraker HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      result?: {
        status?: {
          print_stats?: {
            state?: string;
            filename?: string;
            print_duration?: number;
            total_duration?: number;
          };
          display_status?: { progress?: number };
          virtual_sdcard?: { progress?: number; file_path?: string };
        };
      };
    };
    const st = json.result?.status;
    const stats = st?.print_stats;
    const progress =
      typeof st?.display_status?.progress === "number"
        ? st.display_status.progress
        : typeof st?.virtual_sdcard?.progress === "number"
          ? st.virtual_sdcard.progress
          : 0;
    const status = moonrakerStatus(stats?.state);
    const filePath = stats?.filename || st?.virtual_sdcard?.file_path || "";
    const title = filenameTitle(filePath);
    const identity = identityFromFilename(filePath);
    const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
    const printDuration = stats?.print_duration ?? 0;
    let remainingSec: number | null = null;
    if (status === "printing" && progress > 0.02 && printDuration > 0) {
      remainingSec = Math.max(0, Math.round(printDuration / progress - printDuration));
    }
    if (status === "idle" || status === "offline") {
      return { status, job: null, error: null };
    }
    const jobId = `${printer.id}:${stats?.filename || "job"}:${Math.floor(printDuration / 60)}`;
    return {
      status,
      error: null,
      job: {
        jobId,
        title,
        progressPct: status === "finished" ? 100 : pct,
        remainingSec,
        startedAt: null,
        imageUrl: "",
        variantKey: identity.variantKey,
        barcode: identity.barcode,
        sku: identity.sku,
        quantity: 1,
      },
    };
  } catch (error) {
    return {
      status: "offline",
      job: null,
      error: error instanceof Error ? error.message : "Moonraker erişilemedi",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generic LAN JSON status endpoint.
 * Point host at a small bridge that returns:
 * { status, title, progressPct, remainingSec, barcode?, sku?, variantKey?, jobId?, imageUrl? }
 */
export async function probeGenericHttp(printer: FarmPrinter): Promise<ProbeResult> {
  const path = printer.kind === "bambu" ? "/octo/status" : "/status";
  const base = `http://${printer.host}:${printer.port || 80}`;
  const url = `${base}${path}`;
  const headers: HeadersInit = { Accept: "application/json" };
  if (printer.token) headers.Authorization = `Bearer ${printer.token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, { headers, cache: "no-store", signal: controller.signal });
    if (!res.ok) {
      return { status: "offline", job: null, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      status?: string;
      title?: string;
      progressPct?: number;
      remainingSec?: number | null;
      barcode?: string | null;
      sku?: string | null;
      variantKey?: string | null;
      jobId?: string;
      imageUrl?: string;
      quantity?: number;
    };
    const raw = (json.status || "offline").toLowerCase();
    const status: PrinterRunStatus =
      raw === "printing" || raw === "running"
        ? "printing"
        : raw === "finished" || raw === "complete" || raw === "done"
          ? "finished"
          : raw === "idle" || raw === "ready"
            ? "idle"
            : raw === "paused"
              ? "paused"
              : raw === "error"
                ? "error"
                : "offline";
    if (status === "idle" || status === "offline") {
      return { status, job: null, error: null };
    }
    return {
      status,
      error: null,
      job: {
        jobId: json.jobId || `${printer.id}:${json.title || "job"}`,
        title: json.title || "Baskı",
        progressPct: Math.round(Math.min(100, Math.max(0, Number(json.progressPct) || 0))),
        remainingSec:
          typeof json.remainingSec === "number" ? Math.max(0, json.remainingSec) : null,
        startedAt: null,
        imageUrl: json.imageUrl || "",
        variantKey: json.variantKey || null,
        barcode: json.barcode || null,
        sku: json.sku || null,
        quantity: Math.max(1, Number(json.quantity) || 1),
      },
    };
  } catch (error) {
    return {
      status: "offline",
      job: null,
      error: error instanceof Error ? error.message : "Yazıcı erişilemedi",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probePrinter(printer: FarmPrinter): Promise<ProbeResult> {
  if (!printer.enabled) {
    return { status: "offline", job: null, error: "Kapalı" };
  }
  if (!printer.host.trim()) {
    return { status: "offline", job: null, error: "IP / host yok" };
  }
  if (printer.kind === "moonraker") return probeMoonraker(printer);
  if (printer.kind === "bambu") {
    const { probeBambuMqtt } = await import("@/domain/printer-farm/bambu-mqtt");
    return probeBambuMqtt(printer);
  }
  return probeGenericHttp(printer);
}
