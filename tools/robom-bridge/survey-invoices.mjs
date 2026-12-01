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
    let val = m[2] ?? "";
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[m[1]]) process.env[m[1]] = val;
  }
}
loadEnvFile(".env.local");
loadEnvFile(".env");

const sellerId = process.env.TRENDYOL_SELLER_ID;
const token = Buffer.from(
  `${process.env.TRENDYOL_API_KEY}:${process.env.TRENDYOL_API_SECRET}`,
  "utf8",
).toString("base64");
const headers = {
  Authorization: `Basic ${token}`,
  "User-Agent": `${sellerId} - SelfIntegration`,
  storeFrontCode: process.env.TRENDYOL_STOREFRONT || "TR",
  Accept: "application/json",
};

const now = Date.now();
const start = now - 90 * 24 * 60 * 60 * 1000;
const statuses = [
  "Created",
  "Picking",
  "Invoiced",
  "Shipped",
  "Delivered",
  "UnDelivered",
  "Returned",
];
const counts = {};
const samples = [];
const pending = [];

for (const status of statuses) {
  const url =
    `https://apigw.trendyol.com/integration/order/sellers/${sellerId}/v2/orders` +
    `?status=${encodeURIComponent(status)}&startDate=${start}&endDate=${now}` +
    `&orderByField=CreatedDate&orderByDirection=DESC&size=50&page=0`;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) {
    counts[status] = { http: res.status };
    continue;
  }
  const json = await res.json();
  const content = Array.isArray(json.content) ? json.content : [];
  const inv = {};
  for (const row of content) {
    const k = String(row.invoiceStatus ?? "(null)");
    inv[k] = (inv[k] || 0) + 1;
    const invoiceStatus = String(row.invoiceStatus ?? "").trim();
    if (!invoiceStatus || invoiceStatus.toLowerCase() === "notinvoiced") {
      pending.push({
        status: row.status,
        invoiceStatus: invoiceStatus || null,
        orderNumber: String(row.orderNumber ?? ""),
        buyer: [row.customerFirstName, row.customerLastName].filter(Boolean).join(" "),
        totalPrice: row.totalPrice ?? null,
        packageId: String(row.shipmentPackageId ?? row.id ?? ""),
        orderDate: row.orderDate || row.createdDate || null,
      });
    }
  }
  counts[status] = { n: content.length, invoiceStatus: inv };
  for (const row of content.slice(0, 2)) {
    samples.push({
      status: row.status,
      invoiceStatus: row.invoiceStatus ?? null,
      orderNumber: row.orderNumber,
      buyer: [row.customerFirstName, row.customerLastName].filter(Boolean).join(" "),
      totalPrice: row.totalPrice ?? null,
    });
  }
}

pending.sort((a, b) => (Number(a.orderDate) || 0) - (Number(b.orderDate) || 0));
console.log(
  JSON.stringify(
    {
      counts,
      pendingCount: pending.length,
      pick: pending[0] ?? null,
      samples,
    },
    null,
    2,
  ),
);
