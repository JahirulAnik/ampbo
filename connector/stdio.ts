// The connector for Claude Desktop on your own computer: Claude Desktop starts it and talks to it directly.
// In Claude Desktop's config: { "command": "node", "args": ["<path>/connector/dist/stdio.js"] }
// Setting: CIRCUITNEST_URL (where CircuitNest is published; default http://localhost:5173/).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './tools';

const SITE = process.env.CIRCUITNEST_URL ?? 'http://localhost:5173/';
await createServer(SITE).connect(new StdioServerTransport());
