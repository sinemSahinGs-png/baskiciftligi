import "server-only";

import { buildEBelgeIssueRequest } from "@/domain/invoices/ebelge/build-document";
import { evaluateInvoiceEligibility } from "@/domain/invoices/ebelge/eligibility";
import {
  detectionToStartWait,
  type AutoInvoicePassTrigger,
} from "@/domain/invoices/auto-timing";
import { invoiceIdempotencyKey } from "@/domain/invoices/queue";
import type { InvoiceRecord } from "@/domain/invoices/types";
import { saveInvoiceArtifact, readInvoiceArtifact } from "@/lib/invoices/artifact-store";
import {
  enqueueAutoInvoiceJob,
  ensureAutoWatermark,
  listRunnableAutoJobs,
  updateAutoInvoiceJob,
  type AutoInvoiceJob,
} from "@/lib/invoices/auto-queue-store";
import { loadInvoicePackageDetail } from "@/lib/invoices/load-package-detail";
import { loadInvoicePackages } from "@/lib/invoices/load-packages";
import {
  getInvoiceRecord,
  upsertInvoiceRecord,
} from "@/lib/invoices/store";
import { readSellerProfileFromEnv, resolveEBelgeProvider } from "@/providers/ebelge/resolve";
import { uploadTrendyolInvoiceFile } from "@/providers/trendyol/invoice-upload-file";

export type { AutoInvoicePassTrigger } from "@/domain/invoices/auto-timing";
export { AUTO_INVOICE_CRON_INTERVAL_MS } from "@/domain/invoices/auto-timing";

function autoEnabled() {
  return (process.env.INVOICE_AUTO_ENABLED || "").trim() === "1";
}

