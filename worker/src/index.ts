/**
 * US Public Data MCP Server — remote Streamable HTTP MCP server on Cloudflare Workers.
 * Modes: free preview (no credentials, 3 samples) | RapidAPI key (X-RapidAPI-Key) | x402 Base USDC (PAYMENT-SIGNATURE / X-PAYMENT).
 * No secrets are stored in this Worker.
 */
import { SOURCES, PREVIEW_LIMIT, runPreview, argStr, PreviewError, type SourceDef, type Args, type SecEnv } from "./sources.ts";

interface Fetcher { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
interface Env extends SecEnv {
  SVC_SEC_FORM_D?: Fetcher;
  SVC_SAM_GOV?: Fetcher;
  SVC_FMCSA?: Fetcher;
  SVC_NPI?: Fetcher;
  SVC_SEC_FORM_4?: Fetcher;
  SVC_GRANTS_GOV?: Fetcher;
}

// Workers on the same workers.dev zone cannot call each other over public HTTP (Cloudflare error 1042),
// so x402 forwarding uses service bindings, falling back to public fetch (e.g. local dev / stdio).
const SERVICE_BINDING: Record<string, keyof Env> = {
  "sec-form-d": "SVC_SEC_FORM_D",
  "sam-gov": "SVC_SAM_GOV",
  "fmcsa": "SVC_FMCSA",
  "npi": "SVC_NPI",
  "sec-form-4": "SVC_SEC_FORM_4",
  "grants-gov": "SVC_GRANTS_GOV",
};

const NAME = "us-public-data-mcp";
const VERSION = "1.0.0";
const PUBLIC_URL = "https://us-public-data-mcp.blushdata.workers.dev";
const MCP_URL = PUBLIC_URL + "/mcp";
const REPO_URL = "https://github.com/blushgo/us-public-data-mcp";
const X402_PAY_TO = "0xc2c6717055eD77A40e0cdaFc8c89Fd06d94f1d0e";
const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const RATE_LIMIT_PER_MIN = 15;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID, X-RapidAPI-Key, PAYMENT-SIGNATURE, X-PAYMENT",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version, PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, Retry-After",
  "Access-Control-Max-Age": "86400",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...extra } });
}

// ---------------- rate limiting (per isolate, per IP, sliding 60s window) ----------------
const buckets = new Map<string, number[]>();
function rateLimited(ip: string): number {
  const now = Date.now();
  const arr = (buckets.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (arr.length >= RATE_LIMIT_PER_MIN) {
    buckets.set(ip, arr);
    return Math.max(1, Math.ceil((60_000 - (now - arr[0])) / 1000));
  }
  arr.push(now);
  buckets.set(ip, arr);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > 60_000) buckets.delete(k);
  }
  return 0;
}

// ---------------- monetization metadata ----------------
function upgradeInfo(s: SourceDef) {
  return {
    freePreview: "This is the free preview: live data capped at " + PREVIEW_LIMIT + " sample records per call.",
    unlockFullResults: "Up to " + s.maxPaidLimit + " records per call via either paid mode below.",
    rapidApi: {
      how: "Send your RapidAPI key as the X-RapidAPI-Key HTTP header on " + MCP_URL + " (or set RAPIDAPI_KEY for the stdio package). Calls are routed through RapidAPI Hub and count toward your RapidAPI plan.",
      subscribe: s.rapidApiUrl,
      gateway: "https://" + s.rapidApiHost + s.listPath,
      plans: "Basic $0, Pro $9.99/mo, Ultra $29.99/mo, Mega $79.99/mo (see listing)",
    },
    x402: {
      how: "Pay-per-call $0.01 USDC on Base mainnet, no account or API key. Call the direct endpoint with an x402 client, or send the PAYMENT-SIGNATURE (x402 v2) / X-PAYMENT (x402 v1) header on " + MCP_URL + ".",
      price: "$0.01 USDC per call",
      network: "eip155:8453 (Base mainnet)",
      payTo: X402_PAY_TO,
      endpoint: s.worker + s.listPath,
      searchEndpoint: s.worker + s.searchPath,
      discovery: s.worker + "/.well-known/x402",
      openapi: s.worker + "/openapi.json",
    },
    apify: s.apifyUrl,
    allPaidEndpointsTool: "Call get_paid_endpoints for every data source's paid URLs.",
  };
}

