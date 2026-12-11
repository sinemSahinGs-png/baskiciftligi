import { describe, expect, it } from "vitest";

import {
  DEMO_TRACKING_16,
  demoPackagesForTick,
  demoRawShipmentJsonWithNumericTracking,
  demoWatchPackagesForTick,
} from "@/domain/shipping-labels/demo-fixtures";
import {
  mapAllShipmentPackagesPayload,
  mapShipmentPackagesPayload,
} from "@/domain/shipping-labels/map-packages";
import {
  followingSequentialId,
  remainingPrintReady,
} from "@/domain/shipping-labels/print-selection";
import {
  applyHold,
  applyPrintResult,
  claimNextJob,
  emptyShippingLabelState,
  enqueueManualPrint,
  enqueueNextSequential,
  enqueuePrintReadyBatch,
  expireStalePrints,
  findPackagesByTracking,
  mergeShipmentSnapshot,
  resetSequential,
  setCargoReadyFlag,
  resolveUncertainPrint,
  resumePausedQueue,
  setAutoPrintEnabled,
  hydratePrintVerification,
} from "@/domain/shipping-labels/queue";
import {
  emptyPrintTrace,
  firstBrokenPrintStep,
  type PrintTrace,
} from "@/domain/shipping-labels/print-trace";
import { parseTrendyolShipmentJson } from "@/domain/shipping-labels/tracking";
import {
  printKey,
  type ExpressPackage,
  type ShippingLabelState,
} from "@/domain/shipping-labels/types";

const T0 = "2026-11-29T20:00:00.000Z";
const T1 = "2026-11-29T20:00:30.000Z";
const T2 = "2026-11-29T20:01:00.000Z";
const T3 = "2026-11-29T20:01:30.000Z";
const T4 = "2026-11-29T20:02:00.000Z";

function mergeTick(
  state: ShippingLabelState,
  tick: number,
  now: string,
): ShippingLabelState {
  return mergeShipmentSnapshot(state, demoPackagesForTick(tick), now, {
    watchPackages: demoWatchPackagesForTick(tick),
  });
}

function pickingPackage(
  id: string,
  orderDate: string,
  tracking: string,
): ExpressPackage {
  return {
    packageId: id,
    orderNumber: `ord-${id}`,
    items: [{ name: "Ürün", quantity: 1 }],
    cargoTrackingNumber: tracking,
    cargoProviderName: "Trendyol Express Marketplace",
    trendyolStatus: "Picking",
    orderDate,
    origin: "trendyol",
    lastDispatchAt: null,
    buyerName: "",
  };
}

describe("cargo tracking number", () => {
  it("keeps a 16-digit JSON number as text without rounding", () => {
    const parsed = parseTrendyolShipmentJson(demoRawShipmentJsonWithNumericTracking());
    const packages = mapShipmentPackagesPayload(parsed);
    expect(packages).toHaveLength(1);
    expect(packages[0]?.cargoTrackingNumber).toBe(DEMO_TRACKING_16);
    expect(packages[0]?.cargoTrackingNumber).toHaveLength(16);
  });

  it("does not lose digits for a 16-digit value above Number.MAX_SAFE_INTEGER", () => {
    const unsafe = "9007199254740993";
    const raw = `{"content":[{"shipmentPackageId":1,"orderNumber":"A","cargoTrackingNumber": ${unsafe},"cargoProviderName":"Trendyol Express","status":"Created","lines":[]}]}`;
    expect(String(JSON.parse(`{"n":${unsafe}}`).n)).not.toBe(unsafe);
    const packages = mapShipmentPackagesPayload(parseTrendyolShipmentJson(raw));
    expect(packages[0]?.cargoTrackingNumber).toBe(unsafe);
  });

  it("looks up a tracking number as exact text", () => {
    let state = mergeTick(emptyShippingLabelState(), 0, T0);
    const tracking = state.packages.find((pkg) => pkg.cargoTrackingNumber)?.cargoTrackingNumber ?? "";
    expect(tracking).toMatch(/^\d+$/);
    expect(findPackagesByTracking(state, ` ${tracking} `)).toHaveLength(1);
    expect(findPackagesByTracking(state, Number(tracking).toString() === tracking ? `${tracking}0` : "nope")).toHaveLength(0);
  });
});

