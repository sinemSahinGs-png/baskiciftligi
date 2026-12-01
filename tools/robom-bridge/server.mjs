/**
 * Local Robom Playwright bridge — bind 127.0.0.1 only.
 *
 * npm run robom:bridge
 * Then open session: POST /session/open  (headed Chromium + persistent profile)
 * Login yourself in that window. First invoice test: POST /drafts/preview only.
 */
import http from "node:http";

import { approveDraft, previewDraft, probeUi, scanDraftCandidates } from "./flow.mjs";
import { closeBrowser, getStatus, openLoginWindow } from "./session.mjs";

const HOST = "127.0.0.1";
const PORT = Number(process.env.ROBOM_BRIDGE_PORT || 47821);

function send(res, status, body) {
  const json = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(json);
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const err = new Error("Geçersiz JSON");
    err.code = "BAD_JSON";
    throw err;
  }
}

function mapError(error) {
  const code = error?.code || "ERROR";
  return {
    ok: false,
    code,
    message: error instanceof Error ? error.message : String(error),
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const method = req.method || "GET";

  try {
    if (method === "GET" && url.pathname === "/health") {
      const status = await getStatus();
      return send(res, 200, {
        ok: true,
        service: "robom-bridge",
        allowApprove: process.env.ROBOM_BRIDGE_ALLOW_APPROVE === "1",
        allowOrder: process.env.ROBOM_BRIDGE_ALLOW_ORDER || null,
        lastApprove: globalThis.__robomLastApprove ?? null,
        status,
      });
    }

    if (method === "GET" && url.pathname === "/session/status") {
      return send(res, 200, await getStatus());
    }

    if (method === "POST" && url.pathname === "/session/open") {
      const status = await openLoginWindow();
      return send(res, 200, { ok: true, ...status });
    }

    if (method === "POST" && url.pathname === "/session/close") {
      await closeBrowser();
      return send(res, 200, { ok: true, message: "Tarayıcı kapatıldı." });
    }

    if (method === "POST" && url.pathname === "/session/focus") {
      const { getPage } = await import("./session.mjs");
      const page = getPage();
      if (!page || page.isClosed()) {
        return send(res, 409, { ok: false, message: "Açık sayfa yok." });
      }
      await page.bringToFront();
      return send(res, 200, await getStatus());
    }

    if (method === "POST" && url.pathname === "/ui/probe") {
      const probe = await probeUi();
      return send(res, 200, probe);
    }

    if (method === "POST" && url.pathname === "/drafts/scan") {
      const scan = await scanDraftCandidates();
      return send(res, 200, scan);
    }

    if (method === "POST" && url.pathname === "/drafts/preview") {
      const body = await readJson(req);
      const result = await previewDraft({
        orderNumber: body.orderNumber,
        buyerName: body.buyerName,
        amountTry: body.amountTry ?? null,
      });
      return send(res, result.ok || result.code === "ALREADY_ISSUED" ? 200 : 409, result);
    }

    if (method === "POST" && url.pathname === "/drafts/approve") {
      const body = await readJson(req);
      const result = await approveDraft({
        orderNumber: body.orderNumber,
        buyerName: body.buyerName,
        amountTry: body.amountTry ?? null,
        confirm: Boolean(body.confirm),
      });
      globalThis.__robomLastApprove = {
        at: new Date().toISOString(),
        ...result,
      };
      return send(res, result.ok ? 200 : 409, result);
    }

    return send(res, 404, { ok: false, message: "Bulunamadı." });
  } catch (error) {
    const mapped = mapError(error);
    const status =
      mapped.code === "CAPTCHA" ||
      mapped.code === "NOT_LOGGED_IN" ||
      mapped.code === "SESSION_CLOSED"
        ? 401
        : 500;
    return send(res, status, mapped);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[robom-bridge] http://${HOST}:${PORT}`);
  console.log(`[robom-bridge] ALLOW_APPROVE=${process.env.ROBOM_BRIDGE_ALLOW_APPROVE === "1" ? "1" : "0"}`);
  console.log("[robom-bridge] POST /session/open → giriş için Chromium açılır");
});

process.on("SIGINT", async () => {
  await closeBrowser().catch(() => undefined);
  process.exit(0);
});
