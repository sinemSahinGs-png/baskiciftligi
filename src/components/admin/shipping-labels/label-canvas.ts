/** Niimbot B1 50×30 mm @ 203 dpi (T50x30_b1, printhead 384 px). */
export const B1_LABEL_PX = { width: 384, height: 240 } as const;
export const B1_LABEL_MM = { width: 50, height: 30 } as const;

const QUIET_X = 16;
const QUIET_Y = 4;
const HRI_GAP = 4;
const LINE_GAP = 3;
const GLYPH_SCALE = 3;
const META_SCALE = 2;
const GLYPH_W = 5;
const GLYPH_H = 7;
const GLYPH_GAP = 2;
/** Keep bars tall enough to scan after reserving buyer/content rows. */
const MIN_BARCODE_H = 118;

export type CargoLabelText = {
  productLine?: string;
  buyerName?: string;
  /** Compact place under the name, e.g. "Kadıköy / İstanbul". */
  buyerAddress?: string;
};

function normalizeLabelText(input: string | CargoLabelText = ""): Required<CargoLabelText> {
  if (typeof input === "string") {
    return { productLine: input.trim(), buyerName: "", buyerAddress: "" };
  }
  return {
    productLine: (input.productLine ?? "").trim(),
    buyerName: (input.buyerName ?? "").trim().replace(/\s+/g, " "),
    buyerAddress: (input.buyerAddress ?? "").trim().replace(/\s+/g, " "),
  };
}

export function createCargoLabelCanvas(
  trackingNumber: string,
  text: string | CargoLabelText = "",
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = B1_LABEL_PX.width;
  canvas.height = B1_LABEL_PX.height;
  drawCargoLabel(canvas, trackingNumber, text);
  return canvas;
}

/**
 * Layout (top → bottom): buyer name · address · Code128 · tracking digits · contents.
 * Meta text never overlaps the barcode bars.
 */
export function drawCargoLabel(
  canvas: HTMLCanvasElement,
  trackingNumber: string,
  text: string | CargoLabelText = "",
) {
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error("Etiket tuvali açılamadı.");

  const { productLine, buyerName, buyerAddress } = normalizeLabelText(text);
  const w = canvas.width;
  const h = canvas.height;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  const digitH = GLYPH_H * GLYPH_SCALE;
  const metaH = GLYPH_H * META_SCALE;
  const buyerH = buyerName ? metaH : 0;
  const addressH = buyerAddress ? metaH : 0;
  const productH = productLine ? metaH : 0;
  const buyerTop = QUIET_Y;
  const addressTop = buyerTop + (buyerH ? buyerH + 2 : 0);
  // Name (+ optional address) sit above the bars; keep a small gap before Code128.
  let barcodeTop = QUIET_Y;
  if (buyerH) barcodeTop += buyerH + 2;
  if (addressH) barcodeTop += addressH + LINE_GAP;
  else if (buyerH) barcodeTop += LINE_GAP;
  const bottomStack = HRI_GAP + digitH + (productH ? LINE_GAP + productH : 0) + QUIET_Y;
  const barcodeHeight = Math.max(MIN_BARCODE_H, h - barcodeTop - bottomStack);
  const textTop = barcodeTop + barcodeHeight + HRI_GAP;
  const productTop = textTop + digitH + LINE_GAP;
  const textMaxW = w - QUIET_X * 2;

  if (buyerName) {
    drawPixelText(
      ctx,
      fitLabelText(buyerName, textMaxW, META_SCALE),
      w / 2,
      buyerTop,
      META_SCALE,
      false,
    );
  }
  if (buyerAddress) {
    drawPixelText(
      ctx,
      fitLabelText(buyerAddress, textMaxW, META_SCALE),
      w / 2,
      addressTop,
      META_SCALE,
      false,
    );
  }
  drawCode128(ctx, trackingNumber, QUIET_X, barcodeTop, textMaxW, barcodeHeight);
  drawPixelText(ctx, trackingNumber.replace(/\D/g, ""), w / 2, textTop, GLYPH_SCALE, true);
  if (productLine) {
    drawPixelText(
      ctx,
      fitLabelText(productLine, textMaxW, META_SCALE),
      w / 2,
      Math.min(productTop, h - QUIET_Y - productH),
      META_SCALE,
      false,
    );
  }
}

