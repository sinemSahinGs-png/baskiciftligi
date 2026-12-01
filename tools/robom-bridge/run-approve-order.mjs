/** One-order live approve window. Usage: node tools/robom-bridge/run-approve-order.mjs 11892982217 */
const order = String(process.argv[2] || "").replace(/\s+/g, "").trim();
if (!order) {
  console.error("Sipariş numarası gerekli.");
  process.exit(1);
}
process.env.ROBOM_BRIDGE_ALLOW_APPROVE = "1";
process.env.ROBOM_BRIDGE_ALLOW_ORDER = order;
console.log(`[robom-bridge] tek sipariş onay modu: ${order}`);
await import("./server.mjs");
