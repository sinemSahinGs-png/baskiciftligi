import "server-only";

import type { ProbeResult } from "@/domain/printer-farm/adapters";
import type { FarmPrinter } from "@/domain/printer-farm/types";

/**
 * LAN MQTT probe — requires the optional `mqtt` package (local farm only).
 * Cloud/Hobby deploys omit mqtt; callers get a soft offline result.
 */
export async function probeBambuMqtt(printer: FarmPrinter): Promise<ProbeResult> {
  try {
    const mod = await import("./bambu-mqtt-impl");
    return mod.probeBambuMqttImpl(printer);
  } catch {
    return {
      status: "offline",
      job: null,
      error: "MQTT paketi yok — yazıcı farm yalnızca lokal makinede",
    };
  }
}
