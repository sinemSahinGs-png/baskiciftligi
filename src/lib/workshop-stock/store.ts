import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { emptyWorkshopStock, hydrateWorkshopStock } from "@/domain/workshop-stock/logic";
import type { WorkshopStockState } from "@/domain/workshop-stock/types";

const storeFile = () => path.join(process.cwd(), ".octo-data", "workshop-stock.json");

let chain: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readState(): Promise<WorkshopStockState> {
  try {
    const raw = await readFile(/* turbopackIgnore: true */ storeFile(), "utf8");
    return hydrateWorkshopStock(JSON.parse(raw));
  } catch {
    return emptyWorkshopStock();
  }
}

async function writeState(state: WorkshopStockState) {
  const file = storeFile();
  await mkdir(/* turbopackIgnore: true */ path.dirname(file), { recursive: true });
  await writeFile(/* turbopackIgnore: true */ file, JSON.stringify(state, null, 2), "utf8");
}

export async function loadWorkshopStock(): Promise<WorkshopStockState> {
  return withLock(readState);
}

export async function updateWorkshopStock(
  fn: (state: WorkshopStockState) => WorkshopStockState | Promise<WorkshopStockState>,
): Promise<WorkshopStockState> {
  return withLock(async () => {
    const next = await fn(await readState());
    await writeState(next);
    return next;
  });
}
