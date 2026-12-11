/** Convert TRY float (API) to integer kuruş with banker's-safe half-up. */
export function tryToKurus(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100 + Number.EPSILON);
}

export function kurusToTry(kurus: number): number {
  return Math.round(kurus) / 100;
}

/** Split gross (VAT-included) kuruş into net + VAT for a given rate. */
export function splitGrossByVat(
  grossKurus: number,
  vatRatePercent: number,
): { netKurus: number; vatKurus: number; grossKurus: number } {
  const gross = Math.max(0, Math.round(grossKurus));
  const rate = Number.isFinite(vatRatePercent) ? vatRatePercent : 20;
  const divisor = 100 + rate;
  const netKurus = Math.round((gross * 100) / divisor);
  const vatKurus = gross - netKurus;
  return { netKurus, vatKurus, grossKurus: gross };
}

export function sumKurus(values: number[]): number {
  return values.reduce((acc, value) => acc + Math.round(value), 0);
}
