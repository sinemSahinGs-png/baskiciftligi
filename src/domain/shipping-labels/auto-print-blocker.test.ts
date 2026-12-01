import { describe, expect, it } from "vitest";

import { autoPrintRunBlocker } from "@/domain/shipping-labels/auto-print-blocker";

describe("auto print run blocker", () => {
  it("keeps the preference on while naming a disconnected queued printer", () => {
    expect(
      autoPrintRunBlocker({
        autoPrintEnabled: true,
        printerConnected: false,
        testUnlocked: true,
        queuePaused: false,
        needsCheck: false,
        queuedCount: 2,
      }),
    ).toBe(
      "Otomatik açık · B1 bağlı değil. Bluetooth veya Kablo ile bağlayın; kuyruk o zaman basılır.",
    );
  });

  it("names a paused queue while automatic stays on", () => {
    expect(
      autoPrintRunBlocker({
        autoPrintEnabled: true,
        printerConnected: true,
        testUnlocked: true,
        queuePaused: true,
        needsCheck: false,
        queuedCount: 1,
      }),
    ).toBe("Kuyruk duraklatıldı");
  });

  it("is silent when automatic is off", () => {
    expect(
      autoPrintRunBlocker({
        autoPrintEnabled: false,
        printerConnected: false,
        testUnlocked: false,
        queuePaused: false,
        needsCheck: false,
        queuedCount: 2,
      }),
    ).toBeNull();
  });

  it("does not wait for a test label when automatic is on and the printer is connected", () => {
    expect(
      autoPrintRunBlocker({
        autoPrintEnabled: true,
        printerConnected: true,
        testUnlocked: false,
        queuePaused: false,
        needsCheck: false,
        queuedCount: 1,
      }),
    ).toBeNull();
  });
});
