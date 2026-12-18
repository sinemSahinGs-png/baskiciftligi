import "server-only";

import { probePrinter } from "@/domain/printer-farm/adapters";
import {
  applyProbeToPrinter,
  buildFarmSnapshot,
  markStocked,
  printersNeedingStock,
  resolveJobVariantKey,
  upsertPrinter,
} from "@/domain/printer-farm/logic";
import type {
  FarmPrinter,
  PrinterFarmSnapshot,
  PrinterFarmState,
} from "@/domain/printer-farm/types";
import { adjustFinishedWithRecipe } from "@/domain/workshop-stock/logic";
import {
  applyBambuDiscovery,
  discoverBambuFromStudio,
  healBambuCredentials,
} from "@/lib/printer-farm/bambu-studio-import";
import { sendTrendyolFileToPrinter } from "@/lib/printer-farm/send-print";
import { loadPrinterFarm, updatePrinterFarm } from "@/lib/printer-farm/store";
import {
  findTrendyolMatch,
  listTrendyolPrintFiles,
  previewDataUrl,
} from "@/lib/printer-farm/trendyol-library";
import { updateWorkshopStock } from "@/lib/workshop-stock/store";

async function isBambuStudioRunning(): Promise<boolean> {
  if (process.env.VERCEL || process.platform !== "win32") return false;
  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    const { stdout } = await execFileAsync(
      "tasklist",
      ["/FI", "IMAGENAME eq BambuStudio.exe", "/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 2500 },
    );
    return /BambuStudio\.exe/i.test(String(stdout || ""));
  } catch {
    return false;
  }
}

async function applyFinishedToStock(
  printer: FarmPrinter,
): Promise<{ ok: boolean; detail: string; variantKey: string; quantity: number }> {
  const job = printer.job;
  const variantKey = resolveJobVariantKey(job);
  if (!job || !variantKey) {
    return { ok: false, detail: "Ürün eşlemesi yok (barkod/SKU)", variantKey: "", quantity: 0 };
  }
  const quantity = Math.max(1, Math.floor(job.quantity || 1));
  const runId = `farm-${printer.id}-${job.jobId}`;
  try {
    const result = await updateWorkshopStock((current) => {
      const next = adjustFinishedWithRecipe(current, {
        variantKey,
        mode: "add",
        quantity,
        note: `Yazıcı ${printer.name} · ${job.title}`,
        runId,
      });
      if (next.error) throw new Error(next.error);
      return next.state;
    });
    void result;
    return { ok: true, detail: `+${quantity} stok`, variantKey, quantity };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : "Stok yazılamadı",
      variantKey,
      quantity,
    };
  }
}

function needsBambuImport(state: PrinterFarmState) {
  if (!state.printers.length) return true;
  return state.printers.some(
    (p) => p.kind === "bambu" && (!p.serial?.trim() || !p.token?.trim()),
  );
}

async function ensureBambuBound(state: PrinterFarmState): Promise<PrinterFarmState> {
  if (!needsBambuImport(state)) return state;
  try {
    const found = await discoverBambuFromStudio();
    if (!found.length) return state;
    return updatePrinterFarm((current) => applyBambuDiscovery(current, found));
  } catch {
    return state;
  }
}

