import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DEMO_TRACKING_16 } from "@/domain/shipping-labels/demo-fixtures";
import { evaluateBarcodePreview } from "@/domain/shipping-labels/niimblue-preview";

function setNativeValue(element: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("NiimBlue barcode field contract", () => {
  it("replaces the whole 123456789012 field with tracking text, including leading zeros", () => {
    const field = document.createElement("textarea");
    field.className = "barcode-content";
    field.value = "123456789012";
    setNativeValue(field, DEMO_TRACKING_16);
    expect(field.value).toBe(DEMO_TRACKING_16);
    expect(field.value).toHaveLength(16);

    setNativeValue(field, "0123456789012345");
    expect(field.value).toBe("0123456789012345");
    expect(field.value.startsWith("0")).toBe(true);
  });
});

describe("NiimBlue preview verification", () => {
  it("accepts an already-correct field when the barcode object holds the value", () => {
    const decision = evaluateBarcodePreview({
      expected: DEMO_TRACKING_16,
      fieldValue: DEMO_TRACKING_16,
      barcodeText: DEMO_TRACKING_16,
      beforeText: DEMO_TRACKING_16,
      canvasBefore: "same",
      canvasAfter: "same",
    });
    expect(decision.alreadyCorrect).toBe(true);
    expect(decision.canvasChanged).toBe(false);
    expect(decision.barcodeVerified).toBe(true);
    expect(decision.needsCheck).toBe(false);
  });

  it("continues when the field already holds the tracking number", () => {
    const decision = evaluateBarcodePreview({
      expected: DEMO_TRACKING_16,
      fieldValue: DEMO_TRACKING_16,
      beforeText: DEMO_TRACKING_16,
      canvasBefore: "same",
      canvasAfter: "same",
    });
    expect(decision.applied).toBe(true);
    expect(decision.alreadyCorrect).toBe(true);
    expect(decision.barcodeVerified).toBe(true);
    expect(decision.needsCheck).toBe(false);
  });
});

describe("NiimBlue extension must not steal focus", () => {
  it("does not activate, create, or focus the NiimBlue tab", () => {
    const root = path.join(process.cwd(), "extensions", "niimblue-bridge");
    const background = readFileSync(path.join(root, "background.js"), "utf8");
    const prepare = readFileSync(path.join(root, "page-prepare.js"), "utf8");
    const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8")) as {
      version: string;
    };
    expect(manifest.version).toBe("1.3.7");
    expect(background).not.toMatch(/userActivation/);
    expect(prepare).not.toMatch(/confirmClicks/);
    expect(prepare).not.toMatch(/lastExactPrint/);
    expect(prepare).not.toMatch(/PointerEvent/);
    expect(prepare).toMatch(/NiimBlue'da Yazdır'a basın/);
    expect(prepare).toMatch(/needsManualPrint: true/);
    expect(prepare).toMatch(/printerConfirmed: false/);
    expect(background).not.toMatch(/chrome\.tabs\.(update|create|highlight)\s*\(/);
    expect(background).not.toMatch(/chrome\.windows\.update\s*\(/);
    expect(prepare).not.toMatch(/\.focus\s*\(/);
    expect(prepare).not.toMatch(/execCommand/);
    expect(prepare).not.toMatch(/setActiveObject/);
    expect(prepare).toMatch(/Metin/);
    expect(prepare).toMatch(/framesOrTimeout/);
  });
});
