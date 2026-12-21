#!/usr/bin/env node
import { VERSION, feedPreview, sellerQualityPreview, routes, quote, PAID_ROUTES } from "../src/feed.js";
import { serveStdio } from "../src/mcp.js";

const HELP = [
  "xrpl-intel-mcp " + VERSION + " - read-only CLI + MCP server for the ASM XRPL Intelligence Feed",
  "",
  "Usage:",
  "  xrpl-intel-mcp preview [--json]            Free preview: top XRPL AMM pools by TVL + paid route prices",
  "  xrpl-intel-mcp seller-quality [--json]     Free x402 seller-quality methodology",
  "  xrpl-intel-mcp routes [--json] [--no-live] List free + paid routes, with live 402 price quotes",
  "  xrpl-intel-mcp quote <route> [--rail base|xrpl] [--json]",
  "                                             Read one paid route's live x402 payment requirements (unpaid)",
  "  xrpl-intel-mcp --mcp                       Run as a stdio MCP server",
  "",
  "Routes: " + PAID_ROUTES.map((r) => r.id).join(", ") + " (prefix xrpl: for the XRP rail only)",
  "",
  "No API key, no wallet. Only plain GET requests are sent; nothing is ever paid or signed.",
  "Env: XRPL_INTEL_BASE_URL overrides https://api.agentic-swarm-marketplace.com",
  "",
].join("\n");

function fmtUsd(n) { return n === null || n === undefined ? "?" : "$" + Number(n).toFixed(3); }

function printPreview(r) {
  const d = r.data || {};
  console.log("ASM XRPL Intelligence Feed - free preview");
  console.log("XRP/USD reference: " + d.xrp_usd_ref + " (" + d.xrp_usd_ref_source + ")");
  console.log("Top AMM pools by estimated TVL:");
  for (const p of d.top_pools || []) console.log("  #" + p.rank + " " + String(p.pair).padEnd(12) + " $" + Number(p.tvl_usd_est).toLocaleString("en-US"));
  console.log("Paid routes:");
  for (const s of d.paid_skus || []) console.log("  " + String(s.path).padEnd(30) + " $" + Number(s.price_usd).toFixed(3) + "  (~" + s.price_drops + " drops XRP)");
  console.log("Updated: " + d.timestamp);
  if (d.disclaimer) console.log(d.disclaimer);
}

function printSQ(r) {
  const d = r.data || {};
  console.log("x402 seller quality - free methodology preview (full score: " + d.paid_endpoint + ", $" + d.price_usd + ")");
  console.log(d.what_it_does);
  console.log("Checks:");
  for (const c of d.checks || []) console.log("  - " + c);
  console.log("Verdicts:");
  for (const [k, v] of Object.entries(d.verdicts || {})) console.log("  " + k + ": " + v);
  console.log("Not measured: " + (d.not_measured || []).join(", "));
  if (d.disclaimer) console.log(d.disclaimer);
}

function printQuoteLine(q) {
  if (!q.quoted) return "    " + q.rail + ": HTTP " + q.status + (q.error ? " " + q.error : "") + (q.response && q.response.error ? " " + q.response.error : "");
  const a = (q.accepts || [])[0] || {};
  const amt = a.network === "eip155:8453" ? a.amount + " atomic USDC (" + fmtUsd(a.price_usd) + ")" : a.amount + " drops (" + a.amount_xrp + " XRP, " + fmtUsd(a.price_usd) + ")";
  return "    " + q.rail + ": HTTP 402, x402 v" + q.x402Version + ", " + a.scheme + " " + a.network + ", " + amt + ", payTo " + a.payTo;
}

function printRoutes(d) {
  console.log(d.service + " - " + d.base_url);
  console.log("Free:");
  for (const f of d.free) console.log("  " + f.path.padEnd(36) + f.summary);
  console.log("Paid:");
  for (const p of d.paid) {
    console.log("  " + p.id.padEnd(16) + "$" + p.list_price_usd.toFixed(3) + "  " + p.summary);
    console.log("    Base USDC: " + p.base_usdc);
    console.log("    XRPL XRP:  " + p.xrpl_xrp);
    for (const [k, v] of Object.entries(p.params)) console.log("    ?" + k + " = " + v);
  }
  if (d.live_quotes) {
    console.log("Live unpaid quotes:");
    for (const lq of d.live_quotes) { console.log("  " + lq.route); for (const q of lq.quotes) console.log(printQuoteLine(q)); }
  }
  console.log(d.note);
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv.filter((a) => a.startsWith("-")));
  const pos = argv.filter((a) => !a.startsWith("-"));
  const json = flags.has("--json");
  const railIdx = argv.indexOf("--rail");
  let rail;
  if (railIdx >= 0) { rail = argv[railIdx + 1]; const i = pos.indexOf(rail); if (i >= 0) pos.splice(i, 1); }

  if (flags.has("--mcp") || pos[0] === "mcp") return serveStdio();
  if (flags.has("--version") || flags.has("-v") || pos[0] === "version") { console.log(VERSION); return; }
  if (flags.has("--help") || flags.has("-h") || pos[0] === "help") { console.log(HELP); return; }
  if (!pos.length) {
    if (!process.stdin.isTTY) return serveStdio(); // MCP clients may launch with no args
    console.log(HELP); return;
  }
  const cmd = pos[0];
  const out = (o) => console.log(JSON.stringify(o, null, 2));
  if (cmd === "preview") {
    const r = await feedPreview();
    if (!r.ok) { console.error("preview failed: HTTP " + r.status + (r.error ? " " + r.error : "")); if (json) out(r); process.exitCode = 1; return; }
    json ? out(r.data) : printPreview(r); return;
  }
  if (cmd === "seller-quality") {
    const r = await sellerQualityPreview();
    if (!r.ok) { console.error("seller-quality preview failed: HTTP " + r.status + (r.error ? " " + r.error : "")); process.exitCode = 1; return; }
    json ? out(r.data) : printSQ(r); return;
  }
  if (cmd === "routes") {
    const d = await routes({ live: !flags.has("--no-live") });
    json ? out(d) : printRoutes(d); return;
  }
  if (cmd === "quote") {
    if (!pos[1]) { console.error("quote needs a route: " + PAID_ROUTES.map((r) => r.id).join(", ")); process.exitCode = 2; return; }
    if (rail && !["base", "xrpl"].includes(rail)) { console.error("--rail must be base or xrpl"); process.exitCode = 2; return; }
    const q = await quote(pos[1], rail);
    if (!q.ok && q.error) { console.error(q.error + " (known: " + q.known_routes.join(", ") + ")"); process.exitCode = 2; return; }
    if (json) out(q);
    else { console.log("Quote for " + q.route + " (list price $" + q.list_price_usd.toFixed(3) + ")"); for (const x of q.quotes) console.log(printQuoteLine(x)); console.log(q.note); }
    if (!q.ok) process.exitCode = 1;
    return;
  }
  console.error("Unknown command: " + cmd + "\n");
  console.error(HELP);
  process.exitCode = 2;
}

main().catch((e) => { console.error(String((e && e.stack) || e)); process.exit(1); });
