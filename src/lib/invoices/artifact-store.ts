import "server-only";

import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";

import { isSupabaseConfigured } from "@/lib/env";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

export const INVOICE_ARTIFACTS_BUCKET = "invoice-artifacts";

type ArtifactKind = "pdf" | "xml";

type ArtifactIndexEntry = {
  orderNumber: string;
  providerInvoiceId: string;
  kind: ArtifactKind;
  storageKey: string;
  updatedAtMs: number;
};

type ArtifactIndexFile = {
  updatedAt: string;
  entries: ArtifactIndexEntry[];
};

function safeId(id: string) {
  return id.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
}

function objectKey(orderNumber: string, providerInvoiceId: string, kind: ArtifactKind) {
  return `${safeId(orderNumber)}/${safeId(providerInvoiceId)}.${kind}`;
}

function localRoot() {
  return path.join(/* turbopackIgnore: true */ process.cwd(), ".octo-data", "invoice-artifacts");
}

function localIndexPath() {
  return path.join(/* turbopackIgnore: true */ localRoot(), "_index.json");
}

function contentType(kind: ArtifactKind) {
  return kind === "pdf" ? "application/pdf" : "application/xml";
}

function useSupabaseStorage() {
  return isSupabaseConfigured && Boolean(createServiceRoleSupabaseClient());
}

async function ensureLocalDir(dir: string) {
  await mkdir(/* turbopackIgnore: true */ dir, { recursive: true });
}

async function readLocalIndex(): Promise<ArtifactIndexFile> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ localIndexPath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<ArtifactIndexFile>;
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      entries: Array.isArray(parsed.entries) ? (parsed.entries as ArtifactIndexEntry[]) : [],
    };
  } catch {
    return { updatedAt: new Date().toISOString(), entries: [] };
  }
}

async function writeLocalIndex(file: ArtifactIndexFile) {
  await ensureLocalDir(localRoot());
  await writeFile(
    /* turbopackIgnore: true */ localIndexPath(),
    JSON.stringify(file, null, 2),
    "utf8",
  );
}

async function readRemoteIndex(): Promise<ArtifactIndexFile> {
  const client = createServiceRoleSupabaseClient();
  if (!client) return { updatedAt: new Date().toISOString(), entries: [] };
  const { data, error } = await client.storage
    .from(INVOICE_ARTIFACTS_BUCKET)
    .download("_index.json");
  if (error || !data) return { updatedAt: new Date().toISOString(), entries: [] };
  try {
    const parsed = JSON.parse(await data.text()) as Partial<ArtifactIndexFile>;
    return {
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      entries: Array.isArray(parsed.entries) ? (parsed.entries as ArtifactIndexEntry[]) : [],
    };
  } catch {
    return { updatedAt: new Date().toISOString(), entries: [] };
  }
}

async function writeRemoteIndex(file: ArtifactIndexFile) {
  const client = createServiceRoleSupabaseClient();
  if (!client) return;
  const body = new TextEncoder().encode(JSON.stringify(file, null, 2));
  const { error } = await client.storage.from(INVOICE_ARTIFACTS_BUCKET).upload("_index.json", body, {
    contentType: "application/json",
    upsert: true,
  });
  if (error) {
    throw new Error(`Fatura artifact indeksi yazılamadı: ${error.message}`);
  }
}

async function upsertIndexEntry(entry: ArtifactIndexEntry) {
  if (useSupabaseStorage()) {
    const index = await readRemoteIndex();
    const next = index.entries.filter(
      (row) =>
        !(
          row.orderNumber === entry.orderNumber &&
          row.providerInvoiceId === entry.providerInvoiceId &&
          row.kind === entry.kind
        ),
    );
    next.push(entry);
    await writeRemoteIndex({
      updatedAt: new Date().toISOString(),
      entries: next,
    });
    return;
  }

  const index = await readLocalIndex();
  const next = index.entries.filter(
    (row) =>
      !(
        row.orderNumber === entry.orderNumber &&
        row.providerInvoiceId === entry.providerInvoiceId &&
        row.kind === entry.kind
      ),
  );
  next.push(entry);
  await writeLocalIndex({
    updatedAt: new Date().toISOString(),
    entries: next,
  });
}

/**
 * Persist official PDF/XML.
 * Production: private Supabase Storage bucket `invoice-artifacts` (survives redeploy).
 * Local/dev without Supabase: `.octo-data/invoice-artifacts` (ephemeral on Vercel).
 */
