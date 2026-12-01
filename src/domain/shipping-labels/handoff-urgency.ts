import { nextCourierAtMs } from "@/domain/shipping-labels/istanbul-clock";
import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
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
  const ordered = [...packages].sort((a, b) => {
    const aDue = a.lastDispatchAt ? Date.parse(a.lastDispatchAt) : Number.POSITIVE_INFINITY;
    const bDue = b.lastDispatchAt ? Date.parse(b.lastDispatchAt) : Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.packageId.localeCompare(b.packageId, "en");
  });
  for (const pkg of ordered) {
    if (pkg.cargoReady) continue;
    const due = pkg.lastDispatchAt ? Date.parse(pkg.lastDispatchAt) : NaN;
    const forHandoff = Number.isFinite(due) && due <= cutoff;
    for (const line of pkg.items) {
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