describe("shipment carrier mapping", () => {
  it("express-only mapper still drops Yurtiçi", () => {
    const packages = mapShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 1,
          orderNumber: "A",
          cargoTrackingNumber: "12345678",
          cargoProviderName: "Yurtiçi Kargo Marketplace",
          status: "Created",
          lines: [{ productName: "X", quantity: 1 }],
        },
      ],
    });
    expect(packages).toHaveLength(0);
  });

  it("all-carriers mapper keeps Yurtiçi for B1 print sync", () => {
    const packages = mapAllShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 2,
          orderNumber: "B",
          cargoTrackingNumber: "123456789012",
          cargoProviderName: "Yurtiçi Kargo Marketplace",
          status: "Picking",
          lines: [{ productName: "X", quantity: 1 }],
        },
      ],
    });
    expect(packages).toHaveLength(1);
    expect(packages[0]?.cargoProviderName).toContain("Yurtiçi");
    expect(packages[0]?.cargoTrackingNumber).toBe("123456789012");
  });

  it("maps all picking carriers and agreedDeliveryDate without inventing a date", () => {
    const packages = mapAllShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 9,
          orderNumber: "C",
          cargoTrackingNumber: "12345678",
          cargoProviderName: "Yurtiçi Kargo Marketplace",
          status: "Picking",
          agreedDeliveryDate: 1762376340000,
          lines: [{ productName: "X", quantity: 2, stockCode: "SKU-1", productColor: "Kırmızı", productSize: "Tek Ebat", barcode: "868" }],
        },
        {
          shipmentPackageId: 10,
          orderNumber: "D",
          cargoProviderName: "Aras Kargo",
          status: "Picking",
          lines: [{ productName: "Y", quantity: 1 }],
        },
      ],
    });
    expect(packages).toHaveLength(2);
    expect(packages[0]?.lastDispatchAt).toBe(new Date(1762376340000).toISOString());
    expect(packages[1]?.lastDispatchAt).toBeNull();
    expect(packages[0]?.items[0]?.sku).toBe("SKU-1");
    expect(packages[0]?.items[0]?.barcode).toBe("868");
  });

  it("maps shipment address full name and falls back to empty", () => {
    const named = mapShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 21,
          orderNumber: "N1",
          cargoTrackingNumber: "7280027504111121",
          cargoProviderName: "Trendyol Express",
          status: "Picking",
          shipmentAddress: {
            firstName: "Ali",
            lastName: "Kaya",
            district: "Kadıköy",
            city: "İstanbul",
          },
          lines: [{ productName: "X", quantity: 1 }],
        },
      ],
    });
    expect(named[0]?.buyerName).toBe("Ali Kaya");
    expect(named[0]?.buyerAddressLine).toBe("Kadıköy / İstanbul");
    const packages = mapShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 22,
          orderNumber: "N2",
          cargoTrackingNumber: "7280027504111122",
          cargoProviderName: "Trendyol Express",
          status: "Picking",
          lines: [{ productName: "X", quantity: 1 }],
        },
      ],
    });
    expect(packages[0]?.buyerName).toBe("");
    expect(packages[0]?.buyerAddressLine).toBe("");
  });

  it("drops placeholder merchantSku so catalog cannot match the wrong product", () => {
    const packages = mapShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 3,
          orderNumber: "E",
          cargoTrackingNumber: "7280027504111119",
          cargoProviderName: "Trendyol Express Marketplace",
          status: "Picking",
          lines: [
            {
              productName: "Fil",
              quantity: 1,
              merchantSku: "merchantSku",
              barcode: "OCTO-FIL-001-HAK",
              productColor: "Haki & Beyaz",
            },
          ],
        },
      ],
    });
    expect(packages[0]?.items[0]?.sku).toBe("");
    expect(packages[0]?.items[0]?.barcode).toBe("OCTO-FIL-001-HAK");
  });

  it("keeps live Marketplace Express packages", () => {
    const packages = mapShipmentPackagesPayload({
      content: [
        {
          shipmentPackageId: 2,
          orderNumber: "B",
          cargoTrackingNumber: "7280027504111118",
          cargoProviderName: "Trendyol Express Marketplace",
          status: "Picking",
          lines: [{ productName: "X", quantity: 1 }],
        },
      ],
    });
    expect(packages).toHaveLength(1);
    expect(packages[0]?.cargoProviderName).toBe("Trendyol Express Marketplace");
  });
});

