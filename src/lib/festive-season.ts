/**
 * Yılbaşı teması: 1 Ocak 00:00 (Europe/Istanbul) itibarıyla kapanır.
 * Şu anki sezon → 1 Ocak 2027.
 */
export const FESTIVE_ENDS_AT_ISO_DATE = "2027-01-01";

function istanbulYmd(nowMs: number): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const dig = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value || 0);
  return { y: dig("year"), m: dig("month"), d: dig("day") };
}

/** true while Istanbul calendar date is still in festive window (before Jan 1). */
export function isFestiveSeason(nowMs = Date.now()): boolean {
  const { y, m } = istanbulYmd(nowMs);
  // Aralık boyunca (ve gerekirse önceki yılın aralığı).
  if (m === 12 && (y === 2026 || y === 2025)) return true;
  return false;
}
