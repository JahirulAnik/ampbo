# Diodebench connector for Claude

A connector lets people use Diodebench from inside Claude (claude.ai and the Claude apps) with **their own
Claude account**. They ask, for example, “build me a traffic light on an Arduino Uno”, and Claude designs the
circuit and the code, tests it in the Diodebench simulator, fixes any problems, and gives them a link that opens
the finished project in Diodebench.

It is an MCP server (Model Context Protocol, the standard way Claude connects to tools). It keeps no data: every
request is worked out on its own, and projects travel inside the link.

## What Claude can do with it

| Tool | What it does |
| --- | --- |
| `list_boards` | The boards Diodebench simulates, with their pins by kind |
| `get_board` | Every pin of one board, with its name in Arduino code and warnings |
| `list_parts` | The parts, their terminals and settings |
| `build_project` | Builds a project from parts, wires and code, tests it for a few seconds in the simulator, and returns a link plus what the simulator saw (readings, what blinked, serial output, problems) |
| `check_project` | Reads a Diodebench share link (project menu → Copy share link), runs it and describes it |
| `list_examples` | The example projects, with a link to each |

## Build it

```powershell
npm run connector:build
```

This makes two stand-alone files in `connector/dist/` (everything is inside them; they need only Node 22):

* `http.js`: the web server, for Claude’s **custom connector**.
* `stdio.js`: the local version, for **Claude Desktop** on your own computer.

Setting for both: `DIODEBENCH_URL`, the address where Diodebench is published (the links point there).
Default: `http://localhost:5173/`, which works only on your computer while `npm run dev` is running. To open the
projects on the website, use `https://diodebench.vercel.app/`.

## Claude Desktop extension (one-click install)

`npm run build:mcpb` makes `release/diodebench.mcpb`: the connector with its logo, description and author, as a
Claude Desktop Extension. Install it in Claude Desktop: Settings → Extensions → Advanced settings → Install
Extension…, or drag the file onto the Extensions page. You can give this file to anyone who uses Claude Desktop.

Claude Desktop shows **“Unknown developer”** for every extension installed from a file, even though the manifest
names the author: only connectors listed in Claude’s Connectors Directory show their publisher. The directory no
longer accepts `.mcpb` files, so the way to a listing with your name is the hosted connector (see DIRECTORY.md).

## Try it on your own computer (Claude Desktop, settings file)

1. Run `npm run connector:build`, and keep Diodebench running with `npm run dev`.
2. In Claude Desktop: **Settings → Developer → Edit Config**. In `claude_desktop_config.json`, add:

   ```json
   {
     "mcpServers": {
       "diodebench": {
         "command": "node",
         "args": ["C:\\path\\to\\diodebench\\connector\\dist\\stdio.js"],
         "env": { "DIODEBENCH_URL": "http://localhost:5173/" }
       }
     }
   }
   ```

   (If the file already has `mcpServers`, add only the `diodebench` entry.)
3. Quit Claude Desktop completely and open it again. Ask: “Use Diodebench to build a blinking LED on an Arduino Uno.”

## Offer it to everyone

**It is online:** the connector runs at `https://diodebench.vercel.app/mcp`, next to the website, and anyone can add it
in Claude. The steps, plus ready-to-paste text for Claude’s Connectors Directory: [DIRECTORY.md](DIRECTORY.md).
(`npm run build:vercel` builds exactly what Vercel deploys.)

### Or host the connector on its own

1. **Publish Diodebench first**, so the links work for everyone (see [Publishing](../docs/HOW_IT_WORKS.md#publishing)).
2. **Host the connector** on any service that runs Node 22, for example Render, Railway or Fly.io:
   * Build command: `npm ci && npm run connector:build`
   * Start command: `npm run connector:start`
   * Environment: `DIODEBENCH_URL=https://<your Diodebench address>/` (the service sets `PORT` itself)
   * Opening the service’s address in a browser shows a short page with the connector address (`…/mcp`).
3. **Add it in Claude**: Settings → Connectors → **Add custom connector**, name “Diodebench”, URL
   `https://<your connector address>/mcp`. Everyone can add it the same way; you can share the address on the
   Diodebench site.
4. Later, you can submit it to Anthropic’s connector directory so people find it inside Claude.

### Good to know

* The connector needs no sign-in: it only reads the request, runs the simulator and answers. It stores nothing.
* It runs the Arduino code people send, in the Diodebench simulator. The simulator turns the code into a
  limited form of JavaScript: only numbers, quoted text and simple names pass through, and loops pause
  themselves, so a sketch cannot take over the server or run forever. Still, use your host’s request limits
  (rate limiting) once it is public.
* The built files include these open-source libraries (MIT license): the MCP TypeScript SDK and zod, plus their
  own dependencies.

## Test it

`npm test` includes `tests/connector.test.ts`, which talks to the connector the way Claude does.
