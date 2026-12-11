import "server-only";

import { buildInvoiceQueue, invoiceIdempotencyKey } from "@/domain/invoices/queue";
import { invoiceStatusLabel } from "@/domain/invoices/labels";
import { probeInvoiceProviders } from "@/domain/invoices/providers";
import type {
  InvoiceQueueFilter,
  InvoiceQueueRow,
  InvoiceRecord,
} from "@/domain/invoices/types";
import {
  attemptInvoiceIssue,
  retryInvoiceUpload,
  type IssueSimulateMode,
} from "@/domain/invoices/workflow";
import { loadInvoicePackages } from "@/lib/invoices/load-packages";
import {
  approveRobomDraft,
  getRobomBridgeHealth,
  openRobomBridgeSession,
  previewRobomDraft,
  scanRobomDrafts,
} from "@/lib/invoices/robom-bridge-client";
import { readInvoiceArtifact } from "@/lib/invoices/artifact-store";
import {
  getInvoiceRecord,
  loadInvoiceRecords,
  upsertInvoiceRecord,
} from "@/lib/invoices/store";
import { sendTrendyolInvoiceLink } from "@/providers/trendyol/invoice-links";
import { uploadTrendyolInvoiceFile } from "@/providers/trendyol/invoice-upload-file";

/** First live Faturalar test order — always try a read-only Robom lookup. */
const ROBOM_SEED_ORDER = "11892982217";

export type FaturalarSnapshot = {
  filter: InvoiceQueueFilter;
  rows: ReturnType<typeof buildInvoiceQueue>["rows"];
  counts: Record<InvoiceQueueFilter, number>;
  setupNote: string;
  activationSteps: string[];
  canIssueLive: boolean;
  canPreviewViaUiBridge: boolean;
  bridgeAllowApprove: boolean;
  bridgeLoggedIn: boolean;
  source: string;
  note: string;
  robomLookupNote: string | null;
  provider: ReturnType<typeof probeInvoiceProviders>;
};

async function probeUiBridge() {
  const health = await getRobomBridgeHealth();
  if (!health.ok) {
    return {
      reachable: false,
      loggedIn: false,
      allowApprove: false,
      message: health.error ?? "Robom köprüsü kapalı (npm run robom:bridge).",
    };
  }
  return {
    reachable: true,
    loggedIn: Boolean(health.status?.loggedIn),
    allowApprove: Boolean(health.allowApprove),
    message: health.status?.message ?? "Köprü ayakta.",
  };
}

function robomDraftQueueRow(input: {
  orderNumber: string;
  buyerName: string | null;
  amountTry: number | null;
  provider: ReturnType<typeof probeInvoiceProviders>;
}): InvoiceQueueRow {
  const orderNumber = input.orderNumber.trim();
  const idempotencyKey = invoiceIdempotencyKey(orderNumber);
  return {
    id: idempotencyKey,
    idempotencyKey,
    orderNumber,
    packageId: `robom:${orderNumber}`,
    packageIds: [`robom:${orderNumber}`],
    buyerName: input.buyerName?.trim() || "Alıcı yok",
    orderDate: "",
    amountTry: input.amountTry,
    status: "kesilmemis",
    statusLabel: invoiceStatusLabel("kesilmemis"),
    trendyolInvoiceStatus: null,
    providerInvoiceId: null,
    invoiceNumber: null,
    invoiceLink: null,
    lastError: null,
    canRetryUpload: false,
    canDownloadPdf: false,
    canDownloadXml: false,
    canOpenRobom: input.provider.robom.capabilities.open_dashboard.supported,
    canIssueLive: input.provider.canIssueLive || input.provider.canPreviewViaUiBridge,
    canPreviewViaUiBridge: input.provider.canPreviewViaUiBridge,
    robomUrl: input.provider.robom.dashboardUrl,
    sourceLabel: "Robom taslağı",
  };
}

