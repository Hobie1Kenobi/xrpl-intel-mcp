// Smoke test: live free previews, unpaid 402 inspection, and MCP stdio handshake.
// Read-only. Never sends a payment header.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "xrpl-intel-mcp.js");
let passed = 0, failed = 0;
function check(name, cond, detail = "") {
  if (cond) { passed++; console.log("PASS  " + name); }
  else { failed++; console.log("FAIL  " + name + (detail ? "  -> " + detail : "")); }
}
function cli(args) {
  const r = spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", timeout: 60000 });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch {}
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

// 1. Free preview endpoints
const p = cli(["preview", "--json"]);
check("CLI preview exits 0", p.code === 0, p.stderr);
check("preview schema asm.xrpl.preview.v1", p.json && p.json.schema === "asm.xrpl.preview.v1");
check("preview has live top_pools with pairs", p.json && Array.isArray(p.json.top_pools) && p.json.top_pools.length > 0 && typeof p.json.top_pools[0].pair === "string", JSON.stringify(p.json).slice(0, 200));
check("preview lists paid_skus with prices", p.json && Array.isArray(p.json.paid_skus) && p.json.paid_skus.every((s) => typeof s.price_usd === "number"));

const s = cli(["seller-quality", "--json"]);
check("CLI seller-quality exits 0", s.code === 0, s.stderr);
check("seller-quality preview schema", s.json && s.json.schema === "asm.x402.seller-quality-preview.v1");
check("seller-quality preview has checks + verdicts", s.json && Array.isArray(s.json.checks) && s.json.verdicts && "PASS" in s.json.verdicts);

// 2. Unpaid paid-route inspection
const expected = { "amm-pools": 0.025, depth: 0.035, "issuer-risk": 0.045, "seller-quality": 0.02 };
for (const [route, price] of Object.entries(expected)) {
  const q = cli(["quote", route, "--json"]);
  const ok = q.code === 0 && q.json && q.json.ok;
  check("quote " + route + " exits 0 and parsed", ok, q.stderr + (q.stdout || "").slice(0, 200));
  const qs = (q.json && q.json.quotes) || [];
  const base = qs.find((x) => x.rail.startsWith("Base"));
  const xrpl = qs.find((x) => x.rail.startsWith("XRPL"));
  check("quote " + route + " Base rail: 402, USDC on eip155:8453, $" + price, base && base.status === 402 && base.accepts && base.accepts[0].network === "eip155:8453" && Math.abs(base.accepts[0].price_usd - price) < 1e-9, JSON.stringify(base));
  check("quote " + route + " XRPL rail: 402, XRP on xrpl:0, $" + price, xrpl && xrpl.status === 402 && xrpl.accepts && xrpl.accepts[0].network === "xrpl:0" && Math.abs(xrpl.accepts[0].price_usd - price) < 1e-9, JSON.stringify(xrpl));
  check("quote " + route + " nothing paid", qs.every((x) => x.paid === false));
}
const bad = cli(["quote", "not-a-route"]);
check("unknown route exits 2 without crashing", bad.code === 2);

const rt = cli(["routes", "--json"]);
check("routes lists 2 free + 4 paid", rt.json && rt.json.free.length === 2 && rt.json.paid.length === 4);
check("routes live quotes all 402", rt.json && rt.json.live_quotes.length === 4 && rt.json.live_quotes.every((l) => l.quotes.every((q) => q.status === 402 && q.quoted)));

// 3. MCP stdio
function mcpSession(messages, extraArgs = ["--mcp"]) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...extraArgs], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill(), 90000);
    child.on("close", (code) => {
      clearTimeout(timer);
      const lines = out.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { raw: l }; } });
      resolve({ code, lines, err });
    });
    for (const m of messages) child.stdin.write(JSON.stringify(m) + "\n");
    child.stdin.end();
  });
}
const msgs = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
  { jsonrpc: "2.0", id: 2, method: "tools/list" },
  { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "xrpl_feed_preview", arguments: {} } },
  { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "xrpl_seller_quality_preview", arguments: {} } },
  { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "xrpl_intel_routes", arguments: {} } },
  { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "xrpl_intel_quote", arguments: { route: "depth" } } },
  { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "nope", arguments: {} } },
  { jsonrpc: "2.0", id: 8, method: "ping" },
];
const m = await mcpSession(msgs);
const byId = Object.fromEntries(m.lines.map((l) => [l.id, l]));
const parseTool = (l) => { try { return JSON.parse(l.result.content[0].text); } catch { return null; } };
check("MCP exits 0 on stdin end", m.code === 0, m.err);
check("MCP sends no reply to notifications/initialized", m.lines.length === 8, "got " + m.lines.length + " lines");
check("MCP responses stay in request order", m.lines.map((l) => l.id).join(",") === "1,2,3,4,5,6,7,8", m.lines.map((l) => l.id).join(","));
check("MCP initialize", byId[1] && byId[1].result && byId[1].result.protocolVersion === "2025-06-18" && byId[1].result.serverInfo.name === "xrpl-intel-mcp" && byId[1].result.capabilities.tools);
const names = byId[2] && byId[2].result ? byId[2].result.tools.map((t) => t.name) : [];
check("MCP tools/list has the 4 tools", ["xrpl_feed_preview", "xrpl_seller_quality_preview", "xrpl_intel_routes", "xrpl_intel_quote"].every((n) => names.includes(n)), names.join(","));
const t3 = parseTool(byId[3] || {});
check("MCP tools/call xrpl_feed_preview returns live data", t3 && t3.ok && t3.data && t3.data.schema === "asm.xrpl.preview.v1" && t3.data.top_pools.length > 0);
const t4 = parseTool(byId[4] || {});
check("MCP tools/call xrpl_seller_quality_preview", t4 && t4.ok && t4.data && t4.data.schema === "asm.x402.seller-quality-preview.v1");
const t5 = parseTool(byId[5] || {});
check("MCP tools/call xrpl_intel_routes", t5 && t5.paid && t5.paid.length === 4 && t5.live_quotes.every((l) => l.quotes.every((q) => q.status === 402)));
const t6 = parseTool(byId[6] || {});
check("MCP tools/call xrpl_intel_quote depth parses 402 on both rails", t6 && t6.ok && t6.quotes.length === 2 && t6.quotes.every((q) => q.status === 402 && q.accepts.length > 0));
check("MCP unknown tool returns JSON-RPC error", byId[7] && byId[7].error && byId[7].error.code === -32602);
check("MCP ping", byId[8] && byId[8].result && !byId[8].error);

// MCP clients that launch with no args and piped stdin
const m2 = await mcpSession([msgs[0]], []);
check("MCP mode auto-detected with no args + piped stdin", m2.lines[0] && m2.lines[0].result && m2.lines[0].result.serverInfo);

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
