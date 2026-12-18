import { NextResponse } from "next/server";

import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import {
  acknowledgeFinished,
  assignPrinterJob,
  getPrinterFarmSnapshot,
  importBambuStudioFarm,
  patchFarmPrinter,
  refreshBambuCredentials,
  renameFarmPrinter,
  sendFileToFarmPrinter,
  setFarmPrinterModel,
  syncPrinterFarm,
} from "@/lib/printer-farm/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

async function requireFarmAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    return null;
  }
  return viewer;
}

export async function GET(request: Request) {
  if (!(await requireFarmAdmin())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  const url = new URL(request.url);
  const refresh = url.searchParams.get("refresh") === "1";
  try {
    const snapshot = refresh
      ? await syncPrinterFarm({ poll: true, stock: true })
      : await getPrinterFarmSnapshot();
    return NextResponse.json(snapshot);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Yazıcı farm okunamadı" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  if (!(await requireFarmAdmin())) {
    return NextResponse.json({ error: "Yetkisiz" }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      action?: string;
      id?: string;
      printerId?: string;
      host?: string;
      port?: number;
      token?: string;
      serial?: string;
      enabled?: boolean;
      name?: string;
      kind?: string;
      group?: string;
      fileName?: string;
      startPrint?: boolean;
      modelLabel?: string;
      job?: {
        jobId?: string;
        title?: string;
        sourceFile?: string | null;
        progressPct?: number;
        remainingSec?: number | null;
        variantKey?: string | null;
        barcode?: string | null;
        sku?: string | null;
        quantity?: number;
        imageUrl?: string;
      };
    };

    const action = String(body.action || "");

    if (action === "sync") {
      return NextResponse.json(await syncPrinterFarm({ poll: true, stock: true }));
    }

    if (action === "importBambu") {
      return NextResponse.json(await importBambuStudioFarm());
    }

    if (action === "healCredentials" || action === "refreshCredentials") {
      return NextResponse.json(await refreshBambuCredentials());
    }

    if (action === "patch") {
      const id = String(body.id || body.printerId || "");
      if (!id) return NextResponse.json({ error: "id gerekli" }, { status: 400 });
      return NextResponse.json(
        await patchFarmPrinter({
          id,
          host: typeof body.host === "string" ? body.host : undefined,
          port: typeof body.port === "number" ? body.port : undefined,
          token: typeof body.token === "string" ? body.token : undefined,
          serial: typeof body.serial === "string" ? body.serial : undefined,
          enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
          name: typeof body.name === "string" ? body.name : undefined,
          kind: typeof body.kind === "string" ? (body.kind as never) : undefined,
          group: typeof body.group === "string" ? (body.group as never) : undefined,
        }),
      );
    }

    if (action === "assign") {
      const printerId = String(body.printerId || body.id || "");
      const job = body.job;
      if (!printerId || !job?.title) {
        return NextResponse.json({ error: "printerId + job.title gerekli" }, { status: 400 });
      }
      return NextResponse.json(
        await assignPrinterJob(printerId, {
          jobId: String(job.jobId || `manual-${Date.now()}`),
          title: String(job.title),
          sourceFile: job.sourceFile ?? String(job.title),
          progressPct: Number(job.progressPct ?? 0),
          remainingSec: job.remainingSec == null ? null : Number(job.remainingSec),
          startedAt: new Date().toISOString(),
          imageUrl: String(job.imageUrl || ""),
          variantKey: job.variantKey ?? null,
          barcode: job.barcode ?? null,
          sku: job.sku ?? null,
          quantity: Math.max(1, Number(job.quantity) || 1),
        }),
      );
    }

    if (action === "ack") {
      const printerId = String(body.printerId || body.id || "");
      if (!printerId) return NextResponse.json({ error: "printerId gerekli" }, { status: 400 });
      await syncPrinterFarm({ poll: false, stock: true });
      return NextResponse.json(await acknowledgeFinished(printerId));
    }

    if (action === "rename") {
      const printerId = String(body.printerId || body.id || "");
      const name = String(body.name || "");
      if (!printerId || !name.trim()) {
        return NextResponse.json({ error: "printerId + name gerekli" }, { status: 400 });
      }
      return NextResponse.json(await renameFarmPrinter(printerId, name));
    }

    if (action === "setModel") {
      const printerId = String(body.printerId || body.id || "");
      const modelLabel = String(body.modelLabel || "") as
        | "A1 mini"
        | "A1"
        | "A1 Combo"
        | "Bambu"
        | "";
      if (!printerId || !modelLabel) {
        return NextResponse.json({ error: "printerId + modelLabel gerekli" }, { status: 400 });
      }
      return NextResponse.json(await setFarmPrinterModel(printerId, modelLabel));
    }

    if (action === "send") {
      const printerId = String(body.printerId || body.id || "");
      const fileName = String(body.fileName || "");
      if (!printerId || !fileName) {
        return NextResponse.json({ error: "printerId + fileName gerekli" }, { status: 400 });
      }
      return NextResponse.json(
        await sendFileToFarmPrinter({
          printerId,
          fileName,
          startPrint: body.startPrint !== false,
        }),
      );
    }

    return NextResponse.json({ error: `Bilinmeyen action: ${action}` }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Yazıcı farm güncellenemedi" },
      { status: 500 },
    );
  }
}
