// The Ampbo connector for Claude: tools that let Claude look up boards and parts, design a circuit with
// code, test it in the Ampbo simulator, and hand the user a link that opens the project in Ampbo.
// Everything is worked out from the request alone: nothing is stored, and no user data is kept.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod/v4';
import type { Board } from '../src/engine';
import { boards } from '../src/data';
import { CATEGORIES, LIBRARY, compDef, defaultProps } from '../src/circuit/library';
import { readShared, encodeProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../src/circuit/project';
import { PART_3D } from '../src/circuit/arrange';
import { boardText, findBoard, parseEnd, partText, pinsText } from '../src/circuit/catalog';
import { testProject, type TestRun } from '../src/circuit/testRun';
import { autoBreadboard } from '../src/circuit/autoBreadboard';
import { BLACK, RED, SIG, frame, make } from '../src/circuit/templates';
import { EXAMPLES, exampleBoard } from '../src/circuit/examples';
// the Ampbo logo, built into the connector so every Claude app can show it
import { LOGO_PNG } from './logo';
import { CODE_RULES } from '../src/sim/rules';

export const ICONS = [{ src: LOGO_PNG, mimeType: 'image/png', sizes: ['128x128'] }];

export const INSTRUCTIONS = `Ampbo is a free learning app where people build Arduino-style circuits and run their code in a simulator.
Use these tools to design a working project for the user and give them a link that opens it in Ampbo.
How to work:
1. Pick a board with list_boards (default: arduino-uno-r3) and read its pins with get_board. Use the pin ids for wires and the pin's "in code" name in the sketch.
2. Pick parts with list_parts. For beginners prefer the "Easy modules" (they have their resistor built in). A bare LED always needs a resistor (220–470 Ω). On 3.3 V boards, power sensors from 3V3 unless they need 5 V.
3. Call build_project with the parts, the wires and the full Arduino code. ${CODE_RULES} build_project tests the project in the simulator and reports problems: fix them and call it again until it reports none.
4. Always give the user the link from build_project and tell them to open it, then press Run.
PC link: the board can show what the user's real PC knows, for example the song that plays (YouTube in the browser, Spotify). Use Serial.begin(9600) and read whole lines with Serial.readStringUntil('\\n'). These lines arrive when something changes, and all of them when the board starts: SONG=title, ARTIST=name, PLAYING=1 or 0, TIME=17:05, LOAD=0 to 100 (how busy the PC is, percent). Only plain letters arrive. build_project tests without a PC, so nothing arrives there: show a waiting text first. Tell the user to press PC link and then Link my PC in the Workbench (Windows; the first time it asks them to open a small helper file), then Run.
If the user shares an Ampbo link, call check_project to see their project and what the simulator says about it.`;

const site = (base: string) => (base.endsWith('/') ? base : `${base}/`);
const linkFor = async (base: string, p: StudioProject) => `${site(base)}#/workbench/${await encodeProject(p)}`;
const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: 'text' as const, text: t }], isError: true });

const colorFor = (board: Board, a: TermRef, b: TermRef, n: number) => {
  const fns = [a, b].flatMap((r) => ('pin' in r ? (board.pins.find((p) => p.id === r.pin)?.functions ?? []) : []));
  if (fns.includes('gnd')) return BLACK;
  if (fns.some((f) => f.startsWith('power'))) return RED;
  return SIG[n % SIG.length];
};

function report(title: string, link: string, s: TestRun, seconds: number): string {
  return [
    title,
    `Open in Ampbo: ${link}`,
    '',
    s.error
      ? `The code does not compile${s.error.line ? ` (line ${s.error.line})` : ''}: ${s.error.message}`
      : s.problems
        ? `The simulator found ${s.problems} problem(s): see below. Fix them and call build_project again.`
        : `Tested for ${seconds} s in the simulator: no problems found.`,
    s.changes.length ? `What changed while it ran: ${s.changes.join('; ')}.` : '',
    '',
    s.description,
  ]
    .filter((l, i, a) => l !== '' || a[i - 1] !== '')
    .join('\n');
}

