import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export type AutoInvoiceJobStatus =
  | "queued"
  | "issuing"
  | "waiting_pdf"
  | "uploading"
  | "done"
  | "failed"
  | "skipped";

export type AutoInvoiceJob = {
  id: string;
  orderNumber: string;
  packageId: string;
  status: AutoInvoiceJobStatus;
  attempts: number;
  lastError: string | null;
  waitingOnData: boolean;
  createdAt: string;
  updatedAt: string;
  providerInvoiceId: string | null;
};

export type AutoInvoiceQueueFile = {
  updatedAt: string;
  /** Packages ordered before this are never auto-enqueued. */
  watermarkSinceMs: number;
  jobs: AutoInvoiceJob[];
};

const filePath = () =>
  path.join(/* turbopackIgnore: true */ process.cwd(), ".octo-data", "invoice-auto-queue.json");

let chain: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function empty(now = Date.now()): AutoInvoiceQueueFile {
  return { updatedAt: new Date(now).toISOString(), watermarkSinceMs: now, jobs: [] };
}

async function readFileSafe(): Promise<AutoInvoiceQueueFile> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ filePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<AutoInvoiceQueueFile>;
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      watermarkSinceMs:
        typeof parsed.watermarkSinceMs === "number" && parsed.watermarkSinceMs > 0
          ? parsed.watermarkSinceMs
          : Date.now(),
      jobs: Array.isArray(parsed.jobs) ? (parsed.jobs as AutoInvoiceJob[]) : [],
    };
  } catch {
    return empty();
  }
}

async function writeFileSafe(file: AutoInvoiceQueueFile) {
  const target = filePath();
  await mkdir(/* turbopackIgnore: true */ path.dirname(target), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ target, JSON.stringify(file, null, 2), "utf8");
}

export async function loadAutoInvoiceQueue(): Promise<AutoInvoiceQueueFile> {
  return withLock(readFileSafe);
}

export async function ensureAutoWatermark(nowMs = Date.now()): Promise<number> {
  return withLock(async () => {
    const file = await readFileSafe();
    const envSince = Number(process.env.INVOICE_AUTO_SINCE_MS || "");
    if (Number.isFinite(envSince) && envSince > 0) {
      file.watermarkSinceMs = envSince;
    } else if (!file.watermarkSinceMs) {
      file.watermarkSinceMs = nowMs;
    }
    file.updatedAt = new Date().toISOString();
    await writeFileSafe(file);
    return file.watermarkSinceMs;
  });
}

export async function enqueueAutoInvoiceJob(input: {
  orderNumber: string;
  packageId: string;
  waitingOnData?: boolean;
}): Promise<AutoInvoiceJob> {
  return withLock(async () => {
    const file = await readFileSafe();
    const id = `${input.orderNumber}:${input.packageId}`;
    const existing = file.jobs.find((job) => job.id === id);
    const now = new Date().toISOString();
    if (existing) {
      if (existing.status === "done" || existing.status === "issuing" || existing.status === "uploading") {
        return existing;
      }
      existing.updatedAt = now;
      existing.waitingOnData = Boolean(input.waitingOnData);
      if (existing.status === "failed" || existing.status === "skipped") {
        existing.status = "queued";
        existing.lastError = null;
      }
      await writeFileSafe(file);
      return existing;
    }
    const job: AutoInvoiceJob = {
      id,
      orderNumber: input.orderNumber,
      packageId: input.packageId,
      status: "queued",
      attempts: 0,
      lastError: null,
      waitingOnData: Boolean(input.waitingOnData),
      createdAt: now,
      updatedAt: now,
      providerInvoiceId: null,
    };
    file.jobs.push(job);
    file.updatedAt = now;
    await writeFileSafe(file);
    return job;
  });
}

export async function updateAutoInvoiceJob(
  id: string,
  patch: Partial<AutoInvoiceJob>,
): Promise<AutoInvoiceJob | null> {
  return withLock(async () => {
    const file = await readFileSafe();
    const job = file.jobs.find((row) => row.id === id);
    if (!job) return null;
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    file.updatedAt = job.updatedAt;
    await writeFileSafe(file);
    return job;
  });
}

export async function listRunnableAutoJobs(limit = 10): Promise<AutoInvoiceJob[]> {
  const file = await loadAutoInvoiceQueue();
  return file.jobs
    .filter((job) =>
      ["queued", "waiting_pdf", "uploading", "failed"].includes(job.status),
    )
    .filter((job) => !job.waitingOnData || job.status === "failed")
    .slice(0, limit);
}