export async function syncPrinterFarm(options?: {
  poll?: boolean;
  stock?: boolean;
}): Promise<PrinterFarmSnapshot> {
  const poll = options?.poll !== false;
  const stock = options?.stock !== false;
  const nowIso = new Date().toISOString();

  // Heal missing Studio credentials before probing (and avoid long lock races).
  let state = await ensureBambuBound(await loadPrinterFarm());

  if (poll && !process.env.VERCEL) {
    const snapshotPrinters = state.printers;
    // Sequential batches — parallel MQTT exhausts Bambu's ~2–3 client slots
    // (especially while Studio is open) and marks every printer offline.
    const studioOpen = await isBambuStudioRunning();
    let batchSize = studioOpen ? 1 : 2;
    const probes: Array<{ id: string; probe: Awaited<ReturnType<typeof probePrinter>> }> =
      [];
    let consecutiveTimeouts = 0;
    for (let i = 0; i < snapshotPrinters.length; i += batchSize) {
      const batch = snapshotPrinters.slice(i, i + batchSize);
      const chunk = await Promise.all(
        batch.map(async (printer) => ({
          id: printer.id,
          probe: await probePrinter(printer),
        })),
      );
      probes.push(...chunk);
      const timedOut = chunk.filter((row) =>
        /zaman aşımı|timeout|slot/i.test(row.probe.error || ""),
      ).length;
      if (timedOut >= chunk.length && chunk.length > 0) {
        consecutiveTimeouts += 1;
        if (consecutiveTimeouts >= 2) batchSize = 1;
      } else {
        consecutiveTimeouts = 0;
      }
    }
    const byId = new Map(probes.map((row) => [row.id, row.probe]));

    state = await updatePrinterFarm((current) => ({
      ...current,
      updatedAt: nowIso,
      printers: current.printers.map((printer) => {
        const probe = byId.get(printer.id);
        if (!probe) return printer;
        const next = applyProbeToPrinter(printer, probe, nowIso);
        return {
          ...next,
          // Never let probe/discovery overwrite operator naming or credentials.
          name: printer.name,
          host: printer.host,
          port: printer.port,
          token: printer.token,
          serial: printer.serial,
          kind: printer.kind,
          enabled: printer.enabled,
          modelLocked: printer.modelLocked,
        };
      }),
    }));

    // Strict plate preview from Masaüstü/trendyol — prefer raw sourceFile over pretty title.
    state = await updatePrinterFarm(async (current) => ({
      ...current,
      printers: await Promise.all(
        current.printers.map(async (printer) => {
          if (!printer.job) return printer;
          const matchKey =
            printer.job.sourceFile?.trim() || printer.job.title?.trim() || "";
          if (!matchKey) {
            if (!printer.job.imageUrl) return printer;
            return { ...printer, job: { ...printer.job, imageUrl: "" } };
          }
          const match = await findTrendyolMatch(matchKey);
          const imageUrl = match
            ? await previewDataUrl(match.fileName, match.plate)
            : "";
          if (imageUrl === printer.job.imageUrl) return printer;
          return {
            ...printer,
            job: {
              ...printer.job,
              imageUrl,
            },
          };
        }),
      ),
    }));
  }

  if (stock) {
    const due = printersNeedingStock(state);
    for (const printer of due) {
      const job = printer.job;
      if (!job) continue;
      const result = await applyFinishedToStock(printer);
      state = await updatePrinterFarm((current) =>
        markStocked(current, printer.id, job.jobId, {
          id: `evt-${Date.now()}-${printer.id}`,
          at: new Date().toISOString(),
          printerId: printer.id,
          jobId: job.jobId,
          variantKey: result.variantKey,
          quantity: result.quantity,
          ok: result.ok,
          detail: result.detail,
        }),
      );
    }
  }

  const snapshot = buildFarmSnapshot(state);
  try {
    snapshot.trendyolFiles = await listTrendyolPrintFiles();
  } catch {
    snapshot.trendyolFiles = [];
  }
  return snapshot;
}

export async function getPrinterFarmSnapshot(): Promise<PrinterFarmSnapshot> {
  const state = await loadPrinterFarm();
  const snapshot = buildFarmSnapshot(state);
  try {
    snapshot.trendyolFiles = await listTrendyolPrintFiles();
  } catch {
    snapshot.trendyolFiles = [];
  }
  return snapshot;
}

export async function patchFarmPrinter(
  patch: Partial<FarmPrinter> & { id: string },
): Promise<PrinterFarmSnapshot> {
  const state = await updatePrinterFarm((current) => upsertPrinter(current, patch));
  return buildFarmSnapshot(state);
}

export async function assignPrinterJob(
  printerId: string,
  job: NonNullable<FarmPrinter["job"]>,
): Promise<PrinterFarmSnapshot> {
  const state = await updatePrinterFarm((current) => ({
    ...current,
    updatedAt: new Date().toISOString(),
    printers: current.printers.map((p) =>
      p.id === printerId
        ? {
            ...p,
            status:
              p.status === "offline" ? "printing" : p.status === "idle" ? "printing" : p.status,
            job: {
              ...job,
              quantity: Math.max(1, Math.floor(job.quantity || 1)),
            },
            lastStockedJobId: p.lastStockedJobId === job.jobId ? null : p.lastStockedJobId,
          }
        : p,
    ),
  }));
  return buildFarmSnapshot(state);
}

