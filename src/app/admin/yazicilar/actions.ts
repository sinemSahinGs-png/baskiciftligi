"use server";

import { getAdminSessionViewer } from "@/lib/auth/session";
import { canManageCatalog, isLilDiscOnlyStaff } from "@/lib/catalog/authorization";
import type { PrinterFarmSnapshot } from "@/domain/printer-farm/types";
import {
  acknowledgeFinished,
  getPrinterFarmSnapshot,
  importBambuStudioFarm,
  refreshBambuCredentials,
  renameFarmPrinter,
  sendFileToFarmPrinter,
  setFarmPrinterModel,
  syncPrinterFarm,
} from "@/lib/printer-farm/service";

async function requireFarmAdmin() {
  const viewer = await getAdminSessionViewer();
  if (!viewer || isLilDiscOnlyStaff(viewer.role) || !canManageCatalog(viewer.role)) {
    throw new Error("Yetkisiz");
  }
  return viewer;
}

export async function loadPrinterFarmAction(
  refresh: boolean,
): Promise<PrinterFarmSnapshot> {
  await requireFarmAdmin();
  return refresh
    ? syncPrinterFarm({ poll: true, stock: true })
    : getPrinterFarmSnapshot();
}

export async function printerFarmPostAction(
  body: Record<string, unknown>,
): Promise<PrinterFarmSnapshot> {
  await requireFarmAdmin();
  const action = String(body.action || "");

  if (action === "sync") return syncPrinterFarm({ poll: true, stock: true });
  if (action === "importBambu") return importBambuStudioFarm();
  if (action === "healCredentials" || action === "refreshCredentials") {
    return refreshBambuCredentials();
  }
  if (action === "rename") {
    return renameFarmPrinter(String(body.printerId || body.id || ""), String(body.name || ""));
  }
  if (action === "setModel") {
    return setFarmPrinterModel(
      String(body.printerId || body.id || ""),
      String(body.modelLabel || "") as never,
    );
  }
  if (action === "ack") {
    await syncPrinterFarm({ poll: false, stock: true });
    return acknowledgeFinished(String(body.printerId || body.id || ""));
  }
  if (action === "send") {
    return sendFileToFarmPrinter({
      printerId: String(body.printerId || body.id || ""),
      fileName: String(body.fileName || ""),
      startPrint: body.startPrint !== false,
    });
  }
  throw new Error(`Bilinmeyen action: ${action}`);
}