function buyerFromRobomMeta(meta: string | undefined) {
  return (meta ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(İşleme Alındı|Hazırlanıyor|Kargoda|Teslim Edildi|İptal|Onay Bekliyor)\s+/i,
      "",
    )
    .replace(/\d{2}\.\d{2}\.\d{4}.*$/, "")
    .trim();
}

async function lookupSeedRobomDraft(provider: ReturnType<typeof probeInvoiceProviders>): Promise<{
  row: InvoiceQueueRow | null;
  note: string | null;
}> {
  // Read-only list scan (no approve). Prefer card parse over opening the detail panel.
  const scan = await scanRobomDrafts();
  if (!scan.ok) {
    return {
      row: null,
      note: `Robom taslak araması başarısız (${ROBOM_SEED_ORDER}): ${scan.message || "tarama hatası"}`,
    };
  }
  const cards = [...(scan.parsed ?? []), ...(scan.draftish ?? [])];
  const hit = cards.find((row) => String(row.orderNumber) === ROBOM_SEED_ORDER);
  if (!hit) {
    return {
      row: null,
      note: `Robom’da ${ROBOM_SEED_ORDER} taslağı görünmüyor (okunan ${cards.length} kart).`,
    };
  }
  if (/Kesildi|Resmileştirildi/i.test(hit.statusLabel ?? "")) {
    return {
      row: null,
      note: `Robom ${ROBOM_SEED_ORDER}: fatura zaten kesilmiş (${hit.statusLabel}).`,
    };
  }
  return {
    row: robomDraftQueueRow({
      orderNumber: ROBOM_SEED_ORDER,
      buyerName: buyerFromRobomMeta(hit.meta) || null,
      amountTry: hit.amountTry,
      provider,
    }),
    note: `Robom taslağı eklendi: ${ROBOM_SEED_ORDER}.`,
  };
}

function mergeRobomDraftIntoQueue(input: {
  rows: InvoiceQueueRow[];
  counts: Record<InvoiceQueueFilter, number>;
  filter: InvoiceQueueFilter;
  draft: InvoiceQueueRow;
}): { rows: InvoiceQueueRow[]; counts: Record<InvoiceQueueFilter, number> } {
  const counts = { ...input.counts };
  const draft = input.draft;
  const existingIndex = input.rows.findIndex((row) => row.orderNumber === draft.orderNumber);
  if (existingIndex >= 0) {
    const existing = input.rows[existingIndex]!;
    const merged: InvoiceQueueRow = {
      ...existing,
      amountTry: existing.amountTry ?? draft.amountTry,
      buyerName:
        existing.buyerName && existing.buyerName !== "Alıcı yok"
          ? existing.buyerName
          : draft.buyerName,
      sourceLabel: existing.sourceLabel ?? draft.sourceLabel,
    };
    const rows = [...input.rows];
    rows[existingIndex] = merged;
    return { rows, counts };
  }

  // Draft only exists in Robom — inject into kesilmemiş / all views.
  counts.kesilmemis += 1;
  counts.all += 1;
  if (input.filter === "kesilmemis" || input.filter === "all") {
    return { rows: [draft, ...input.rows], counts };
  }
  return { rows: input.rows, counts };
}

