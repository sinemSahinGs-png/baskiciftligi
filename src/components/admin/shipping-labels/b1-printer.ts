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
const TEST_OK_KEY = "octo-b1-test-ok";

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

const KEEP_KEY = "octo-b1-keep";

class B1DirectPrinter {
  private client: NiimbotAbstractClient | null = null;
  private name: string | null = null;
  private link: B1LinkKind = null;
  private listeners = new Set<StatusListener>();
  private printing = false;
  private watchStarted = false;
  private watchBusy = false;
  private ensureBusy = false;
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
    const connected = this.isConnected();
    for (const listener of this.listeners) listener(connected, this.name);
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
      /* tarayıcı / güç politikası reddedebilir */
    }
  }

  private wantsKeepAlive() {
    if (this.keepAliveWanted) return true;
    try {
      return sessionStorage.getItem(KEEP_KEY) === "1";
    } catch {
      return false;
    }
  }

  private hardenClient(client: NiimbotAbstractClient) {
    // Admin açıkken geçici yanıt gecikmesinde kopmasın.
    client.setHeartbeatMaxFails(0);
    client.setHeartbeatInterval(2_000);
    client.setHeartbeatAutoStart(true);
    client.startHeartbeat();
  }

  private bindClient(client: NiimbotAbstractClient, link: B1LinkKind) {
    this.client?.off("disconnect", this.onDisconnect);
    this.client = client;
    this.link = link;
    client.on("disconnect", this.onDisconnect);
  }

  private scheduleReconnect(delayMs = 700) {
    if (typeof window === "undefined" || !this.wantsKeepAlive() || this.printing) return;
    window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => {
      void this.ensureConnected({ attempts: 4, gapMs: 600 });
    }, delayMs);
  }

  private onDisconnect = () => {
    this.name = null;
    this.link = null;
    this.notify();
    this.scheduleReconnect(350);
  };

  /** Sessiz USB/BT yeniden bağlan — sipariş basmadan önce ve uyku sonrası. */
  async ensureConnected(opts?: { attempts?: number; gapMs?: number }) {
    if (this.isConnected()) {
      if (this.client) this.hardenClient(this.client);
      void this.requestWakeLock();
      return this.name;
    }
    if (this.ensureBusy) {
      const deadline = Date.now() + 12_000;
      while (this.ensureBusy && Date.now() < deadline) {
        await new Promise((r) => window.setTimeout(r, 200));
        if (this.isConnected()) return this.name;
      }
      return this.isConnected() ? this.name : null;
    }
    this.ensureBusy = true;
    const attempts = Math.max(1, opts?.attempts ?? 5);
    const gapMs = Math.max(200, opts?.gapMs ?? 700);
    try {
      for (let i = 0; i < attempts; i++) {
        if (this.printing) break;
        const name = await this.maintainLink();
        if (name && this.isConnected()) {
          void this.requestWakeLock();
          return name;
        }
        if (i < attempts - 1) {
          await new Promise((r) => window.setTimeout(r, gapMs * (i + 1)));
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

  private async armClient(client: NiimbotAbstractClient, link: B1LinkKind, deviceName: string) {
    this.bindClient(client, link);
    this.name = deviceName;
    this.markKeepAlive();
    this.hardenClient(client);
    this.notify();
    return this.name;
  }

  private async dropClient() {
    if (!this.client) return;
    this.client.off("disconnect", this.onDisconnect);
    try {
      await this.client.disconnect();
    } catch {
      /* previous link already gone */
    }
    this.client = null;
    this.link = null;
    this.name = null;
  }

  async connectBluetoothSilent() {
    if (!navigator.bluetooth) return null;
    if (this.client?.isConnected() && this.link === "bluetooth") {
      this.hardenClient(this.client);
      this.notify();
      return this.name ?? "B1";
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
      await this.dropClient();
      return this.armClient(client, "bluetooth", info.deviceName ?? authorized.name ?? "B1");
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
      this.hardenClient(this.client);
      this.notify();
      return this.name ?? "B1 USB";
    }
    const ports = await serial.getPorts();
    if (!ports[0]) return null;
    const client = new NiimbotSerialClient();
    try {
      const info = await client.connect({ authorizedPort: ports[0] as never });
      await this.dropClient();
      return this.armClient(client, "usb", info.deviceName ?? "B1 USB");
    } catch {
      try {
        await client.disconnect();
      } catch {
        /* failed connect */
      }
      return this.isConnected() ? this.name : null;
    }
  }

  async connectFromClick() {
    if (!navigator.bluetooth) {
      throw new Error("Bu tarayıcıda Web Bluetooth yok. Chrome kullanın.");
    }
    const silentUsb = await this.connectUsbSilent();
    if (silentUsb) return silentUsb;
    const silentBt = await this.connectBluetoothSilent();
    if (silentBt) return silentBt;
    await this.dropClient();
    const client = new NiimbotBluetoothClient();
    const info = await client.connect();
    return this.armClient(client, "bluetooth", info.deviceName ?? "B1");
  }

  async connectUsbFromClick() {
    const serial = this.serialApi();
    if (!serial) {
      throw new Error("Bu tarayıcıda USB (Web Serial) yok. Chrome kullanın.");
    }
    const silent = await this.connectUsbSilent();
    if (silent) return silent;
    await this.dropClient();
    const client = new NiimbotSerialClient();
    const info = await client.connect();
    return this.armClient(client, "usb", info.deviceName ?? "B1 USB");
  }

  async maintainLink() {
    if (this.printing || this.watchBusy) return this.name;
    this.watchBusy = true;
    try {
      const serial = this.serialApi();
      const ports = serial ? await serial.getPorts() : [];
      if (ports[0]) {
        return await this.connectUsbSilent();
      }
      if (this.link === "usb") {
        await this.dropClient();
        this.notify();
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
    } catch {
      /* ignore */
    }
    const serial = this.serialApi();
    serial?.addEventListener("connect", this.onSerialConnect);
    serial?.addEventListener("disconnect", this.onSerialDisconnect);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("focus", this.onWindowFocus);
    window.addEventListener("pageshow", this.onPageShow);
    this.watchTimer = window.setInterval(() => {
      if (this.printing) return;
      if (this.isConnected()) {
        if (this.client) this.hardenClient(this.client);
        return;
      }
      if (this.wantsKeepAlive()) void this.ensureConnected({ attempts: 2, gapMs: 400 });
      else void this.maintainLink();
    }, 1_800);
    void this.watchTimer;
    void this.ensureConnected({ attempts: 3, gapMs: 500 });
    void this.requestWakeLock();
  }

  private onSerialConnect = () => {
    void this.ensureConnected({ attempts: 3, gapMs: 300 });
  };

  private onSerialDisconnect = () => {
    this.scheduleReconnect(250);
  };

  private onVisibility = () => {
    if (document.visibilityState === "visible") {
      void this.requestWakeLock();
      this.scheduleReconnect(150);
    }
  };

  private onWindowFocus = () => {
    this.scheduleReconnect(150);
  };

  private onPageShow = () => {
    this.scheduleReconnect(150);
  };

  async tryResume() {
    this.startLinkWatch();
    return this.ensureConnected({ attempts: 4, gapMs: 500 });
  }

  async printTracking(tracking: string, productLine = ""): Promise<B1PrintOutcome> {
    if (!this.isConnected()) {
      await this.ensureConnected({ attempts: 6, gapMs: 500 });
    }
    const client = this.client;
    if (!client?.isConnected()) {
      return {
        ok: false,
        confirmed: false,
        waitPrinter: true,
        error: "B1 bağlı değil — otomatik yeniden bağlanılamadı. Kablo/Bluetooth’u kontrol et.",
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
    const canvas = createCargoLabelCanvas(tracking, productLine);
    const encoded = ImageEncoder.encodeCanvas(
      canvas,
      PageColorType.SingleColor,
      "top",
    );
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
    client.stopHeartbeat();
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
          error: "B1 bağlantısı koptu. B1’i bağla.",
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
      if (client.isConnected()) this.hardenClient(client);
      this.printing = false;
      if (!client.isConnected() && this.wantsKeepAlive()) this.scheduleReconnect(400);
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
