import { NextResponse } from "next/server";

import { invoiceIdempotencyKey } from "@/domain/invoices/queue";
import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import {
  listInvoiceArtifactsBetween,
  readInvoiceArtifact,
} from "@/lib/invoices/artifact-store";
import { getInvoiceRecord } from "@/lib/invoices/store";
import { buildStoreZip } from "@/lib/invoices/zip-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

/** Download one official PDF/XML by orderNumber, or ZIP for a date range. */
export async function GET(request: Request) {
  const viewer = await requireAdmin();
  if (!viewer) {
    return NextResponse.json({ error: "Yetkisiz." }, { status: 401 });
  }

  const url = new URL(request.url);
  const orderNumber = (url.searchParams.get("orderNumber") || "").trim();
  const kindParam = (url.searchParams.get("kind") || "pdf").toLowerCase();
  const kind = kindParam === "xml" ? "xml" : kindParam === "all" ? "all" : "pdf";
  const zip = url.searchParams.get("zip") === "1";

  if (zip) {
    const fromMs = Date.parse(url.searchParams.get("from") || "") || Date.now() - 7 * 864e5;
    const toMs = Date.parse(url.searchParams.get("to") || "") || Date.now();
    const files = await listInvoiceArtifactsBetween({ fromMs, toMs });
    const wanted = files.filter((file) => {
      if (kind === "all") return file.kind === "pdf" || file.kind === "xml";
      return file.kind === kind;
    });
    if (!wanted.length) {
      return NextResponse.json({ error: "Aralıkta dosya yok." }, { status: 404 });
    }

    const entries: Array<{ name: string; bytes: Uint8Array }> = [];
    for (const file of wanted) {
      const bytes = await readInvoiceArtifact({
        orderNumber: file.orderNumber,
        providerInvoiceId: file.providerInvoiceId,
        kind: file.kind,
      });
      if (!bytes) continue;
      entries.push({
        name: `${file.orderNumber}/${file.providerInvoiceId}.${file.kind}`,
        bytes,
      });
    }
    if (!entries.length) {
      return NextResponse.json({ error: "Aralıkta okunabilir dosya yok." }, { status: 404 });
    }
    const zipped = buildStoreZip(entries);
    return new NextResponse(Buffer.from(zipped), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="octo-faturalar.zip"`,
      },
    });
  }

  if (!orderNumber) {
    return NextResponse.json({ error: "orderNumber gerekli." }, { status: 422 });
  }
  if (kind === "all") {
    return NextResponse.json({ error: "Tek dosya için kind=pdf|xml." }, { status: 422 });
  }
  const record = await getInvoiceRecord(invoiceIdempotencyKey(orderNumber));
  if (!record?.providerInvoiceId) {
    return NextResponse.json({ error: "Fatura kaydı/PDF yok." }, { status: 404 });
  }

  const bytes = await readInvoiceArtifact({
    orderNumber,
    providerInvoiceId: record.providerInvoiceId,
    kind,
  });
  if (!bytes) {
    return NextResponse.json({ error: "Dosya bulunamadı." }, { status: 404 });
  }
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": kind === "pdf" ? "application/pdf" : "application/xml",
      "Content-Disposition": `attachment; filename="${orderNumber}.${kind}"`,
    },
  });
}
