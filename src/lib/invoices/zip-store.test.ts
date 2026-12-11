import { describe, expect, it } from "vitest";

import { buildStoreZip } from "@/lib/invoices/zip-store";

describe("buildStoreZip", () => {
  it("builds a zip with local + central headers", () => {
    const bytes = buildStoreZip([
      { name: "a/invoice.pdf", bytes: new TextEncoder().encode("%PDF-1.4 sandbox") },
      { name: "a/invoice.xml", bytes: new TextEncoder().encode("<Invoice/>") },
    ]);
    expect(bytes.byteLength).toBeGreaterThan(40);
    // Local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    // End of central directory signature somewhere near the end
    const tail = bytes.slice(-22);
    expect([...tail.slice(0, 4)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
  });
});
