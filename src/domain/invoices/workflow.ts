import { invoiceIdempotencyKey } from "@/domain/invoices/queue";
import { probeInvoiceProviders } from "@/domain/invoices/providers";
import type {
  InvoiceAuditEvent,
  InvoiceRecord,
  InvoiceWorkflowStatus,
} from "@/domain/invoices/types";

export type IssueSimulateMode =
  | "success"
  | "timeout"
  | "already_issued"
  | "upload_fail"
  | "double_click";

export type IssueAttemptInput = {
  orderNumber: string;
  packageIds: string[];
  buyerName: string;
  orderDate: string;
  amountTry: number | null;
  trendyolInvoiceStatus: string | null;
  existing: InvoiceRecord | null;
  confirm: boolean;
  /** Sandbox / unit-test only — never used for live production issuance. */
  simulate?: IssueSimulateMode;
  actor?: InvoiceAuditEvent["actor"];
};

export type IssueAttemptResult = {
  ok: boolean;
  record: InvoiceRecord | null;
  error: string | null;
  duplicateBlocked: boolean;
  liveBlocked: boolean;
};

function nowIso() {
  return new Date().toISOString();
}

function baseRecord(
  input: IssueAttemptInput,
  status: InvoiceWorkflowStatus,
  extras: Partial<InvoiceRecord>,
  audit: InvoiceAuditEvent,
): InvoiceRecord {
  const key = invoiceIdempotencyKey(input.orderNumber);
  return {
    idempotencyKey: key,
    orderNumber: input.orderNumber,
    packageIds: input.packageIds,
    buyerName: input.buyerName,
    orderDate: input.orderDate,
    amountTry: input.amountTry,
    status,
    trendyolInvoiceStatus: input.trendyolInvoiceStatus,
    provider: extras.provider ?? "sandbox",
    providerInvoiceId: extras.providerInvoiceId ?? null,
    invoiceNumber: extras.invoiceNumber ?? null,
    invoiceLink: extras.invoiceLink ?? null,
    issuedAt: extras.issuedAt ?? null,
    uploadedAt: extras.uploadedAt ?? null,
    lastError: extras.lastError ?? null,
    audit: [...(input.existing?.audit ?? []), audit],
    updatedAt: nowIso(),
  };
}

/**
 * Idempotent issue gate. Live Robom/e-belge issuance is blocked until a verified API exists.
 * `simulate` drives sandbox/unit scenarios only (pending → issue → upload, already issued, etc.).
 */
export function attemptInvoiceIssue(input: IssueAttemptInput): IssueAttemptResult {
  const providers = probeInvoiceProviders();
  if (!input.confirm) {
    return {
      ok: false,
      record: input.existing,
      error: "Onay gerekli.",
      duplicateBlocked: false,
      liveBlocked: false,
    };
  }

  const existing = input.existing;
  if (
    existing?.providerInvoiceId &&
    (existing.status === "fatura_kesildi" ||
      existing.status === "yukleme_bekliyor" ||
      existing.status === "trendyol_yuklendi" ||
      existing.status === "yukleme_basarisiz")
  ) {
    return {
      ok: false,
      record: existing,
      error: "Bu sipariş için sağlayıcı faturası zaten kayıtlı — yeniden kesilmez.",
      duplicateBlocked: true,
      liveBlocked: false,
    };
  }

  if (input.trendyolInvoiceStatus === "Invoiced") {
    const record = baseRecord(
      input,
      "trendyol_yuklendi",
      {
        provider: "none",
        providerInvoiceId: existing?.providerInvoiceId ?? `ty-${input.orderNumber}`,
        invoiceLink: existing?.invoiceLink ?? null,
        uploadedAt: nowIso(),
        lastError: null,
      },
      {
        at: nowIso(),
        action: "reconcile_existing",
        detail: "Trendyol invoiceStatus=Invoiced — mevcut fatura yeniden kullanıldı.",
        actor: input.actor ?? "system",
      },
    );
    return {
      ok: false,
      record,
      error: "Trendyol’da fatura zaten yüklü.",
      duplicateBlocked: true,
      liveBlocked: false,
    };
  }

  if (!providers.canIssueLive && !input.simulate) {
    return {
      ok: false,
      record: existing,
      error: providers.summary,
      duplicateBlocked: false,
      liveBlocked: true,
    };
  }

  const mode = input.simulate ?? "success";
  const at = nowIso();

  if (mode === "timeout") {
    const record = baseRecord(
      input,
      "kesiliyor",
      {
        provider: "sandbox",
        providerInvoiceId: null,
        lastError: "Sağlayıcı zaman aşımı — durumu yeniden kontrol edin, ikinci fatura kesmeyin.",
      },
      {
        at,
        action: "issue_timeout",
        detail: "Issuance zaman aşımı; idempotency anahtarı kilitli.",
        actor: input.actor ?? "sandbox",
      },
    );
    return {
      ok: false,
      record,
      error: record.lastError,
      duplicateBlocked: false,
      liveBlocked: false,
    };
  }

  if (mode === "already_issued") {
    const providerInvoiceId = existing?.providerInvoiceId ?? `robom-existing-${input.orderNumber}`;
    const record = baseRecord(
      input,
      "fatura_kesildi",
      {
        provider: "robom",
        providerInvoiceId,
        invoiceLink: existing?.invoiceLink ?? `https://sandbox.local/invoice/${providerInvoiceId}.pdf`,
        issuedAt: at,
        lastError: "Robom’da fatura zaten kesilmiş — yeniden kullanılacak.",
      },
      {
        at,
        action: "reuse_existing",
        detail: "Sağlayıcıda mevcut fatura bulundu.",
        actor: input.actor ?? "sandbox",
      },
    );
    return {
      ok: false,
      record,
      error: record.lastError,
      duplicateBlocked: true,
      liveBlocked: false,
    };
  }

  if (mode === "double_click") {
    const first = attemptInvoiceIssue({ ...input, simulate: "success" });
    return attemptInvoiceIssue({
      ...input,
      existing: first.record,
      simulate: "success",
    });
  }

  const providerInvoiceId = `sandbox-${invoiceIdempotencyKey(input.orderNumber)}`;
  const invoiceLink = `https://sandbox.local/invoice/${encodeURIComponent(providerInvoiceId)}.pdf`;

  if (mode === "upload_fail") {
    const record = baseRecord(
      input,
      "yukleme_basarisiz",
      {
        provider: "sandbox",
        providerInvoiceId,
        invoiceNumber: `SBX${Date.now().toString().slice(-10)}`,
        invoiceLink,
        issuedAt: at,
        lastError: "Fatura kesildi; Trendyol yüklemesi başarısız — yalnızca yüklemeyi yeniden deneyin.",
      },
      {
        at,
        action: "issue_ok_upload_fail",
        detail: "Issuance OK; upload failed.",
        actor: input.actor ?? "sandbox",
      },
    );
    return {
      ok: true,
      record,
      error: record.lastError,
      duplicateBlocked: false,
      liveBlocked: false,
    };
  }

  const record = baseRecord(
    input,
    "trendyol_yuklendi",
    {
      provider: "sandbox",
      providerInvoiceId,
      invoiceNumber: `SBX${Date.now().toString().slice(-10)}`,
      invoiceLink,
      issuedAt: at,
      uploadedAt: at,
      lastError: null,
    },
    {
      at,
      action: "issue_and_upload",
      detail: "Sandbox: fatura kesildi ve Trendyol yüklemesi doğrulandı.",
      actor: input.actor ?? "sandbox",
    },
  );
  return {
    ok: true,
    record,
    error: null,
    duplicateBlocked: false,
    liveBlocked: false,
  };
}

