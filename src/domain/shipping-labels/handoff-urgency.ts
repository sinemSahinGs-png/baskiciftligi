import { nextCourierAtMs } from "@/domain/shipping-labels/istanbul-clock";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { expandPrepLinesForPacking } from "@/domain/shipping-labels/kit-contents";
import { packagesByDispatchAsc } from "@/domain/shipping-labels/packing-count-allocation";
import type { PrepCard } from "@/domain/shipping-labels/prep";

export type HandoffBadge = {
  missing: number;
};

export function nextHandoffBadges(
  packages: PrepCard[],
  counts: Record<string, number>,
  nowMs: number,
): Map<string, HandoffBadge> {
  const cutoff = nextCourierAtMs(nowMs);
  const remaining = { ...counts };
  const badges = new Map<string, HandoffBadge>();
  for (const pkg of packagesByDispatchAsc(packages)) {
    if (pkg.cargoReady) continue;
    const due = pkg.lastDispatchAt ? Date.parse(pkg.lastDispatchAt) : NaN;
    const forHandoff = Number.isFinite(due) && due <= cutoff;
    for (const line of expandPrepLinesForPacking(pkg.items)) {
      const key = variantIdentity(line);
      const need = Math.max(1, line.quantity || 1);
      const have = remaining[key] ?? 0;
      const take = Math.min(have, need);
      remaining[key] = have - take;
      const short = need - take;
      if (forHandoff && short > 0) {
        const current = badges.get(key);
        badges.set(key, { missing: (current?.missing ?? 0) + short });
      }
    }
  }
  return badges;
}
