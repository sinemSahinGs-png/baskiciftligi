const TRACKING_FIELD = "cargoTrackingNumber";

/** Quote integer tracking numbers before JSON.parse so 16-digit values stay exact. */
export function preserveCargoTrackingNumbers(raw: string): string {
  return raw.replace(
    new RegExp(`"${TRACKING_FIELD}"\\s*:\\s*(-?\\d+)`, "g"),
    `"${TRACKING_FIELD}":"$1"`,
  );
}

export function parseTrendyolShipmentJson(raw: string): unknown {
  return JSON.parse(preserveCargoTrackingNumbers(raw));
}

export function trackingNumberFromJsonValue(value: unknown): string {
  if (value == null || value === "") {
    return "";
  }
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  return String(value);
}

export function isValidCargoTrackingNumber(value: string): boolean {
  return /^\d{8,24}$/.test(value);
}
