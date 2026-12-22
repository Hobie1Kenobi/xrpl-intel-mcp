# xrpl-intel-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-hobie1kenobi-xrpl-intel-mcp-b8d6b95a/badge.svg)](https://www.tensorblock.co/mcp/servers/github-hobie1kenobi-xrpl-intel-mcp-b8d6b95a)

**Live XRPL mainnet market intelligence for developers and AI agents: AMM pool rankings, DEX depth and slippage, token issuer risk flags, and x402 seller quality scores.**

`xrpl-intel-mcp` is a tiny, zero-dependency command-line tool and [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server for the [ASM XRPL Intelligence Feed](https://www.agentic-swarm-marketplace.com/xrpl-intel/) run by [Agentic Swarm Marketplace](https://www.agentic-swarm-marketplace.com).

- **Free previews work immediately.** No API key, no wallet, no sign-up.
- **Read-only by design.** It only sends plain `GET` requests. It never sends a payment header, never signs, never holds keys, and never spends.
- **See prices before you pay.** It reads each paid route's live [x402](https://www.x402.org) payment requirements from the unpaid `HTTP 402` response, on both rails: USDC on Base and XRP on XRPL.
- **Runs straight from GitHub** with `npx`. Nothing to build.

```bash
npx -y github:Hobie1Kenobi/xrpl-intel-mcp preview
```

## Quick start (CLI)

Requires Node.js 18 or newer.

```bash
# Free preview: top XRPL AMM pools by estimated TVL + paid route prices
npx -y github:Hobie1Kenobi/xrpl-intel-mcp preview

# Free x402 seller-quality methodology (checks, verdict bands, price)
npx -y github:Hobie1Kenobi/xrpl-intel-mcp seller-quality

# Every free and paid route, with live x402 price quotes from the 402 responses
npx -y github:Hobie1Kenobi/xrpl-intel-mcp routes

# Quote one paid route (unpaid). Routes: amm-pools, depth, issuer-risk, seller-quality
npx -y github:Hobie1Kenobi/xrpl-intel-mcp quote depth
npx -y github:Hobie1Kenobi/xrpl-intel-mcp quote issuer-risk --rail xrpl

# Machine-readable output
npx -y github:Hobie1Kenobi/xrpl-intel-mcp preview --json
```

Example `preview` output (live values change):

```text
ASM XRPL Intelligence Feed - free preview
XRP/USD reference: 0.7479 (live)
Top AMM pools by estimated TVL:
  #1 XRP/RLUSD    $3,180,940.46
  #2 XRP/USD.GH   $18,164.97
  #3 XRP/USD.BS   $6,926.68
Paid routes:
  /x402/v1/xrpl/amm-pools        $0.025  (~33427 drops XRP)
  /x402/v1/xrpl/depth            $0.035  (~46798 drops XRP)
  /x402/v1/xrpl/issuer-risk      $0.045  (~60168 drops XRP)
```

## Use as an MCP server

Start the stdio server with `--mcp` (it also switches to MCP mode automatically when launched with no arguments and piped stdin, which is how most MCP clients start servers).

### Cursor

`.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "xrpl-intel": {
      "command": "npx",
      "args": ["-y", "github:Hobie1Kenobi/xrpl-intel-mcp", "--mcp"]
    }
  }
}
```

### Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "xrpl-intel": {
      "command": "npx",
      "args": ["-y", "github:Hobie1Kenobi/xrpl-intel-mcp", "--mcp"]
    }
  }
}
```

### Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "xrpl-intel": {
      "command": "npx",
      "args": ["-y", "github:Hobie1Kenobi/xrpl-intel-mcp", "--mcp"]
    }
  }
}
```

### MCP tools

| Tool | Cost | What it returns |
| --- | --- | --- |
| `xrpl_feed_preview` | Free | XRP/USD reference price, top 3 XRPL AMM pools by estimated TVL, and the paid route list with prices. |
| `xrpl_seller_quality_preview` | Free | How the x402 seller quality score works: checks, verdict bands, what is not measured, price. Does not probe any seller. |
| `xrpl_intel_routes` | Free | Discovery and pricing: all free and paid routes with parameters, plus each paid route's live x402 payment requirements on both rails. Optional `live: false`. |
| `xrpl_intel_quote` | Free | The live x402 v2 payment requirements (scheme, network, asset, amount, payTo) for one paid route, read from its unpaid `402`. Args: `route`, optional `rail` (`base` or `xrpl`). |