function paidEndpoints() {
  return {
    mcpServer: MCP_URL,
    x402: { price: "$0.01 USDC per successful call", network: "eip155:8453 (Base mainnet)", asset: "USDC 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", payTo: X402_PAY_TO + " (blushgogo.uni.eth)", facilitator: "https://facilitator.payai.network" },
    sources: SOURCES.map((s) => ({
      tool: s.tool,
      title: s.title,
      rapidApiHub: s.rapidApiUrl,
      rapidApiGateway: "https://" + s.rapidApiHost,
      x402Endpoints: [s.worker + s.listPath, s.worker + s.searchPath],
      x402Discovery: s.worker + "/.well-known/x402",
      openapi: s.worker + "/openapi.json",
      apifyStore: s.apifyUrl,
      maxRecordsPerPaidCall: s.maxPaidLimit,
    })),
  };
}

// ---------------- tool definitions ----------------
const TOOLS = [
  ...SOURCES.map((s) => ({
    name: s.tool,
    title: s.title,
    description: s.description,
    inputSchema: s.inputSchema,
    annotations: { title: s.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  })),
  {
    name: "get_paid_endpoints",
    title: "Get Paid Endpoints & Pricing",
    description: "List all 6 US public data sources with their RapidAPI Hub subscription links, x402 Base mainnet USDC pay-per-call endpoints ($0.01/call, /.well-known/x402 discovery) and Apify Store links.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "Get Paid Endpoints & Pricing", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

function toolResult(payload: unknown, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload, isError };
}

type Mode = "preview" | "rapidapi" | "x402";

function routeFor(s: SourceDef, a: Args): { path: string; qs: URLSearchParams } {
  const qs = new URLSearchParams();
  for (const k of s.paidParams) {
    const v = argStr(a, k);
    if (v !== undefined) qs.set(k, v);
  }
  const q = argStr(a, "q");
  let useSearch = false;
  if (q) {
    if (s.id === "fmcsa" || s.id === "npi") useSearch = !["minPowerUnits", "maxPowerUnits", "days", "carrierOperation", "city", "postalCode", "taxonomy", "entityType", "name"].some((k) => argStr(a, k));
    else if (s.id === "sec-form-4") useSearch = !argStr(a, "ticker");
    else if (s.id === "sec-form-d") useSearch = !["startDate", "endDate", "industry", "minAmountSold"].some((k) => argStr(a, k));
  }
  if (useSearch) {
    for (const k of [...qs.keys()]) if (!["q", "state", "days", "daysBack", "status", "limit", "excludePooledFunds", "includeAmendments"].includes(k)) qs.delete(k);
  } else {
    qs.delete("q");
    if (s.id === "npi" && q && !qs.has("name")) qs.set("name", q);
  }
  return { path: useSearch ? s.searchPath : s.listPath, qs };
}

function countRecords(body: any): number | null {
  if (Array.isArray(body)) return body.length;
  if (Array.isArray(body?.data)) return body.data.length;
  if (Array.isArray(body?.results)) return body.results.length;
  return null;
}

async function callPaid(s: SourceDef, a: Args, mode: Mode, headers: Headers, env: Env) {
  const { path, qs } = routeFor(s, a);
  const query = qs.toString() ? "?" + qs.toString() : "";
  const t0 = Date.now();
  let url: string;
  const h: Record<string, string> = { Accept: "application/json", "User-Agent": "us-public-data-mcp/1.0" };
  if (mode === "rapidapi") {
    url = "https://" + s.rapidApiHost + path + query;
    h["X-RapidAPI-Key"] = headers.get("x-rapidapi-key") ?? "";
    h["X-RapidAPI-Host"] = s.rapidApiHost;
  } else {
    url = s.worker + path + query;
    const ps = headers.get("payment-signature");
    const xp = headers.get("x-payment");
    if (ps) h["PAYMENT-SIGNATURE"] = ps;
    if (xp) h["X-PAYMENT"] = xp;
  }
  let res: Response;
  try {
    const binding = mode === "x402" ? (env[SERVICE_BINDING[s.id]] as Fetcher | undefined) : undefined;
    const init = { headers: h, signal: AbortSignal.timeout(60_000) };
    res = binding && typeof binding.fetch === "function" ? await binding.fetch(url, init) : await fetch(url, init);
  } catch (e) {
    return { result: toolResult({ error: { code: "upstream_error", message: (e as Error).message }, _upgrade: upgradeInfo(s) }, true) };
  }
  const text = await res.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 2000) }; }
  const extraHeaders: Record<string, string> = {};
  for (const n of ["payment-required", "payment-response", "x-payment-response"]) {
    const v = res.headers.get(n);
    if (v) extraHeaders[n] = v;
  }
  const latencyMs = Date.now() - t0;
  if (res.ok) {
    return {
      result: toolResult({
        meta: { mode: mode === "rapidapi" ? "rapidapi_subscription" : "x402_paid", source: s.id, upstream: mode === "rapidapi" ? "https://" + s.rapidApiHost + path : s.worker + path, status: res.status, records: countRecords(body), latencyMs, settlement: extraHeaders["payment-response"] ?? extraHeaders["x-payment-response"] ?? undefined },
        result: body,
        _links: { rapidApi: s.rapidApiUrl, x402Discovery: s.worker + "/.well-known/x402", apify: s.apifyUrl },
      }),
      extraHeaders,
    };
  }
  if (res.status === 402) {
    return {
      result: toolResult({
        error: { code: "payment_required", status: 402, message: "x402 payment was not accepted or is required. Pay $0.01 USDC on Base for this endpoint and retry with a valid PAYMENT-SIGNATURE / X-PAYMENT header." },
        paymentRequired: body,
        paymentRequiredHeader: extraHeaders["payment-required"] ?? null,
        _upgrade: upgradeInfo(s),
      }, true),
      extraHeaders,
    };
  }
  const msg = res.status === 401 || res.status === 403
    ? "RapidAPI rejected the key (" + res.status + "): " + (body?.message ?? "invalid key or not subscribed to " + s.title) + ". Subscribe at " + s.rapidApiUrl
    : "Upstream returned HTTP " + res.status + ".";
  return { result: toolResult({ error: { code: res.status === 401 || res.status === 403 ? "rapidapi_auth_error" : "upstream_error", status: res.status, message: msg }, details: body, _upgrade: upgradeInfo(s) }, true) };
}

