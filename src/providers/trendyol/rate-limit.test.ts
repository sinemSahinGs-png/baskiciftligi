import { describe, expect, it } from "vitest";

import {
  exponentialBackoffMs,
  nextRateLimitWaitMs,
  parseRetryAfterMs,
  shouldServeStale,
} from "@/providers/trendyol/rate-limit";

describe("Trendyol 429 backoff", () => {
  it("honors Retry-After seconds", () => {
    expect(parseRetryAfterMs("12")).toBe(12_000);
    expect(nextRateLimitWaitMs(1, "5")).toBe(5_000);
  });

  it("uses exponential backoff without Retry-After", () => {
    expect(exponentialBackoffMs(1)).toBe(2000);
    expect(exponentialBackoffMs(2)).toBe(4000);
    expect(exponentialBackoffMs(8)).toBe(30_000);
  });

  it("serves the last successful list only while backoff is active", () => {
    expect(shouldServeStale(1000, 2000, true)).toBe(true);
    expect(shouldServeStale(3000, 2000, true)).toBe(false);
    expect(shouldServeStale(1000, 2000, false)).toBe(false);
  });
});
