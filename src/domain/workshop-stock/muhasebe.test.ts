import { describe, expect, it } from "vitest";

import { buildMuhasebeSnapshot } from "@/domain/workshop-stock/muhasebe";

describe("buildMuhasebeSnapshot", () => {
  it("groups Istanbul calendar days and excludes cancelled packages", () => {
    const snapshot = buildMuhasebeSnapshot({
      period: { kind: "today" },
      nowMs: Date.parse("2026-12-01T15:00:00+03:00"),
      packages: [
        {
          packageId: "a",
          orderNumber: "1",
          orderDate: "2026-12-01T10:00:00+03:00",
          trendyolStatus: "Picking",
          items: [{ name: "X", quantity: 2, sku: "", barcode: "1", color: "", variant: "", imageUrl: "", shortName: "X" }],
        },
        {
          packageId: "b",
          orderNumber: "2",
          orderDate: "2026-12-01T11:00:00+03:00",
          trendyolStatus: "Cancelled",
          items: [{ name: "Y", quantity: 9, sku: "", barcode: "2", color: "", variant: "", imageUrl: "", shortName: "Y" }],
        },
      ],
    });
    expect(snapshot.totals.siparisSayisi).toBe(1);
    expect(snapshot.totals.satilanAdet).toBe(2);
    expect(snapshot.totals.iptal).toBe(1);
    expect(snapshot.totals.netSatis).toBeNull();
    expect(snapshot.fees.komisyon).toBeNull();
  });
});
