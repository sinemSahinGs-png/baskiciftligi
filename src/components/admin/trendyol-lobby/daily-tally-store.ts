import { istanbulDateKey } from "@/domain/shipping-labels/istanbul-clock";

export const DAILY_TALLY_STORAGE_KEY = "octo-trendyol-daily-tally:v1";

export type DailyTallyStore = {
  date: string;
  counts: Record<string, number>;
};

export function emptyDailyTally(nowMs = Date.now()): DailyTallyStore {
  return { date: istanbulDateKey(nowMs), counts: {} };
}

export function readDailyTally(nowMs = Date.now()): DailyTallyStore {
  const today = istanbulDateKey(nowMs);
  try {
    const raw = window.localStorage.getItem(DAILY_TALLY_STORAGE_KEY);
    if (!raw) return emptyDailyTally(nowMs);
    const parsed = JSON.parse(raw) as DailyTallyStore;
    if (parsed?.date !== today || !parsed.counts || typeof parsed.counts !== "object") {
      return emptyDailyTally(nowMs);
    }
    return parsed;
  } catch {
    return emptyDailyTally(nowMs);
  }
}

export const DAILY_TALLY_EVENT = "octo-daily-tally";

export function writeDailyTally(store: DailyTallyStore) {
  window.localStorage.setItem(DAILY_TALLY_STORAGE_KEY, JSON.stringify(store));
  window.dispatchEvent(new Event(DAILY_TALLY_EVENT));
}

export function bumpDailyCount(key: string, delta: number, nowMs = Date.now()): DailyTallyStore {
  const store = readDailyTally(nowMs);
  const next = Math.max(0, (store.counts[key] ?? 0) + delta);
  const updated: DailyTallyStore = {
    date: store.date,
    counts: { ...store.counts, [key]: next },
  };
  writeDailyTally(updated);
  return updated;
}

export function subscribeDailyTally(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === DAILY_TALLY_STORAGE_KEY) listener();
  };
  window.addEventListener(DAILY_TALLY_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(DAILY_TALLY_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}