/** Truncate glyph text so it stays inside the printable width. */
export function fitLabelText(value: string, maxWidth: number, scale: number): string {
  const unitW = GLYPH_W * scale + GLYPH_GAP;
  const maxChars = Math.max(1, Math.floor((maxWidth + GLYPH_GAP) / unitW));
  const chars = [...value].filter((ch) => Boolean(glyphFor(ch)));
  if (chars.length <= maxChars) return chars.join("");
  if (maxChars <= 1) return chars.slice(0, 1).join("");
  return `${chars.slice(0, maxChars - 1).join("")}.`;
}

function drawCode128(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const pattern = encodeCode128(value);
  const moduleWidth = Math.max(1, Math.floor(width / pattern.length));
  const used = moduleWidth * pattern.length;
  let cursor = x + Math.floor((width - used) / 2);
  ctx.fillStyle = "#000000";
  for (const bit of pattern) {
    if (bit === "1") {
      ctx.fillRect(cursor, y, moduleWidth, height);
    }
    cursor += moduleWidth;
  }
}

const TEXT_GLYPHS: Record<string, readonly string[]> = {
  "0": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["01110", "10001", "00001", "00110", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  "·": ["00000", "00000", "00100", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "00100", "00100"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "×": ["00000", "10001", "01010", "00100", "01010", "10001", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "/": ["00001", "00010", "00100", "01000", "10000", "00000", "00000"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  a: ["00000", "01110", "00001", "01111", "10001", "10001", "01111"],
  b: ["10000", "10000", "11110", "10001", "10001", "10001", "11110"],
  c: ["00000", "01110", "10000", "10000", "10000", "10000", "01110"],
  d: ["00001", "00001", "01111", "10001", "10001", "10001", "01111"],
  e: ["00000", "01110", "10001", "11111", "10000", "10001", "01110"],
  f: ["00110", "01000", "11100", "01000", "01000", "01000", "01000"],
  g: ["00000", "01111", "10001", "10001", "01111", "00001", "01110"],
  h: ["10000", "10000", "11110", "10001", "10001", "10001", "10001"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
  j: ["00010", "00000", "00110", "00010", "00010", "10010", "01100"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  m: ["00000", "11010", "10101", "10101", "10101", "10101", "10101"],
  n: ["00000", "11110", "10001", "10001", "10001", "10001", "10001"],
  o: ["00000", "01110", "10001", "10001", "10001", "10001", "01110"],
  p: ["00000", "11110", "10001", "10001", "11110", "10000", "10000"],
  q: ["00000", "01111", "10001", "10001", "01111", "00001", "00001"],
  r: ["00000", "10110", "11001", "10000", "10000", "10000", "10000"],
  s: ["00000", "01111", "10000", "01110", "00001", "00001", "11110"],
  t: ["01000", "01000", "11100", "01000", "01000", "01000", "00110"],
  u: ["00000", "10001", "10001", "10001", "10001", "10011", "01101"],
  v: ["00000", "10001", "10001", "10001", "01010", "01010", "00100"],
  w: ["00000", "10001", "10001", "10101", "10101", "10101", "01010"],
  x: ["00000", "10001", "01010", "00100", "01010", "10001", "00000"],
  y: ["00000", "10001", "10001", "01111", "00001", "10001", "01110"],
  z: ["00000", "11111", "00010", "00100", "01000", "10000", "11111"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  ü: ["00000", "10001", "00000", "10001", "10001", "10011", "01101"],
  ö: ["00000", "01010", "01110", "10001", "10001", "10001", "01110"],
  ç: ["00000", "01110", "10000", "10000", "10000", "01110", "00100"],
  ş: ["00000", "01111", "10000", "01110", "00001", "11110", "00100"],
  ğ: ["00100", "00000", "01111", "10001", "01111", "00001", "01110"],
  ı: ["00000", "00000", "01100", "00100", "00100", "00100", "01110"],
  İ: ["01110", "00100", "00000", "00100", "00100", "00100", "01110"],
  Ü: ["01010", "10001", "10001", "10001", "10001", "10001", "01110"],
  Ö: ["01010", "01110", "10001", "10001", "10001", "10001", "01110"],
  Ç: ["01110", "10001", "10000", "10000", "10001", "01110", "00100"],
  Ş: ["01111", "10000", "01110", "00001", "11110", "00100", "00100"],
};

const FOLD_MAP: Record<string, string> = {
  â: "a",
  Â: "A",
  î: "i",
  Î: "I",
  û: "u",
  Û: "U",
};

function glyphFor(ch: string): readonly string[] | undefined {
  return TEXT_GLYPHS[ch] ?? TEXT_GLYPHS[FOLD_MAP[ch] ?? ""] ?? TEXT_GLYPHS[ch.toUpperCase()];
}

function drawPixelText(
  ctx: CanvasRenderingContext2D,
  value: string,
  centerX: number,
  top: number,
  scale: number,
  digitsOnly: boolean,
) {
  const chars = [...value].flatMap((ch) => {
    if (digitsOnly) return TEXT_GLYPHS[ch] ? [ch] : [];
    return glyphFor(ch) ? [ch] : [];
  });
  if (chars.length === 0) return;
  const unitW = GLYPH_W * scale + GLYPH_GAP;
  const totalW = chars.length * unitW - GLYPH_GAP;
  let x = Math.round(centerX - totalW / 2);
  ctx.fillStyle = "#000000";
  for (const ch of chars) {
    const glyph = glyphFor(ch);
    if (!glyph) {
      x += unitW;
      continue;
    }
    for (let row = 0; row < glyph.length; row += 1) {
      const line = glyph[row] ?? "";
      for (let col = 0; col < line.length; col += 1) {
        if (line[col] !== "1") continue;
        ctx.fillRect(x + col * scale, top + row * scale, scale, scale);
      }
    }
    x += unitW;
  }
}

const CODE128_PATTERNS = [
  "11011001100","11001101100","11001100110","10010011000","10010001100",
  "10001001100","10011001000","10011000100","10001100100","11001001000",
  "11001000100","11000100100","10110011100","10011011100","10011001110",
  "10111001100","10011101100","10011100110","11001110010","11001011100",
  "11001001110","11011100100","11001110100","11101101110","11101001100",
  "11100101100","11100100110","11101100100","11100110100","11100110010",
  "11011011000","11011000110","11000110110","10100011000","10001011000",
  "10001000110","10110001000","10001101000","10001100010","11010001000",
  "11000101000","11000100010","10110111000","10110001110","10001101110",
  "10111011000","10111000110","10001110110","11101110110","11010001110",
  "11000101110","11011101000","11011100010","11011101110","11101011000",
  "11101000110","11100010110","11101101000","11101100010","11100011010",
  "11101111010","11001000010","11110001010","10100110000","10100001100",
  "10010110000","10010000110","10000101100","10000100110","10110010000",
  "10110000100","10011010000","10011000010","10000110100","10000110010",
  "11000010010","11001010000","11110111010","11000010100","10001111010",
  "10100111100","10010111100","10010011110","10111100100","10011110100",
  "10011110010","11110100100","11110010100","11110010010","11011011110",
  "11011110110","11110110110","10101111000","10100011110","10001011110",
  "10111101000","10111100010","11110101000","11110100010","10111011110",
  "10111101110","11101011110","11110101110","11010000100","11010010000",
  "11010011100","11000111010",
];

export function createTrackingBarcodeDataUrl(tracking: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 52;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return "";
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawCode128(ctx, tracking, 6, 6, canvas.width - 12, canvas.height - 12);
  return canvas.toDataURL("image/png");
}

function encodeCode128(value: string): string {
  const digits = /^\d+$/.test(value) && value.length % 2 === 0;
  const codes: number[] = [];
  if (digits) {
    codes.push(105);
    for (let i = 0; i < value.length; i += 2) {
      codes.push(Number(value.slice(i, i + 2)));
    }
  } else {
    codes.push(104);
    for (const char of value) {
      const code = char.charCodeAt(0) - 32;
      codes.push(code >= 0 && code <= 94 ? code : 0);
    }
  }
  let checksum = codes[0] ?? 0;
  for (let i = 1; i < codes.length; i += 1) {
    checksum += (codes[i] ?? 0) * i;
  }
  codes.push(checksum % 103);
  codes.push(106);
  return `${codes.map((code) => CODE128_PATTERNS[code] ?? "").join("")}11`;
}