function autoLive() {
  return (process.env.INVOICE_AUTO_LIVE || "").trim() === "1";
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPdf(providerInvoiceId: string, maxAttempts = 8) {
  const provider = resolveEBelgeProvider();
  for (let i = 0; i < maxAttempts; i += 1) {
    const status = await provider.getStatus(providerInvoiceId);
    if (status.pdfReady && (status.status === "issued" || status.status === "already_issued")) {
      return status;
    }
    if (status.status === "failed") return status;
    await sleep(750);
  }
  return provider.getStatus(providerInvoiceId);
}

export async function scanAndEnqueueEligiblePackages(nowMs = Date.now()): Promise<{
  scanned: number;
  enqueued: number;
  skipped: number;
  watermarkSinceMs: number;
  note: string;
}> {
  if (!autoEnabled()) {
    return {
      scanned: 0,
      enqueued: 0,
      skipped: 0,
      watermarkSinceMs: 0,
      note: "INVOICE_AUTO_ENABLED≠1 — otomatik kuyruk kapalı.",
    };
  }

  const watermarkSinceMs = await ensureAutoWatermark(nowMs);
  const { packages } = await loadInvoicePackages(nowMs);
  let enqueued = 0;
  let skipped = 0;

  for (const pkg of packages) {
    const detail = await loadInvoicePackageDetail(pkg.packageId);
    if (!detail) {
      skipped += 1;
      continue;
    }
    const key = invoiceIdempotencyKey(detail.orderNumber);
    const existing = await getInvoiceRecord(key);

    // Upload-only retry — already issued locally, TY upload failed / pending.
    if (
      existing?.providerInvoiceId &&
      (existing.status === "yukleme_basarisiz" ||
        existing.status === "yukleme_bekliyor" ||
        existing.status === "fatura_kesildi")
    ) {
      await enqueueAutoInvoiceJob({
        orderNumber: detail.orderNumber,
        packageId: detail.packageId,
      });
      enqueued += 1;
      continue;
    }

    const gate = evaluateInvoiceEligibility({
      detail,
      existing,
      autoSinceMs: watermarkSinceMs,
    });
    if (!gate.eligible) {
      if (gate.waitingOnData) {
        await enqueueAutoInvoiceJob({
          orderNumber: detail.orderNumber,
          packageId: detail.packageId,
          waitingOnData: true,
        });
        await updateAutoInvoiceJob(`${detail.orderNumber}:${detail.packageId}`, {
          status: "skipped",
          lastError: gate.reason,
          waitingOnData: true,
        });
      }
      skipped += 1;
      continue;
    }
    await enqueueAutoInvoiceJob({
      orderNumber: detail.orderNumber,
      packageId: detail.packageId,
    });
    enqueued += 1;
  }

  return {
    scanned: packages.length,
    enqueued,
    skipped,
    watermarkSinceMs,
    note: `Kuyruk tarandı · yeni ${enqueued} · atlanan ${skipped}`,
  };
}

async function processOneJob(job: AutoInvoiceJob): Promise<AutoInvoiceJob> {
  const provider = resolveEBelgeProvider();
  const key = invoiceIdempotencyKey(job.orderNumber);
  const existing = await getInvoiceRecord(key);

  if (!autoLive() && provider.id !== "sandbox") {
    await updateAutoInvoiceJob(job.id, {
      status: "failed",
      lastError: "Canlı kesim kapalı (INVOICE_AUTO_LIVE≠1). Sandbox için EBELGE_PROVIDER=sandbox.",
      attempts: job.attempts + 1,
    });
    return (await updateAutoInvoiceJob(job.id, {})) || job;
  }

  const detail = await loadInvoicePackageDetail(job.packageId);
  if (!detail) {
    return (
      (await updateAutoInvoiceJob(job.id, {
        status: "failed",
        lastError: "Paket detayı alınamadı.",
        attempts: job.attempts + 1,
      })) || job
    );
  }

  // Resume upload-only if invoice already issued locally — never re-check as "new issue".
  let providerInvoiceId = existing?.providerInvoiceId || job.providerInvoiceId;
  let invoiceNumber = existing?.invoiceNumber ?? null;
  let record: InvoiceRecord | null = existing;
  const resumeStatuses = new Set([
    "fatura_kesildi",
    "yukleme_bekliyor",
    "yukleme_basarisiz",
    "kesiliyor",
  ]);
  const canResume =
    Boolean(providerInvoiceId) &&
    Boolean(existing?.status && resumeStatuses.has(existing.status));

  if (!canResume) {
    const watermarkSinceMs = await ensureAutoWatermark();
    const gate = evaluateInvoiceEligibility({
      detail,
      existing,
      autoSinceMs: watermarkSinceMs,
    });
    if (!gate.eligible) {
      return (
        (await updateAutoInvoiceJob(job.id, {
          status: "skipped",
          lastError: gate.reason,
          waitingOnData: gate.waitingOnData,
          attempts: job.attempts + 1,
        })) || job
      );
    }
  }

  if (!canResume) {
    await updateAutoInvoiceJob(job.id, {
      status: "issuing",
      attempts: job.attempts + 1,
      lastError: null,
    });

    const seller = readSellerProfileFromEnv();
    const built = buildEBelgeIssueRequest({
      detail,
      seller,
      idempotencyKey: key,
    });
    if (!built.request) {
      return (
        (await updateAutoInvoiceJob(job.id, {
          status: "failed",
          lastError: built.error,
        })) || job
      );
    }

    // If previous attempt timed out mid-issue, prefer status check when id known.
    let issued = await provider.issue(built.request);
    if (!issued.ok && issued.status === "failed" && providerInvoiceId) {
      const status = await provider.getStatus(providerInvoiceId);
      if (status.ok) {
        issued = {
          ok: true,
          providerInvoiceId: status.providerInvoiceId,
          invoiceNumber: status.invoiceNumber,
          ettn: status.ettn,
          documentType: built.request.documentType,
          status: status.status === "pending" ? "pending" : "issued",
          pdfReady: status.pdfReady,
          error: null,
        };
      }
    }

    if (!issued.ok || !issued.providerInvoiceId) {
      record = await upsertInvoiceRecord(
        {
          idempotencyKey: key,
          orderNumber: detail.orderNumber,
          packageIds: [detail.packageId],
          buyerName: detail.buyerName,
          orderDate: detail.orderDateIso,
          amountTry: detail.packageGrossTry,
          status: "kesiliyor",
          provider: provider.id === "sandbox" ? "sandbox" : "ebelge",
          lastError: issued.error,
          trendyolInvoiceStatus: detail.invoiceStatus,
        },
        {
          action: "auto_issue_failed",
          detail: issued.error ?? "issue fail",
          actor: "system",
        },
      );
      return (
        (await updateAutoInvoiceJob(job.id, {
          status: "failed",
          lastError: issued.error,
        })) || job
      );
    }

    providerInvoiceId = issued.providerInvoiceId;
    invoiceNumber = issued.invoiceNumber;
    record = await upsertInvoiceRecord(
      {
        idempotencyKey: key,
        orderNumber: detail.orderNumber,
        packageIds: [detail.packageId],
        buyerName: detail.buyerName,
        orderDate: detail.orderDateIso,
        amountTry: detail.packageGrossTry,
        status: issued.pdfReady ? "fatura_kesildi" : "kesiliyor",
        provider: provider.id === "sandbox" ? "sandbox" : "ebelge",
        providerInvoiceId,
        invoiceNumber,
        ettn: issued.ettn,
        pdfArtifactKey: null,
        issuedAt: new Date().toISOString(),
        trendyolInvoiceStatus: detail.invoiceStatus,
        lastError: null,
      },
      {
        action: "auto_issue",
        detail: `provider=${provider.id}; status=${issued.status}`,
        actor: "system",
      },
    );

    await updateAutoInvoiceJob(job.id, {
      providerInvoiceId,
      status: issued.pdfReady ? "uploading" : "waiting_pdf",
    });

    if (!issued.pdfReady) {
      const ready = await waitForPdf(providerInvoiceId);
      if (!ready.pdfReady) {
        return (
          (await updateAutoInvoiceJob(job.id, {
            status: "waiting_pdf",
            lastError: "PDF henüz hazır değil — sonraki cron deneyecek.",
          })) || job
        );
      }
      invoiceNumber = ready.invoiceNumber ?? invoiceNumber;
    }
  }

  // Upload phase — never re-issue.
  await updateAutoInvoiceJob(job.id, { status: "uploading", providerInvoiceId });

  let pdf =
    (await readInvoiceArtifact({
      orderNumber: detail.orderNumber,
      providerInvoiceId: providerInvoiceId!,
      kind: "pdf",
    })) || null;

  if (!pdf) {
    const downloaded = await resolveEBelgeProvider().downloadPdf(providerInvoiceId!);
    if (!downloaded.ok || !downloaded.bytes) {
      await upsertInvoiceRecord(
        {
          idempotencyKey: key,
          orderNumber: detail.orderNumber,
          status: "yukleme_bekliyor",
          providerInvoiceId,
          invoiceNumber,
          lastError: downloaded.error,
        },
        { action: "auto_pdf_wait", detail: downloaded.error ?? "pdf missing", actor: "system" },
      );
      return (
        (await updateAutoInvoiceJob(job.id, {
          status: "waiting_pdf",
          lastError: downloaded.error,
        })) || job
      );
    }
    pdf = downloaded.bytes;
    await saveInvoiceArtifact({
      orderNumber: detail.orderNumber,
      providerInvoiceId: providerInvoiceId!,
      kind: "pdf",
      bytes: pdf,
    });
    const xml = await resolveEBelgeProvider().downloadXml?.(providerInvoiceId!);
    if (xml?.ok && xml.bytes) {
      await saveInvoiceArtifact({
        orderNumber: detail.orderNumber,
        providerInvoiceId: providerInvoiceId!,
        kind: "xml",
        bytes: xml.bytes,
      });
    }
  }

  if (!autoLive() && provider.id !== "sandbox") {
    return (
      (await updateAutoInvoiceJob(job.id, {
        status: "failed",
        lastError: "Yükleme için INVOICE_AUTO_LIVE=1 gerekli.",
      })) || job
    );
  }

  // Sandbox may skip real TY upload unless live flag set.
  if (provider.id === "sandbox" && !autoLive()) {
    await upsertInvoiceRecord(
      {
        idempotencyKey: key,
        orderNumber: detail.orderNumber,
        packageIds: [detail.packageId],
        status: "fatura_kesildi",
        provider: "sandbox",
        providerInvoiceId,
        invoiceNumber,
        invoiceLink: null,
        lastError: "Sandbox: Trendyol yükleme atlandı (INVOICE_AUTO_LIVE≠1).",
      },
      {
        action: "auto_sandbox_skip_upload",
        detail: "PDF üretildi; canlı TY yükleme kapalı.",
        actor: "sandbox",
      },
    );
    return (
      (await updateAutoInvoiceJob(job.id, {
        status: "done",
        lastError: "Sandbox tamam (TY yükleme kapalı).",
      })) || job
    );
  }

  const uploaded = await uploadTrendyolInvoiceFile({
    shipmentPackageId: detail.packageId,
    pdfBytes: pdf,
    fileName: `${invoiceNumber || providerInvoiceId}.pdf`,
  });

  if (!uploaded.ok) {
    await upsertInvoiceRecord(
      {
        idempotencyKey: key,
        orderNumber: detail.orderNumber,
        status: "yukleme_basarisiz",
        providerInvoiceId,
        invoiceNumber,
        lastError: uploaded.error,
      },
      {
        action: uploaded.unverifiedAlreadyPresent
          ? "auto_upload_conflict"
          : "auto_upload_fail",
        detail: uploaded.error ?? "upload fail",
        actor: "system",
      },
    );
    return (
      (await updateAutoInvoiceJob(job.id, {
        status: "failed",
        lastError: uploaded.error,
      })) || job
    );
  }

  await upsertInvoiceRecord(
    {
      idempotencyKey: key,
      orderNumber: detail.orderNumber,
      packageIds: [detail.packageId],
      status: "trendyol_yuklendi",
      provider: provider.id === "sandbox" ? "sandbox" : "ebelge",
      providerInvoiceId,
      invoiceNumber,
      pdfArtifactKey: `${detail.orderNumber}/${providerInvoiceId}.pdf`,
      uploadedAt: new Date().toISOString(),
      trendyolInvoiceStatus: "Invoiced",
      lastError: null,
    },
    { action: "auto_upload_ok", detail: "uploadInvoiceFile 2xx", actor: "system" },
  );

  return (
    (await updateAutoInvoiceJob(job.id, {
      status: "done",
      lastError: null,
      providerInvoiceId,
    })) || job
  );
}

export async function processAutoInvoiceQueue(limit = 5): Promise<{
  processed: number;
  results: Array<{ id: string; status: string; error: string | null }>;
}> {
  if (!autoEnabled()) {
    return { processed: 0, results: [] };
  }
  const jobs = await listRunnableAutoJobs(limit);
  const results: Array<{ id: string; status: string; error: string | null }> = [];
  for (const job of jobs) {
    const next = await processOneJob(job);
    results.push({ id: next.id, status: next.status, error: next.lastError });
  }
  return { processed: results.length, results };
}

export type AutoInvoicePassResult = {
  trigger: AutoInvoicePassTrigger;
  enabled: boolean;
  live: boolean;
  startedAtMs: number;
  finishedAtMs: number;
  /** Wall time for this pass (scan + process). */
  elapsedMs: number;
  scan: Awaited<ReturnType<typeof scanAndEnqueueEligiblePackages>>;
  processed: Awaited<ReturnType<typeof processAutoInvoiceQueue>>;
  /**
   * Expected wait from package visibility → first worker start.
   * shipping-sync: immediate (0); cron-only catch-up: up to schedule interval.
   */
  detectionToStartMs: ReturnType<typeof detectionToStartWait>;
};

/**
 * Single scan+process pass. Prefer calling from Trendyol order sync for first
 * processing; cron remains the catch-up path when admin sync is idle.
 */
export async function runAutoInvoicePass(input?: {
  trigger?: AutoInvoicePassTrigger;
  limit?: number;
}): Promise<AutoInvoicePassResult> {
  const trigger = input?.trigger ?? "manual";
  const startedAtMs = Date.now();
  const scan = await scanAndEnqueueEligiblePackages(startedAtMs);
  const processed = await processAutoInvoiceQueue(input?.limit ?? 5);
  const finishedAtMs = Date.now();

  return {
    trigger,
    enabled: autoEnabled(),
    live: autoLive(),
    startedAtMs,
    finishedAtMs,
    elapsedMs: finishedAtMs - startedAtMs,
    scan,
    processed,
    detectionToStartMs: detectionToStartWait(trigger),
  };
}