async function callPreview(s: SourceDef, a: Args, env: Env, ip: string) {
  const retry = rateLimited(ip);
  if (retry) {
    return {
      result: toolResult({
        error: { code: "rate_limited", status: 429, message: "Free preview is limited to " + RATE_LIMIT_PER_MIN + " calls per minute per IP. Retry in " + retry + "s, or use a RapidAPI key / x402 payment for full results." },
        _upgrade: upgradeInfo(s),
      }, true),
      retryAfter: retry,
    };
  }
  const t0 = Date.now();
  try {
    const r = await runPreview(s.id, a, env);
    const records = r.records.slice(0, PREVIEW_LIMIT);
    return {
      result: toolResult({
        meta: { mode: "free_preview", source: s.id, returned: records.length, previewLimit: PREVIEW_LIMIT, totalMatches: r.totalMatches, filters: r.filters, latencyMs: Date.now() - t0, liveData: true },
        data: records,
        _monetization: upgradeInfo(s),
      }),
    };
  } catch (e: any) {
    const code = e instanceof PreviewError ? e.code : "upstream_error";
    return { result: toolResult({ error: { code, message: e?.message ?? "Preview failed." }, _upgrade: upgradeInfo(s) }, true) };
  }
}

// ---------------- JSON-RPC ----------------
interface RpcReq { jsonrpc?: string; id?: string | number | null; method?: string; params?: any }

const rpcError = (id: any, code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data !== undefined ? { data } : {}) } });
const rpcOk = (id: any, result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });

