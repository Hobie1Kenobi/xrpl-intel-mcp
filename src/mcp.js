// Minimal zero-dependency MCP stdio server (JSON-RPC 2.0, newline-delimited).
import { VERSION, feedPreview, sellerQualityPreview, routes, quote, PAID_ROUTES } from "./feed.js";

const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const ROUTE_IDS = PAID_ROUTES.map((r) => r.id);

export const TOOLS = [
  {
    name: "xrpl_feed_preview",
    title: "XRPL Intelligence Feed preview (free)",
    description: "Free, no API key or wallet. Returns live XRPL mainnet data from the ASM XRPL Intelligence Feed: XRP/USD reference price, the top 3 AMM pools by estimated TVL (pair, rank, tvl_usd_est), and the paid route list with prices. Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "xrpl_seller_quality_preview",
    title: "x402 seller quality methodology (free)",
    description: "Free, no API key or wallet. Returns the methodology of the ASM x402 seller quality score: checks performed, verdict bands (PASS / CAUTION / FAIL / INCONCLUSIVE), what is not measured, and the price of the full paid score. Does not probe any seller.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "xrpl_intel_routes",
    title: "XRPL Intelligence routes and live pricing",
    description: "Discovery and pricing. Lists the free preview endpoints and the paid XRPL Intelligence routes (AMM pool rankings, DEX depth/slippage, issuer risk flags, x402 seller quality) with parameters, and reads each paid route's live x402 payment requirements from its unpaid HTTP 402 response on both rails (USDC on Base and XRP on XRPL). Never pays.",
    inputSchema: { type: "object", properties: { live: { type: "boolean", description: "Also fetch live 402 quotes for every paid route (default true)." } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "xrpl_intel_quote",
    title: "Quote one paid XRPL Intelligence route (unpaid)",
    description: "Reads the live x402 v2 payment requirements (scheme, network, asset, amount, payTo) for one paid route by making an unpaid request and parsing the HTTP 402 challenge. Never sends payment, never signs, never charges. Routes: " + ROUTE_IDS.join(", ") + ".",
    inputSchema: {
      type: "object",
      properties: {
        route: { type: "string", description: "Route id, alias, or path, e.g. amm-pools, depth, issuer-risk, seller-quality, /x402/v1/xrpl/depth. Prefix xrpl: or t54: to quote only the XRP rail." },
        rail: { type: "string", enum: ["base", "xrpl"], description: "Optional: quote only Base USDC (base) or XRPL XRP (xrpl). Default: both." },
      },
      required: ["route"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
];

function text(obj, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(obj, null, 2) }], ...(isError ? { isError: true } : {}) };
}

export async function callTool(name, args = {}) {
  switch (name) {
    case "xrpl_feed_preview": { const r = await feedPreview(); return text(r, !r.ok); }
    case "xrpl_seller_quality_preview": { const r = await sellerQualityPreview(); return text(r, !r.ok); }
    case "xrpl_intel_routes": return text(await routes({ live: args.live !== false }));
    case "xrpl_intel_quote": {
      if (!args.route) return text({ ok: false, error: "route is required", known_routes: ROUTE_IDS }, true);
      const r = await quote(args.route, args.rail);
      return text(r, !r.ok);
    }
    default: return null;
  }
}

export async function handleMessage(msg) {
  if (!msg || msg.jsonrpc !== "2.0") return { jsonrpc: "2.0", id: (msg && msg.id) ?? null, error: { code: -32600, message: "Invalid Request" } };
  const isNotification = msg.id === undefined || msg.id === null;
  const reply = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
  const fail = (code, message, data) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message, ...(data ? { data } : {}) } });
  switch (msg.method) {
    case "initialize": {
      const want = msg.params && msg.params.protocolVersion;
      return reply({
        protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "xrpl-intel-mcp", title: "XRPL Intelligence Feed (ASM)", version: VERSION },
        instructions: "Read-only tools for the ASM XRPL Intelligence Feed. Free previews need no API key or wallet. Paid routes are quoted from unpaid HTTP 402 responses; this server never pays or signs.",
      });
    }
    case "ping": return isNotification ? null : reply({});
    case "tools/list": return reply({ tools: TOOLS });
    case "tools/call": {
      const p = msg.params || {};
      try {
        const res = await callTool(p.name, p.arguments || {});
        if (!res) return fail(-32602, "Unknown tool: " + p.name, { known_tools: TOOLS.map((t) => t.name) });
        return reply(res);
      } catch (e) {
        return reply(text({ ok: false, error: String((e && e.message) || e) }, true));
      }
    }
    case "resources/list": return reply({ resources: [] });
    case "prompts/list": return reply({ prompts: [] });
    default:
      if (isNotification) return null;
      return fail(-32601, "Method not found: " + msg.method);
  }
}

export function serveStdio() {
  let buf = "";
  let pending = 0;
  let ended = false;
  const done = () => { if (ended && pending === 0) process.exit(0); };
  const send = (obj) => { if (obj) process.stdout.write(JSON.stringify(obj) + "\n"); };
  const handle = async (line) => {
    const s = line.trim();
    if (!s) return;
    let msg;
    try { msg = JSON.parse(s); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return; }
    if (Array.isArray(msg)) { for (const m of msg) send(await handleMessage(m)); return; }
    send(await handleMessage(msg));
  };
  let chain = Promise.resolve();
  const enqueue = (line) => {
    pending++;
    chain = chain.then(() => handle(line)).catch((e) => send({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(e) } })).finally(() => { pending--; done(); });
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      enqueue(line);
    }
  });
  process.stdin.on("end", () => {
    if (buf.trim()) { enqueue(buf); buf = ""; }
    ended = true;
    done();
  });
}
