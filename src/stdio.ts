#!/usr/bin/env node
/**
 * us-public-data-mcp — local stdio MCP server.
 *
 * Bridges newline-delimited JSON-RPC from stdin/stdout to the hosted
 * Streamable HTTP MCP server (https://us-public-data-mcp.blushdata.workers.dev/mcp).
 *
 * Environment:
 *   RAPIDAPI_KEY   optional. When set, it is sent as X-RapidAPI-Key so tool calls
 *                  return full results through your RapidAPI Hub subscription.
 *   MCP_REMOTE_URL optional. Override the remote endpoint (default: hosted URL).
 *
 * Without RAPIDAPI_KEY the server runs in free preview mode (3 live samples per call).
 * For x402 pay-per-call ($0.01 USDC on Base), call the direct x402 endpoints listed by
 * the get_paid_endpoints tool with an x402-capable client.
 */
import { createInterface } from "node:readline";

const VERSION = "1.0.0";
const REMOTE = (process.env.MCP_REMOTE_URL || "https://us-public-data-mcp.blushdata.workers.dev/mcp").trim();
const RAPIDAPI_KEY = (process.env.RAPIDAPI_KEY || process.env.X_RAPIDAPI_KEY || "").trim();

function send(msg: unknown) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

/** stdio transport is newline-delimited JSON, so re-serialize compactly (the remote may pretty-print). */
function writeJson(text: string) {
  try {
    process.stdout.write(JSON.stringify(JSON.parse(text)) + "\n");
  } catch {
    process.stdout.write(text.replace(/\r?\n/g, " ") + "\n");
  }
}

async function forward(msg: any): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": "us-public-data-mcp-stdio/" + VERSION,
  };
  if (RAPIDAPI_KEY) headers["X-RapidAPI-Key"] = RAPIDAPI_KEY;
  const isNotification = msg && typeof msg === "object" && !Array.isArray(msg) && (msg.id === undefined || msg.id === null);
  try {
    const res = await fetch(REMOTE, { method: "POST", headers, body: JSON.stringify(msg), signal: AbortSignal.timeout(120_000) });
    if (res.status === 202 || res.status === 204) return;
    const ct = res.headers.get("content-type") || "";
    const text = await res.text();
    if (!text.trim()) return;
    if (ct.includes("text/event-stream")) {
      for (const line of text.split(/\r?\n/)) {
        if (line.startsWith("data:")) {
          const payload = line.slice(5).trim();
          if (payload) writeJson(payload);
        }
      }
      return;
    }
    writeJson(text.trim());
  } catch (err: any) {
    if (isNotification) return;
    const id = Array.isArray(msg) ? null : (msg?.id ?? null);
    send({ jsonrpc: "2.0", id, error: { code: -32000, message: "Remote MCP request failed: " + (err?.message ?? String(err)) } });
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
let queue: Promise<void> = Promise.resolve();
rl.on("line", (line) => {
  const t = line.trim();
  if (!t) return;
  let msg: any;
  try {
    msg = JSON.parse(t);
  } catch {
    send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    return;
  }
  // Keep responses ordered.
  queue = queue.then(() => forward(msg));
});
rl.on("close", () => {
  queue.finally(() => process.exit(0));
});

process.stderr.write("[us-public-data-mcp] stdio bridge -> " + REMOTE + (RAPIDAPI_KEY ? " (RapidAPI key mode)" : " (free preview mode)") + "\n");
