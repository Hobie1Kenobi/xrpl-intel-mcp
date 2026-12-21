// Read-only client for the ASM XRPL Intelligence Feed.
// Safety: this module only ever issues plain GET requests. It never sends a
// PAYMENT-SIGNATURE / X-PAYMENT header, never signs, and never holds a wallet.

export const VERSION = "0.1.0";
export const DEFAULT_BASE = "https://api.agentic-swarm-marketplace.com";
export const SITE = "https://www.agentic-swarm-marketplace.com";
export const DOCS = "https://www.agentic-swarm-marketplace.com/xrpl-intel/";

export function baseUrl() {
  const raw = (process.env.XRPL_INTEL_BASE_URL || DEFAULT_BASE).trim().replace(/\/+$/, "");
  return raw || DEFAULT_BASE;
}

// Paid XRPL Intelligence routes. List prices verified against the live OpenAPI
// document and the unpaid HTTP 402 challenges.
export const PAID_ROUTES = [
  {
    id: "amm-pools",
    aliases: ["amm", "pools", "amm-pool-rankings", "xrpl-amm-pool-rankings"],
    base: "/x402/v1/xrpl/amm-pools",
    xrpl: "/t54/x402/v1/xrpl/amm-pools",
    price_usd: 0.025,
    summary: "Live XRPL mainnet AMM pool rankings for the major XRP, RLUSD and USD pools.",
    params: { pair: "optional: XRP/RLUSD | XRP/USD.BS | XRP/USD.GH | RLUSD/USD.BS | RLUSD/USD.GH | USD.BS/USD.GH" },
    returns: "reserves, pool price, estimated TVL in USD, trading fee (bps), LP token supply, auction-slot status, freeze state",
    output_schema: "asm.xrpl.amm-pools.v1",
  },
  {
    id: "depth",
    aliases: ["slippage", "depth-slippage", "xrpl-depth-slippage"],
    base: "/x402/v1/xrpl/depth",
    xrpl: "/t54/x402/v1/xrpl/depth",
    price_usd: 0.035,
    summary: "XRPL mainnet DEX order-book depth and slippage quotes (order book and AMM separately).",
    params: { pair: "optional: XRP/RLUSD (default) | XRP/USD.BS | XRP/USD.GH", size_usd: "optional extra trade size in USD" },
    returns: "mid, spread, depth within 0.5/1/2%, buy/sell slippage in bps at $500/$5k/$25k per venue, cheaper venue",
    output_schema: "asm.xrpl.depth.v1",
  },
  {
    id: "issuer-risk",
    aliases: ["issuer", "risk", "xrpl-issuer-risk"],
    base: "/x402/v1/xrpl/issuer-risk",
    xrpl: "/t54/x402/v1/xrpl/issuer-risk",
    price_usd: 0.045,
    summary: "Risk flags for any XRPL token issuer with a LOW / MEDIUM / HIGH heuristic score.",
    params: { issuer: "required: XRPL classic address r... or RLUSD / USD.BS / USD.GH (alias: account)" },
    returns: "global freeze, clawback, freeze rights, transfer fee, DefaultRipple, domain + xrp-ledger.toml check, blackhole status, outstanding obligations",
    output_schema: "asm.xrpl.issuer-risk.v1",
    // The XRPL-rail copy validates input before quoting, so quote it with a known issuer.
    quoteQuery: { issuer: "RLUSD" },
  },
  {
    id: "seller-quality",
    aliases: ["seller", "quality", "x402-seller-quality"],
    base: "/x402/v1/xrpl/seller-quality",
    xrpl: "/t54/x402/v1/xrpl/seller-quality",
    price_usd: 0.02,
    summary: "Score an x402 seller 0-100 before you pay it (PASS / CAUTION / FAIL / INCONCLUSIVE).",
    params: { url: "x402 endpoint URL to score (or listing=<JSON>)", listing: "optional JSON object string", payTo: "optional expected payTo" },
    returns: "score, verdict, reasons, flags; probe failures are INCONCLUSIVE",
    output_schema: "asm.x402.seller-quality.v1",
    quoteQuery: { url: "https://example.com" },
  },
];

export const FREE_ROUTES = [
  { id: "preview", path: "/xrpl/v1/preview", summary: "Top 3 AMM pools by estimated TVL, XRP/USD reference, paid route list and prices." },
  { id: "seller-quality-preview", path: "/xrpl/v1/seller-quality/preview", summary: "Seller-quality methodology: checks, verdict bands, price. Does not probe any seller." },
];

export function findRoute(name) {
  if (!name) return null;
  let n = String(name).trim().toLowerCase();
  let rail = null;
  if (n.startsWith("xrpl:") || n.startsWith("t54:")) { rail = "xrpl"; n = n.slice(n.indexOf(":") + 1); }
  else if (n.startsWith("base:")) { rail = "base"; n = n.slice(5); }
  n = n.replace(/^https?:\/\/[^/]+/, "");
  if (n.startsWith("/t54/")) { rail = rail || "xrpl"; n = n.slice(4); }
  n = n.replace(/^\/+/, "").replace(/\/+$/, "");
  const hit = PAID_ROUTES.find((r) =>
    r.id === n || r.aliases.includes(n) ||
    r.base.replace(/^\/+/, "") === n || r.xrpl.replace(/^\/+/, "") === n
  );
  return hit ? { route: hit, rail } : null;
}

