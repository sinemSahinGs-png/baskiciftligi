import { describe, expect, it } from "vitest";

import {
  AUTO_INVOICE_CRON_INTERVAL_MS,
  AUTO_INVOICE_PDF_POLL_BUDGET_MS,
  detectionToStartWait,
} from "@/domain/invoices/auto-timing";

describe("detectionToStartWait", () => {
  it("is immediate for shipping-sync", () => {
    expect(detectionToStartWait("shipping-sync")).toMatchObject({
      typicalMs: 0,
      worstCaseMs: 0,
    });
  });

  it("caps cron catch-up at 10 minutes", () => {
    const wait = detectionToStartWait("cron");
    expect(wait.worstCaseMs).toBe(AUTO_INVOICE_CRON_INTERVAL_MS);
    expect(wait.typicalMs).toBe(AUTO_INVOICE_CRON_INTERVAL_MS / 2);
  });

  it("documents PDF poll budget separately from start wait", () => {
    expect(AUTO_INVOICE_PDF_POLL_BUDGET_MS).toBe(6000);
  });
});
