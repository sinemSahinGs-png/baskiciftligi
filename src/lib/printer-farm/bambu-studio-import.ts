import "server-only";

import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";

import { classifyBambuModel } from "@/domain/printer-farm/logic";
import type { FarmPrinter, PrinterFarmState } from "@/domain/printer-farm/types";

export type BambuDiscovered = {
  host: string;
  serial: string;
  accessCode: string;
  hasAms: boolean;
};

function parseStudioConf(raw: string): {
  access: Record<string, string>;
} {
  const cut = raw.search(/\r?\n# MD5 checksum/);
  const cleaned = (cut >= 0 ? raw.slice(0, cut) : raw).trim();
  const conf = JSON.parse(cleaned) as { access_code?: Record<string, string> };
  const access: Record<string, string> = {};
  for (const [serial, code] of Object.entries(conf.access_code || {})) {
    if (serial && code) access[serial] = String(code);
  }
  return { access };
}

async function readStudioAccessCodes(): Promise<Record<string, string>> {
  const full = path.join(process.env.APPDATA || "", "BambuStudio", "BambuStudio.conf");
  const raw = await fs.readFile(full, "utf8");
  return parseStudioConf(raw).access;
}

function probePort(host: string, port: number, ms = 280): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, ms);
    socket.on("connect", () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

async function scanMqttHosts(base = "192.168.1"): Promise<string[]> {
  const open: string[] = [];
  const jobs: Promise<void>[] = [];
  for (let i = 1; i <= 254; i += 1) {
    const host = `${base}.${i}`;
    jobs.push(
      probePort(host, 8883).then((ok) => {
        if (ok) open.push(host);
      }),
    );
  }
  await Promise.all(jobs);
  return open.sort((a, b) => Number(a.split(".").pop()) - Number(b.split(".").pop()));
}

function readCertSerial(host: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host,
        port: 8883,
        rejectUnauthorized: false,
        timeout: 2500,
      },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        resolve(String(cert?.subject?.CN || "").trim());
      },
    );
    socket.on("error", () => resolve(""));
    socket.on("timeout", () => {
      socket.destroy();
      resolve("");
    });
  });
}

export async function discoverBambuFromStudio(options?: {
  subnetBase?: string;
}): Promise<BambuDiscovered[]> {
  // Cloud hosts (Vercel) have no LAN / Studio conf — skip noisy scans.
  if (process.env.VERCEL || process.env.PRINTER_FARM_DISABLE_DISCOVERY === "1") {
    return [];
  }
  if (process.platform !== "win32" && !options?.subnetBase) {
    return [];
  }
  const access = await readStudioAccessCodes().catch(() => ({} as Record<string, string>));
  if (!Object.keys(access).length) return [];
  const hosts = await scanMqttHosts(options?.subnetBase || "192.168.1");
  const found: BambuDiscovered[] = [];
  for (const host of hosts) {
    const serial = await readCertSerial(host);
    const accessCode = serial ? access[serial] || "" : "";
    if (!serial || !accessCode) continue;
    found.push({
      host,
      serial,
      accessCode,
      hasAms: false,
    });
  }
  found.sort((a, b) => {
    const rank = (serial: string) => (serial.startsWith("0390") ? 0 : 1);
    const r = rank(a.serial) - rank(b.serial);
    if (r !== 0) return r;
    return Number(a.host.split(".").pop()) - Number(b.host.split(".").pop());
  });
  return found;
}

export function printersFromBambuDiscovery(
  found: BambuDiscovered[],
  studioNames: Record<string, string> = {},
): FarmPrinter[] {
  let mini = 0;
  let a1 = 0;
  return found.map((row) => {
    const classified = classifyBambuModel(row.serial, row.hasAms);
    let id: string;
    let fallbackName: string;
    if (classified.group === "bambu-mini") {
      mini += 1;
      id = `mini-${String(mini).padStart(2, "0")}`;
      fallbackName = `A1 Mini ${mini}`;
    } else {
      a1 += 1;
      id = `a1-${String(a1).padStart(2, "0")}`;
      fallbackName =
        classified.modelLabel === "A1 Combo" ? `A1 Combo ${a1}` : `A1 ${a1}`;
    }
    const studioName = studioNames[row.serial]?.trim();
    return {
      id,
      name: studioName || fallbackName,
      kind: "bambu" as const,
      group: classified.group,
      modelLabel: classified.modelLabel,
      modelLocked: false,
      host: row.host,
      port: 8883,
      enabled: true,
      token: row.accessCode,
      serial: row.serial,
      status: "offline" as const,
      lastSeenAt: null,
      lastError: null,
      job: null,
      lastStockedJobId: null,
    };
  });
}

/** Merge discovered Bambu printers into farm state (replace prior bambu slots). */
export function applyBambuDiscovery(
  state: PrinterFarmState,
  found: BambuDiscovered[],
): PrinterFarmState {
  // Preserve Studio names from previous printers when serial matches.
  const studioNames = { ...(state.studioNames || {}) };
  for (const p of state.printers) {
    if (p.serial && p.name?.trim()) studioNames[p.serial] = p.name.trim();
  }
  const prevBySerial = new Map(
    state.printers.filter((p) => p.serial).map((p) => [p.serial, p] as const),
  );
  const bambu = printersFromBambuDiscovery(found, studioNames).map((p) => {
    const prev = prevBySerial.get(p.serial);
    // Keep stable id/name/model across re-import so stock events stay consistent.
    const base = {
      ...p,
      id: prev?.id || p.id,
      name: studioNames[p.serial] || prev?.name || p.name,
      job: prev?.job ?? null,
      lastStockedJobId: prev?.lastStockedJobId ?? null,
      lastSeenAt: prev?.lastSeenAt ?? null,
      status: prev?.status ?? p.status,
    };
    if (prev?.modelLocked) {
      return {
        ...base,
        modelLabel: prev.modelLabel,
        group: prev.group,
        modelLocked: true,
      };
    }
    return base;
  });
  const keep = state.printers.filter((p) => p.kind !== "bambu");
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    studioNames,
    printers: [...bambu, ...keep],
  };
}

/**
 * Update host / access_code / serial only — never touch name, model, or jobs.
 * Use when Studio tokens rotate or IPs change.
 */
export function healBambuCredentials(
  state: PrinterFarmState,
  found: BambuDiscovered[],
): PrinterFarmState {
  if (!found.length) return state;
  const bySerial = new Map(found.map((row) => [row.serial, row] as const));
  let changed = false;
  const printers = state.printers.map((p) => {
    if (p.kind !== "bambu" || !p.serial) return p;
    const hit = bySerial.get(p.serial);
    if (!hit) return p;
    if (p.host === hit.host && p.token === hit.accessCode && p.port === 8883) return p;
    changed = true;
    return {
      ...p,
      host: hit.host,
      token: hit.accessCode,
      port: 8883,
      lastError: null,
    };
  });

  // Append brand-new serials discovered on LAN (names from studioNames / fallback).
  const known = new Set(state.printers.map((p) => p.serial).filter(Boolean));
  const newcomers = found.filter((row) => !known.has(row.serial));
  let nextPrinters = printers;
  if (newcomers.length) {
    changed = true;
    const studioNames = { ...(state.studioNames || {}) };
    const extras = printersFromBambuDiscovery(newcomers, studioNames);
    nextPrinters = [...printers, ...extras];
  }

  if (!changed) return state;
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    printers: nextPrinters,
  };
}
