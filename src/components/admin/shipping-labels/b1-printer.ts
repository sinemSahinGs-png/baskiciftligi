/// <reference types="web-bluetooth" />

import {
  ImageEncoder,
  LabelType,
  NiimbotBluetoothClient,
  NiimbotSerialClient,
  PageColorType,
  type NiimbotAbstractClient,
  type PrintTaskName,
} from "@mmote/niimbluelib";

import { createCargoLabelCanvas } from "@/components/admin/shipping-labels/label-canvas";

export const B1_TEST_TRACKING = "7280027504000001";
export const B1_TEST_PRODUCT_LINE = "Fil · Beyaz";
export const B1_TEST_BUYER_NAME = "Ayşe Yılmaz";
export const B1_TEST_BUYER_ADDRESS = "Kadıköy / İstanbul";
const TEST_OK_KEY = "octo-b1-test-ok";
const KEEP_KEY = "octo-b1-keep";
const PREFER_USB_KEY = "octo-b1-prefer-usb";

export type B1PrintPayload = {
  tracking: string;
  jobs: 1;
  copies: 1;
  cols: number;
  rows: number;
  png: string;
};

export type B1PrintOutcome = {
  ok: boolean;
  confirmed: boolean;
  waitPrinter: boolean;
  error?: string;
  payload?: B1PrintPayload;
};

type StatusListener = (connected: boolean, name: string | null) => void;
export type B1LinkKind = "bluetooth" | "usb" | null;

type SerialNav = Navigator & {
  serial?: {
    getPorts: () => Promise<unknown[]>;
    requestPort: () => Promise<unknown>;
    addEventListener: (type: string, listener: () => void) => void;
    removeEventListener: (type: string, listener: () => void) => void;
  };
};

/**
 * B1 USB must never be voluntarily torn down.
 * Heartbeat is disabled on USB (niimbluelib disconnects on failed beats).
 * Wake/focus/visibility never call dropClient for a live USB session.
 */
class B1DirectPrinter {
  private client: NiimbotAbstractClient | null = null;
  private name: string | null = null;
  private link: B1LinkKind = null;
  private preferUsb = false;
  private listeners = new Set<StatusListener>();
  private printing = false;
  private watchStarted = false;
  private watchBusy = false;
  private ensureBusy = false;
  private usbBusy = false;
  private keepAliveWanted = false;
  private reconnectTimer = 0;
  private watchTimer = 0;
  private wakeLock: WakeLockSentinel | null = null;
  lastPayload: B1PrintPayload | null = null;

