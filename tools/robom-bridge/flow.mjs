import { APPROVE, NAV, SEARCH } from "./selectors.mjs";
import { getPage, requireLoggedInPage, statusFromPage } from "./session.mjs";

function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("tr");
}

function normalizeOrder(value) {
  return String(value ?? "").replace(/\s+/g, "").trim();
}

function parseMoney(text) {
  const raw = String(text ?? "").replace(/[^\d,.-]/g, "");
  if (!raw) return null;
  // TR: 1.234,56 or plain 1234.56
  let cleaned = raw;
  if (cleaned.includes(",") && cleaned.includes(".")) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (cleaned.includes(",")) {
    cleaned = cleaned.replace(",", ".");
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function amountsClose(a, b, tol = 0.05) {
  if (a == null || b == null) return a == null && b == null;
  return Math.abs(a - b) <= tol;
}

function buyerClose(a, b) {
  const left = normalizeText(a);
  const right = normalizeText(b);
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

async function clickFirstVisible(page, selectors) {
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if ((await loc.count().catch(() => 0)) === 0) continue;
    if (!(await loc.isVisible().catch(() => false))) continue;
    await loc.click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    return true;
  }
  return false;
}

async function dismissBlockingModals(page) {
  // Subscription / onboarding overlays hide the order cards from body text.
  for (let i = 0; i < 2; i += 1) {
    const blocked = await page
      .locator("text=/Abonelik tercihlerini|Devam etmeden önce abonelik/i")
      .first()
      .isVisible()
      .catch(() => false);
    if (!blocked) break;
    await page.keyboard.press("Escape").catch(() => undefined);
    await clickFirstVisible(page, [
      'button:has-text("Kapat")',
      'button:has-text("Vazgeç")',
      'button:has-text("Daha sonra")',
      'button:has-text("Şimdi değil")',
      '[aria-label*="close" i]',
      '[aria-label*="kapat" i]',
      'button:has-text("×")',
    ]);
    await page.waitForTimeout(500);
  }
}

async function navigateTowardDrafts(page) {
  // Confirmed live route after login probe.
  // Do not click generic "Taslak" text — it can leave the order board.
  await page.goto("https://app.robom.com/e-commerce/orders/", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForTimeout(1400);
  await dismissBlockingModals(page);
  // Fallback nav if direct route fails
  if (!/e-commerce\/orders/i.test(page.url())) {
    await clickFirstVisible(page, NAV.ecommerce);
    await clickFirstVisible(page, [
      'a[href="/e-commerce/orders/"]',
      'a:has-text("Siparişler")',
    ]);
    await clickFirstVisible(page, NAV.trendyol);
    await page.waitForTimeout(800);
    await dismissBlockingModals(page);
  }
  // Wait until at least one TY card is present (or timeout softly).
  await page
    .getByText(/TY\s*#?\s*\d{8,}/)
    .first()
    .waitFor({ state: "visible", timeout: 8000 })
    .catch(() => undefined);
}

async function trySearch(page, orderNumber) {
  for (const sel of SEARCH) {
    const input = page.locator(sel).first();
    if ((await input.count().catch(() => 0)) === 0) continue;
    if (!(await input.isVisible().catch(() => false))) continue;
    await input.fill("");
    await input.fill(orderNumber);
    await input.press("Enter").catch(() => undefined);
    await page.waitForTimeout(900);
    return true;
  }
  return false;
}

/**
 * Collect candidate rows that mention the order number.
 * Returns structured matches for ambiguity checks.
 */
async function findOrderCandidates(page, orderNumber) {
  const order = normalizeOrder(orderNumber);
  const body = page.locator("body");
  await body.waitFor({ state: "visible" });

  /** @type {Array<{ text: string; index: number; handleSelector: string; handleIndex: number }>} */
  const hits = [];

  // Robom cards often expose "TY #1189..." — climb to the card that includes ₺.
  const tyLabel = page.getByText(new RegExp(`TY\\s*#?\\s*${order}`), { exact: false });
  const tyCount = Math.min(await tyLabel.count().catch(() => 0), 10);
  for (let i = 0; i < tyCount; i += 1) {
    const el = tyLabel.nth(i);
    const text = await el
      .evaluate((node) => {
        let cur = node;
        let best = (node.innerText || "").replace(/\s+/g, " ").trim();
        for (let depth = 0; depth < 12 && cur; depth += 1) {
          const t = (cur.innerText || "").replace(/\s+/g, " ").trim();
          if (
            t.includes("₺") &&
            /Resmileştir|Taslak|Raporlanacak|Kesildi/i.test(t) &&
            t.length < 900
          ) {
            best = t;
            break;
          }
          if (t.includes("₺") && t.length > best.length && t.length < 900) {
            best = t;
          }
          cur = cur.parentElement;
        }
        return best;
      })
      .catch(async () => ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim());
    hits.push({ text: text || `TY #${order}`, index: hits.length, handleSelector: "ty", handleIndex: i });
  }

  // Prefer table/list rows
  const rowSelectors = [
    "table tbody tr",
    "[role='row']",
    ".MuiTableRow-root",
    "[class*='row' i]",
    "li",
  ];

  for (const sel of rowSelectors) {
    const rows = page.locator(sel);
    const count = Math.min(await rows.count().catch(() => 0), 80);
    for (let i = 0; i < count; i += 1) {
      const row = rows.nth(i);
      const text = ((await row.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      if (!normalizeOrder(text).includes(order) && !text.includes(orderNumber)) continue;
      hits.push({ text, index: hits.length, handleSelector: sel, handleIndex: i });
    }
    if (hits.length > tyCount) break;
  }

  if (!hits.length) {
    // Fallback: any element containing the order number
    const loose = page.getByText(orderNumber, { exact: false });
    const looseCount = Math.min(await loose.count().catch(() => 0), 20);
    for (let i = 0; i < looseCount; i += 1) {
      const el = loose.nth(i);
      const text = ((await el.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      hits.push({ text, index: hits.length, handleSelector: "text", handleIndex: i });
    }
  }

  // Card text often lives in nested nodes; body regex recovers buyer + ₺ amount.
  const bodyText = ((await page.locator("body").innerText().catch(() => "")) || "")
    .replace(/\s+/g, " ")
    .trim();
  const bodyCard = parseTyCard(bodyText, order);
  if (bodyCard) {
    const already = hits.some(
      (hit) => hit.text.includes(order) && /₺/.test(hit.text) && hit.text.includes(bodyCard.amountTry != null ? "₺" : "\0"),
    );
    if (!already || !hits.some((hit) => /₺/.test(hit.text))) {
      hits.unshift({
        text: bodyCard.text,
        index: 0,
        handleSelector: "text",
        handleIndex: 0,
      });
      // reindex
      for (let i = 0; i < hits.length; i += 1) hits[i].index = i;
    } else {
      // Enrich short TY-only hits with full card text
      for (const hit of hits) {
        if (hit.text.includes(order) && !/₺/.test(hit.text)) {
          hit.text = bodyCard.text;
        }
      }
    }
  }

  return hits;
}

function parseTyCard(text, orderNumber) {
  const order = normalizeOrder(orderNumber);
  if (!order || !text) return null;
  const cardRe = new RegExp(
    `TY\\s*#?\\s*${order}\\s+([^₺]{0,140}?)\\s*₺\\s*([\\d.,]+)\\s+(Resmileştirilmedi|Raporlanacak|Taslak|Kesildi|Resmileştirildi)`,
    "i",
  );
  const m = String(text).match(cardRe);
  if (!m) return null;
  const meta = m[1].replace(/\s+/g, " ").trim();
  const buyerName = meta
    .replace(
      /^(İşleme Alındı|Hazırlanıyor|Kargoda|Teslim Edildi|İptal|Onay Bekliyor)\s+/i,
      "",
    )
    .replace(/\d{2}\.\d{2}\.\d{4}.*$/, "")
    .trim();
  return {
    text: m[0].replace(/\s+/g, " ").trim(),
    buyerName: buyerName || null,
    amountTry: parseMoney(m[2]),
    statusLabel: m[3],
  };
}

function extractFields(rowText, fallback) {
  const card = parseTyCard(rowText, fallback.orderNumber);
  // Prefer explicit TRY amounts (₺189,24) — avoid dates like 01.12.2026.
  const moneyMatch =
    rowText.match(/₺\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/) ||
    rowText.match(/(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})\s*(?:₺|TL)/i);
  const amountTry =
    card?.amountTry ?? parseMoney(moneyMatch?.[1]) ?? fallback.amountTry ?? null;
  // Buyer: card meta first, then heuristic — words before amount / after order
  let buyerName = card?.buyerName || fallback.buyerName || "";
  if (!buyerName) {
    const parts = rowText.split(/\s{2,}|\n|\|/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const candidate = parts.find(
        (p) =>
          !normalizeOrder(p).includes(normalizeOrder(fallback.orderNumber)) &&
          !/\d+[.,]\d{2}/.test(p) &&
          p.length > 2 &&
          /[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(p),
      );
      if (candidate) buyerName = candidate;
    }
  }
  const alreadyIssued =
    (/kesildi|resmileşti|faturalandı|gönderildi|yüklendi|resmileştirildi/i.test(rowText) &&
      !/taslak|onay bekliyor|resmileştirilmedi/i.test(rowText)) ||
    /^(Kesildi|Resmileştirildi)$/i.test(card?.statusLabel || "");
  const invoiceNumberMatch = rowText.match(
    /(?:fatura\s*(?:no|numarası)?[:\s]*)([A-Z0-9]{3}\d{4,}|[A-Z]{2,}\d{10,})/i,
  );
  return {
    buyerName,
    amountTry,
    alreadyIssued,
    invoiceNumber: invoiceNumberMatch?.[1] ?? null,
    statusHint: alreadyIssued
      ? "kesildi"
      : /taslak|onay|resmileştirilmedi/i.test(rowText)
        ? "taslak"
        : "bilinmiyor",
  };
}

async function openCandidate(page, candidate, orderNumber) {
  if (candidate.handleSelector === "ty") {
    await page
      .getByText(new RegExp(`TY\\s*#?\\s*${normalizeOrder(orderNumber)}`), { exact: false })
      .nth(candidate.handleIndex)
      .click({ timeout: 8000 });
  } else if (candidate.handleSelector === "text") {
    await page.getByText(orderNumber, { exact: false }).nth(candidate.handleIndex).click({ timeout: 8000 });
  } else {
    await page.locator(candidate.handleSelector).nth(candidate.handleIndex).click({ timeout: 8000 });
  }
  await page.waitForTimeout(1000);
}

async function readDetailPanel(page, fallback, preferredText = "") {
  let panelText = "";
  const detailRoots = [
    page.locator("text=Sipariş Detayı").locator("xpath=ancestor::*[contains(., 'TY') or contains(., '₺')][1]"),
    page.locator('[class*="detail" i]').first(),
    page.locator('[class*="Drawer" i]').first(),
    page.locator('[class*="aside" i]').first(),
  ];
  for (const root of detailRoots) {
    if ((await root.count().catch(() => 0)) === 0) continue;
    const text = ((await root.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    if (text && normalizeOrder(text).includes(normalizeOrder(fallback.orderNumber))) {
      panelText = text.slice(0, 8000);
      break;
    }
  }
  if (!panelText && preferredText) {
    panelText = preferredText.slice(0, 8000);
  }
  if (!panelText) {
    panelText = ((await page.locator("body").innerText().catch(() => "")) || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 8000);
  }
  const fields = extractFields(panelText, fallback);
  const approveVisible = await (async () => {
    for (const sel of APPROVE) {
      const btn = page.locator(sel).first();
      if ((await btn.count()) > 0 && (await btn.isVisible().catch(() => false))) return true;
    }
    return false;
  })();
  return { ...fields, panelText, approveVisible };
}

/**
 * Scan Robom e-commerce orders for draft / pending invoice rows (read-only).
 */
export async function scanDraftCandidates() {
  const page = await requireLoggedInPage();
  await navigateTowardDrafts(page);
  await page.waitForTimeout(1500);

  const filtersTried = [];
  for (const label of ["Taslak", "Onay Bekleyen", "Bekleyen", "Fatura Kesilmedi"]) {
    const clicked = await clickFirstVisible(page, [
      `button:has-text("${label}")`,
      `a:has-text("${label}")`,
      `text=${label}`,
    ]);
    if (clicked) {
      filtersTried.push(label);
      await page.waitForTimeout(800);
    }
  }

  const rowSelectors = ["table tbody tr", "[role='row']", ".MuiTableRow-root"];
  /** @type {Array<{ text: string; orderNumber: string | null; amountTry: number | null; looksDraft: boolean }>} */
  const rows = [];
  for (const sel of rowSelectors) {
    const loc = page.locator(sel);
    const count = Math.min(await loc.count().catch(() => 0), 40);
    for (let i = 0; i < count; i += 1) {
      const text = ((await loc.nth(i).innerText().catch(() => "")) || "")
        .replace(/\s+/g, " ")
        .trim();
      if (!text || text.length < 8) continue;
      const orderMatch = text.match(/\b(\d{8,})\b/);
      const amountTry = parseMoney(text.match(/(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+[.,]\d{2})/)?.[1]);
      const looksDraft = /taslak|onay|bekliyor|kesilmedi|kesilecek/i.test(text);
      rows.push({
        text: text.slice(0, 280),
        orderNumber: orderMatch?.[1] ?? null,
        amountTry,
        looksDraft,
      });
    }
    if (rows.length) break;
  }

  const bodyText = ((await page.locator("body").innerText().catch(() => "")) || "")
    .replace(/\s+/g, " ")
    .trim();
  const bodySnippet = bodyText.slice(0, 1600);

  // Card layout: "TY #11892982217 İşleme Alındı Gülşah Altınsuyu ... ₺189,24 Resmileştirilmedi"
  const cardRe =
    /TY\s*#?\s*(\d{8,})\s+([^₺]{0,80}?)\s*₺\s*([\d.,]+)\s+(Resmileştirilmedi|Raporlanacak|Taslak|Kesildi|Resmileştirildi)/gi;
  /** @type {Array<{ orderNumber: string; meta: string; amountTry: number | null; statusLabel: string; looksDraft: boolean }>} */
  const parsed = [];
  let m;
  while ((m = cardRe.exec(bodyText)) !== null) {
    const statusLabel = m[4];
    parsed.push({
      orderNumber: m[1],
      meta: m[2].replace(/\s+/g, " ").trim(),
      amountTry: parseMoney(m[3]),
      statusLabel,
      looksDraft: /resmileştirilmedi|taslak|raporlanacak/i.test(statusLabel),
    });
  }

  return {
    ok: true,
    url: page.url(),
    filtersTried,
    rowCount: rows.length || parsed.length,
    draftish: [
      ...parsed.filter((r) => r.looksDraft),
      ...rows.filter((r) => r.looksDraft || r.orderNumber),
    ],
    rows: rows.slice(0, 15),
    parsed: parsed.slice(0, 20),
    bodySnippet,
  };
}

/**
 * Probe DOM map for selector refinement (no mutations).
 */
export async function probeUi() {
  const page = await requireLoggedInPage();
  const status = await statusFromPage(page);
  const links = await page.locator("a,button").evaluateAll((els) =>
    els
      .slice(0, 120)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80),
        href: el.getAttribute("href"),
      }))
      .filter((row) => row.text.length > 0),
  );
  return {
    ok: true,
    status,
    url: page.url(),
    title: await page.title(),
    navSample: links.filter((row) =>
      /e-?ticaret|sipariş|fatura|taslak|trendyol|onay/i.test(row.text),
    ),
    linkCount: links.length,
  };
}

export async function previewDraft(input) {
  const orderNumber = normalizeOrder(input.orderNumber);
  if (!orderNumber) {
    return {
      ok: false,
      code: "INVALID",
      message: "Sipariş numarası gerekli.",
      draft: null,
    };
  }

  const page = await requireLoggedInPage();
  await navigateTowardDrafts(page);

  const readBodyCard = async () => {
    const bodyText = ((await page.locator("body").innerText().catch(() => "")) || "")
      .replace(/\s+/g, " ")
      .trim();
    return { bodyText, bodyCard: parseTyCard(bodyText, orderNumber) };
  };

  let { bodyText, bodyCard } = await readBodyCard();
  let candidates = await findOrderCandidates(page, orderNumber);
  if (bodyCard && !candidates.some((c) => /₺/.test(c.text))) {
    candidates = [
      {
        text: bodyCard.text,
        index: 0,
        handleSelector: "text",
        handleIndex: 0,
      },
      ...candidates,
    ];
  }
  if (!candidates.length && !bodyCard) {
    // Only search if the order is not already on the first page.
    await trySearch(page, orderNumber);
    ({ bodyText, bodyCard } = await readBodyCard());
    candidates = await findOrderCandidates(page, orderNumber);
    if (bodyCard) {
      candidates = [
        {
          text: bodyCard.text,
          index: 0,
          handleSelector: "text",
          handleIndex: 0,
        },
        ...candidates,
      ];
    }
  }
  if (!candidates.length && bodyCard) {
    candidates = [
      {
        text: bodyCard.text,
        index: 0,
        handleSelector: "text",
        handleIndex: 0,
      },
    ];
  }
  if (!candidates.length) {
    // Last resort: click any visible node that includes the raw order number.
    const direct = page.locator(`text=${orderNumber}`).first();
    if ((await direct.count().catch(() => 0)) > 0) {
      candidates = [
        {
          text: orderNumber,
          index: 0,
          handleSelector: "text",
          handleIndex: 0,
        },
      ];
    }
  }
  if (!candidates.length) {
    return {
      ok: false,
      code: "NOT_FOUND",
      message: `Robom’da ${orderNumber} için taslak / satır bulunamadı.`,
      draft: null,
      url: page.url(),
      bodySnippet: bodyText.slice(0, 400),
    };
  }

  // Prefer the richest card text for the same order (avoid TY-only + full-card ambiguity).
  const ranked = [...candidates].sort((a, b) => {
    const score = (text) =>
      (/₺/.test(text) ? 100 : 0) +
      (/Resmileştir|Taslak|Raporlanacak/i.test(text) ? 40 : 0) +
      Math.min(text.length, 400);
    return score(b.text) - score(a.text);
  });
  const best = ranked[0];
  const sameOrder = ranked.filter((c) => normalizeOrder(c.text).includes(orderNumber));
  const conflicting = sameOrder.filter((c) => {
    if (!best) return true;
    const left = normalizeText(c.text);
    const right = normalizeText(best.text);
    return !(left.includes(right) || right.includes(left) || left === right);
  });
  if (conflicting.length > 1) {
    const uniqueTexts = [...new Set(conflicting.map((c) => c.text.slice(0, 160)))];
    return {
      ok: false,
      code: "MATCH_AMBIGUOUS",
      message: `Birden fazla eşleşme (${uniqueTexts.length}). Tekrar onaylanmadı.`,
      candidates: uniqueTexts.slice(0, 5),
      draft: null,
      url: page.url(),
    };
  }

  const chosen = best || candidates[0];
  ({ bodyText, bodyCard } = await readBodyCard());
  const preferredText =
    (bodyCard?.text && bodyCard.text.length > (chosen.text?.length || 0)
      ? bodyCard.text
      : null) ||
    (chosen.text && /₺/.test(chosen.text) ? chosen.text : null) ||
    bodyCard?.text ||
    chosen.text;

  await openCandidate(page, chosen, orderNumber);
  const detail = await readDetailPanel(
    page,
    {
      orderNumber,
      buyerName: input.buyerName || bodyCard?.buyerName || "",
      amountTry: input.amountTry ?? bodyCard?.amountTry ?? null,
    },
    preferredText,
  );
  if (detail.amountTry == null && bodyCard?.amountTry != null) {
    detail.amountTry = bodyCard.amountTry;
  }
  if (!detail.buyerName && bodyCard?.buyerName) {
    detail.buyerName = bodyCard.buyerName;
  }

  const orderOk = normalizeOrder(detail.panelText).includes(orderNumber);
  const buyerOk = buyerClose(detail.buyerName, input.buyerName) || buyerClose(detail.panelText, input.buyerName);
  const amountOk =
    input.amountTry == null ||
    detail.amountTry == null ||
    amountsClose(detail.amountTry, input.amountTry);

  if (!orderOk) {
    return {
      ok: false,
      code: "MATCH_AMBIGUOUS",
      message: "Açılan kayıt sipariş numarasıyla eşleşmiyor.",
      draft: null,
      url: page.url(),
    };
  }

  if (input.buyerName && !buyerOk) {
    return {
      ok: false,
      code: "MATCH_AMBIGUOUS",
      message: `Alıcı eşleşmedi. OCTO: ${input.buyerName} · Robom: ${detail.buyerName || "okunamadı"}`,
      draft: null,
      comparison: { buyerOk, amountOk, orderOk },
      url: page.url(),
    };
  }

  if (input.amountTry != null && detail.amountTry != null && !amountOk) {
    return {
      ok: false,
      code: "MATCH_AMBIGUOUS",
      message: `Tutar eşleşmedi. OCTO: ${input.amountTry} · Robom: ${detail.amountTry}`,
      draft: null,
      comparison: { buyerOk, amountOk, orderOk },
      url: page.url(),
    };
  }

  if (detail.alreadyIssued || detail.invoiceNumber) {
    return {
      ok: true,
      code: "ALREADY_ISSUED",
      message: "Bu siparişte fatura zaten görünüyor — yeniden onaylanmayacak.",
      draft: {
        orderNumber,
        buyerName: detail.buyerName,
        amountTry: detail.amountTry,
        invoiceNumber: detail.invoiceNumber,
        status: "kesildi",
        approveVisible: false,
        alreadyIssued: true,
      },
      comparison: { buyerOk, amountOk, orderOk },
      url: page.url(),
    };
  }

  return {
    ok: true,
    code: "PREVIEW_READY",
    message: "Taslak bulundu. Önizleme hazır — henüz onaylanmadı.",
    draft: {
      orderNumber,
      buyerName: detail.buyerName || input.buyerName || null,
      amountTry: detail.amountTry ?? input.amountTry ?? null,
      invoiceNumber: null,
      status: "taslak",
      approveVisible: detail.approveVisible,
      alreadyIssued: false,
      rowText: chosen.text.slice(0, 240),
    },
    comparison: { buyerOk, amountOk, orderOk },
    url: page.url(),
  };
}

export async function approveDraft(input) {
  if (!input.confirm) {
    return {
      ok: false,
      code: "CONFIRM_REQUIRED",
      message: "Açık onay olmadan Robom onay düğmesine basılmaz.",
      draft: null,
    };
  }
  if (process.env.ROBOM_BRIDGE_ALLOW_APPROVE !== "1") {
    return {
      ok: false,
      code: "APPROVE_DISABLED",
      message:
        "Gerçek kesim kapalı. Açmak için köprüde ROBOM_BRIDGE_ALLOW_APPROVE=1 ve OCTO’da tek sipariş onayı gerekir.",
      draft: null,
    };
  }

  const allowedOrder = normalizeOrder(process.env.ROBOM_BRIDGE_ALLOW_ORDER || "");
  const orderNumber = normalizeOrder(input.orderNumber);
  if (allowedOrder && allowedOrder !== orderNumber) {
    return {
      ok: false,
      code: "ORDER_NOT_ALLOWED",
      message: `Bu oturumda yalnızca sipariş ${allowedOrder} için onay açık. İstenen: ${orderNumber || "yok"}.`,
      draft: null,
    };
  }

  const preview = await previewDraft(input);
  if (!preview.ok && preview.code !== "ALREADY_ISSUED") {
    return preview;
  }
  if (preview.code === "ALREADY_ISSUED" || preview.draft?.alreadyIssued) {
    return {
      ok: false,
      code: "ALREADY_ISSUED",
      message: preview.message,
      draft: preview.draft,
    };
  }
  if (!preview.draft?.approveVisible) {
    return {
      ok: false,
      code: "RESULT_UNCLEAR",
      message: "Onay düğmesi görünmüyor — duruldu. Elle kontrol edin.",
      draft: preview.draft,
      url: preview.url,
    };
  }

  const page = getPage();
  if (!page || page.isClosed()) {
    return {
      ok: false,
      code: "SESSION_CLOSED",
      message: "Oturum kapandı.",
      draft: null,
    };
  }

  // Click approve exactly once — never retry.
  let clicked = false;
  let clickedLabel = null;
  for (const sel of APPROVE) {
    const btn = page.locator(sel).first();
    if ((await btn.count()) === 0) continue;
    if (!(await btn.isVisible().catch(() => false))) continue;
    clickedLabel = ((await btn.innerText().catch(() => "")) || sel).replace(/\s+/g, " ").trim();
    await btn.click({ timeout: 8000 });
    clicked = true;
    break;
  }
  if (!clicked) {
    return {
      ok: false,
      code: "RESULT_UNCLEAR",
      message: "Onay düğmesine basılamadı — ikinci deneme yok.",
      draft: preview.draft,
      clickedOnce: false,
    };
  }

  await page.waitForTimeout(3500);
  const status = await statusFromPage(page);
  if (status.code === "CAPTCHA") {
    return {
      ok: false,
      code: "CAPTCHA",
      message: status.message,
      draft: preview.draft,
      clickedOnce: true,
      clickedLabel,
    };
  }

  // Re-read detail a few times without clicking again.
  let after = await readDetailPanel(
    page,
    {
      orderNumber: input.orderNumber,
      buyerName: input.buyerName,
      amountTry: input.amountTry,
    },
    preview.draft?.rowText || "",
  );
  for (let i = 0; i < 4; i += 1) {
    if (after.invoiceNumber || after.alreadyIssued) break;
    const body = ((await page.locator("body").innerText().catch(() => "")) || "").replace(/\s+/g, " ");
    if (/resmileştirildi|faturalandı|kesildi/i.test(body) && normalizeOrder(body).includes(orderNumber)) {
      after = {
        ...after,
        alreadyIssued: true,
        ...extractFields(body, {
          orderNumber,
          buyerName: input.buyerName,
          amountTry: input.amountTry,
        }),
      };
      break;
    }
    await page.waitForTimeout(1500);
    after = await readDetailPanel(
      page,
      {
        orderNumber: input.orderNumber,
        buyerName: input.buyerName,
        amountTry: input.amountTry,
      },
      preview.draft?.rowText || "",
    );
  }

  if (after.invoiceNumber || after.alreadyIssued) {
    return {
      ok: true,
      code: "ISSUED",
      message: "Fatura numarası göründü — Kesildi.",
      draft: {
        orderNumber,
        buyerName: after.buyerName || input.buyerName,
        amountTry: after.amountTry ?? input.amountTry,
        invoiceNumber: after.invoiceNumber,
        status: "kesildi",
        approveVisible: false,
        alreadyIssued: true,
      },
      clickedOnce: true,
      clickedLabel,
      url: page.url(),
    };
  }

  return {
    ok: false,
    code: "RESULT_UNCLEAR",
    message:
      "Onay bir kez tıklandı ancak fatura numarası / kesildi durumu doğrulanamadı — ikinci onay yok.",
    draft: {
      orderNumber,
      buyerName: after.buyerName || input.buyerName,
      amountTry: after.amountTry ?? input.amountTry,
      invoiceNumber: null,
      status: "belirsiz",
      approveVisible: after.approveVisible,
      alreadyIssued: false,
    },
    clickedOnce: true,
    clickedLabel,
    url: page.url(),
  };
}
