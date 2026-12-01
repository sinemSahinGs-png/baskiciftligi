import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

import { CAPTCHA, LOGIN } from "./selectors.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const PROFILE_DIR = path.join(ROOT, ".octo-data", "robom-playwright-profile");
const LOGIN_URL = "https://app.robom.com/login";
const APP_URL = "https://app.robom.com";

/** @type {import('playwright').BrowserContext | null} */
let context = null;
/** @type {import('playwright').Page | null} */
let page = null;
let lastError = null;

function ensureProfileDir() {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
}

export function getProfileDir() {
  return PROFILE_DIR;
}

export async function ensureBrowser(options = {}) {
  const headed = options.headed !== false;
  if (context && page && !page.isClosed()) {
    return { context, page };
  }
  ensureProfileDir();
  context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: !headed,
    channel: undefined,
    viewport: { width: 1440, height: 900 },
    locale: "tr-TR",
    args: ["--disable-blink-features=AutomationControlled"],
  });
  page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(20_000);
  return { context, page };
}

export async function openLoginWindow() {
  const { page: p } = await ensureBrowser({ headed: true });
  // Prefer app home so persistent cookies can restore the session.
  await p.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(800);
  let status = await statusFromPage(p);
  if (!status.loggedIn) {
    await p.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });
    status = await statusFromPage(p);
  }
  lastError = null;
  return status;
}

export async function closeBrowser() {
  if (context) {
    await context.close().catch(() => undefined);
  }
  context = null;
  page = null;
}

async function detectCaptcha(p) {
  for (const sel of CAPTCHA) {
    const hit = p.locator(sel).first();
    if ((await hit.count().catch(() => 0)) > 0 && (await hit.isVisible().catch(() => false))) {
      return true;
    }
  }
  const body = ((await p.locator("body").innerText().catch(() => "")) || "").toLocaleLowerCase("tr");
  return /captcha|ben robot değilim|doğrulama kodu/.test(body);
}

export async function statusFromPage(p = page) {
  if (!p || p.isClosed()) {
    return {
      ok: false,
      loggedIn: false,
      code: "SESSION_CLOSED",
      message: "Robom tarayıcı oturumu kapalı. Önce profili açın.",
      url: null,
      title: null,
      captcha: false,
      profileDir: PROFILE_DIR,
    };
  }
  const url = p.url();
  const title = await p.title().catch(() => "");
  const captcha = await detectCaptcha(p);
  if (captcha) {
    return {
      ok: false,
      loggedIn: false,
      code: "CAPTCHA",
      message: "CAPTCHA / doğrulama göründü — otomasyon durdu. Elle tamamlayın.",
      url,
      title,
      captcha: true,
      profileDir: PROFILE_DIR,
    };
  }
  const onLogin =
    /\/login/i.test(url) ||
    ((await p.locator(LOGIN.email).count().catch(() => 0)) > 0 &&
      (await p.locator(LOGIN.submit).count().catch(() => 0)) > 0);
  if (onLogin) {
    return {
      ok: true,
      loggedIn: false,
      code: "NOT_LOGGED_IN",
      message: "Robom giriş ekranı açık. Bu pencerede siz giriş yapın.",
      url,
      title,
      captcha: false,
      profileDir: PROFILE_DIR,
    };
  }
  return {
    ok: true,
    loggedIn: true,
    code: "READY",
    message: "Robom oturumu hazır.",
    url,
    title,
    captcha: false,
    profileDir: PROFILE_DIR,
  };
}

export async function getStatus() {
  try {
    if (!page || page.isClosed()) {
      return {
        ok: false,
        loggedIn: false,
        code: "SESSION_CLOSED",
        message: "Tarayıcı henüz açılmadı. /session/open çağırın.",
        url: null,
        title: null,
        captcha: false,
        profileDir: PROFILE_DIR,
        lastError,
      };
    }
    return { ...(await statusFromPage(page)), lastError };
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      loggedIn: false,
      code: "SESSION_CLOSED",
      message: lastError,
      url: null,
      title: null,
      captcha: false,
      profileDir: PROFILE_DIR,
      lastError,
    };
  }
}

export async function requireLoggedInPage() {
  const { page: p } = await ensureBrowser({ headed: true });
  const status = await statusFromPage(p);
  if (status.code === "CAPTCHA") {
    const err = new Error(status.message);
    err.code = "CAPTCHA";
    throw err;
  }
  if (!status.loggedIn) {
    if (!/app\.robom\.com/i.test(p.url())) {
      await p.goto(APP_URL, { waitUntil: "domcontentloaded" });
    }
    const again = await statusFromPage(p);
    if (again.code === "CAPTCHA") {
      const err = new Error(again.message);
      err.code = "CAPTCHA";
      throw err;
    }
    if (!again.loggedIn) {
      const err = new Error(again.message);
      err.code = again.code || "NOT_LOGGED_IN";
      throw err;
    }
    return p;
  }
  return p;
}

export function getPage() {
  return page;
}

export { APP_URL, LOGIN_URL };
