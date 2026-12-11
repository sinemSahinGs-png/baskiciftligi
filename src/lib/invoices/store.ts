import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  InvoiceAuditEvent,
  InvoiceRecord,
  InvoiceStoreFile,
  InvoiceWorkflowStatus,
} from "@/domain/invoices/types";

const storeFile = () =>
  path.join(/* turbopackIgnore: true */ process.cwd(), ".octo-data", "trendyol-invoices.json");

let chain: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function emptyStore(nowIso = new Date().toISOString()): InvoiceStoreFile {
  return { updatedAt: nowIso, records: [] };
}

function hydrate(raw: unknown): InvoiceStoreFile {
  if (!raw || typeof raw !== "object") return emptyStore();
  const file = raw as Partial<InvoiceStoreFile>;
  const records = Array.isArray(file.records) ? (file.records as InvoiceRecord[]) : [];
  return {
    updatedAt: typeof file.updatedAt === "string" ? file.updatedAt : new Date().toISOString(),
    records,
  };
}

async function readStore(): Promise<InvoiceStoreFile> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ storeFile(), "utf8");
    return hydrate(JSON.parse(raw));
  } catch {
    return emptyStore();
  }
}

async function writeStore(file: InvoiceStoreFile) {
  const target = storeFile();
  await mkdir(/* turbopackIgnore: true */ path.dirname(target), { recursive: true });
  await writeFile(
    /* turbopackIgnore: true */ target,
    JSON.stringify(file, null, 2),
    "utf8",
  );
}

export async function loadInvoiceRecords(): Promise<InvoiceRecord[]> {
  return withLock(async () => (await readStore()).records);
}

export async function getInvoiceRecord(idempotencyKey: string): Promise<InvoiceRecord | null> {
  const records = await loadInvoiceRecords();
  return records.find((row) => row.idempotencyKey === idempotencyKey) ?? null;
}

export async function upsertInvoiceRecord(
  patch: Partial<InvoiceRecord> & { idempotencyKey: string; orderNumber: string },
  audit: Omit<InvoiceAuditEvent, "at">,
): Promise<InvoiceRecord> {
  return withLock(async () => {
    const file = await readStore();
    const now = new Date().toISOString();
    const index = file.records.findIndex((row) => row.idempotencyKey === patch.idempotencyKey);
    const prev = index >= 0 ? file.records[index]! : null;
    const next: InvoiceRecord = {
      idempotencyKey: patch.idempotencyKey,
      orderNumber: patch.orderNumber,
      packageIds: patch.packageIds ?? prev?.packageIds ?? [],
      buyerName: patch.buyerName ?? prev?.buyerName ?? "Alıcı yok",
      orderDate: patch.orderDate ?? prev?.orderDate ?? "",
      amountTry: patch.amountTry !== undefined ? patch.amountTry : (prev?.amountTry ?? null),
      status: (patch.status ?? prev?.status ?? "kesilmemis") as InvoiceWorkflowStatus,
      trendyolInvoiceStatus:
        patch.trendyolInvoiceStatus !== undefined
          ? patch.trendyolInvoiceStatus
          : (prev?.trendyolInvoiceStatus ?? null),
      provider: patch.provider ?? prev?.provider ?? "none",
      providerInvoiceId:
        patch.providerInvoiceId !== undefined
          ? patch.providerInvoiceId
          : (prev?.providerInvoiceId ?? null),
      invoiceNumber:
        patch.invoiceNumber !== undefined ? patch.invoiceNumber : (prev?.invoiceNumber ?? null),
      invoiceLink:
        patch.invoiceLink !== undefined ? patch.invoiceLink : (prev?.invoiceLink ?? null),
      pdfArtifactKey:
        patch.pdfArtifactKey !== undefined
          ? patch.pdfArtifactKey
          : (prev?.pdfArtifactKey ?? null),
      ettn: patch.ettn !== undefined ? patch.ettn : (prev?.ettn ?? null),
      issuedAt: patch.issuedAt !== undefined ? patch.issuedAt : (prev?.issuedAt ?? null),
      uploadedAt: patch.uploadedAt !== undefined ? patch.uploadedAt : (prev?.uploadedAt ?? null),
      lastError: patch.lastError !== undefined ? patch.lastError : (prev?.lastError ?? null),
      audit: [...(prev?.audit ?? []), { ...audit, at: now }],
      updatedAt: now,
    };
    if (index >= 0) file.records[index] = next;
    else file.records.push(next);
    file.updatedAt = now;
    await writeStore(file);
    return next;
  });
}