export async function saveInvoiceArtifact(input: {
  orderNumber: string;
  providerInvoiceId: string;
  kind: ArtifactKind;
  bytes: Uint8Array;
}): Promise<string> {
  const key = objectKey(input.orderNumber, input.providerInvoiceId, input.kind);
  const updatedAtMs = Date.now();

  if (useSupabaseStorage()) {
    const client = createServiceRoleSupabaseClient()!;
    const { error } = await client.storage.from(INVOICE_ARTIFACTS_BUCKET).upload(key, input.bytes, {
      contentType: contentType(input.kind),
      upsert: true,
    });
    if (error) {
      throw new Error(`Fatura artifact yüklenemedi: ${error.message}`);
    }
    await upsertIndexEntry({
      orderNumber: input.orderNumber,
      providerInvoiceId: input.providerInvoiceId,
      kind: input.kind,
      storageKey: key,
      updatedAtMs,
    });
    return `supabase://${INVOICE_ARTIFACTS_BUCKET}/${key}`;
  }

  const dir = path.join(
    /* turbopackIgnore: true */ localRoot(),
    safeId(input.orderNumber),
  );
  await ensureLocalDir(dir);
  const file = path.join(
    /* turbopackIgnore: true */ dir,
    `${safeId(input.providerInvoiceId)}.${input.kind}`,
  );
  await writeFile(/* turbopackIgnore: true */ file, Buffer.from(input.bytes));
  await upsertIndexEntry({
    orderNumber: input.orderNumber,
    providerInvoiceId: input.providerInvoiceId,
    kind: input.kind,
    storageKey: key,
    updatedAtMs,
  });
  return file;
}

export async function readInvoiceArtifact(input: {
  orderNumber: string;
  providerInvoiceId: string;
  kind: ArtifactKind;
}): Promise<Uint8Array | null> {
  const key = objectKey(input.orderNumber, input.providerInvoiceId, input.kind);

  if (useSupabaseStorage()) {
    const client = createServiceRoleSupabaseClient()!;
    const { data, error } = await client.storage.from(INVOICE_ARTIFACTS_BUCKET).download(key);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  }

  const file = path.join(
    /* turbopackIgnore: true */ localRoot(),
    safeId(input.orderNumber),
    `${safeId(input.providerInvoiceId)}.${input.kind}`,
  );
  try {
    const buf = await readFile(/* turbopackIgnore: true */ file);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function listInvoiceArtifactsBetween(input: {
  fromMs: number;
  toMs: number;
}): Promise<
  Array<{
    orderNumber: string;
    providerInvoiceId: string;
    kind: ArtifactKind;
    storageKey: string;
    updatedAtMs: number;
  }>
> {
  const index = useSupabaseStorage() ? await readRemoteIndex() : await readLocalIndex();

  // Fallback: scan local directory when index missing (legacy local files).
  if (!index.entries.length && !useSupabaseStorage()) {
    const out: Array<{
      orderNumber: string;
      providerInvoiceId: string;
      kind: ArtifactKind;
      storageKey: string;
      updatedAtMs: number;
    }> = [];
    let orders: string[] = [];
    try {
      orders = await readdir(/* turbopackIgnore: true */ localRoot());
    } catch {
      return [];
    }
    const { stat } = await import("node:fs/promises");
    for (const order of orders) {
      if (order.startsWith("_")) continue;
      const dir = path.join(/* turbopackIgnore: true */ localRoot(), order);
      let files: string[] = [];
      try {
        files = await readdir(/* turbopackIgnore: true */ dir);
      } catch {
        continue;
      }
      for (const name of files) {
        const kind = name.endsWith(".pdf") ? "pdf" : name.endsWith(".xml") ? "xml" : null;
        if (!kind) continue;
        const filePath = path.join(/* turbopackIgnore: true */ dir, name);
        try {
          const info = await stat(/* turbopackIgnore: true */ filePath);
          if (info.mtimeMs < input.fromMs || info.mtimeMs > input.toMs) continue;
          const providerInvoiceId = name.replace(/\.(pdf|xml)$/i, "");
          out.push({
            orderNumber: order,
            providerInvoiceId,
            kind,
            storageKey: `${order}/${name}`,
            updatedAtMs: info.mtimeMs,
          });
        } catch {
          // skip
        }
      }
    }
    return out.sort((a, b) => a.updatedAtMs - b.updatedAtMs);
  }

  return index.entries
    .filter((row) => row.updatedAtMs >= input.fromMs && row.updatedAtMs <= input.toMs)
    .sort((a, b) => a.updatedAtMs - b.updatedAtMs);
}
