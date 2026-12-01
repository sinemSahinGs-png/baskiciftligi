/** Soft rate-limit / stale-cache messages — don't clutter the operator UI. */
export function hardAdminError(message: string | null | undefined): string | null {
  if (!message?.trim()) return null;
  if (/429|son başarılı|rate.?limit|hız sınırı|önceki liste/i.test(message)) {
    return null;
  }
  return message;
}
