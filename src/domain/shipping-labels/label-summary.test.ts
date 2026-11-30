import { describe, expect, it } from "vitest";

import {
  deriveShortProductName,
  summarizeLabelItems,
} from "@/domain/shipping-labels/label-summary";

describe("label summary", () => {
  it("uses catalog short names and colors for Fil / Kuzgun / Vazo", () => {
    expect(
      summarizeLabelItems([
        { name: "Bereket Fili Dekoratif Biblo", quantity: 1, color: "Beyaz", shortName: "Fil" },
      ]),
    ).toBe("Fil · Beyaz");
    expect(
      summarizeLabelItems([{ name: "Kuzgun Figür", quantity: 1, color: "Siyah" }]),
    ).toBe("Kuzgun · Siyah");
    expect(
      summarizeLabelItems([
        { name: "Balon Köpek Modern Dekoratif Biblo", quantity: 1, color: "Siyah" },
      ]),
    ).toBe("Köpek · Siyah");
    expect(
      summarizeLabelItems([{ name: "Dekoratif Vazo", quantity: 1, color: "Krem" }]),
    ).toBe("Vazo · Krem");
  });

  it("adds quantity for the same product when it still fits", () => {
    expect(
      summarizeLabelItems([
        { name: "Bereket Fili Dekoratif Biblo", quantity: 2, color: "Beyaz" },
      ]),
    ).toBe("Fil · Beyaz ×2");
  });

  it("summarizes mixed products on one line", () => {
    expect(
      summarizeLabelItems([
        { name: "Bereket Fili Dekoratif Biblo", quantity: 1, color: "Beyaz" },
        { name: "Kuzgun Figür", quantity: 1, color: "Siyah" },
      ]),
    ).toBe("Fil +1 ürün");
  });

  it("does not invent a color when the catalog match has none", () => {
    expect(summarizeLabelItems([{ name: "Bereket Fili Dekoratif Biblo", quantity: 1 }])).toBe(
      "Fil",
    );
    expect(deriveShortProductName("Bilinmeyen Uzun Ticari Ürün Adı")).not.toMatch(/Beyaz|Siyah|Krem/);
  });
});