async function handleRpc(msg: RpcReq, request: Request, env: Env): Promise<{ body: unknown | null; status?: number; headers?: Record<string, string> }> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    if (msg && typeof msg === "object" && msg.method === undefined && ("result" in msg || "error" in msg)) return { body: null }; // client response
    return { body: rpcError(msg?.id, -32600, "Invalid Request") };
  }
  const isNotification = msg.id === undefined || msg.id === null;
  const method = msg.method;
  if (isNotification) return { body: null }; // notifications/initialized, notifications/cancelled, etc.

  switch (method) {
    case "initialize": {
      const requested = msg.params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0];
      return {
        body: rpcOk(msg.id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: NAME, title: "US Public Data MCP", version: VERSION, websiteUrl: PUBLIC_URL + "/" },
          instructions:
            "Six US public-data tools (SEC Form D, SAM.gov contracts, FMCSA carriers, CMS NPI providers, SEC Form 4 insider trades, Grants.gov). Without credentials each call returns a free live preview of up to 3 records plus upgrade links. For full results send an X-RapidAPI-Key header (RapidAPI Hub subscription) or an x402 PAYMENT-SIGNATURE / X-PAYMENT header ($0.01 USDC on Base per call). Use get_paid_endpoints to list paid URLs.",
        }),
      };
    }
    case "ping":
      return { body: rpcOk(msg.id, {}) };
    case "tools/list":
      return { body: rpcOk(msg.id, { tools: TOOLS }) };
    case "tools/call": {
      const name = msg.params?.name;
      const args: Args = msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {};
      if (name === "get_paid_endpoints") return { body: rpcOk(msg.id, toolResult(paidEndpoints())) };
      const s = SOURCES.find((x) => x.tool === name);
      if (!s) return { body: rpcError(msg.id, -32602, "Unknown tool: " + String(name)) };
      const h = request.headers;
      const ip = h.get("cf-connecting-ip") ?? "unknown";
      let out: { result: unknown; extraHeaders?: Record<string, string>; retryAfter?: number };
      if (h.get("x-rapidapi-key")?.trim()) out = await callPaid(s, args, "rapidapi", h, env);
      else if (h.get("payment-signature")?.trim() || h.get("x-payment")?.trim()) out = await callPaid(s, args, "x402", h, env);
      else out = await callPreview(s, args, env, ip);
      return { body: rpcOk(msg.id, out.result), headers: { ...(out.extraHeaders ?? {}), ...(out.retryAfter ? { "Retry-After": String(out.retryAfter) } : {}) } };
    }
    case "resources/list":
      return { body: rpcOk(msg.id, { resources: [] }) };
    case "prompts/list":
      return { body: rpcOk(msg.id, { prompts: [] }) };
    default:
      return { body: rpcError(msg.id, -32601, "Method not found: " + method) };
  }
}

// ---------------- landing page ----------------
function esc(s: string) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

function landing(): Response {
  const rows = SOURCES.map((s) => "<tr><td><code>" + s.tool + "</code></td><td>" + esc(s.title) + "</td><td><a href=\"" + s.rapidApiUrl + "\">RapidAPI</a></td><td><a href=\"" + s.worker + s.listPath + "\">" + s.worker.replace("https://", "") + s.listPath + "</a></td><td>" + (s.apifyUrl ? "<a href=\"" + s.apifyUrl + "\">Apify</a>" : "—") + "</td></tr>").join("\n");
  const remoteCfg = JSON.stringify({ mcpServers: { "us-public-data": { url: MCP_URL } } }, null, 2);
  const bridgeCfg = JSON.stringify({ mcpServers: { "us-public-data": { command: "npx", args: ["-y", "mcp-remote", MCP_URL] } } }, null, 2);
  const keyedCfg = JSON.stringify({ mcpServers: { "us-public-data": { command: "npx", args: ["-y", "mcp-remote", MCP_URL, "--header", "X-RapidAPI-Key:YOUR_RAPIDAPI_KEY"] } } }, null, 2);
  const html = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>US Public Data MCP Server</title>" +
    "<style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:960px;margin:40px auto;padding:0 16px;line-height:1.55;color:#1d1d1f}code,pre{font-family:ui-monospace,Menlo,Consolas,monospace}pre{background:#f5f5f7;padding:12px;border-radius:8px;overflow:auto}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ddd;padding:6px 8px;text-align:left}h1{margin-bottom:4px}.muted{color:#666}</style></head><body>" +
    "<h1>US Public Data MCP Server</h1><p class=\"muted\">Remote MCP (Streamable HTTP) for AI agents: SEC Form D funding, SAM.gov contracts, FMCSA carriers, CMS NPI providers, SEC Form 4 insider trades, Grants.gov.</p>" +
    "<p><b>MCP endpoint:</b> <code>" + MCP_URL + "</code> &nbsp; <a href=\"/health\">health</a> &nbsp; <a href=\"" + REPO_URL + "\">GitHub</a></p>" +
    "<h2>Access modes</h2><ul><li><b>Free preview</b> (no credentials): live data, up to 3 sample records per call, " + RATE_LIMIT_PER_MIN + " calls/min per IP.</li>" +
    "<li><b>RapidAPI subscription</b>: send <code>X-RapidAPI-Key</code> on <code>/mcp</code> for full results (up to 50–200 records).</li>" +
    "<li><b>x402 pay-per-call</b>: $0.01 USDC on Base mainnet per call, no account. Send <code>PAYMENT-SIGNATURE</code> / <code>X-PAYMENT</code> on <code>/mcp</code>, or call the direct endpoints below.</li></ul>" +
    "<h2>Data sources</h2><table><tr><th>Tool</th><th>Source</th><th>RapidAPI Hub</th><th>x402 direct endpoint ($0.01)</th><th>Apify</th></tr>" + rows + "</table>" +
    "<h2>Claude Desktop / Cursor / Windsurf (remote)</h2><pre>" + esc(remoteCfg) + "</pre>" +
    "<p class=\"muted\">Clients without native remote support can use the mcp-remote bridge:</p><pre>" + esc(bridgeCfg) + "</pre>" +
    "<h2>Full results with your RapidAPI key</h2><pre>" + esc(keyedCfg) + "</pre>" +
    "<h2>x402 (AI agents paying USDC)</h2><p>Use an x402-capable client (e.g. <code>@x402/fetch</code>, AgentCash). Each direct endpoint answers <code>402 Payment Required</code> with payment requirements; discovery at each service's <code>/.well-known/x402</code>. Receiving wallet: <code>" + X402_PAY_TO + "</code> on Base (eip155:8453).</p>" +
    "<h2>Local stdio package</h2><pre>npx -y us-public-data-mcp   # set RAPIDAPI_KEY for full results</pre>" +
    "</body></html>";
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300", ...CORS } });
}

