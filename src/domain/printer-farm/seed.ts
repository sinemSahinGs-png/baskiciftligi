import type { FarmPrinter, PrinterFarmState } from "@/domain/printer-farm/types";

/** Empty until Studio / LAN import fills `.octo-data/printer-farm.json`. */
export function defaultPrinterFarmState(): PrinterFarmState {
  return {
    updatedAt: new Date().toISOString(),
    printers: [] as FarmPrinter[],
    studioNames: {},
    stockEvents: [],
  };
}

export const PRINTER_GROUP_LABEL: Record<string, string> = {
  "bambu-mini": "A1 Mini",
  "bambu-a1": "A1 / A1 Combo",
  ender: "Ender",
  "elegoo-saturn": "ELEGOO Saturn",
  other: "Diğer",
};