describe("demo poll scenarios", () => {
  it("lists first-sync packages without auto-printing them", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    expect(state.packages).toHaveLength(2);
    expect(state.packages.every((pkg) => pkg.fromFirstSync)).toBe(true);
    expect(state.jobs).toHaveLength(0);
    expect(state.packages.find((pkg) => pkg.packageId === "3330111111")?.printStatus).toBe(
      "unprinted",
    );
    expect(state.packages.find((pkg) => pkg.packageId === "3330111112")?.printStatus).toBe(
      "waiting_tracking",
    );
    expect(state.packages.map((pkg) => pkg.packageId)).toEqual([
      "3330111112",
      "3330111111",
    ]);
  });

  it("does not auto-queue Created packages until they reach Picking", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    expect(state.jobs).toHaveLength(0);
    expect(state.watchedNewOrderNumbers).toContain("10654411113");
  });

  it("auto-queues a watched Yeni order once it is Picking with tracking", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    expect(state.jobs.map((job) => job.packageId)).toEqual(["3330111113"]);
    expect(state.packages.find((pkg) => pkg.packageId === "3330111111")?.printStatus).toBe(
      "unprinted",
    );
  });

  it("does not enqueue the same package again on a later poll", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    state = applyPrintResult(state, {
      packageId: "3330111113",
      cargoTrackingNumber: "7280027504111112",
      outcome: "printed",
      mode: "auto",
    });
    state = mergeTick(state, 3, T3);
    expect(state.jobs).toHaveLength(0);
    expect(state.autoPrintedKeys).toContain(
      printKey("3330111113", "7280027504111112"),
    );
  });

  it("auto-queues a new Picking package once tracking appears after the first poll", () => {
    let state = emptyShippingLabelState();
    const baseline = pickingPackage("p-old", "2026-11-29T18:00:00.000Z", "7280027504000099");
    state = mergeShipmentSnapshot(state, [baseline], T0, { dataMode: "live" });
    state = setAutoPrintEnabled(state, true, T1);
    const fresh = pickingPackage("p-new", "2026-11-29T19:00:00.000Z", "");
    state = mergeShipmentSnapshot(state, [baseline, fresh], T1, { dataMode: "live" });
    expect(state.jobs.some((job) => job.packageId === "p-new")).toBe(false);
    expect(state.packages.find((pkg) => pkg.packageId === "p-new")?.printStatus).toBe(
      "waiting_tracking",
    );
    state = mergeShipmentSnapshot(
      state,
      [baseline, pickingPackage("p-new", "2026-11-29T19:00:00.000Z", "7280027504000088")],
      T2,
      { dataMode: "live" },
    );
    expect(state.jobs.some((job) => job.packageId === "p-new")).toBe(true);
    expect(state.packages.find((pkg) => pkg.packageId === "p-new")?.printStatus).toBe("queued");
  });

  it("does not auto-print a baseline package when tracking arrives later", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 3, T3);
    const waiting = state.packages.find((pkg) => pkg.packageId === "3330111112");
    expect(waiting?.cargoTrackingNumber).toBe("7280027504111113");
    expect(state.jobs.some((job) => job.packageId === "3330111112")).toBe(false);
  });

  it("removes cancelled packages from the queue", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    expect(state.jobs.some((job) => job.packageId === "3330111113")).toBe(true);
    state = mergeTick(state, 4, T4);
    expect(state.jobs.some((job) => job.packageId === "3330111113")).toBe(false);
    expect(state.packages.find((pkg) => pkg.packageId === "3330111113")?.printStatus).toBe(
      "cancelled",
    );
  });

  it("keeps the job queued when a print is released (printer disconnect)", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    const claimed = claimNextJob(state, "tab-a", 1_000, 20_000);
    expect(claimed.job?.claimedBy).toBe("tab-a");
    state = applyPrintResult(claimed.state, {
      packageId: claimed.job!.packageId,
      cargoTrackingNumber: claimed.job!.cargoTrackingNumber,
      outcome: "release",
      mode: "auto",
    });
    expect(state.jobs).toHaveLength(1);
    expect(state.jobs[0]?.claimedBy).toBeNull();
    expect(state.packages.find((pkg) => pkg.packageId === "3330111113")?.printStatus).toBe(
      "queued",
    );
  });

  it("lets only one tab claim the next job", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    const a = claimNextJob(state, "tab-a", 1_000, 20_000);
    const b = claimNextJob(a.state, "tab-b", 1_100, 20_000);
    expect(a.job?.claimedBy).toBe("tab-a");
    expect(b.job).toBeNull();
  });

  it("does not claim auto jobs while auto-print is off", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    expect(state.jobs[0]?.mode).toBe("auto");
    state = setAutoPrintEnabled(state, false, T4);
    expect(claimNextJob(state, "tab-a", 1_000, 20_000).job).toBeNull();
    state = enqueueManualPrint(state, "3330111111");
    expect(claimNextJob(state, "tab-a", 1_000, 20_000).job?.mode).toBe("manual");
  });

  it("does not auto-retry when the printer result is uncertain", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    state = applyPrintResult(state, {
      packageId: "3330111113",
      cargoTrackingNumber: "7280027504111112",
      outcome: "needs_check",
      mode: "auto",
    });
    state = mergeTick(state, 3, T3);
    expect(state.jobs).toHaveLength(0);
    expect(state.queuePaused).toBe(true);
    expect(state.packages.find((pkg) => pkg.packageId === "3330111113")?.printStatus).toBe(
      "needs_check",
    );
    expect(claimNextJob(state, "tab-a", 2_000, 20_000).job).toBeNull();
  });

  it("requires explicit confirmation to reprint a printed package", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    state = applyPrintResult(state, {
      packageId: "3330111113",
      cargoTrackingNumber: "7280027504111112",
      outcome: "printed",
      mode: "auto",
    });
    state = enqueueManualPrint(state, "3330111113");
    expect(state.jobs).toHaveLength(0);
    state = enqueueManualPrint(state, "3330111113", { confirmReprint: true });
    expect(state.jobs).toHaveLength(1);
    expect(state.jobs[0]?.mode).toBe("manual");
  });

  it("holds a job without marking it printed and skips it until hold expires", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    const claimed = claimNextJob(state, "tab-a", 1_000, 20_000);
    state = applyHold(claimed.state, {
      packageId: "3330111113",
      cargoTrackingNumber: "7280027504111112",
      reason: "NiimBlue’da yazıcı bağlı değil.",
      holdUntil: 5_000,
    });
    expect(state.packages.find((pkg) => pkg.packageId === "3330111113")?.printStatus).toBe(
      "queued",
    );
    expect(state.packages.find((pkg) => pkg.packageId === "3330111113")?.holdReason).toContain(
      "yazıcı",
    );
    expect(claimNextJob(state, "tab-b", 2_000, 20_000).job).toBeNull();
    expect(claimNextJob(state, "tab-b", 6_000, 20_000).job?.packageId).toBe("3330111113");
  });

  it("keeps leading zeros when tracking is JSON text", () => {
    const raw = `{
      "content": [{
        "shipmentPackageId": 9,
        "orderNumber": "A",
        "cargoTrackingNumber": "0123456789012345",
        "cargoProviderName": "Trendyol Express",
        "status": "Created",
        "lines": []
      }]
    }`;
    const packages = mapShipmentPackagesPayload(parseTrendyolShipmentJson(raw));
    expect(packages[0]?.cargoTrackingNumber).toBe("0123456789012345");
  });
});

