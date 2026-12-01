import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const orderNumber = String(process.argv[2] || "").trim();
if (!orderNumber) {
  console.log(JSON.stringify({ error: "orderNumber gerekli" }));
  process.exit(1);
}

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
const start = now - 14 * 24 * 60 * 60 * 1000;
const statuses = ["Picking", "Invoiced", "Shipped", "Delivered", "Created"];
const matches = [];

for (const status of statuses) {
  for (let page = 0; page < 3; page += 1) {
    const url =
      `https://apigw.trendyol.com/integration/order/sellers/${sellerId}/v2/orders` +
      `?status=${encodeURIComponent(status)}&startDate=${start}&endDate=${now}` +
      `&orderByField=CreatedDate&orderByDirection=DESC&size=200&page=${page}`;
    const res = await fetch(url, { headers, cache: "no-store" });
    if (!res.ok) break;
    const json = await res.json();
    const content = Array.isArray(json.content) ? json.content : [];
    for (const row of content) {
      if (String(row.orderNumber) !== orderNumber) continue;
      matches.push({
        packageId: String(row.shipmentPackageId ?? row.id ?? ""),
        status: row.status ?? null,
        invoiceStatus: row.invoiceStatus ?? null,
        invoiceLink: row.invoiceLink ?? null,
      });
    }
    const totalPages = Number(json.totalPages);
    if (!Number.isFinite(totalPages) || page + 1 >= totalPages) break;
  }
}

const uploaded = matches.some((m) => String(m.invoiceStatus).toLowerCase() === "invoiced");
console.log(
  JSON.stringify(
    {
      orderNumber,
      found: matches.length > 0,
      trendyolUploadStatus: !matches.length
        ? "Durum doğrulanamadı"
        : uploaded
          ? "Yüklendi"
          : matches.some((m) => String(m.invoiceStatus).toLowerCase() === "received")
            ? "Yükleme bekliyor"
            : `Kesilmedi / ${matches.map((m) => m.invoiceStatus || "null").join(",")}`,
      packages: matches,
    },
    null,
    2,
  ),
);
