import { PRINTER_GROUP_LABEL } from "@/domain/printer-farm/seed";
import type {
  FarmPrinter,
  PrinterFarmSnapshot,
  PrinterFarmState,
  PrinterGroup,
  PrinterLiveJob,
} from "@/domain/printer-farm/types";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";

export function buildFarmSnapshot(state: PrinterFarmState): PrinterFarmSnapshot {
  const totals = {
    total: state.printers.length,
    printing: 0,
    finished: 0,
    idle: 0,
    offline: 0,
    paused: 0,
    error: 0,
  };
  for (const p of state.printers) {
    if (p.status === "printing") totals.printing += 1;
    else if (p.status === "finished") totals.finished += 1;
    else if (p.status === "idle") totals.idle += 1;
    else if (p.status === "offline") totals.offline += 1;
    else if (p.status === "paused") totals.paused += 1;
    else totals.error += 1;
  }

  const order: PrinterGroup[] = [
    "bambu-mini",
    "bambu-a1",
    "ender",
    "elegoo-saturn",
    "other",
  ];
  const groups = order
    .map((id) => ({
      id,
      label: PRINTER_GROUP_LABEL[id] || id,
      printers: state.printers.filter((p) => p.group === id),
    }))
    .filter((g) => g.printers.length > 0);

  return { state, totals, groups };
}

/**
 * Hardware heuristic matching the farm:
 * - A1 mini = 0390… without AMS (bed-only mini)
 * - A1 Combo = AMS attached (0390 or 0300)
 * - A1 = 0300… without AMS
 */
export function classifyBambuModel(
  serial: string,
  hasAms: boolean,
): { modelLabel: import("@/domain/printer-farm/types").BambuModelLabel; group: PrinterGroup } {
  if (hasAms) {
    return { modelLabel: "A1 Combo", group: "bambu-a1" };
  }
  if (serial.startsWith("0390")) {
    return { modelLabel: "A1 mini", group: "bambu-mini" };
  }
  if (serial.startsWith("0300")) {
    return { modelLabel: "A1", group: "bambu-a1" };
  }
  return { modelLabel: "Bambu", group: "bambu-a1" };
}

export function resolveJobVariantKey(job: PrinterLiveJob | null): string | null {
  if (!job) return null;
  if (job.variantKey?.trim()) return job.variantKey.trim();
  if (job.barcode?.trim() || job.sku?.trim()) {
    return variantIdentity({
      barcode: job.barcode || "",
      sku: job.sku || "",
      name: job.title,
      color: "",
      variant: "",
      quantity: job.quantity || 1,
      imageUrl: job.imageUrl || "",
      shortName: "",
      imageSource: "",
      imageMiss: "",
    });
  }
  return null;
}

/** Soft window: keep last live status/job while MQTT slot is busy (Studio/Handy). */
export const SOFT_OFFLINE_MS = 5 * 60_000;
/** After soft expires, stay offline but keep job art until this window. */
export const JOB_KEEP_OFFLINE_MS = 15 * 60_000;

export function isConnectionWeak(printer: FarmPrinter): boolean {
  if (!printer.lastError?.trim()) return false;
  if (printer.status === "offline") return false;
  return true;
}

/** Mirror of FTPS remoteSafeName stem — keep client-safe (no server-only import). */
function safeStem(input: string) {
  const base = input.split(/[/\\]/).pop() || input;
  return base
    .replace(/\.gcode\.3mf$/i, "")
    .replace(/\.3mf$/i, "")
    .replace(/\.gcode$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48)
    .toLowerCase();
}

function samePrintJob(prev: PrinterLiveJob, next: PrinterLiveJob): boolean {
  if (prev.sourceFile && next.sourceFile && prev.sourceFile === next.sourceFile) return true;
  if (prev.title === next.title) return true;
  const a = safeStem(prev.sourceFile || prev.title);
  const b = safeStem(next.sourceFile || next.title);
  if (a && b && a === b) return true;
  return (
    prev.jobId.split(":").slice(0, 2).join(":") ===
    next.jobId.split(":").slice(0, 2).join(":")
  );
}

