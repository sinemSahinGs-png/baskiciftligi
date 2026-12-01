/**
 * Standalone: load oldest NotInvoiced Trendyol order for preview test.
 * Does not import Next server-only modules.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function loadEnvFile(file) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return;
  for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2] ?? "";
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

const sellerId = process.env.TRENDYOL_SELLER_ID;
const apiKey = process.env.TRENDYOL_API_KEY;
const apiSecret = process.env.TRENDYOL_API_SECRET;
if (!sellerId || !apiKey || !apiSecret) {
  console.error(JSON.stringify({ error: "Trendyol env eksik" }));
  process.exit(1);
}

const token = Buffer.from(`${apiKey}:${apiSecret}`, "utf8").toString("base64");
const headers = {
  Authorization: `Basic ${token}`,
  "User-Agent": `${sellerId} - SelfIntegration`,
  storeFrontCode: process.env.TRENDYOL_STOREFRONT || "TR",
  Accept: "application/json",
};

const now = Date.now();
const start = now - 45 * 24 * 60 * 60 * 1000;
const statuses = ["Picking", "Shipped", "Delivered", "Invoiced"];

async function fetchStatus(status) {
  const url =
    `https://apigw.trendyol.com/integration/order/sellers/${sellerId}/v2/orders` +
    `?status=${encodeURIComponent(status)}&startDate=${start}&endDate=${now}` +
    `&orderByField=CreatedDate&orderByDirection=ASC&size=50&page=0`;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) return [];
  const json = await res.json();
  return Array.isArray(json.content) ? json.content : [];
}

const bags = await Promise.all(statuses.map((s) => fetchStatus(s).catch(() => [])));
const seen = new Set();
const rows = [];
for (const bag of bags) {
  for (const row of bag) {
    const packageId = String(row.shipmentPackageId ?? row.id ?? "");
    const orderNumber = String(row.orderNumber ?? "").trim();
    if (!packageId || !orderNumber || seen.has(packageId)) continue;
    seen.add(packageId);
    const invoiceStatus = String(row.invoiceStatus ?? "").trim() || null;
    if (["Cancelled", "UnSupplied"].includes(String(row.status ?? ""))) continue;
    const buyer =
      [row.customerFirstName, row.customerLastName].filter(Boolean).join(" ").trim() ||
      row.shipmentAddress?.fullName ||
      "";
    const amount =
      typeof row.totalPrice === "number"
        ? row.totalPrice
        : typeof row.packageTotalPrice === "number"
          ? row.packageTotalPrice
          : null;
    rows.push({
      packageId,
      orderNumber,
      buyerName: buyer || "Alıcı yok",
      amountTry: amount,
      orderDate: row.orderDate
        ? new Date(row.orderDate).toISOString()
        : row.createdDate
          ? new Date(row.createdDate).toISOString()
          : "",
      trendyolStatus: String(row.status ?? ""),
      invoiceStatus,
    });
  }
}

const byInv = {};
for (const r of rows) {
  const k = r.invoiceStatus || "(null)";
  byInv[k] = (byInv[k] || 0) + 1;
}

const pending = rows
  .filter((r) => {
    const inv = (r.invoiceStatus || "").toLowerCase();
    return !inv || inv === "notinvoiced";
  })
  .sort((a, b) => (Date.parse(a.orderDate) || 0) - (Date.parse(b.orderDate) || 0));

const anyDraftish = rows
  .filter((r) => (r.invoiceStatus || "").toLowerCase() !== "invoiced")
  .sort((a, b) => (Date.parse(a.orderDate) || 0) - (Date.parse(b.orderDate) || 0));

console.log(
  JSON.stringify(
    {
      total: rows.length,
      byInvoiceStatus: byInv,
      kesilmemis: pending.length,
      notFullyInvoiced: anyDraftish.length,
      pick: pending[0] ?? anyDraftish[0] ?? null,
      samplePending: pending.slice(0, 5),
      sampleNotInvoicedYet: anyDraftish.slice(0, 8),
    },
    null,
    2,
  ),
);