export async function loadFaturalarSnapshot(
  filter: InvoiceQueueFilter = "kesilmemis",
): Promise<FaturalarSnapshot> {
  const uiBridge = await probeUiBridge();
  const provider = probeInvoiceProviders(new Date().toISOString(), uiBridge);
  const [{ packages, source, note }, records] = await Promise.all([
    loadInvoicePackages(),
    loadInvoiceRecords(),
  ]);
  const queue = buildInvoiceQueue({ packages, records, filter, provider });

  let rows: InvoiceQueueRow[] = queue.rows.map((row) => ({
    ...row,
    sourceLabel: row.sourceLabel ?? "Trendyol",
  }));
  let counts = queue.counts;
  let robomLookupNote: string | null = null;

  if (uiBridge.reachable && uiBridge.loggedIn) {
    const lookup = await lookupSeedRobomDraft(provider);
    robomLookupNote = lookup.note;
    if (lookup.row) {
      const merged = mergeRobomDraftIntoQueue({
        rows,
        counts,
        filter,
        draft: lookup.row,
      });
      rows = merged.rows;
      counts = merged.counts;
    }
  } else if (!uiBridge.reachable) {
    robomLookupNote = `Robom taslak araması atlandı: ${uiBridge.message}`;
  } else {
    robomLookupNote = "Robom taslak araması atlandı: oturum yok (Robom profilini açın).";
  }

  return {
    filter,
    rows,
    counts,
    setupNote: provider.summary,
    activationSteps: provider.activationSteps,
    canIssueLive: provider.canIssueLive || provider.canPreviewViaUiBridge,
    canPreviewViaUiBridge: provider.canPreviewViaUiBridge,
    bridgeAllowApprove: uiBridge.allowApprove,
    bridgeLoggedIn: uiBridge.loggedIn,
    source,
    note,
    robomLookupNote,
    provider,
  };
}

export async function openFaturalarRobomSession() {
  return openRobomBridgeSession();
}

export async function previewFaturalarDraft(input: {
  orderNumber: string;
  buyerName: string;
  amountTry: number | null;
}) {
  return previewRobomDraft(input);
}

