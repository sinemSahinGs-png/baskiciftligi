"use client";

import {
  b1Printer,
  b1TestPrintUnlocked,
} from "@/components/admin/shipping-labels/b1-printer";
import { overlayClientPrintState } from "@/components/admin/shipping-labels/auto-print-store";
import { syncB1RuntimeState } from "@/components/admin/shipping-labels/b1-print-runtime";
import { summarizeLabelItems } from "@/domain/shipping-labels/label-summary";
import type { PrepCard } from "@/domain/shipping-labels/prep";
import type { ShippingLabelState } from "@/domain/shipping-labels/types";

function tabId(): string {
  const key = "octo-label-tab";
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return id;
}

async function postJob(body: unknown) {
  const response = await fetch("/api/admin/shipping-labels/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as {
    state?: ShippingLabelState;
    job?: { packageId: string; cargoTrackingNumber: string; mode: "auto" | "manual" } | null;
    error?: string;
  };
  if (!response.ok) throw new Error(json.error ?? "İşlem başarısız.");
  if (json.state) syncB1RuntimeState(overlayClientPrintState(json.state));
  return json;
}

export async function printLobbyPackage(pkg: PrepCard): Promise<string> {
  if (!pkg.cargoTrackingNumber) {
    return "Bu paketin takip numarası yok.";
  }
  if (!b1Printer.isConnected()) {
    return "Önce Barkod sayfasında B1’i bağlayın.";
  }
  if (!b1TestPrintUnlocked()) {
    return "Önce Barkod sayfasında B1 test etiketini doğrulayın.";
  }
  if (pkg.printStatus === "printed" || pkg.printStatus === "needs_check") {
    const ok = window.confirm(
      `Paket ${pkg.packageId} daha önce basıldı veya kontrol bekliyor. Tekrar basılsın mı?`,
    );
    if (!ok) return "Baskı iptal edildi.";
  }

  await postJob({
    action: "manual",
    packageId: pkg.packageId,
    confirmReprint: pkg.printStatus === "printed" || pkg.printStatus === "needs_check",
  });
  const claimed = await postJob({ action: "claim", tabId: tabId() });
  const job = claimed.job;
  if (!job || job.packageId !== pkg.packageId) {
    return "Etiket kuyruğa alındı; Barkod sayfasından devam edin.";
  }
  const line = summarizeLabelItems(pkg.items);
  const result = await b1Printer.printTracking(
    job.cargoTrackingNumber,
    line,
    pkg.buyerName?.trim() || "",
    pkg.buyerAddressLine?.trim() || "",
  );
  if (result.waitPrinter) {
    await postJob({
      action: "result",
      packageId: job.packageId,
      cargoTrackingNumber: job.cargoTrackingNumber,
      outcome: "release",
      mode: job.mode,
    });
    return result.error ?? "B1 bağlı değil.";
  }
  if (result.confirmed) {
    await postJob({
      action: "result",
      packageId: job.packageId,
      cargoTrackingNumber: job.cargoTrackingNumber,
      outcome: "printed",
      mode: job.mode,
    });
    return `Barkod basıldı · ${job.packageId}`;
  }
  await postJob({
    action: "result",
    packageId: job.packageId,
    cargoTrackingNumber: job.cargoTrackingNumber,
    outcome: "needs_check",
    mode: job.mode,
    reason: result.error ?? "Yazıcı sonucu belirsiz.",
  });
  return result.error ?? "Kontrol gerekli";
}
