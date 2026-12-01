export function autoPrintRunBlocker(input: {
  autoPrintEnabled: boolean;
  printerConnected: boolean;
  testUnlocked: boolean;
  queuePaused: boolean;
  needsCheck: boolean;
  queuedCount: number;
}): string | null {
  if (!input.autoPrintEnabled) return null;
  if (input.needsCheck) return "Kontrol gerekli — kuyruk bekliyor";
  if (input.queuePaused) return "Kuyruk duraklatıldı";
  if (!input.printerConnected) {
    return input.queuedCount > 0
      ? "Otomatik açık · B1 bağlı değil. Bluetooth veya Kablo ile bağlayın; kuyruk o zaman basılır."
      : "Otomatik açık · B1 bu pencerede bağlı değil. Yeni sipariş bağlanınca basılır.";
  }
  return null;
}