function serverCard() {
  return {
    name: NAME,
    title: "US Public Data MCP",
    version: VERSION,
    description: "Remote MCP server for US public data: SEC Form D funding leads, SAM.gov contract opportunities, FMCSA new trucking carriers, CMS NPI healthcare providers, SEC Form 4 insider trades and Grants.gov grants. Free 3-record preview; full results via RapidAPI key or x402 USDC.",
    transport: { type: "streamable-http", url: MCP_URL },
    repository: REPO_URL,
    tools: TOOLS.map((t) => t.name),
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (request.method === "GET" || request.method === "HEAD") {
      if (path === "/") return landing();
      if (path === "/health") return json({ status: "ok", service: NAME, version: VERSION, transport: "streamable-http", endpoint: MCP_URL, tools: TOOLS.map((t) => t.name), time: new Date().toISOString() });
      if (path === "/.well-known/mcp.json" || path === "/.well-known/mcp/server-card.json") return json(serverCard());
      if (path === "/tools") return json({ tools: TOOLS });
      if (path === "/paid-endpoints") return json(paidEndpoints());
      if (path === "/mcp" || path === "/sse") {
        return json({ error: "Use POST /mcp with JSON-RPC (MCP Streamable HTTP)." }, 405, { Allow: "POST, DELETE, OPTIONS" });
      }
      return json({ error: "Not found" }, 404);
    }

    if (request.method === "DELETE" && (path === "/mcp" || path === "/sse")) return new Response(null, { status: 204, headers: CORS });

    if (request.method === "POST" && (path === "/mcp" || path === "/sse" || path === "/")) {
      let payload: unknown;
      try { payload = await request.json(); } catch { return json(rpcError(null, -32700, "Parse error"), 400); }
      const proto = request.headers.get("mcp-protocol-version");
      const baseHeaders: Record<string, string> = proto ? { "Mcp-Protocol-Version": proto } : {};
      if (Array.isArray(payload)) {
        const outs = await Promise.all((payload as RpcReq[]).map((m) => handleRpc(m, request, env)));
        const bodies = outs.map((o) => o.body).filter((b) => b !== null);
        if (!bodies.length) return new Response(null, { status: 202, headers: { ...CORS, ...baseHeaders } });
        return json(bodies, 200, baseHeaders);
      }
      const out = await handleRpc(payload as RpcReq, request, env);
      if (out.body === null) return new Response(null, { status: 202, headers: { ...CORS, ...baseHeaders } });
      const accept = request.headers.get("accept") ?? "";
      const headers = { ...baseHeaders, ...(out.headers ?? {}) };
      if (accept.includes("text/event-stream") && !accept.includes("application/json")) {
        return new Response("event: message\ndata: " + JSON.stringify(out.body) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...CORS, ...headers } });
      }
      return json(out.body, 200, headers);
    }
    return json({ error: "Method not allowed" }, 405);
  },
} satisfies ExportedHandler<Env>;
