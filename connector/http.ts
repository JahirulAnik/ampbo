// The connector as a web server, for Claude's "custom connector" (claude.ai, the Claude apps).
// Start: node connector/dist/http.js   Settings: PORT (default 8787), CIRCUITNEST_URL (where CircuitNest is published).
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './tools';

const PORT = Number(process.env.PORT ?? 8787);
const SITE = process.env.CIRCUITNEST_URL ?? 'http://localhost:5173/';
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

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const server = createHttpServer(async (req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`CircuitNest connector for Claude.\nAdd this address as a custom connector in Claude: ${req.headers['x-forwarded-proto'] ?? 'http'}://${req.headers.host}/mcp\nProject links open at: ${SITE}\n`);
    return;
  }
  if (path !== '/mcp') return json(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return json(res, 405, { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  let body: unknown;
  try {
    body = await readBody(req);
  } catch (e) {
    return json(res, (e as Error).message === 'too large' ? 413 : 400, { jsonrpc: '2.0', error: { code: -32700, message: 'Bad request' }, id: null });
  }
  // stateless: a fresh server for every request, nothing is kept between requests
  const mcp = createServer(SITE);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => {
    void transport.close();
    void mcp.close();
  });
  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    console.error('MCP request failed:', e);
    if (!res.headersSent) json(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
  }
});

server.listen(PORT, () => console.log(`CircuitNest connector: http://localhost:${PORT}/mcp (project links open at ${SITE})`));