describe("live mode leftover demo jobs", () => {
  it("strips demo packages and does not auto-queue leftover demo work", () => {
    let state = emptyShippingLabelState();
    state = mergeTick(state, 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeTick(state, 1, T1);
    state = mergeTick(state, 3, T3);
    expect(state.jobs.some((job) => job.packageId === "3330111113")).toBe(true);

    const live = [
      {
        packageId: "9000000001",
        orderNumber: "TY-LIVE-1",
        items: [{ name: "Canlı paket", quantity: 1 }],
        cargoTrackingNumber: "7280027504999999",
        cargoProviderName: "Trendyol Express Marketplace",
        trendyolStatus: "Picking",
        orderDate: "2026-11-29T19:00:00.000Z",
        origin: "trendyol" as const,
        lastDispatchAt: null,
        buyerName: "",
      },
    ];
    state = mergeShipmentSnapshot(state, live, T2, { dataMode: "live" });
    expect(state.jobs).toHaveLength(0);
    expect(state.packages.map((pkg) => pkg.packageId)).toEqual(["9000000001"]);
    expect(state.packages[0]?.fromFirstSync).toBe(true);
    expect(state.packages[0]?.printStatus).toBe("unprinted");
    expect(claimNextJob(state, "tab-live", 1_000, 20_000).job).toBeNull();
  });
});

describe("manual print flows", () => {
  const six = [
    pickingPackage("p1", "2026-11-29T18:00:00.000Z", "7280027504000001"),
    pickingPackage("p2", "2026-11-29T18:10:00.000Z", "7280027504000002"),
    pickingPackage("p3", "2026-11-29T18:20:00.000Z", "7280027504000003"),
    pickingPackage("p4", "2026-11-29T18:30:00.000Z", "7280027504000004"),
    pickingPackage("p5", "2026-11-29T18:40:00.000Z", "7280027504000005"),
    pickingPackage("p6", "2026-11-29T18:50:00.000Z", "7280027504000006"),
  ];

  it("queues all unprinted packages newest-first", () => {
    let state = mergeShipmentSnapshot(emptyShippingLabelState(), six, T0);
    expect(remainingPrintReady(state.packages).map((pkg) => pkg.packageId)).toEqual([
      "p6",
      "p5",
      "p4",
      "p3",
      "p2",
      "p1",
    ]);
    state = enqueuePrintReadyBatch(state);
    expect(state.jobs.map((job) => job.packageId)).toEqual([
      "p6",
      "p5",
      "p4",
      "p3",
      "p2",
      "p1",
    ]);
  });

  it("queues the newest five packages", () => {
    const state = enqueuePrintReadyBatch(
      mergeShipmentSnapshot(emptyShippingLabelState(), six, T0),
      5,
    );
    expect(state.jobs.map((job) => job.packageId)).toEqual([
      "p6",
      "p5",
      "p4",
      "p3",
      "p2",
    ]);
  });

  it("prints one sequential package per click and stops on uncertain result", () => {
    let state = mergeShipmentSnapshot(emptyShippingLabelState(), six, T0);
    const first = enqueueNextSequential(state);
    expect(first.package?.packageId).toBe("p6");
    expect(first.state.jobs).toHaveLength(1);
    state = applyPrintResult(first.state, {
      packageId: "p6",
      cargoTrackingNumber: "7280027504000006",
      outcome: "printed",
      mode: "manual",
    });
    expect(followingSequentialId(state.packages).nextId).toBe("p5");
    const second = enqueueNextSequential(state);
    expect(second.package?.packageId).toBe("p5");
    state = applyPrintResult(second.state, {
      packageId: "p5",
      cargoTrackingNumber: "7280027504000005",
      outcome: "needs_check",
      mode: "manual",
    });
    expect(state.queuePaused).toBe(true);
    const third = enqueueNextSequential(state);
    expect(third.blockedReason).toMatch(/p5/);
    expect(third.state.jobs.filter((job) => job.packageId === "p4")).toHaveLength(0);
    const resumed = resumePausedQueue(state);
    expect(resumed.blockedReason).toMatch(/p5/);
    expect(resumed.state.queuePaused).toBe(true);
    expect(resumed.state.jobs).toHaveLength(0);

    const marked = resolveUncertainPrint(state, "p5", "printed");
    expect(marked.queuePaused).toBe(false);
    expect(marked.packages.find((pkg) => pkg.packageId === "p5")?.printStatus).toBe("printed");
    expect(marked.jobs).toHaveLength(0);
    const continued = enqueueNextSequential(marked);
    expect(continued.package?.packageId).toBe("p4");
    expect(continued.state.jobs.map((job) => job.packageId)).toEqual(["p4"]);

    const retryState = resolveUncertainPrint(state, "p5", "retry");
    expect(retryState.queuePaused).toBe(false);
    expect(retryState.jobs.map((job) => job.packageId)).toEqual(["p5"]);
    expect(retryState.packages.find((pkg) => pkg.packageId === "p5")?.printStatus).toBe("queued");
    const retriedClaim = claimNextJob(retryState, "tab-a", 3_000, 20_000);
    expect(retriedClaim.job?.packageId).toBe("p5");
    expect(claimNextJob(retriedClaim.state, "tab-b", 3_100, 20_000).job).toBeNull();

    state = resetSequential(state);
    const afterReset = enqueueNextSequential(state);
    expect(afterReset.package?.packageId).toBe("p5");
    expect(afterReset.state.queuePaused).toBe(true);
  });

  it("does not auto-print a later package of an order that existed at enable", () => {
    const extra = {
      ...pickingPackage("old-extra", "2026-11-20T10:00:00.000Z", "7280027504000099"),
      orderNumber: "10654411111",
    };
    let state = mergeTick(emptyShippingLabelState(), 0, T0);
    state = setAutoPrintEnabled(state, true, T1, ["3330111111", "3330111112"], [
      "10654411111",
      "10654411112",
    ]);
    state = mergeShipmentSnapshot(state, [...demoPackagesForTick(0), extra], T2, {
      watchPackages: [],
    });
    expect(state.jobs.some((job) => job.packageId === "old-extra")).toBe(false);
  });

  it("auto-queues a new order that appears directly as Picking with tracking", () => {
    const fresh = pickingPackage("new-direct", "2026-11-29T20:01:00.000Z", "7280027504000088");
    let state = mergeTick(emptyShippingLabelState(), 0, T0);
    state = setAutoPrintEnabled(state, true, T1);
    state = mergeShipmentSnapshot(state, [...demoPackagesForTick(0), fresh], T2, {
      watchPackages: [],
    });
    expect(state.jobs.map((job) => job.packageId)).toContain("new-direct");
  });

  it("expires a timed-out printing claim as needs_check and does not auto-retry", () => {
    let state = mergeShipmentSnapshot(emptyShippingLabelState(), six, T0);
    const queued = enqueueNextSequential(state);
    const claimed = claimNextJob(queued.state, "tab-a", 1_000, 12_000);
    expect(claimed.job?.packageId).toBe("p6");
    const stuck = expireStalePrints(claimed.state, 14_000);
    expect(stuck.packages.find((pkg) => pkg.packageId === "p6")?.printStatus).toBe(
      "needs_check",
    );
    expect(stuck.jobs).toHaveLength(0);
    expect(stuck.queuePaused).toBe(true);
    expect(claimNextJob(stuck, "tab-b", 14_100, 12_000).job).toBeNull();
  });

  it("expires an absurd future lease without sending the job again", () => {
    let state = mergeShipmentSnapshot(emptyShippingLabelState(), six, T0);
    const queued = enqueueNextSequential(state);
    const claimed = claimNextJob(queued.state, "tab-a", 1_000, 12_000);
    const wild = {
      ...claimed.state,
      jobs: claimed.state.jobs.map((job) => ({
        ...job,
        claimedUntil: 1_795_994_425_900,
      })),
    };
    const expired = expireStalePrints(wild, 2_000);
    expect(expired.packages.find((pkg) => pkg.packageId === "p6")?.printStatus).toBe(
      "needs_check",
    );
    expect(claimNextJob(expired, "tab-a", 2_100, 12_000).job).toBeNull();
  });
});

describe("print trace checkpoints", () => {
  it("names the first broken step without treating later gaps as success", () => {
    const trace: PrintTrace = {
      barcodeUpdated: true,
      toolbarPrintClicked: true,
      dialogOpened: false,
      confirmPrintClicked: null,
      niimSignal: "none",
      timedOut: true,
      events: [],
    };
    expect(firstBrokenPrintStep(trace)).toBe("dialog");
  });

  it("does not invent a broken step when no events were recorded", () => {
    expect(firstBrokenPrintStep(emptyPrintTrace())).toBe("unlogged");
  });
});

describe("print verification", () => {
  it("does not treat baseline/bulk printed flags as verified", () => {
    const state = hydratePrintVerification({
      ...emptyShippingLabelState(),
      packages: [
        {
          ...pickingPackage("p1", T0, "7280027504000001"),
          firstSeenAt: T0,
          trackingFirstSeenAt: T0,
          lastSeenAt: T0,
          printStatus: "printed",
          autoEligible: false,
          fromFirstSync: true,
          hadTrackingOnFirstSee: true,
          holdReason: null,
          holdUntil: null,
          printVerifiedAt: null,
        },
      ],
      autoPrintedKeys: ["p1:7280027504000001"],
    });
    expect(state.packages[0]?.printStatus).toBe("unprinted");
    expect(state.autoPrintedKeys).toContain("p1:7280027504000001");
  });

  it("keeps a print that was confirmed by applyPrintResult", () => {
    let state = mergeShipmentSnapshot(
      emptyShippingLabelState(),
      [pickingPackage("p1", T0, "7280027504000001")],
      T0,
    );
    state = applyPrintResult(state, {
      packageId: "p1",
      cargoTrackingNumber: "7280027504000001",
      outcome: "printed",
      mode: "manual",
    });
    expect(state.packages[0]?.printStatus).toBe("printed");
    expect(state.packages[0]?.printVerifiedAt).toBeTruthy();
    expect(hydratePrintVerification(state).packages[0]?.printStatus).toBe("printed");
  });
});

describe("cargo ready flag", () => {
  it("survives a shipment merge and stays independent from print status", () => {
    let state = setCargoReadyFlag(
      emptyShippingLabelState(),
      "p1",
      true,
      T0,
    );
    state = mergeShipmentSnapshot(
      state,
      [pickingPackage("p1", "2026-11-29T18:00:00.000Z", "7280027504000001")],
      T1,
    );
    expect(state.cargoReadyByPackageId.p1).toBe(T0);
    expect(state.packages[0]?.printStatus).toBe("unprinted");
    state = setCargoReadyFlag(state, "p1", false, T2);
    expect(state.cargoReadyByPackageId.p1).toBeUndefined();
  });
});