  subscribe(listener: StatusListener) {
    this.listeners.add(listener);
    listener(this.isConnected(), this.name);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isConnected() {
    return Boolean(this.client?.isConnected());
  }

  deviceName() {
    return this.name;
  }

  linkKind(): B1LinkKind {
    return this.isConnected() ? this.link : null;
  }

  private notify() {
    for (const listener of this.listeners) listener(this.isConnected(), this.name);
  }

  private markKeepAlive() {
    this.keepAliveWanted = true;
    try {
      sessionStorage.setItem(KEEP_KEY, "1");
    } catch {
      /* ignore */
    }
    void this.requestWakeLock();
  }

  private markPreferUsb() {
    this.preferUsb = true;
    try {
      sessionStorage.setItem(PREFER_USB_KEY, "1");
    } catch {
      /* ignore */
    }
  }

  private readPreferUsb() {
    if (this.preferUsb) return true;
    try {
      return sessionStorage.getItem(PREFER_USB_KEY) === "1";
    } catch {
      return false;
    }
  }

  private async requestWakeLock() {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    if (document.visibilityState !== "visible") return;
    try {
      if (this.wakeLock && !this.wakeLock.released) return;
      this.wakeLock = await navigator.wakeLock.request("screen");
      this.wakeLock.addEventListener("release", () => {
        this.wakeLock = null;
        if (this.wantsKeepAlive()) {
          window.setTimeout(() => void this.requestWakeLock(), 800);
        }
      });
    } catch {
      /* browser / power policy may deny */
    }
  }

  private wantsKeepAlive() {
    if (this.keepAliveWanted || this.readPreferUsb()) return true;
    try {
      return sessionStorage.getItem(KEEP_KEY) === "1";
    } catch {
      return false;
    }
  }

  /** USB: no heartbeat at all. BT: soft heartbeat that almost never disconnects. */
  private hardenClient(client: NiimbotAbstractClient, link: B1LinkKind) {
    if (link === "usb") {
      client.setHeartbeatAutoStart(false);
      client.setHeartbeatMaxFails(1_000_000);
      try {
        client.stopHeartbeat();
      } catch {
        /* ignore */
      }
      return;
    }
    client.setHeartbeatMaxFails(1_000_000);
    client.setHeartbeatInterval(8_000);
    client.setHeartbeatAutoStart(true);
    // Library bug: isHeartbeatStarted() === true means timer is STOPPED.
    if (client.isHeartbeatStarted()) {
      client.startHeartbeat();
    }
  }

  private bindClient(client: NiimbotAbstractClient, link: B1LinkKind) {
    this.client?.off("disconnect", this.onDisconnect);
    this.client = client;
    this.link = link;
    client.on("disconnect", this.onDisconnect);
  }

  private scheduleReconnect(delayMs = 400) {
    if (typeof window === "undefined" || !this.wantsKeepAlive() || this.printing) return;
    window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      void this.ensureConnected({ attempts: 8, gapMs: 400 });
    }, delayMs);
  }

  private onDisconnect = () => {
    const wasUsb = this.link === "usb" || this.readPreferUsb();
    const wasPrinting = this.printing;
    this.name = null;
    // Keep preferUsb sticky; clear live link only.
    this.link = null;
    this.client = null;
    this.notify();
    // Library may clear its handle while the Web Serial port stays open.
    if (wasUsb) {
      void this.withUsbLock(async () => {
        // Never yank the port while a print job still owns the writers.
        if (wasPrinting || this.printing) return;
        const serial = this.serialApi();
        const ports = serial ? await serial.getPorts() : [];
        for (const port of ports) {
          if (this.isSerialPortOpen(port)) await this.closeSerialPort(port);
        }
      }).finally(() => {
        if (wasPrinting || this.printing) return;
        this.scheduleReconnect(wasUsb ? 250 : 500);
      });
      return;
    }
    if (!wasPrinting) this.scheduleReconnect(500);
  };

  async ensureConnected(opts?: { attempts?: number; gapMs?: number }) {
    if (this.isConnected()) {
      void this.requestWakeLock();
      return this.name;
    }
    if (this.ensureBusy) {
      const deadline = Date.now() + 15_000;
      while (this.ensureBusy && Date.now() < deadline) {
        await new Promise((r) => window.setTimeout(r, 200));
        if (this.isConnected()) return this.name;
      }
      return this.isConnected() ? this.name : null;
    }
    this.ensureBusy = true;
    const attempts = Math.max(1, opts?.attempts ?? 8);
    const gapMs = Math.max(200, opts?.gapMs ?? 400);
    try {
      for (let i = 0; i < attempts; i += 1) {
        if (this.printing) break;
        const name = await this.maintainLink();
        if (name && this.isConnected()) {
          void this.requestWakeLock();
          return name;
        }
        if (i < attempts - 1) {
          await new Promise((r) => window.setTimeout(r, gapMs));
        }
      }
      return this.isConnected() ? this.name : null;
    } finally {
      this.ensureBusy = false;
    }
  }

  isPrinting() {
    return this.printing;
  }

  private serialApi() {
    return (navigator as SerialNav).serial;
  }

  private isAlreadyOpenError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error ?? "");
    return /already open|InvalidStateError/i.test(message);
  }

  private friendlySerialError(error: unknown) {
    if (this.isAlreadyOpenError(error)) {
      return "USB portu zaten açık. Kabloyu çıkarıp takın veya sayfayı yenileyip Kablo’ya tekrar basın.";
    }
    return error instanceof Error ? error.message : "USB bağlanamadı.";
  }

  private isSerialPortOpen(port: unknown) {
    if (!port || typeof port !== "object") return false;
    const serialPort = port as { readable?: unknown; writable?: unknown };
    return Boolean(serialPort.readable || serialPort.writable);
  }

  private async closeSerialPort(port: unknown) {
    if (!port || typeof port !== "object") return;
    const serialPort = port as { close?: () => Promise<void> };
    if (typeof serialPort.close !== "function") return;
    try {
      await serialPort.close();
    } catch {
      /* already closed / locked */
    }
  }

  private async withUsbLock<T>(fn: () => Promise<T>): Promise<T> {
    const deadline = Date.now() + 12_000;
    while (this.usbBusy && Date.now() < deadline) {
      await new Promise((r) => window.setTimeout(r, 80));
    }
    this.usbBusy = true;
    try {
      return await fn();
    } finally {
      this.usbBusy = false;
    }
  }

  private async dropStaleUsbClient() {
    const prev = this.client;
    if (!prev || this.link !== "usb") return;
    prev.off("disconnect", this.onDisconnect);
    try {
      await prev.disconnect();
    } catch {
      /* stale handle */
    }
    if (this.client === prev) {
      this.client = null;
      this.link = null;
      this.name = null;
    }
  }

  private async armClient(client: NiimbotAbstractClient, link: B1LinkKind, deviceName: string) {
    this.bindClient(client, link);
    this.name = deviceName;
    this.markKeepAlive();
    if (link === "usb") this.markPreferUsb();
    this.hardenClient(client, link);
    this.notify();
    return this.name;
  }

  /** Only for replacing a dead handle with a new successful connect — never for wake/focus. */
  private async replaceClient(next: NiimbotAbstractClient, link: B1LinkKind, deviceName: string) {
    const prev = this.client;
    if (prev && prev !== next) {
      prev.off("disconnect", this.onDisconnect);
      try {
        await prev.disconnect();
      } catch {
        /* previous already gone */
      }
    }
    return this.armClient(next, link, deviceName);
  }

  async connectBluetoothSilent() {
    if (this.readPreferUsb()) {
      // Cable is preferred — never steal session to Bluetooth.
      const usb = await this.connectUsbSilent();
      if (usb) return usb;
    }
    if (!navigator.bluetooth) return null;
    if (this.client?.isConnected() && this.link === "bluetooth") {
      return this.name ?? "B1";
    }
    if (this.client?.isConnected() && this.link === "usb") {
      return this.name;
    }
    let authorized: BluetoothDevice | undefined;
    try {
      const known = await navigator.bluetooth.getDevices();
      authorized = known.find((device) => (device.name ?? "").toUpperCase().includes("B1"));
    } catch {
      return null;
    }
    if (!authorized) return null;
    const client = new NiimbotBluetoothClient();
    try {
      const info = await client.connect({ authorizedDevice: authorized });
      return this.replaceClient(client, "bluetooth", info.deviceName ?? authorized.name ?? "B1");
    } catch {
      try {
        await client.disconnect();
      } catch {
        /* failed connect */
      }
      return this.isConnected() ? this.name : null;
    }
  }

  async connectUsbSilent() {
    const serial = this.serialApi();
    if (!serial) return null;
    if (this.client?.isConnected() && this.link === "usb") {
      return this.name ?? "B1 USB";
    }
    return this.withUsbLock(async () => {
      if (this.client?.isConnected() && this.link === "usb") {
        return this.name ?? "B1 USB";
      }
      await this.dropStaleUsbClient();
      const ports = await serial.getPorts();
      const port = ports[0];
      if (!port) return null;
      if (this.isSerialPortOpen(port)) {
        await this.closeSerialPort(port);
        await new Promise((r) => window.setTimeout(r, 150));
      }
      const client = new NiimbotSerialClient();
      const tryConnect = async () => {
        const info = await client.connect({ authorizedPort: port as never });
        return this.replaceClient(client, "usb", info.deviceName ?? "B1 USB");
      };
      try {
        return await tryConnect();
      } catch (error) {
        if (this.isAlreadyOpenError(error)) {
          await this.closeSerialPort(port);
          await new Promise((r) => window.setTimeout(r, 200));
          try {
            return await tryConnect();
          } catch {
            /* fall through */
          }
        }
        try {
          await client.disconnect();
        } catch {
          /* failed connect */
        }
        return this.isConnected() ? this.name : null;
      }
    });
  }

  private bluetoothBlockedReason(): string | null {
    if (typeof window === "undefined") return "Tarayıcı hazır değil.";
    if (!window.isSecureContext) {
      return "Bluetooth için HTTPS gerekir (localhost hariç). Canlı admin adresini kullanın.";
    }
    if (!navigator.bluetooth) {
      return "Web Bluetooth yok. Android Chrome veya masaüstü Chrome kullanın (iOS Safari desteklemez).";
    }
    return null;
  }

  async connectFromClick() {
    const silentUsb = await this.connectUsbSilent();
    if (silentUsb) return silentUsb;
    const blocked = this.bluetoothBlockedReason();
    if (blocked) {
      throw new Error(blocked);
    }
    const silentBt = await this.connectBluetoothSilent();
    if (silentBt) return silentBt;
    const client = new NiimbotBluetoothClient();
    const info = await client.connect();
    return this.replaceClient(client, "bluetooth", info.deviceName ?? "B1");
  }

  async connectUsbFromClick() {
    const serial = this.serialApi();
    if (!serial) {
      if (typeof window !== "undefined" && !window.isSecureContext) {
        throw new Error("USB için HTTPS gerekir. Canlı admin adresini kullanın.");
      }
      throw new Error(
        "USB (Web Serial) bu cihazda yok. Telefonda Bluetooth kullanın; bilgisayarda Chrome + kablo.",
      );
    }
    this.markPreferUsb();
    this.markKeepAlive();
    const silent = await this.connectUsbSilent();
    if (silent) return silent;

    // Granted port stuck open — recover instead of opening the picker on a busy port.
    const known = await serial.getPorts();
    if (known[0]) {
      await this.withUsbLock(async () => {
        await this.closeSerialPort(known[0]);
      });
      const recovered = await this.connectUsbSilent();
      if (recovered) return recovered;
      throw new Error(
        "USB portu meşgul. Kabloyu çıkarıp takın, sonra Kablo’ya tekrar basın.",
      );
    }

    try {
      const client = new NiimbotSerialClient();
      const info = await client.connect();
      return await this.replaceClient(client, "usb", info.deviceName ?? "B1 USB");
    } catch (error) {
      throw new Error(this.friendlySerialError(error));
    }
  }

  async maintainLink() {
    if (this.printing) return this.name;
    if (this.isConnected() && this.link === "usb") {
      return this.name;
    }
    if (this.watchBusy) return this.name;
    this.watchBusy = true;
    try {
      const serial = this.serialApi();
      const ports = serial ? await serial.getPorts() : [];
      if (ports[0]) {
        return await this.connectUsbSilent();
      }
      // No USB port visible — do NOT drop an existing live USB client.
      if (this.isConnected()) return this.name;
      if (this.readPreferUsb()) {
        // Wait for cable; do not flip to Bluetooth while USB is preferred.
        return null;
      }
      return await this.connectBluetoothSilent();
    } catch {
      return this.isConnected() ? this.name : null;
    } finally {
      this.watchBusy = false;
    }
  }

  startLinkWatch() {
    if (this.watchStarted || typeof window === "undefined") return;
    this.watchStarted = true;
    try {
      if (sessionStorage.getItem(KEEP_KEY) === "1") this.keepAliveWanted = true;
      if (sessionStorage.getItem(PREFER_USB_KEY) === "1") this.preferUsb = true;
    } catch {
      /* ignore */
    }
    const serial = this.serialApi();
    serial?.addEventListener("connect", this.onSerialConnect);
    serial?.addEventListener("disconnect", this.onSerialDisconnect);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("focus", this.onWindowFocus);
    window.addEventListener("pageshow", this.onPageShow);
    // Aggressive USB reconnect only when DOWN — never poke a live cable link.
    this.watchTimer = window.setInterval(() => {
      if (this.printing) return;
      if (this.isConnected()) return;
      if (this.wantsKeepAlive() || this.readPreferUsb()) {
        void this.ensureConnected({ attempts: 3, gapMs: 300 });
      }
    }, 1_200);
    void this.watchTimer;
    void this.ensureConnected({ attempts: 6, gapMs: 350 });
    void this.requestWakeLock();
  }

  private onSerialConnect = () => {
    void this.ensureConnected({ attempts: 6, gapMs: 250 });
  };

  private onSerialDisconnect = () => {
    // OS removed the port — reconnect ASAP; do not leave session idle.
    this.scheduleReconnect(150);
  };

  /**
   * Soft only. Never force-drop USB — that was causing open-PC disconnects.
   */
  async recoverAfterWake(opts?: { attempts?: number; gapMs?: number; force?: boolean }) {
    void opts?.force; // ignored on purpose for USB stickiness
    if (this.printing) return this.isConnected() ? this.name : null;
    if (this.isConnected()) {
      void this.requestWakeLock();
      return this.name;
    }
    return this.ensureConnected({
      attempts: opts?.attempts ?? 10,
      gapMs: opts?.gapMs ?? 350,
    });
  }

  private onVisibility = () => {
    if (document.visibilityState !== "visible") return;
    void this.requestWakeLock();
    if (this.isConnected()) return;
    void this.ensureConnected({ attempts: 10, gapMs: 300 });
  };

  private onWindowFocus = () => {
    if (document.visibilityState !== "visible") return;
    void this.requestWakeLock();
    if (this.isConnected()) return;
    void this.ensureConnected({ attempts: 8, gapMs: 300 });
  };

  private onPageShow = () => {
    if (document.visibilityState !== "visible") return;
    void this.requestWakeLock();
    if (this.isConnected()) return;
    void this.ensureConnected({ attempts: 8, gapMs: 300 });
  };

  async tryResume() {
    this.startLinkWatch();
    return this.ensureConnected({ attempts: 8, gapMs: 350 });
  }

  async printTracking(
    tracking: string,
    productLine = "",
    buyerName = "",
    buyerAddress = "",
  ): Promise<B1PrintOutcome> {
    if (!this.isConnected()) {
      // Prefer USB silent reclaim before telling the operator to reconnect.
      if (this.readPreferUsb() || this.serialApi()) {
        await this.connectUsbSilent();
      }
      if (!this.isConnected()) {
        await this.ensureConnected({ attempts: 8, gapMs: 350 });
      }
    }
    const client = this.client;
    const link = this.link;
    if (!client?.isConnected()) {
      return {
        ok: false,
        confirmed: false,
        waitPrinter: true,
        error: "B1 bağlı değil — Kablo’ya bir kez bas, sonra Yazdır’a tekrar bas.",
      };
    }
    if (this.printing) {
      return {
        ok: false,
        confirmed: false,
        waitPrinter: false,
        error: "Bir baskı zaten gönderiliyor.",
      };
    }
    this.printing = true;
    const canvas = createCargoLabelCanvas(tracking, {
      productLine,
      buyerName,
      buyerAddress,
    });
    const encoded = ImageEncoder.encodeCanvas(canvas, PageColorType.SingleColor, "top");
    const payload: B1PrintPayload = {
      tracking,
      jobs: 1,
      copies: 1,
      cols: encoded.cols,
      rows: encoded.rows,
      png: canvas.toDataURL("image/png"),
    };
    this.lastPayload = payload;
    const taskName: PrintTaskName = client.getPrintTaskType() ?? "B1";
    try {
      client.stopHeartbeat();
    } catch {
      /* usb may already have heartbeat off */
    }
    const copies = 1;
    const task = client.protocol.newPrintTask(taskName, {
      totalPages: 1,
      density: 5,
      labelType: LabelType.WithGaps,
      pageColor: PageColorType.SingleColor,
      pageTimeoutMs: 20_000,
      statusPollIntervalMs: 100,
      statusTimeoutMs: 12_000,
    });
    let started = false;
    try {
      await task.printInit();
      started = true;
      await task.printPage(encoded, copies);
      await task.waitForPageFinished();
      await task.waitForFinished();
      return { ok: true, confirmed: true, waitPrinter: false, payload };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const disconnected = !client.isConnected();
      if (!started && disconnected) {
        return {
          ok: false,
          confirmed: false,
          waitPrinter: true,
          error: "B1 bağlantısı koptu — kabloyu kontrol et.",
          payload,
        };
      }
      return {
        ok: false,
        confirmed: false,
        waitPrinter: false,
        error: message,
        payload,
      };
    } finally {
      try {
        await client.protocol.printEnd();
      } catch {
        /* printEnd optional after timeout */
      }
      if (client.isConnected() && link) this.hardenClient(client, link);
      this.printing = false;
      if (!client.isConnected() && this.wantsKeepAlive()) this.scheduleReconnect(200);
    }
  }
}

export const b1Printer = new B1DirectPrinter();

export function b1TestPrintUnlocked() {
  try {
    return sessionStorage.getItem(TEST_OK_KEY) === "1";
  } catch {
    return false;
  }
}

export function markB1TestPrintOk() {
  try {
    sessionStorage.setItem(TEST_OK_KEY, "1");
  } catch {
    /* sessionStorage optional */
  }
}
