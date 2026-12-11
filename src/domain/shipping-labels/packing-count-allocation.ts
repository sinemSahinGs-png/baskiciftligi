import { variantIdentity } from "@/domain/shipping-labels/daily-variant-tally";
import { expandPrepLinesForPacking } from "@/domain/shipping-labels/kit-contents";
import type { PrepCard } from "@/domain/shipping-labels/prep";

export type PackageCountReadiness = {
  packageId: string;
  status: "empty" | "partial" | "ready";
  fillRatio: number;
  coveredUnits: number;
  neededUnits: number;
};

/** Earliest dispatch first — scarce packing counts feed urgent packages first. */
export function packagesByDispatchAsc(packages: PrepCard[]): PrepCard[] {
  return [...packages].sort((a, b) => {
    const aDue = a.lastDispatchAt ? Date.parse(a.lastDispatchAt) : Number.POSITIVE_INFINITY;
    const bDue = b.lastDispatchAt ? Date.parse(b.lastDispatchAt) : Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.packageId.localeCompare(b.packageId, "en");
  });
}

/**
 * Allocate today's packing counts onto open packages (earliest due first).
 * Kits expand to piece demand so counting Geyik/Noel/Kurabiye fills the 36'lı package.
 * cargoReady packages are treated as fully ready without consuming counts.
 */
export function allocateDailyCountsToPackages(
  packages: PrepCard[],
  counts: Record<string, number>,
): Map<string, PackageCountReadiness> {
  const remaining = { ...counts };
  const result = new Map<string, PackageCountReadiness>();

  for (const pkg of packagesByDispatchAsc(packages)) {
    const packingLines = expandPrepLinesForPacking(pkg.items);
    const neededUnits = packingLines.reduce(
      (sum, line) => sum + Math.max(1, line.quantity || 1),
      0,
    );
    if (pkg.cargoReady) {
      result.set(pkg.packageId, {
        packageId: pkg.packageId,
        status: "ready",
        fillRatio: 1,
        coveredUnits: neededUnits,
        neededUnits,
      });
      continue;
    }

    let coveredUnits = 0;
    for (const line of packingLines) {
      const key = variantIdentity(line);
      const need = Math.max(1, line.quantity || 1);
      const have = remaining[key] ?? 0;
      const take = Math.min(have, need);
      remaining[key] = have - take;
      coveredUnits += take;
    }

    const fillRatio = neededUnits > 0 ? coveredUnits / neededUnits : 0;
    const status: PackageCountReadiness["status"] =
      coveredUnits <= 0 ? "empty" : coveredUnits >= neededUnits ? "ready" : "partial";

    result.set(pkg.packageId, {
      packageId: pkg.packageId,
      status,
      fillRatio,
      coveredUnits,
      neededUnits,
    });
  }

  return result;
}

export function sortPrepCardsByCountReadiness(
  cards: PrepCard[],
  readiness: Map<string, PackageCountReadiness>,
): PrepCard[] {
  const rank = (card: PrepCard) => {
    const countReady = readiness.get(card.packageId)?.status === "ready";
    if (!card.cargoReady && !countReady && card.tone === "red") return 0;
    if (!card.cargoReady && !countReady) return 1;
    if (!card.cargoReady && countReady) return 2;
    return 3;
  };

  return [...cards].sort((a, b) => {
    const group = rank(a) - rank(b);
    if (group !== 0) return group;
    const aDue = a.lastDispatchAt ? Date.parse(a.lastDispatchAt) : Number.POSITIVE_INFINITY;
    const bDue = b.lastDispatchAt ? Date.parse(b.lastDispatchAt) : Number.POSITIVE_INFINITY;
    if (aDue !== bDue) return aDue - bDue;
    return a.packageId.localeCompare(b.packageId, "en", { numeric: true });
  });
}
