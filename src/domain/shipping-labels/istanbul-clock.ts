export const ISTANBUL_TZ = "Europe/Istanbul";
export const COURIER_HOUR = 13;

type ClockParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

export function istanbulParts(atMs: number): ClockParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: ISTANBUL_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(atMs));
  const read = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

/** Istanbul is UTC+3 year-round. */
export function istanbulWallTimeMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0,
) {
  return new Date(
    `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+03:00`,
  ).getTime();
}

function addIstanbulDays(parts: ClockParts, days: number): ClockParts {
  const noon = istanbulWallTimeMs(parts.year, parts.month, parts.day, 12);
  return istanbulParts(noon + days * 24 * 60 * 60 * 1000);
}

export function nextCourierAtMs(nowMs: number): number {
  const parts = istanbulParts(nowMs);
  const todayCutoff = istanbulWallTimeMs(parts.year, parts.month, parts.day, COURIER_HOUR);
  if (nowMs < todayCutoff) return todayCutoff;
  const tomorrow = addIstanbulDays(parts, 1);
  return istanbulWallTimeMs(tomorrow.year, tomorrow.month, tomorrow.day, COURIER_HOUR);
}

export function istanbulDateKey(atMs = Date.now()): string {
  const parts = istanbulParts(atMs);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function formatIstanbulDateTime(isoOrMs: string | number) {
  const date = typeof isoOrMs === "number" ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: ISTANBUL_TZ,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function remainingLabel(ms: number) {
  if (!Number.isFinite(ms)) return "";
  const abs = Math.abs(ms);
  const overdue = ms < 0;
  const totalMin = Math.floor(abs / 60_000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const minutes = totalMin % 60;
  const core =
    days > 0
      ? `${days}g ${hours}sa`
      : hours > 0
        ? `${hours}sa ${minutes}dk`
        : `${minutes}dk`;
  return overdue ? `${core} gecikti` : `${core} kaldı`;
}