export function applyProbeToPrinter(
  printer: FarmPrinter,
  probe: {
    status: FarmPrinter["status"];
    job: PrinterLiveJob | null;
    error: string | null;
    modelLabel?: FarmPrinter["modelLabel"];
    group?: FarmPrinter["group"];
  },
  nowIso: string,
): FarmPrinter {
  const prevJob = printer.job;
  let job = probe.job;
  // Keep mapped product identity across polls when probe omits it.
  // Do NOT reuse imageUrl across different jobs — wrong art sticks otherwise.
  if (job && prevJob) {
    const sameJob = samePrintJob(prevJob, job);
    job = {
      ...job,
      sourceFile: prevJob.sourceFile || job.sourceFile || null,
      variantKey: job.variantKey || prevJob.variantKey,
      barcode: job.barcode || prevJob.barcode,
      sku: job.sku || prevJob.sku,
      quantity: job.quantity || prevJob.quantity,
      // Prefer previous image only for the same job; never carry art across jobs.
      imageUrl: sameJob ? job.imageUrl || prevJob.imageUrl : job.imageUrl || "",
      // Prefer richer local title (Trendyol file) over ASCII remoteSafeName.
      title: sameJob && prevJob.sourceFile ? prevJob.title || job.title : job.title,
    };
  }

  const lastSeenMs = Date.parse(printer.lastSeenAt || "");
  const ageMs = Number.isFinite(lastSeenMs) ? Date.now() - lastSeenMs : Number.POSITIVE_INFINITY;

  // Soft offline: MQTT timeout / slot busy — keep last live status + job.
  const softOffline =
    probe.status === "offline" &&
    Boolean(probe.error) &&
    printer.status !== "offline" &&
    Boolean(printer.lastSeenAt) &&
    ageMs < SOFT_OFFLINE_MS;

  if (softOffline) {
    return {
      ...printer,
      lastError: probe.error,
    };
  }

  const lockModel = printer.modelLocked;
  const hardOffline = probe.status === "offline";
  // Keep job/image a while after soft expires so the card doesn't flash empty.
  const keepJob = hardOffline && Boolean(prevJob) && ageMs < JOB_KEEP_OFFLINE_MS;

  return {
    ...printer,
    status: probe.status,
    job: hardOffline ? (keepJob ? prevJob : null) : job,
    lastError: probe.error,
    lastSeenAt: hardOffline ? printer.lastSeenAt : nowIso,
    modelLabel: lockModel
      ? printer.modelLabel
      : probe.modelLabel || printer.modelLabel || "",
    group: lockModel ? printer.group : probe.group || printer.group,
  };
}

export function printersNeedingStock(state: PrinterFarmState): FarmPrinter[] {
  return state.printers.filter((p) => {
    if (p.status !== "finished" || !p.job) return false;
    if (p.lastStockedJobId && p.lastStockedJobId === p.job.jobId) return false;
    return Boolean(resolveJobVariantKey(p.job));
  });
}

export function markStocked(
  state: PrinterFarmState,
  printerId: string,
  jobId: string,
  event: PrinterFarmState["stockEvents"][number],
): PrinterFarmState {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    printers: state.printers.map((p) =>
      p.id === printerId ? { ...p, lastStockedJobId: jobId } : p,
    ),
    stockEvents: [event, ...state.stockEvents].slice(0, 80),
  };
}

export function upsertPrinter(
  state: PrinterFarmState,
  patch: Partial<FarmPrinter> & { id: string },
): PrinterFarmState {
  const exists = state.printers.some((p) => p.id === patch.id);
  const printers: FarmPrinter[] = exists
    ? state.printers.map((p) => (p.id === patch.id ? { ...p, ...patch } : p))
    : [
        ...state.printers,
        {
          id: patch.id,
          name: patch.name || patch.id,
          kind: patch.kind || "generic",
          group: patch.group || "other",
          host: patch.host || "",
          port: patch.port ?? 80,
          token: patch.token || "",
          serial: patch.serial || "",
          modelLabel: patch.modelLabel || "",
          modelLocked: patch.modelLocked ?? false,
          enabled: patch.enabled ?? true,
          status: "offline" as const,
          lastSeenAt: null,
          lastError: null,
          job: patch.job ?? null,
          lastStockedJobId: null,
        },
      ];
  return { ...state, updatedAt: new Date().toISOString(), printers };
}

export function formatRemaining(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h <= 0) return `${m} dk`;
  return `${h} sa ${m} dk`;
}
