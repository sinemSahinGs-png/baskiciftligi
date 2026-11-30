export function parseRetryAfterMs(header: string | null | undefined, nowMs = Date.now()): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.ceil(seconds * 1000), 120_000);
  }
  const date = Date.parse(trimmed);
  if (!Number.isFinite(date)) return null;
  return Math.min(Math.max(0, date - nowMs), 120_000);
}

export function exponentialBackoffMs(consecutiveFailures: number): number {
  const attempt = Math.max(1, Math.min(consecutiveFailures, 6));
  return Math.min(1000 * 2 ** attempt, 30_000);
}

export function nextRateLimitWaitMs(
  consecutiveFailures: number,
  retryAfterHeader?: string | null,
  nowMs = Date.now(),
): number {
  return parseRetryAfterMs(retryAfterHeader, nowMs) ?? exponentialBackoffMs(consecutiveFailures);
}

export function shouldServeStale(
  nowMs: number,
  backoffUntilMs: number,
  hasLastSuccess: boolean,
): boolean {
  return hasLastSuccess && nowMs < backoffUntilMs;
}