## Endpoints and pricing

Base URL: `https://api.agentic-swarm-marketplace.com`

### Free (no payment)

| Endpoint | Returns |
| --- | --- |
| `GET /xrpl/v1/preview` | `xrp_usd_ref`, `top_pools` (rank, pair, tvl_usd_est), `paid_skus` (path, price_usd, price_drops), timestamp. Schema `asm.xrpl.preview.v1`. |
| `GET /xrpl/v1/seller-quality/preview` | Seller-quality checks, verdict bands, inputs, price. Schema `asm.x402.seller-quality-preview.v1`. |

### Paid (x402, per request)

| Route | Parameters | Price | Returns |
| --- | --- | --- | --- |
| AMM pool rankings | optional `pair`: `XRP/RLUSD`, `XRP/USD.BS`, `XRP/USD.GH`, `RLUSD/USD.BS`, `RLUSD/USD.GH`, `USD.BS/USD.GH` | $0.025 | Reserves, pool price, estimated TVL in USD, trading fee, LP token supply, auction-slot status, freeze state. Schema `asm.xrpl.amm-pools.v1`. |
| DEX depth and slippage | `pair`: `XRP/RLUSD` (default), `XRP/USD.BS`, `XRP/USD.GH`; optional `size_usd` | $0.035 | Mid, spread, depth within 0.5/1/2%, buy/sell slippage in bps at $500 / $5k / $25k for the order book and the AMM separately, cheaper venue named. Schema `asm.xrpl.depth.v1`. |
| Issuer risk flags | required `issuer`: XRPL classic address `r...` or `RLUSD` / `USD.BS` / `USD.GH` | $0.045 | Global freeze, clawback, freeze rights, transfer fee, DefaultRipple, domain and xrp-ledger.toml check, blackhole status, outstanding obligations, LOW / MEDIUM / HIGH heuristic score. Schema `asm.xrpl.issuer-risk.v1`. |
| x402 seller quality | `url` (or `listing` JSON), optional `payTo` | $0.020 | Score 0-100, verdict PASS / CAUTION / FAIL / INCONCLUSIVE, reasons, flags. Schema `asm.x402.seller-quality.v1`. |

Each paid route is offered on two payment rails at the same USD list price:

| Rail | Path prefix | Network | Asset |
| --- | --- | --- | --- |
| Base | `/x402/v1/xrpl/...` | `eip155:8453` | USDC |
| XRPL | `/t54/x402/v1/xrpl/...` | `xrpl:0` | XRP (drops quoted from the live XRP/USD rate) |

Unpaid requests to paid routes return `HTTP 402` with an x402 v2 challenge (Base: in the `PAYMENT-REQUIRED` header; XRPL: in the header and body). Invalid input returns a free `400` and is never charged. To pay, use any x402 client and retry the request with payment.

This package does **not** call paid routes with payment. It only reads their free previews and unpaid `402` quotes.

## For AI agents

- Discovery: `https://api.agentic-swarm-marketplace.com/openapi.json`, `https://api.agentic-swarm-marketplace.com/.well-known/x402.json`
- Free preview: `https://api.agentic-swarm-marketplace.com/xrpl/v1/preview`
- Human docs: [https://www.agentic-swarm-marketplace.com/xrpl-intel/](https://www.agentic-swarm-marketplace.com/xrpl-intel/)
- Optional env var: `XRPL_INTEL_BASE_URL` overrides the API base URL (for testing against a mirror).

## Development

```bash
git clone https://github.com/Hobie1Kenobi/xrpl-intel-mcp.git
cd xrpl-intel-mcp
npm test        # live smoke test: free previews, unpaid 402 quotes, MCP stdio handshake
node bin/xrpl-intel-mcp.js --help
```

## Disclaimer

Data is read-only XRPL mainnet data computed by ASM from public XRPL JSON-RPC reads. TVL is an estimate. Information only, not investment advice.

## License

[MIT](LICENSE) (c) 2026 Hobie Cunningham