export async function confirmInvoiceIssue(input: {
  orderNumber: string;
  packageIds: string[];
  buyerName: string;
  orderDate: string;
  amountTry: number | null;
  trendyolInvoiceStatus: string | null;
  confirm: boolean;
  simulate?: IssueSimulateMode;
  /** Prefer local Robom UI bridge when available. */
  viaUiBridge?: boolean;
  packageId?: string;
}): Promise<{
  ok: boolean;
  error: string | null;
  duplicateBlocked: boolean;
  liveBlocked: boolean;
  code?: string;
  record: InvoiceRecord | null;
  draft?: unknown;
  robomStatus?: string | null;
  invoiceNumber?: string | null;
  trendyolUploadStatus?: string | null;
}> {
  const key = invoiceIdempotencyKey(input.orderNumber);
  const existing = await getInvoiceRecord(key);

  if (input.viaUiBridge !== false && !input.simulate) {
    const health = await getRobomBridgeHealth();
    if (health.ok && (health.status?.loggedIn || health.allowApprove)) {
      if (!input.confirm) {
        return {
          ok: false,
          error: "Onay gerekli.",
          duplicateBlocked: false,
          liveBlocked: false,
          code: "CONFIRM_REQUIRED",
          record: existing,
        };
      }
      const approved = await approveRobomDraft({
        orderNumber: input.orderNumber,
        buyerName: input.buyerName,
        amountTry: input.amountTry,
        confirm: true,
      });

      if (approved.code === "ALREADY_ISSUED" || approved.draft?.alreadyIssued) {
        const record = await upsertInvoiceRecord(
          {
            idempotencyKey: key,
            orderNumber: input.orderNumber,
            packageIds: input.packageIds,
            buyerName: input.buyerName,
            orderDate: input.orderDate,
            amountTry: input.amountTry,
            status: "fatura_kesildi",
            provider: "robom",
            providerInvoiceId: approved.draft?.invoiceNumber ?? existing?.providerInvoiceId,
            invoiceNumber: approved.draft?.invoiceNumber ?? null,
            issuedAt: new Date().toISOString(),
            trendyolInvoiceStatus: input.trendyolInvoiceStatus,
            lastError: approved.message,
          },
          {
            action: "robom_ui_already_issued",
            detail: approved.message,
            actor: "admin",
          },
        );
        return {
          ok: false,
          error: approved.message,
          duplicateBlocked: true,
          liveBlocked: false,
          code: approved.code,
          record,
          draft: approved.draft,
        };
      }

      if (!approved.ok) {
        return {
          ok: false,
          error: approved.message,
          duplicateBlocked: false,
          liveBlocked: approved.code === "APPROVE_DISABLED" || approved.code === "NOT_LOGGED_IN",
          code: approved.code,
          record: existing,
          draft: approved.draft,
        };
      }

      const issued = approved.code === "ISSUED";
      let trendyolUploadStatus: string | null = null;
      let trendyolInvoiceStatus = input.trendyolInvoiceStatus;
      if (issued) {
        try {
          const { execFile } = await import("node:child_process");
          const { promisify } = await import("node:util");
          const execFileAsync = promisify(execFile);
          const script = `${process.cwd()}/tools/robom-bridge/trendyol-invoice-status.mjs`;
          const { stdout } = await execFileAsync(
            process.execPath,
            [script, input.orderNumber],
            { timeout: 45_000, windowsHide: true },
          );
          const ty = JSON.parse(stdout) as {
            trendyolUploadStatus?: string;
            packages?: Array<{ invoiceStatus?: string | null }>;
          };
          trendyolUploadStatus = ty.trendyolUploadStatus ?? null;
          trendyolInvoiceStatus = ty.packages?.[0]?.invoiceStatus ?? trendyolInvoiceStatus;
        } catch {
          trendyolUploadStatus = "Durum doğrulanamadı";
        }
      }

      const record = await upsertInvoiceRecord(
        {
          idempotencyKey: key,
          orderNumber: input.orderNumber,
          packageIds: input.packageIds,
          buyerName: input.buyerName,
          orderDate: input.orderDate,
          amountTry: input.amountTry,
          status:
            trendyolInvoiceStatus === "Invoiced"
              ? "trendyol_yuklendi"
              : issued
                ? "fatura_kesildi"
                : "kesiliyor",
          provider: "robom",
          providerInvoiceId: approved.draft?.invoiceNumber ?? `robom-ui-${input.orderNumber}`,
          invoiceNumber: approved.draft?.invoiceNumber ?? null,
          issuedAt: issued ? new Date().toISOString() : null,
          uploadedAt: trendyolInvoiceStatus === "Invoiced" ? new Date().toISOString() : null,
          trendyolInvoiceStatus,
          lastError: issued ? null : approved.message,
        },
        {
          action: "robom_ui_approve",
          detail: `${approved.message} · TY: ${trendyolUploadStatus ?? "bekleniyor"}`,
          actor: "admin",
        },
      );
      return {
        ok: issued,
        error: issued ? null : approved.message,
        duplicateBlocked: false,
        liveBlocked: false,
        code: approved.code,
        record,
        draft: approved.draft,
        robomStatus: issued ? "Kesildi" : approved.code === "RESULT_UNCLEAR" ? "Belirsiz" : "Başarısız",
        invoiceNumber: approved.draft?.invoiceNumber ?? null,
        trendyolUploadStatus,
      };
    }
  }

  const result = attemptInvoiceIssue({
    ...input,
    existing,
    actor: input.simulate ? "sandbox" : "admin",
  });

  if (result.record) {
    await upsertInvoiceRecord(
      {
        ...result.record,
      },
      {
        action: result.duplicateBlocked
          ? "issue_duplicate_blocked"
          : result.liveBlocked
            ? "issue_live_blocked"
            : result.ok
              ? "issue_recorded"
              : "issue_failed",
        detail: result.error ?? "ok",
        actor: input.simulate ? "sandbox" : "admin",
      },
    );
  }

  return {
    ok: result.ok,
    error: result.error,
    duplicateBlocked: result.duplicateBlocked,
    liveBlocked: result.liveBlocked,
    record: result.record,
  };
}

