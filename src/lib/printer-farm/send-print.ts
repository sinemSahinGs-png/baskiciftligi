import "server-only";

import { spawn } from "node:child_process";
import path from "node:path";

import type { FarmPrinter } from "@/domain/printer-farm/types";
import { resolveTrendyolFile } from "@/lib/printer-farm/trendyol-library";

async function loadMqtt() {
  const mod = (await import(/* webpackIgnore: true */ "mqtt")) as {
    default?: { connect: (...args: never[]) => MqttClientLike };
    connect?: (...args: never[]) => MqttClientLike;
  };
  const mqtt = mod.default ?? mod;
  if (!mqtt.connect) throw new Error("mqtt yok — lokal farm için npm i mqtt");
  return mqtt as { connect: (...args: never[]) => MqttClientLike };
}

type MqttClientLike = {
  on: (event: string, cb: (...args: never[]) => void) => void;
  end: (force?: boolean) => void;
  publish: (
    topic: string,
    payload: string,
    opts: { qos: number },
    cb: (err?: Error) => void,
  ) => void;
};

function remoteSafeName(fileName: string) {
  const base = path.basename(fileName);
  const ascii = base
    .replace(/\.gcode\.3mf$/i, "")
    .replace(/\.3mf$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 48);
  return `${ascii || "job"}.gcode.3mf`;
}

function runCurlUpload(args: {
  host: string;
  accessCode: string;
  localPath: string;
  remoteName: string;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "curl.exe",
      [
        "-k",
        "--ftp-pasv",
        "--ssl-reqd",
        "-u",
        `bblp:${args.accessCode}`,
        "-T",
        args.localPath,
        `ftps://${args.host}:990/${args.remoteName}`,
      ],
      { windowsHide: true },
    );
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `FTPS yükleme başarısız (${code})`));
    });
  });
}

async function mqttStartPrint(printer: FarmPrinter, remoteName: string): Promise<void> {
  const mqtt = await loadMqtt();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client.end(true);
      } catch {
        /* ignore */
      }
      if (err) reject(err);
      else resolve();
    };

    const client = mqtt.connect(
      `mqtts://${printer.host}:8883`,
      {
        username: "bblp",
        password: printer.token,
        rejectUnauthorized: false,
        connectTimeout: 5000,
        reconnectPeriod: 0,
      } as never,
    );
    const timer = setTimeout(() => finish(new Error("MQTT print komutu zaman aşımı")), 8000);

    client.on("error", ((err: Error) => finish(err)) as (...args: never[]) => void);
    client.on("connect", (() => {
      const payload = {
        print: {
          sequence_id: "0",
          command: "project_file",
          param: "Metadata/plate_1.gcode",
          subtask_name: remoteName,
          file: remoteName,
          url: `ftp:///${remoteName}`,
          md5: "",
          project_id: "0",
          profile_id: "0",
          task_id: "0",
          subtask_id: "0",
          timelapse: false,
          bed_type: "auto",
          bed_leveling: true,
          bed_levelling: true,
          flow_cali: true,
          vibration_cali: true,
          layer_inspect: true,
          use_ams: true,
          ams_mapping: [0, -1, -1, -1, -1],
        },
      };
      client.publish(
        `device/${printer.serial}/request`,
        JSON.stringify(payload),
        { qos: 0 },
        (err) => {
          if (err) finish(err);
          else setTimeout(() => finish(), 400);
        },
      );
    }) as (...args: never[]) => void);
  });
}

export async function sendTrendyolFileToPrinter(input: {
  printer: FarmPrinter;
  fileName: string;
  startPrint?: boolean;
}): Promise<{ remoteName: string; started: boolean }> {
  if (input.printer.kind !== "bambu") {
    throw new Error("Şimdilik sadece Bambu yazıcılara gönderim var");
  }
  if (!input.printer.host || !input.printer.token || !input.printer.serial) {
    throw new Error("Yazıcı IP / access code / seri eksik");
  }
  const localPath = resolveTrendyolFile(input.fileName);
  if (!localPath) throw new Error("Dosya yolu geçersiz");
  const remoteName = remoteSafeName(input.fileName);
  await runCurlUpload({
    host: input.printer.host,
    accessCode: input.printer.token,
    localPath,
    remoteName,
  });
  const startPrint = input.startPrint !== false;
  if (startPrint) {
    await mqttStartPrint(input.printer, remoteName);
  }
  return { remoteName, started: startPrint };
}
