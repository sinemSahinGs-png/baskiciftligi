import { isProcessingStageStatus } from "@/domain/shipping-labels/map-packages";
import { isValidCargoTrackingNumber } from "@/domain/shipping-labels/tracking";
import type { ExpressPackage, TrackedPackage } from "@/domain/shipping-labels/types";

export function compareOrderDateDesc(
  a: Pick<ExpressPackage, "orderDate" | "packageId">,
  b: Pick<ExpressPackage, "orderDate" | "packageId">,
): number {
  const da = Date.parse(a.orderDate);
  const db = Date.parse(b.orderDate);
  const aOk = Number.isFinite(da);
  const bOk = Number.isFinite(db);
  if (aOk && bOk && db !== da) return db - da;
  if (aOk !== bOk) return aOk ? -1 : 1;
  return b.packageId.localeCompare(a.packageId, "en", { numeric: true });
}

export function sortByOrderDateDesc<T extends Pick<ExpressPackage, "orderDate" | "packageId">>(
  packages: T[],
): T[] {
  return [...packages].sort(compareOrderDateDesc);
}

export function isPrintReadyPackage(
  pkg: Pick<TrackedPackage, "trendyolStatus" | "cargoTrackingNumber" | "printStatus">,
): boolean {
  if (!isProcessingStageStatus(pkg.trendyolStatus)) return false;
  if (pkg.printStatus === "cancelled") return false;
  return isValidCargoTrackingNumber(pkg.cargoTrackingNumber);
}

export function remainingPrintReady(packages: TrackedPackage[]): TrackedPackage[] {
  return sortByOrderDateDesc(
    packages.filter(
      (pkg) =>
        isPrintReadyPackage(pkg) &&
        pkg.printStatus !== "printed" &&
        pkg.printStatus !== "needs_check" &&
        pkg.printStatus !== "queued" &&
        pkg.printStatus !== "printing",
    ),
  );
}

export function sequentialCandidates(packages: TrackedPackage[]): TrackedPackage[] {
  return sortByOrderDateDesc(
    packages.filter(
      (pkg) => isPrintReadyPackage(pkg) && pkg.printStatus !== "printed",
    ),
  );
}

export function printReadySorted(packages: TrackedPackage[]): TrackedPackage[] {
  return sortByOrderDateDesc(packages.filter(isPrintReadyPackage));
}

export function nextSequentialPackage(
  packages: TrackedPackage[],
  sequentialNextId: string | null,
): TrackedPackage | null {
  const remaining = sequentialCandidates(packages);
  if (remaining.length === 0) return null;
  if (!sequentialNextId) return remaining[0] ?? null;
  const current = remaining.find((pkg) => pkg.packageId === sequentialNextId);
  if (current) return current;
  const cursor = packages.find((pkg) => pkg.packageId === sequentialNextId);
  if (!cursor) return remaining[0] ?? null;
  return remaining.find((pkg) => compareOrderDateDesc(cursor, pkg) < 0) ?? null;
}

export function followingSequentialId(
  packages: TrackedPackage[],
): { nextId: string | null; done: boolean } {
  const remaining = sequentialCandidates(packages);
  const next = remaining[0];
  if (!next) return { nextId: null, done: true };
  return { nextId: next.packageId, done: false };
}