export async function retryFaturalarUpload(input: {
  orderNumber: string;
  packageId: string;
}): Promise<{ ok: boolean; error: string | null; record: InvoiceRecord | null }> {
  const key = invoiceIdempotencyKey(input.orderNumber);
  const existing = await getInvoiceRecord(key);
  if (!existing) {
    return {
      ok: false,
      error: "Yerel fatura kaydı yok. Önce Robom’da kesin veya link kaydedin.",
      record: null,
    };
  }

  // Prefer official PDF file upload when we have a stored/issued e-belge artifact.
  if (
    existing.providerInvoiceId &&
    (existing.provider === "ebelge" || existing.provider === "sandbox") &&
    (existing.status === "yukleme_basarisiz" ||
      existing.status === "yukleme_bekliyor" ||
      existing.status === "fatura_kesildi")
  ) {
    if (process.env.INVOICE_AUTO_LIVE !== "1" && existing.provider !== "sandbox") {
      return {
        ok: false,
        error: "Canlı Trendyol PDF yükleme kapalı (INVOICE_AUTO_LIVE≠1).",
        record: existing,
      };
    }

    const pdf =
      (await readInvoiceArtifact({
        orderNumber: existing.orderNumber,
        providerInvoiceId: existing.providerInvoiceId,
        kind: "pdf",
      })) || null;

    if (!pdf?.byteLength) {
      return {
        ok: false,
        error: "Yerel resmi PDF yok — yeniden kesmeden önce artifact’ı kontrol edin.",
        record: existing,
      };
    }

    if (existing.provider === "sandbox" && process.env.INVOICE_AUTO_LIVE !== "1") {
      const record = await upsertInvoiceRecord(
        {
          ...existing,
          status: "fatura_kesildi",
          lastError: "Sandbox: Trendyol yükleme atlandı (INVOICE_AUTO_LIVE≠1).",
        },
        {
          action: "upload_retry_sandbox_skip",
          detail: "PDF var; canlı TY yükleme kapalı.",
          actor: "admin",
        },
      );
      return {
        ok: false,
        error: record.lastError,
        record,
      };
    }

    const uploaded = await uploadTrendyolInvoiceFile({
      shipmentPackageId: input.packageId,
      pdfBytes: pdf,
      fileName: `${existing.invoiceNumber || existing.providerInvoiceId}.pdf`,
    });

    if (!uploaded.ok) {
      const record = await upsertInvoiceRecord(
        {
          ...existing,
          status: "yukleme_basarisiz",
          lastError: uploaded.error,
        },
        {
          action: uploaded.unverifiedAlreadyPresent
            ? "upload_retry_conflict"
            : "upload_retry_fail",
          detail: uploaded.error ?? "fail",
          actor: "admin",
        },
      );
      return { ok: false, error: uploaded.error, record };
    }

    const record = await upsertInvoiceRecord(
      {
        ...existing,
        status: "trendyol_yuklendi",
        trendyolInvoiceStatus: "Invoiced",
        uploadedAt: new Date().toISOString(),
        pdfArtifactKey:
          existing.pdfArtifactKey ??
          `${existing.orderNumber}/${existing.providerInvoiceId}.pdf`,
        lastError: null,
      },
      { action: "upload_retry_ok", detail: "uploadInvoiceFile 2xx", actor: "admin" },
    );
    return { ok: true, error: null, record };
  }

  const result = await retryInvoiceUpload({
    record: existing,
    packageId: input.packageId,
    actor: "admin",
    send: async (args) => {
      const sent = await sendTrendyolInvoiceLink({
        shipmentPackageId: args.shipmentPackageId,
        invoiceLink: args.invoiceLink,
        invoiceNumber: args.invoiceNumber,
        invoiceDateTimeMs: existing.issuedAt ? Date.parse(existing.issuedAt) : Date.now(),
      });
      return {
        ok: sent.ok,
        alreadyPresent: sent.alreadyPresent,
        error: sent.error,
      };
    },
  });

  await upsertInvoiceRecord(
    { ...result.record },
    {
      action: result.ok ? "upload_retry_ok" : "upload_retry_fail",
      detail: result.error ?? "ok",
      actor: "admin",
    },
  );

  return { ok: result.ok, error: result.error, record: result.record };
}
