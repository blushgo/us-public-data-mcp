# US Public Data MCP Server

A [Model Context Protocol](https://modelcontextprotocol.io) server that gives AI agents (Claude, Cursor, Windsurf, Claude Code, and any MCP client) live access to six US government public-data sources used for B2B lead generation, government contracting, grants and insider-trading research.

**Remote MCP endpoint (Streamable HTTP):**

~~~
https://us-public-data-mcp.blushdata.workers.dev/mcp
~~~

- Landing page: <https://us-public-data-mcp.blushdata.workers.dev/>
- Health: <https://us-public-data-mcp.blushdata.workers.dev/health>
- Server card: <https://us-public-data-mcp.blushdata.workers.dev/.well-known/mcp.json>

## Directory listings

[![blushgo/us-public-data-mcp MCP server](https://glama.ai/mcp/servers/blushgo/us-public-data-mcp/badges/score.svg)](https://glama.ai/mcp/servers/blushgo/us-public-data-mcp)

This server is listed on [Glama](https://glama.ai/mcp/servers/blushgo/us-public-data-mcp), where you can browse its tools, check its quality score, and test it online with the MCP Inspector.

## Tools

| Tool | What it returns |
| --- | --- |
| `search_sec_form_d` | SEC Form D startup fundraising & private placement filings (amount sold, investors, executives, address, phone) |
| `search_sam_gov_opportunities` | Active US federal contract opportunities on SAM.gov |
| `search_fmcsa_carriers` | Newly registered US trucking & freight carriers from the FMCSA census |
| `search_npi_healthcare_providers` | US doctors, clinics & healthcare organizations from the CMS NPI registry |
| `search_sec_form_4` | SEC Form 4 corporate insider buying & selling transactions |
| `search_grants_gov` | US federal grant opportunities on Grants.gov |
| `get_paid_endpoints` | All paid URLs: RapidAPI Hub listings, x402 USDC endpoints, Apify Store links |

## Access modes

| Mode | How | Results | Cost |
| --- | --- | --- | --- |
| **Free preview** | No credentials | Live data, **max 3 sample records per call**, plus `_monetization` upgrade links. Rate limit: 15 preview calls/min per IP | Free |
| **RapidAPI subscription** | Send `X-RapidAPI-Key: <your key>` header to `/mcp` (remote) or set `RAPIDAPI_KEY` (stdio package) | Full results, up to 50–200 records per call depending on source | RapidAPI plans (Basic free tier, Pro $9.99, Ultra $29.99, Mega $79.99 per month; see each listing) |
| **x402 pay-per-call** | Pay **$0.01 USDC on Base mainnet** per call with an x402 client, sending `PAYMENT-SIGNATURE` (x402 v2) or `X-PAYMENT` (x402 v1). Works on `/mcp` or directly on each endpoint | Full results | $0.01 per successful call, no account or API key |

## Data sources & paid links

| Source | MCP tool | RapidAPI Hub | x402 direct endpoint ($0.01 USDC / call) | Apify Store |
| --- | --- | --- | --- | --- |
| SEC Form D Funding Leads | `search_sec_form_d` | [sec-form-d-funding-leads](https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/sec-form-d-funding-leads) | [sec-form-d-api.blushdata.workers.dev/v1/filings](https://sec-form-d-api.blushdata.workers.dev/v1/filings) | [sec-form-d-funding-leads](https://apify.com/contributory_eccentric/sec-form-d-funding-leads) |
| SAM.gov Contract Opportunities | `search_sam_gov_opportunities` | [sam-gov-contract-opportunities1](https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/sam-gov-contract-opportunities1) | [sam-gov-api.blushdata.workers.dev/v1/opportunities](https://sam-gov-api.blushdata.workers.dev/v1/opportunities) | [sam-gov-contract-opportunities](https://apify.com/contributory_eccentric/sam-gov-contract-opportunities) |
| FMCSA New Trucking Carrier Leads | `search_fmcsa_carriers` | [fmcsa-new-trucking-carrier-leads](https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/fmcsa-new-trucking-carrier-leads) | [fmcsa-carriers-api.blushdata.workers.dev/v1/carriers](https://fmcsa-carriers-api.blushdata.workers.dev/v1/carriers) | [fmcsa-new-carrier-leads](https://apify.com/contributory_eccentric/fmcsa-new-carrier-leads) |
| CMS NPI Healthcare Provider Leads | `search_npi_healthcare_providers` | [npi-healthcare-provider-leads](https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/npi-healthcare-provider-leads) | [npi-healthcare-api.blushdata.workers.dev/v1/providers](https://npi-healthcare-api.blushdata.workers.dev/v1/providers) | [npi-healthcare-provider-leads](https://apify.com/contributory_eccentric/npi-healthcare-provider-leads) |
| SEC Form 4 Insider Trades | `search_sec_form_4` | [sec-form-4-insider-trades1](https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/sec-form-4-insider-trades1) | [sec-form-4-api.blushdata.workers.dev/v1/trades](https://sec-form-4-api.blushdata.workers.dev/v1/trades) | [sec-form-4-insider-trades](https://apify.com/contributory_eccentric/sec-form-4-insider-trades) |
| Grants.gov Federal Grant Opportunities | `search_grants_gov` | [grants-gov-federal-grant-opportunities](https://rapidapi.com/dzq1007650105-IfzCTpeyB/api/grants-gov-federal-grant-opportunities) | [grants-gov-api.blushdata.workers.dev/v1/grants](https://grants-gov-api.blushdata.workers.dev/v1/grants) | — |

Each x402 service publishes discovery metadata at `/.well-known/x402` and an OpenAPI spec at `/openapi.json`. Payment: USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` on Base (`eip155:8453`), receiver `0xc2c6717055eD77A40e0cdaFc8c89Fd06d94f1d0e`.

## Setup

### Remote server (recommended)

Claude Desktop / Cursor / Windsurf (`claude_desktop_config.json`, `.cursor/mcp.json`, `~/.codeium/windsurf/mcp_config.json`):

~~~json
{
  "mcpServers": {
    "us-public-data": {
      "url": "https://us-public-data-mcp.blushdata.workers.dev/mcp"
    }
  }
}
~~~

If your client only supports local stdio servers, bridge with `mcp-remote`:

~~~json
{
  "mcpServers": {
    "us-public-data": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://us-public-data-mcp.blushdata.workers.dev/mcp"]
    }
  }
}
~~~

Claude Code:

~~~bash
claude mcp add --transport http us-public-data https://us-public-data-mcp.blushdata.workers.dev/mcp
~~~

### Full results with a RapidAPI key

~~~json
{
  "mcpServers": {
    "us-public-data": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote", "https://us-public-data-mcp.blushdata.workers.dev/mcp",
        "--header", "X-RapidAPI-Key:YOUR_RAPIDAPI_KEY"
      ]
    }
  }
}
~~~

Subscribe first on the RapidAPI Hub listings above (each API is subscribed separately).

### Local stdio package

~~~bash
npx -y us-public-data-mcp            # free preview
RAPIDAPI_KEY=your_key npx -y us-public-data-mcp   # full results via RapidAPI
~~~

> The npm package is published separately; until then run from this repo: `npm install && npm run build:stdio && node dist/stdio.js`.

~~~json
{
  "mcpServers": {
    "us-public-data": {
      "command": "npx",
      "args": ["-y", "us-public-data-mcp"],
      "env": { "RAPIDAPI_KEY": "your_key_or_leave_empty" }
    }
  }
}
~~~

The stdio package is a thin bridge to the hosted remote server, so both always expose the same tools.

### x402 pay-per-call (AI agents with a USDC wallet)

Use an x402 client such as `@x402/fetch` or AgentCash. A request without payment returns `402 Payment Required` with the payment requirements; sign and retry.

~~~ts
import { wrapFetchWithPaymentFromConfig } from "@x402/fetch";
// configure your Base wallet signer, then:
const res = await fetchWithPayment("https://fmcsa-carriers-api.blushdata.workers.dev/v1/carriers?state=TX&days=30&limit=50");
~~~

You can also send the resulting `PAYMENT-SIGNATURE` header to the MCP endpoint `/mcp`; the tool call is then forwarded to the paid endpoint. Note that an x402 payment is bound to one resource URL, so paying agents normally call the direct endpoints.

## Example

~~~bash
curl -s https://us-public-data-mcp.blushdata.workers.dev/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_fmcsa_carriers","arguments":{"state":"TX","days":30}}}'
~~~

## Repository layout

~~~
worker/     Cloudflare Worker source of the remote Streamable HTTP MCP server
src/        stdio MCP bridge (npm bin: us-public-data-mcp)
server.json MCP Registry manifest
~~~

## Development

~~~bash
npm install
npm run build            # builds stdio (dist/) and worker bundle (worker/dist/)
npm run dev:worker       # local Worker on http://localhost:8787
~~~

## Data sources & disclaimer

All data comes from official US government sources (SEC EDGAR, SAM.gov, US DOT FMCSA open data, CMS NPPES, Grants.gov) and is provided as-is. This project is not affiliated with any US government agency.

## License

[MIT](LICENSE)
