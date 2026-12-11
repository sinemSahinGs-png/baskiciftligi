import { describe, expect, it } from "vitest";

import { B1_LABEL_MM, B1_LABEL_PX, fitLabelText } from "@/components/admin/shipping-labels/label-canvas";
import { B1_TEST_TRACKING } from "@/components/admin/shipping-labels/b1-printer";
import { DEMO_TRACKING_16 } from "@/domain/shipping-labels/demo-fixtures";

describe("B1 cargo label canvas", () => {
  it("is landscape 50×30 mm at B1 printhead resolution", () => {
    expect(B1_LABEL_MM).toEqual({ width: 50, height: 30 });
    expect(B1_LABEL_PX).toEqual({ width: 384, height: 240 });
  });

  it("uses even-digit tracking so Code 128 C can encode it", () => {
    expect(DEMO_TRACKING_16).toMatch(/^\d{16}$/);
    expect(B1_TEST_TRACKING).toMatch(/^\d{16}$/);
    expect(B1_TEST_TRACKING).not.toBe(DEMO_TRACKING_16);
  });

  it("fits long buyer/product text without overflowing the label width", () => {
    const fitted = fitLabelText("Çok Uzun Bir Sipariş Veren Adı Soyadı", 352, 2);
    expect(fitted.length).toBeLessThanOrEqual(30);
    expect(fitted.endsWith(".") || fitted.length <= 29).toBe(true);
  });
});