export async function acknowledgeFinished(printerId: string): Promise<PrinterFarmSnapshot> {
  const state = await updatePrinterFarm((current) => ({
    ...current,
    updatedAt: new Date().toISOString(),
    printers: current.printers.map((p) =>
      p.id === printerId
        ? {
            ...p,
            status: "idle",
            job: null,
            lastError: null,
          }
        : p,
    ),
  }));
  return buildFarmSnapshot(state);
}

/** Read Bambu Studio access codes + LAN MQTT scan, then poll status. */
export async function importBambuStudioFarm(): Promise<PrinterFarmSnapshot> {
  const found = await discoverBambuFromStudio();
  if (!found.length) {
    throw new Error(
      "Bambu yazıcı bulunamadı. Studio kurulu mu, yazıcılar aynı WiFi’de mi?",
    );
  }
  await updatePrinterFarm((current) => applyBambuDiscovery(current, found));
  return syncPrinterFarm({ poll: true, stock: true });
}

/** Refresh IP / access_code from Studio — names, models, jobs untouched. */
export async function refreshBambuCredentials(): Promise<PrinterFarmSnapshot> {
  const found = await discoverBambuFromStudio();
  if (!found.length) {
    throw new Error(
      "Bambu yazıcı bulunamadı. Studio açık mı, yazıcılar aynı WiFi’de mi?",
    );
  }
  await updatePrinterFarm((current) => healBambuCredentials(current, found));
  return syncPrinterFarm({ poll: true, stock: false });
}

export async function setFarmPrinterModel(
  printerId: string,
  modelLabel: FarmPrinter["modelLabel"],
): Promise<PrinterFarmSnapshot> {
  const allowed = new Set(["A1 mini", "A1", "A1 Combo", "Bambu", ""]);
  if (!allowed.has(modelLabel)) throw new Error("Geçersiz model");
  await updatePrinterFarm((current) => ({
    ...current,
    updatedAt: new Date().toISOString(),
    printers: current.printers.map((p) => {
      if (p.id !== printerId) return p;
      const group =
        modelLabel === "A1 mini"
          ? ("bambu-mini" as const)
          : modelLabel === "A1" || modelLabel === "A1 Combo"
            ? ("bambu-a1" as const)
            : p.group;
      return {
        ...p,
        modelLabel,
        group,
        modelLocked: true,
      };
    }),
  }));
  return getPrinterFarmSnapshot();
}

export async function renameFarmPrinter(
  printerId: string,
  name: string,
): Promise<PrinterFarmSnapshot> {
  const clean = name.trim();
  if (!clean) throw new Error("İsim gerekli");
  await updatePrinterFarm((current) => {
    const printers = current.printers.map((p) =>
      p.id === printerId ? { ...p, name: clean } : p,
    );
    const target = printers.find((p) => p.id === printerId);
    const studioNames = { ...(current.studioNames || {}) };
    if (target?.serial) studioNames[target.serial] = clean;
    return {
      ...current,
      updatedAt: new Date().toISOString(),
      printers,
      studioNames,
    };
  });
  return getPrinterFarmSnapshot();
}

export async function sendFileToFarmPrinter(input: {
  printerId: string;
  fileName: string;
  startPrint?: boolean;
}): Promise<PrinterFarmSnapshot> {
  const state = await loadPrinterFarm();
  const printer = state.printers.find((p) => p.id === input.printerId);
  if (!printer) throw new Error("Yazıcı bulunamadı");
  await sendTrendyolFileToPrinter({
    printer,
    fileName: input.fileName,
    startPrint: input.startPrint,
  });
  // Seed job with original Trendyol fileName so plate art matches before MQTT settles.
  const match = await findTrendyolMatch(input.fileName);
  await assignPrinterJob(input.printerId, {
    jobId: `send-${input.printerId}-${Date.now()}`,
    title: input.fileName.replace(/\.gcode\.3mf$/i, "").replace(/\.3mf$/i, ""),
    sourceFile: input.fileName,
    progressPct: 0,
    remainingSec: null,
    startedAt: new Date().toISOString(),
    imageUrl: match ? await previewDataUrl(match.fileName, match.plate) : "",
    variantKey: null,
    barcode: null,
    sku: null,
    quantity: 1,
  });
  return syncPrinterFarm({ poll: true, stock: false });
}

export type { PrinterFarmState };
