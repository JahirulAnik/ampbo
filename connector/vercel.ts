// The connector on Vercel: the same server as http.ts, as a Vercel function at https://<your site>/mcp.
// The project links point to the same site (or to CIRCUITNEST_URL when it is set).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleMcp, originOf } from './handler';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleMcp(req, res, process.env.CIRCUITNEST_URL || originOf(req));
}