async function get(path, query, timeoutMs = 20000) {
  const url = new URL(baseUrl() + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: ctrl.signal,
      headers: { accept: "application/json", "user-agent": "xrpl-intel-mcp/" + VERSION + " (+https://github.com/Hobie1Kenobi/xrpl-intel-mcp)" },
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text || null; }
    return { url: url.toString(), status: res.status, headers: res.headers, body };
  } catch (e) {
    const msg = e && e.name === "AbortError" ? "timeout after " + timeoutMs + "ms" : String((e && e.message) || e);
    return { url: url.toString(), status: 0, headers: new Headers(), body: null, error: msg };
  } finally {
    clearTimeout(t);
  }
}

export async function feedPreview() {
  const r = await get(FREE_ROUTES[0].path);
  return { ok: r.status === 200, status: r.status, url: r.url, data: r.body, ...(r.error ? { error: r.error } : {}) };
}

export async function sellerQualityPreview() {
  const r = await get(FREE_ROUTES[1].path);
  return { ok: r.status === 200, status: r.status, url: r.url, data: r.body, ...(r.error ? { error: r.error } : {}) };
}

function decodeChallenge(headers, body) {
  const h = headers.get("payment-required");
  if (h) {
    try { return { source: "PAYMENT-REQUIRED header", challenge: JSON.parse(Buffer.from(h, "base64").toString("utf8")) }; } catch {}
  }
  if (body && typeof body === "object" && Array.isArray(body.accepts)) return { source: "response body", challenge: body };
  return null;
}

function summarizeAccept(a) {
  const out = { scheme: a.scheme, network: a.network, asset: a.asset, amount: a.amount, payTo: a.payTo, maxTimeoutSeconds: a.maxTimeoutSeconds };
  if (a.network === "eip155:8453") {
    out.asset_label = (a.extra && a.extra.name) || "USDC";
    out.price_usd = Number.isFinite(Number(a.amount)) ? Number(a.amount) / 1e6 : null;
  } else if (String(a.network || "").startsWith("xrpl:")) {
    out.asset_label = a.asset;
    out.amount_xrp = Number(a.amount) / 1e6;
    if (a.extra) {
      out.price_usd = a.extra.priceUsd !== undefined ? Number(a.extra.priceUsd) : null;
      out.xrp_usd = a.extra.xrpUsd !== undefined ? Number(a.extra.xrpUsd) : null;
      out.drops = a.extra.drops;
    }
  }
  return out;
}

// Unpaid inspection of one paid route on one rail. Expects HTTP 402 and parses the challenge.
export async function quoteRail(route, rail) {
  const path = rail === "xrpl" ? route.xrpl : route.base;
  const r = await get(path, route.quoteQuery);
  const result = { rail: rail === "xrpl" ? "XRPL mainnet (XRP)" : "Base (USDC)", path, url: r.url, status: r.status, paid: false };
  if (r.error) { result.error = r.error; result.quoted = false; return result; }
  if (r.status === 402) {
    const d = decodeChallenge(r.headers, r.body);
    if (!d) { result.error = "HTTP 402 without a parseable x402 challenge"; result.quoted = false; return result; }
    const c = d.challenge || {};
    result.quoted = true;
    result.x402Version = c.x402Version;
    result.challenge_source = d.source;
    result.resource = c.resource && typeof c.resource === "object" ? { url: c.resource.url, description: c.resource.description } : c.resource;
    result.accepts = (c.accepts || []).map(summarizeAccept);
    return result;
  }
  result.quoted = false;
  result.response = r.body;
  if (r.status === 200) result.note = "Route answered 200 without payment.";
  return result;
}

export async function quote(name, railOpt) {
  const found = findRoute(name);
  if (!found) return { ok: false, error: "unknown route: " + name, known_routes: PAID_ROUTES.map((r) => r.id) };
  const rail = railOpt || found.rail;
  const rails = rail ? [rail] : ["base", "xrpl"];
  const quotes = [];
  for (const rl of rails) quotes.push(await quoteRail(found.route, rl));
  return {
    ok: quotes.some((q) => q.quoted),
    route: found.route.id,
    list_price_usd: found.route.price_usd,
    params: found.route.params,
    quotes,
    note: "Unpaid inspection only: no payment header was sent and nothing was charged.",
  };
}

export async function routes({ live = true } = {}) {
  const preview = await feedPreview();
  const out = {
    service: "ASM XRPL Intelligence Feed",
    base_url: baseUrl(),
    docs: DOCS,
    free: FREE_ROUTES.map((f) => ({ ...f, url: baseUrl() + f.path })),
    paid: PAID_ROUTES.map((r) => ({
      id: r.id, summary: r.summary, list_price_usd: r.price_usd, params: r.params, returns: r.returns, output_schema: r.output_schema,
      base_usdc: baseUrl() + r.base, xrpl_xrp: baseUrl() + r.xrpl,
    })),
    preview_status: preview.status,
  };
  if (preview.ok && preview.data && typeof preview.data === "object") {
    out.live_preview = { xrp_usd_ref: preview.data.xrp_usd_ref, top_pools: preview.data.top_pools, paid_skus: preview.data.paid_skus, timestamp: preview.data.timestamp };
  }
  if (live) {
    out.live_quotes = [];
    for (const r of PAID_ROUTES) {
      const q = await quote(r.id);
      out.live_quotes.push({ route: r.id, quotes: q.quotes.map((x) => ({ rail: x.rail, status: x.status, quoted: x.quoted, x402Version: x.x402Version, accepts: x.accepts || null, ...(x.error ? { error: x.error } : {}) })) });
    }
  }
  out.note = "Paid routes answer HTTP 402 with x402 v2 payment requirements until paid. This tool only reads those requirements; it never pays.";
  return out;
}
