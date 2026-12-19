// Answers one MCP request (POST /mcp) with a fresh, stateless connector. Shared by the local web server
// (http.ts) and the hosted version (vercel.ts), so both behave the same.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './tools';

const MAX_BODY = 512 * 1024;

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

export const sendJson = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

/** The address people reach this server at, e.g. https://circuitnest.vercel.app/ */
export function originOf(req: IncomingMessage): string {
  const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost'}/`;
}

/** Handles a request to the MCP endpoint. `site` is where CircuitNest is published (the links point there). */
export async function handleMcp(req: IncomingMessage, res: ServerResponse, site: string): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Use POST. This is the CircuitNest connector for Claude: add this address as a custom connector in Claude.' }, id: null });
    return;
  }
  let body: unknown;
  try {
    body = await readBody(req);
  } catch (e) {
    sendJson(res, (e as Error).message === 'too large' ? 413 : 400, { jsonrpc: '2.0', error: { code: -32700, message: 'The request could not be read.' }, id: null });
    return;
  }
  // stateless: a fresh server for every request, nothing is kept between requests; plain JSON answers (no streams)
  const mcp = createServer(site);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void mcp.close();
  });
  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    console.error('MCP request failed:', e);
    if (!res.headersSent) sendJson(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'The CircuitNest connector hit an unexpected error. Please try again.' }, id: null });
  }
}
