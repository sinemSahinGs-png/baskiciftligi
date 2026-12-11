export type LabelLineInput = {
  name: string;
  quantity: number;
  sku?: string;
  barcode?: string;
  color?: string;
  variant?: string;
  shortName?: string;
};

const KNOWN_SHORT: Array<[RegExp, string]> = [
  [/\bfili?\b/i, "Fil"],
  [/\bkuzgun\b/i, "Kuzgun"],
  [/\bvazo\b/i, "Vazo"],
  [/\bköpek\b|\bkopek\b/i, "Köpek"],
  [/\bçam\b|\ba[gğ]a[cç]/i, "Çam Ağacı"],
  // 36'lı yılbaşı anahtarlık kiti — tek satırda ×1 görünmesin diye kısa ad.
  [/36\s*'?lı|36li|36’lı/i, "Yılbaşı 36'lı"],
  [/\bbc-yb-3lu-002\b/i, "Yılbaşı 36'lı"],
];

const MAX_LABEL_CHARS = 22;

const COLORISH_SHORT =
  /^(siyah|beyaz|kırmızı|kirmizi|mavi|yeşil|yesil|sarı|sari|gri|pembe|turuncu|mor|kahve|gold|silver|transparent|şeffaf|seffaf|fildişi|fildisi|mermer)$/i;

export function deriveShortProductName(name: string, catalogShort?: string): string {
  const fromCatalog = catalogShort?.trim();
  // "4'lü" gibi sayısal kısaltmalar ürün adından daha kötü; pattern'e düş.
  // Renk adı shortName olarak gelirse (Kırmızı vb.) ürün adını ezmesin.
  if (
    fromCatalog &&
    fromCatalog.length <= 16 &&
    !/^\d/.test(fromCatalog) &&
    !COLORISH_SHORT.test(fromCatalog)
  ) {
    return fromCatalog;
  }
  const raw = name.trim();
  if (!raw) return "";
  for (const [pattern, short] of KNOWN_SHORT) {
    if (pattern.test(raw)) return short;
  }
  const first = raw.split(/[\s,./·]+/)[0] ?? raw;
  if (first.length <= 12) return first;
  return first.slice(0, 10);
}

export function matchedColor(item: LabelLineInput): string {
  return (item.color || item.variant || "").trim();
}

function groupKey(shortName: string, color: string) {
  return `${shortName.toLocaleLowerCase("tr-TR")}|${color.toLocaleLowerCase("tr-TR")}`;
}

function formatGroup(shortName: string, color: string, quantity: number): string {
  const base = color ? `${shortName} · ${color}` : shortName;
  return quantity > 1 ? `${base} ×${quantity}` : base;
}

export function summarizeLabelItems(items: LabelLineInput[]): string {
  const groups = new Map<string, { shortName: string; color: string; quantity: number }>();
  for (const item of items) {
    const shortName = deriveShortProductName(item.name, item.shortName);
    if (!shortName) continue;
    const color = matchedColor(item);
    const key = groupKey(shortName, color);
    const current = groups.get(key);
    const qty = Math.max(1, item.quantity || 1);
    if (current) current.quantity += qty;
    else groups.set(key, { shortName, color, quantity: qty });
  }
  const list = [...groups.values()];
  if (list.length === 0) return "";
  if (list.length === 1) {
    const only = list[0]!;
    const full = formatGroup(only.shortName, only.color, only.quantity);
    if (full.length <= MAX_LABEL_CHARS) return full;
    const noQty = formatGroup(only.shortName, only.color, 1);
    if (noQty.length <= MAX_LABEL_CHARS) return noQty;
    return only.shortName;
  }
  const extra = list.length - 1;
  const mixed = `${list[0]!.shortName} +${extra} ürün`;
  return mixed.length <= MAX_LABEL_CHARS ? mixed : list[0]!.shortName;
}

export function shortenStoreTitle(name: string, max = 42): string {
  const trimmed = name.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(8, max - 1)).trimEnd()}…`;
}