export type UploadRetryInput = {
  record: InvoiceRecord;
  packageId: string;
  /** Injected sender for tests; live path uses Trendyol sendInvoiceLink. */
  send: (args: {
    shipmentPackageId: string;
    invoiceLink: string;
    invoiceNumber: string | null;
  }) => Promise<{ ok: boolean; alreadyPresent: boolean; error: string | null }>;
  actor?: InvoiceAuditEvent["actor"];
};

export type UploadRetryResult = {
  ok: boolean;
  record: InvoiceRecord;
  error: string | null;
};

/** Retry upload only — never re-issues. */
export async function retryInvoiceUpload(input: UploadRetryInput): Promise<UploadRetryResult> {
  const at = nowIso();
  if (!input.record.invoiceLink) {
    const record: InvoiceRecord = {
      ...input.record,
      lastError: "Yüklenecek fatura linki yok. Robom’dan PDF/link alınamadı.",
      updatedAt: at,
      audit: [
        ...input.record.audit,
        {
          at,
          action: "upload_blocked",
          detail: "invoiceLink eksik",
          actor: input.actor ?? "system",
        },
      ],
    };
    return { ok: false, record, error: record.lastError };
  }

  if (input.record.status === "trendyol_yuklendi") {
    return { ok: true, record: input.record, error: null };
  }

  const sent = await input.send({
    shipmentPackageId: input.packageId,
    invoiceLink: input.record.invoiceLink,
    invoiceNumber: input.record.invoiceNumber,
  });

  if (!sent.ok) {
    const record: InvoiceRecord = {
      ...input.record,
      status: "yukleme_basarisiz",
      lastError: sent.error ?? "Trendyol yükleme başarısız.",
      updatedAt: at,
      audit: [
        ...input.record.audit,
        {
          at,
          action: "upload_fail",
          detail: sent.error ?? "fail",
          actor: input.actor ?? "admin",
        },
      ],
    };
    return { ok: false, record, error: record.lastError };
  }

  const record: InvoiceRecord = {
    ...input.record,
    status: "trendyol_yuklendi",
    trendyolInvoiceStatus: "Invoiced",
    uploadedAt: at,
    lastError: null,
    updatedAt: at,
    audit: [
      ...input.record.audit,
      {
        at,
        action: sent.alreadyPresent ? "upload_already_present" : "upload_ok",
        detail: sent.alreadyPresent
          ? "Trendyol 409 — fatura zaten bağlı."
          : "Trendyol sendInvoiceLink 201.",
        actor: input.actor ?? "admin",
      },
    ],
  };
  return { ok: true, record, error: null };
}
