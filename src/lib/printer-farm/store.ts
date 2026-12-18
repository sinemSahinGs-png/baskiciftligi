import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { defaultPrinterFarmState } from "@/domain/printer-farm/seed";
import type { FarmPrinter, PrinterFarmState } from "@/domain/printer-farm/types";

const storeFile = () => path.join(process.cwd(), ".octo-data", "printer-farm.json");

let chain: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function hydratePrinter(raw: unknown): FarmPrinter | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Partial<FarmPrinter>;
  if (!p.id || typeof p.id !== "string") return null;
  return {
    id: p.id,
    name: typeof p.name === "string" && p.name ? p.name : p.id,
    kind: (p.kind as FarmPrinter["kind"]) || "generic",
    group: (p.group as FarmPrinter["group"]) || "other",
    modelLabel: (p.modelLabel as FarmPrinter["modelLabel"]) || "",
    modelLocked: Boolean(p.modelLocked),
    host: typeof p.host === "string" ? p.host : "",
    port: typeof p.port === "number" ? p.port : 80,
    enabled: p.enabled !== false,
    token: typeof p.token === "string" ? p.token : "",
    serial: typeof p.serial === "string" ? p.serial : "",
    status: (p.status as FarmPrinter["status"]) || "offline",
    lastSeenAt: typeof p.lastSeenAt === "string" ? p.lastSeenAt : null,
    lastError: typeof p.lastError === "string" ? p.lastError : null,
    job: p.job && typeof p.job === "object" ? (p.job as FarmPrinter["job"]) : null,
    lastStockedJobId: typeof p.lastStockedJobId === "string" ? p.lastStockedJobId : null,
  };
}

function hydrate(raw: unknown): PrinterFarmState {
  const base = defaultPrinterFarmState();
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Partial<PrinterFarmState>;
  const printers = (Array.isArray(data.printers) ? data.printers : [])
    .map(hydratePrinter)
    .filter((p): p is FarmPrinter => Boolean(p));
  const studioNames =
    data.studioNames && typeof data.studioNames === "object" ? data.studioNames : {};
  return {
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : base.updatedAt,
    printers,
    studioNames,
    stockEvents: Array.isArray(data.stockEvents) ? data.stockEvents.slice(0, 80) : [],
  };
}

async function readState(): Promise<PrinterFarmState> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ storeFile(), "utf8");
    return hydrate(JSON.parse(raw));
  } catch {
    return defaultPrinterFarmState();
  }
}

async function writeState(state: PrinterFarmState) {
  const file = storeFile();
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ file, JSON.stringify(state, null, 2), "utf8");
}

export async function loadPrinterFarm(): Promise<PrinterFarmState> {
  return withLock(readState);
}

export async function updatePrinterFarm(
  fn: (state: PrinterFarmState) => PrinterFarmState | Promise<PrinterFarmState>,
): Promise<PrinterFarmState> {
  return withLock(async () => {
    const next = await fn(await readState());
    await writeState(next);
    return next;
  });
}
