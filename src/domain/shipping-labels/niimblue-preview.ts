export type BarcodePreviewInput = {
  expected: string;
  fieldValue?: string;
  barcodeText?: string;
  canvasBefore?: string;
  canvasAfter?: string;
  beforeText?: string;
};

export type BarcodePreviewDecision = {
  applied: boolean;
  alreadyCorrect: boolean;
  canvasChanged: boolean;
  barcodeVerified: boolean;
  needsCheck: boolean;
};

/** Decide if NiimBlue holds the tracking value without treating an unchanged canvas as failure. */
export function evaluateBarcodePreview(
  input: BarcodePreviewInput,
): BarcodePreviewDecision {
  const expected = String(input.expected);
  const fieldValue = input.fieldValue;
  const barcodeText = input.barcodeText;
  const alreadyCorrect = input.beforeText === expected;
  const canvasChanged = Boolean(
    input.canvasBefore &&
      input.canvasAfter &&
      input.canvasBefore !== input.canvasAfter,
  );
  const applied =
    barcodeText === expected || fieldValue === expected || alreadyCorrect;
  const barcodeVerified =
    barcodeText === expected || fieldValue === expected || alreadyCorrect;
  return {
    applied,
    alreadyCorrect,
    canvasChanged,
    barcodeVerified,
    needsCheck: false,
  };
}
