// The connector as a web server, for Claude's "custom connector" (claude.ai, the Claude apps).
// Start: node connector/dist/http.js   Settings: PORT (default 8787), CIRCUITNEST_URL (where CircuitNest is published).
import { createServer as createHttpServer } from 'node:http';
import { handleMcp, originOf, sendJson } from './handler';

const PORT = Number(process.env.PORT ?? 8787);
const SITE = process.env.CIRCUITNEST_URL ?? 'http://localhost:5173/';

const server = createHttpServer(async (req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`CircuitNest connector for Claude.\nAdd this address as a custom connector in Claude: ${originOf(req)}mcp\nProject links open at: ${SITE}\n`);
    return;
  }
  if (path !== '/mcp') return sendJson(res, 404, { error: 'not found' });
  await handleMcp(req, res, SITE);
});

server.listen(PORT, () => console.log(`CircuitNest connector: http://localhost:${PORT}/mcp (project links open at ${SITE})`));
