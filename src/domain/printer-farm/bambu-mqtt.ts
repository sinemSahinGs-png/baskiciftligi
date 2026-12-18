import "server-only";

import mqtt from "mqtt";

import type { ProbeResult } from "@/domain/printer-farm/adapters";
import { classifyBambuModel } from "@/domain/printer-farm/logic";
import type { FarmPrinter, PrinterRunStatus } from "@/domain/printer-farm/types";

function bambuStatus(gcodeState: string | undefined): PrinterRunStatus {
  const s = (gcodeState || "").toUpperCase();
  if (s === "RUNNING" || s === "PREPARE" || s === "SLICING") return "printing";
  if (s === "PAUSE" || s === "PAUSED") return "paused";
  if (s === "FINISH" || s === "FINISHED") return "finished";
  if (s === "FAILED" || s === "FAIL") return "error";
  if (s === "IDLE" || s === "READY" || s === "") return "idle";
  return "idle";
}

function filenameTitle(path: string) {
  const base = path.split(/[/\\]/).pop() || path;
  return base.replace(/\.(gcode|3mf|goo|zip)$/i, "").replace(/[_-]+/g, " ").trim() || "Baskı";
}

function identityFromFilename(path: string): {
  barcode: string | null;
  sku: string | null;
  variantKey: string | null;
} {
  const base = path.split(/[/\\]/).pop() || path;
  const stem = base.replace(/\.(gcode|3mf|goo|zip)$/i, "");
  const bc =
    stem.match(/(?:^|[_\-\s])(?:bc[:\-_]?|barkod[:\-_]?)(\d{8,14})(?:$|[_\-\s.])/i)?.[1] ||
    stem.match(/\b(\d{13})\b/)?.[1] ||
    null;
  if (bc) return { barcode: bc, sku: null, variantKey: `bc:${bc}` };
  const sku =
    stem.match(/(?:^|[_\-\s])(?:sku[:\-_])([A-Za-z0-9.\-]+)(?:$|[_\-\s.])/i)?.[1] ||
    stem.match(/\b(OCTO[-_][A-Z0-9.\-]+)\b/i)?.[1] ||
    null;
  if (sku) {
    const normalized = sku.replace(/_/g, "-");
    return {
      barcode: null,
      sku: normalized,
      variantKey: `sku:${normalized.toLocaleLowerCase("tr-TR")}`,
    };
  }
  return { barcode: null, sku: null, variantKey: null };
}

type BambuPrintPayload = {
  gcode_state?: string;
  mc_percent?: number | string;
  mc_remaining_time?: number | string;
  gcode_file?: string;
  subtask_name?: string;
  task_name?: string;
  layer_num?: number;
  total_layer_num?: number;
  ams?: {
    ams_exist_bits?: string | number;
    ams?: unknown[];
  };
};

/**
 * Bambu LAN MQTT (same channel as Bambu Studio).
 * IP + serial + LAN access code. Port 8883 TLS; cert self-signed.
 * Printer accepts only ~2–3 MQTT clients — close Studio/Handy if connect fails.
 */
export function probeBambuMqtt(printer: FarmPrinter): Promise<ProbeResult> {
  const host = printer.host.trim();
  const serial = printer.serial.trim();
  const accessCode = printer.token.trim();
  const port = printer.port || 8883;

  if (!host) return Promise.resolve({ status: "offline", job: null, error: "IP yok" });
  if (!serial) {
    return Promise.resolve({
      status: "offline",
      job: null,
      error: "Seri no yok (Studio → Device)",
    });
  }
  if (!accessCode) {
    return Promise.resolve({
      status: "offline",
      job: null,
      error: "Access code yok (LAN Only / Network)",
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: ProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client.end(true);
      } catch {
        /* ignore */
      }
      resolve(result);
    };

    const client = mqtt.connect(`mqtts://${host}:${port}`, {
      username: "bblp",
      password: accessCode,
      protocol: "mqtts",
      rejectUnauthorized: false,
      connectTimeout: 7000,
      reconnectPeriod: 0,
      clean: true,
      clientId: `octo-farm-${printer.id}-${Date.now().toString(36)}`,
    });

    const timer = setTimeout(() => {
      finish({
        status: "offline",
        job: null,
        error: "MQTT zaman aşımı — Studio slot dolu olabilir",
      });
    }, 8500);

    client.on("error", (err) => {
      finish({
        status: "offline",
        job: null,
        error: err.message || "MQTT hata",
      });
    });

    client.on("connect", () => {
      const report = `device/${serial}/report`;
      const request = `device/${serial}/request`;
      client.subscribe(report, (err) => {
        if (err) {
          finish({ status: "offline", job: null, error: err.message });
          return;
        }
        client.publish(
          request,
          JSON.stringify({
            pushing: {
              sequence_id: "0",
              command: "pushall",
              version: 1,
              push_target: 1,
            },
          }),
        );
      });
    });

    client.on("message", (_topic, payload) => {
      let msg: { print?: BambuPrintPayload };
      try {
        msg = JSON.parse(payload.toString("utf8")) as { print?: BambuPrintPayload };
      } catch {
        return;
      }
      const print = msg.print;
      if (!print || print.gcode_state == null) return;

      const status = bambuStatus(print.gcode_state);
      const filePath = print.gcode_file || print.subtask_name || print.task_name || "";
      const sourceFile = filePath || print.subtask_name || print.task_name || "";
      const title =
        filenameTitle(print.subtask_name || print.task_name || filePath) || "Baskı";
      const identity = identityFromFilename(sourceFile || title);
      const pct = Math.round(
        Math.min(100, Math.max(0, Number(print.mc_percent) || 0)),
      );
      const remainMin = Number(print.mc_remaining_time);
      const remainingSec =
        Number.isFinite(remainMin) && remainMin >= 0 ? Math.round(remainMin * 60) : null;
      const amsBits = String(print.ams?.ams_exist_bits ?? "0");
      const hasAms =
        amsBits !== "0" ||
        (Array.isArray(print.ams?.ams) && print.ams.ams.length > 0);
      const classified = classifyBambuModel(serial, hasAms);

      if (status === "idle" || status === "offline") {
        finish({
          status,
          job: null,
          error: null,
          modelLabel: classified.modelLabel,
          group: classified.group,
          hasAms,
        });
        return;
      }

      finish({
        status,
        error: null,
        modelLabel: classified.modelLabel,
        group: classified.group,
        hasAms,
        job: {
          jobId: `${printer.id}:${filePath || title}:${pct}`,
          title,
          sourceFile: sourceFile || null,
          progressPct: status === "finished" ? 100 : pct,
          remainingSec: status === "finished" ? 0 : remainingSec,
          startedAt: null,
          imageUrl: "",
          variantKey: identity.variantKey,
          barcode: identity.barcode,
          sku: identity.sku,
          quantity: 1,
        },
      });
    });
  });
}
