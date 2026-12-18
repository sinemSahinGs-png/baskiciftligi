import "server-only";

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

type ZipLike = {
  file: (path: string) => { async: (type: "nodebuffer") => Promise<Buffer> } | null;
  files: Record<string, unknown>;
};

async function loadJsZip(): Promise<{ loadAsync: (data: Buffer) => Promise<ZipLike> }> {
  const mod = (await import(/* webpackIgnore: true */ "jszip")) as {
    default?: { loadAsync: (data: Buffer) => Promise<ZipLike> };
    loadAsync?: (data: Buffer) => Promise<ZipLike>;
  };
  const JSZip = mod.default ?? mod;
  if (!JSZip?.loadAsync) throw new Error("jszip yok — lokal farm için npm i jszip");
  return JSZip as { loadAsync: (data: Buffer) => Promise<ZipLike> };
}

export const TRENDYOL_PRINT_DIR = path.join(
  process.env.USERPROFILE || "",
  "OneDrive",
  "Masaüstü",
  "trendyol",
);

const previewCacheDir = () =>
  path.join(process.cwd(), ".octo-data", "printer-farm-previews");

export type TrendyolPrintFile = {
  name: string;
  size: number;
  mtimeMs: number;
};

export type TrendyolMatch = {
  fileName: string;
  plate: number;
};

export async function listTrendyolPrintFiles(): Promise<TrendyolPrintFile[]> {
  const entries = await readdir(TRENDYOL_PRINT_DIR, { withFileTypes: true });
  const rows: TrendyolPrintFile[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!/\.(3mf|gcode\.3mf|gcode)$/i.test(entry.name)) continue;
    const full = path.join(TRENDYOL_PRINT_DIR, entry.name);
    const info = await stat(full);
    rows.push({ name: entry.name, size: info.size, mtimeMs: info.mtimeMs });
  }
  rows.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return rows;
}

export function resolveTrendyolFile(name: string): string | null {
  const base = path.basename(name);
  if (!base || base !== name.replace(/^.*[/\\]/, "")) return null;
  if (base.includes("..")) return null;
  return path.join(TRENDYOL_PRINT_DIR, base);
}

function stripExt(input: string) {
  return input
    .replace(/\.gcode\.3mf$/i, "")
    .replace(/\.3mf$/i, "")
    .replace(/\.gcode$/i, "");
}

/** Normalize for comparison — keep meaning, drop noise. */
function normalizeStem(input: string) {
  return stripExt(input)
    .toLocaleLowerCase("tr-TR")
    .replace(/[–—]/g, "-")
    .replace(/\+/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Same ASCII shortening used when FTPS-uploading to Bambu (see send-print). */
export function remoteSafeStem(fileName: string) {
  const base = path.basename(fileName);
  return base
    .replace(/\.gcode\.3mf$/i, "")
    .replace(/\.3mf$/i, "")
    .replace(/\.gcode$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48)
    .toLowerCase();
}

/** Job titles often look like `filler_plate_2` or `filler plate 2.gcode`. */
export function parseJobPlate(jobTitle: string): { stem: string; plate: number } {
  const raw = stripExt(jobTitle);
  const plateMatch = raw.match(/(?:^|[_\s-])plate[_\s-]?(\d+)\s*$/i);
  if (plateMatch) {
    return {
      stem: normalizeStem(raw.replace(/(?:^|[_\s-])plate[_\s-]?(\d+)\s*$/i, "")),
      plate: Math.max(1, Number(plateMatch[1]) || 1),
    };
  }
  return { stem: normalizeStem(raw), plate: 1 };
}

function fileStem(fileName: string) {
  return normalizeStem(fileName);
}

/**
 * Strict match only — fuzzy / prefix hits caused wrong product art.
 * Min score 97. Also matches FTPS remoteSafeName ↔ Trendyol file.
 */
export async function findTrendyolMatch(jobTitle: string): Promise<TrendyolMatch | null> {
  const needleRaw = jobTitle.split(/[/\\]/).pop() || jobTitle;
  const { stem: needle, plate } = parseJobPlate(needleRaw);
  if (!needle || needle.length < 2) return null;

  const needleSafe = remoteSafeStem(needleRaw);
  const files = await listTrendyolPrintFiles().catch(() => []);
  let best: { name: string; score: number } | null = null;

  for (const file of files) {
    const hay = fileStem(file.name);
    if (!hay) continue;
    const haySafe = remoteSafeStem(file.name);

    let score = 0;
    if (hay === needle) score = 100;
    else if (hay.replace(/\s+/g, "") === needle.replace(/\s+/g, "")) score = 99;
    // Exact stem with plate still in file name: filler_plate_2.3mf
    else if (normalizeStem(stripExt(file.name)) === normalizeStem(stripExt(needleRaw)))
      score = 98;
    // FTPS upload renamed the file on the printer
    else if (needleSafe && haySafe && needleSafe === haySafe) score = 97;
    else continue;

    if (!best || score > best.score) best = { name: file.name, score };
  }

  if (!best || best.score < 97) return null;
  return { fileName: best.name, plate };
}

async function extractPlatePng(filePath: string, plate: number): Promise<Buffer | null> {
  const buf = await readFile(filePath);
  const JSZip = await loadJsZip();
  const zip = await JSZip.loadAsync(buf);
  const n = Math.max(1, Math.floor(plate) || 1);
  const candidates = [
    `Metadata/plate_${n}.png`,
    `Metadata/plate_${n}_small.png`,
    `Metadata/plate_${n}_big.png`,
    `Metadata/top_${n}.png`,
  ];
  // Only fall back to plate_1 when the job itself asked for plate 1.
  if (n === 1) {
    candidates.push("Metadata/plate_1.png", "Metadata/plate_1_small.png");
  }
  for (const key of candidates) {
    const entry = zip.file(key);
    if (entry) return Buffer.from(await entry.async("nodebuffer"));
  }
  const any = Object.keys(zip.files).find((k) => new RegExp(`plate_${n}.*\\.png$`, "i").test(k));
  if (any) {
    const entry = zip.file(any);
    if (entry) return Buffer.from(await entry.async("nodebuffer"));
  }
  return null;
}

export async function getOrCreatePreviewPng(
  fileName: string,
  plate = 1,
): Promise<{ buffer: Buffer; cacheKey: string } | null> {
  const full = resolveTrendyolFile(fileName);
  if (!full) return null;
  const plateSafe = Math.max(1, Math.floor(plate) || 1);
  const cacheKey = createHash("sha1")
    .update(`${fileName}#${plateSafe}`)
    .digest("hex")
    .slice(0, 16);
  const cachePath = path.join(previewCacheDir(), `${cacheKey}.png`);
  try {
    const cached = await readFile(/* turbopackIgnore: true */ cachePath);
    if (cached.length > 32) return { buffer: cached, cacheKey };
  } catch {
    /* miss */
  }
  const png = await extractPlatePng(full, plateSafe);
  if (!png) return null;
  await mkdir(/* turbopackIgnore: true */ previewCacheDir(), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ cachePath, png);
  return { buffer: png, cacheKey };
}

export function previewApiUrl(fileName: string, plate = 1) {
  const p = Math.max(1, Math.floor(plate) || 1);
  // Legacy path kept for older clients; prefer previewDataUrl below.
  return `/api/admin/printer-farm?file=${encodeURIComponent(fileName)}&plate=${p}`;
}

export async function previewDataUrl(fileName: string, plate = 1): Promise<string> {
  const preview = await getOrCreatePreviewPng(fileName, plate);
  if (!preview) return "";
  return `data:image/png;base64,${preview.buffer.toString("base64")}`;
}