export function createServer(baseUrl: string): McpServer {
  const server = new McpServer({ name: 'ampbo', title: 'Ampbo', version: '1.0.0', icons: ICONS, websiteUrl: site(baseUrl) }, { instructions: INSTRUCTIONS });
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool(
    'list_boards',
    {
      title: 'List boards',
      description: 'The boards Ampbo can simulate (Arduino, ESP32, Raspberry Pi Pico, STM32...), with their logic voltage and pins by kind.',
      inputSchema: {},
      annotations: readOnly,
    },
    async () =>
      text(
        boards
          .map(boardText)
          .join('\n\n'),
      ),
  );

  server.registerTool(
    'get_board',
    {
      title: 'Get a board',
      description: 'Every pin of one board: its id (use it in wires), its name in Arduino code, what it can do, and warnings (boot pins, input-only pins).',
      inputSchema: { board_id: z.string().describe('Board id from list_boards, for example arduino-uno-r3') },
      annotations: readOnly,
    },
    async ({ board_id }) => {
      const b = findBoard(board_id);
      if (!b) return fail(`No board "${board_id}". Boards: ${boards.map((x) => x.id).join(', ')}.`);
      return text(`${b.name}, ${b.logicVoltage} V logic. Pins:\n${pinsText(b)}`);
    },
  );

  server.registerTool(
    'list_parts',
    {
      title: 'List parts',
      description: 'The parts you can use in build_project: their type, terminals (use them in wires as PARTID.terminal) and settings.',
      inputSchema: { category: z.string().optional().describe(`Only this group: ${CATEGORIES.join(', ')}`) },
      annotations: readOnly,
    },
    async ({ category }) => {
      const list = LIBRARY.filter((d) => !category || d.category.toLowerCase() === category.toLowerCase());
      if (!list.length) return fail(`No group "${category}". Groups: ${CATEGORIES.join(', ')}.`);
      return text(list.map(partText).join('\n'));
    },
  );

  server.registerTool(
    'build_project',
    {
      title: 'Build and test a project',
      description:
        'Builds an Ampbo project from parts, wires and Arduino code, tests it in the simulator, and returns a link that opens it in Ampbo plus what the simulator saw. Fix any problems it reports and call it again.',
      inputSchema: {
        name: z.string().describe('Project name, for example "Night light"'),
        board_id: z.string().default('arduino-uno-r3').describe('Board id from list_boards'),
        parts: z
          .array(
            z.object({
              id: z.string().describe('Short name used in wires, for example LED1 or R1'),
              type: z.string().describe('Part type from list_parts, for example led or resistor'),
              settings: z.record(z.string(), z.union([z.string(), z.number()])).optional().describe('Settings from list_parts, for example {"ohms": 220} or {"color": "green"}'),
            }),
          )
          .max(60)
          .describe('The parts, not counting the board (at most 60)'),
        wires: z
          .array(z.object({ from: z.string(), to: z.string() }))
          .max(200)
          .describe('Each wire joins two ends: a board pin id ("D9", "GND1", "5V") or a part terminal ("LED1.a", "R1.b")'),
        code: z.string().max(40000).describe('The whole Arduino sketch (setup and loop)'),
        description: z.string().optional().describe('What it does and how to use it, in one or two sentences'),
        breadboard: z.boolean().default(false).describe('Put the small parts on a breadboard and wire it like a real one'),
        seconds: z.number().min(1).max(10).default(3).describe('How long to run the simulation'),
      },
      annotations: readOnly,
    },
    async (args) => {
      const board = findBoard(args.board_id);
      if (!board) return fail(`No board "${args.board_id}". Boards: ${boards.map((b) => b.id).join(', ')}.`);
      const errors: string[] = [];
      const ids = new Set<string>();
      const { x0, y0 } = frame(board);
      let x = x0;
      let y = y0;
      let rowH = 0;
      const parts: StudioPart[] = [];
      for (const p of args.parts) {
        if (!LIBRARY.some((d) => d.type === p.type)) {
          errors.push(`Part ${p.id}: there is no part type "${p.type}". Call list_parts.`);
          continue;
        }
        if (ids.has(p.id) || !/^[A-Za-z][\w-]*$/.test(p.id)) {
          errors.push(`Part id "${p.id}" is ${ids.has(p.id) ? 'used twice' : 'not a simple name (letters and digits, like LED1)'}.`);
          continue;
        }
        ids.add(p.id);
        const def = compDef(p.type);
        const props = defaultProps(p.type);
        for (const [k, v] of Object.entries(p.settings ?? {})) {
          const pd = def.props.find((d) => d.key === k);
          if (!pd) {
            errors.push(`Part ${p.id}: ${def.name} has no setting "${k}"${def.props.length ? ` (settings: ${def.props.map((d) => d.key).join(', ')})` : ''}.`);
            continue;
          }
          if (pd.choices && !pd.choices.some((c) => String(c.value) === String(v))) {
            errors.push(`Part ${p.id}: "${k}" must be one of ${pd.choices.map((c) => c.value).join(', ')}.`);
            continue;
          }
          props[k] = pd.kind === 'choice' && typeof pd.value === 'string' ? String(v) : Number(v);
        }
        // lay the parts out in rows beside the board, with room for their size in 3D
        const w = def.w * PART_3D;
        const h = def.h * PART_3D;
        if (x > x0 && x + w > x0 + 700) {
          x = x0;
          y += rowH + 50;
          rowH = 0;
        }
        parts.push({ id: p.id, type: p.type, x: Math.round(x + w / 2), y: Math.round(y + h / 2), rot: 0, props });
        x += w + 45;
        rowH = Math.max(rowH, h);
      }
      const wires: StudioWire[] = [];
      args.wires.forEach((w, i) => {
        const a = parseEnd(w.from, board, parts);
        const b = parseEnd(w.to, board, parts);
        if ('problem' in a) errors.push(`Wire ${i + 1}: ${a.problem}`);
        if ('problem' in b) errors.push(`Wire ${i + 1}: ${b.problem}`);
        if (!('problem' in a) && !('problem' in b)) wires.push({ id: `w${i}`, a, b, color: colorFor(board, a, b, i) });
      });
      if (errors.length) return fail(`Nothing was built. Please fix:\n- ${errors.join('\n- ')}`);
      let project = make(board, args.name, args.description ?? '', parts, wires, args.code);
      if (args.breadboard) project = autoBreadboard(project, board).project;
      const s = testProject(project, board, args.seconds);
      return text(report(`Built "${args.name}" on the ${board.name}.`, await linkFor(baseUrl, project), s, args.seconds));
    },
  );

  server.registerTool(
    'check_project',
    {
      title: 'Check an Ampbo project',
      description: "Opens an Ampbo share link (the user gets it from the project menu: Copy share link), runs it in the simulator and describes it: parts, connections, code, readings and problems.",
      inputSchema: {
        link: z.string().max(40000).describe('An Ampbo share link, or the code after #/workbench/'),
        seconds: z.number().min(1).max(10).default(3),
      },
      annotations: readOnly,
    },
    async ({ link, seconds }) => {
      const code = link.includes('#/workbench/') ? link.slice(link.indexOf('#/workbench/') + '#/workbench/'.length) : link.trim();
      const { project, problem } = await readShared(code.split(/[?\s]/)[0]);
      if (problem === 'newer') return fail('This project uses a part or board this connector does not know yet. Update the connector, or open the link in Ampbo.');
      if (!project) return fail('That does not look like an Ampbo share link. In Ampbo, open the project menu (the name of the project, at the top left) and choose Copy share link.');
      const board = boards.find((b) => b.id === project.boardId);
      if (!board) return fail(`The project uses a board this connector does not know (${project.boardId}).`);
      const s = testProject(project, board, seconds);
      return text(report(`"${project.name}" on the ${board.name}.`, await linkFor(baseUrl, project), s, seconds));
    },
  );

  server.registerTool(
    'list_examples',
    {
      title: 'List example projects',
      description: 'Ready-made Ampbo example projects (blinking LED, traffic light, night light...) with a link to open each one.',
      inputSchema: { board_id: z.string().optional().describe('Board to build them all on. Without it, each example comes on its own board') },
      annotations: readOnly,
    },
    async ({ board_id }) => {
      const board = board_id ? findBoard(board_id) : undefined;
      if (board_id && !board) return fail(`No board "${board_id}".`);
      if (board?.language === 'python') return fail(`The ${board.name} runs Python, and the examples are Arduino projects. Pick an Arduino-style board, for example arduino-uno-r3.`);
      const lines: string[] = [];
      for (const e of EXAMPLES) {
        const on = board ?? exampleBoard(e);
        lines.push(`- ${e.title} (${on.name}, ${e.difficulty}, ${e.minutes} min): ${e.summary}\n  ${await linkFor(baseUrl, e.build(on))}`);
      }
      return text(lines.join('\n'));
    },
  );

  return server;
}
