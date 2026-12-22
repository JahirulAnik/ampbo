// The Diodebench connector for Claude: tools that let Claude look up boards and parts, design a circuit with
// code, test it in the Diodebench simulator, and hand the user a link that opens the project in Diodebench.
// Everything is worked out from the request alone: nothing is stored, and no user data is kept.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as z from 'zod/v4';
import type { Board } from '../src/engine';
import { boards } from '../src/data';
import { CATEGORIES, LIBRARY, compDef, defaultProps } from '../src/circuit/library';
import { readShared, encodeProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../src/circuit/project';
import { StudioEngine } from '../src/circuit/engine';
import { checkCircuit } from '../src/circuit/checks';
import { autoBreadboard } from '../src/circuit/autoBreadboard';
import { describeProject } from '../src/circuit/describe';
import { BLACK, RED, SIG, frame, make } from '../src/circuit/templates';
import { EXAMPLES } from '../src/circuit/examples';
// the Diodebench logo, built into the connector so every Claude app can show it
import { LOGO_PNG } from './logo';
import { LIBRARY_NAMES } from '../src/sim/compile';

export const ICONS = [{ src: LOGO_PNG, mimeType: 'image/png', sizes: ['128x128'] }];

export const INSTRUCTIONS = `Diodebench is a free learning app where people build Arduino-style circuits and run their code in a simulator.
Use these tools to design a working project for the user and give them a link that opens it in Diodebench.
How to work:
1. Pick a board with list_boards (default: arduino-uno-r3) and read its pins with get_board. Use the pin ids for wires and the pin's "in code" name in the sketch.
2. Pick parts with list_parts. For beginners prefer the "Easy modules" (they have their resistor built in). A bare LED always needs a resistor (220–470 Ω). On 3.3 V boards, power sensors from 3V3 unless they need 5 V.
3. Call build_project with the parts, the wires and the full Arduino code. The simulator runs these libraries: ${LIBRARY_NAMES}. The sketch can use normal Arduino C++: struct, enum, simple classes, references, char arrays with sprintf(), String, attachInterrupt() and EEPROM. It cannot use WiFi, Bluetooth, other libraries, templates, inheritance, lambdas, new, or chip registers like PORTB. build_project tests the project in the simulator and reports problems: fix them and call it again until it reports none.
4. Always give the user the link from build_project and tell them to open it, then press ▶ Run.
If the user shares a Diodebench link, call check_project to see their project and what the simulator says about it.`;

const site = (base: string) => (base.endsWith('/') ? base : `${base}/`);
const linkFor = async (base: string, p: StudioProject) => `${site(base)}#/workbench/${await encodeProject(p)}`;
const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] });
const fail = (t: string) => ({ content: [{ type: 'text' as const, text: t }], isError: true });

const findBoard = (id: string): Board | undefined => boards.find((b) => b.id === id.trim().toLowerCase()) ?? boards.find((b) => b.name.toLowerCase() === id.trim().toLowerCase());

/** One line per kind of pin, so Claude sees the whole board at a glance. */
function pinSummary(b: Board): string {
  const by = (f: (fns: string[]) => boolean) => b.pins.filter((p) => f(p.functions)).map((p) => p.id);
  const list = (ids: string[]) => (ids.length ? ids.join(', ') : 'none');
  return [
    `digital: ${list(by((f) => f.includes('digital')))}`,
    `PWM (analogWrite): ${list(by((f) => f.includes('pwm')))}`,
    `analog in (analogRead): ${list(by((f) => f.includes('adc')))}`,
    `I2C: ${list(by((f) => f.some((x) => /^i2c\d?-(sda|scl)$/.test(x))))}`,
    `power: ${list(by((f) => f.some((x) => x.startsWith('power'))))}; ground: ${list(by((f) => f.includes('gnd')))}`,
  ].join('\n  ');
}

/** "D9" / "pin:D9" / "9" → a pin of the board; "R1.a" → a part terminal. */
function parseEnd(s: string, board: Board, parts: StudioPart[]): TermRef | string {
  const raw = s.trim();
  const dot = raw.indexOf('.');
  if (dot > 0 && !raw.toLowerCase().startsWith('pin:')) {
    const id = raw.slice(0, dot);
    const term = raw.slice(dot + 1);
    const part = parts.find((p) => p.id === id);
    if (!part) return `"${raw}": there is no part called ${id}. Parts: ${parts.map((p) => p.id).join(', ') || 'none'}.`;
    const t = compDef(part.type).terminals.find((x) => x.id === term) ?? compDef(part.type).terminals.find((x) => x.label.toLowerCase().startsWith(term.toLowerCase()));
    if (!t) return `"${raw}": ${id} (${compDef(part.type).name}) has no terminal "${term}". Its terminals: ${compDef(part.type).terminals.map((x) => `${x.id} (${x.label})`).join(', ')}.`;
    return { part: id, term: t.id };
  }
  const name = raw.replace(/^pin:/i, '');
  const pin = board.pins.find((p) => p.id.toLowerCase() === name.toLowerCase()) ?? board.pins.find((p) => (p.code ?? '').toLowerCase() === name.toLowerCase());
  if (!pin) return `"${raw}": the ${board.name} has no pin "${name}". Call get_board to see its pins.`;
  return { pin: pin.id };
}

const colorFor = (board: Board, a: TermRef, b: TermRef, n: number) => {
  const fns = [a, b].flatMap((r) => ('pin' in r ? (board.pins.find((p) => p.id === r.pin)?.functions ?? []) : []));
  if (fns.includes('gnd')) return BLACK;
  if (fns.some((f) => f.startsWith('power'))) return RED;
  return SIG[n % SIG.length];
};

/** Runs the project for a few seconds of simulated time and reports what happened, including what changed. */
function simulate(project: StudioProject, board: Board, seconds = 3) {
  const eng = new StudioEngine(project, board);
  const error = board.language === 'python' ? null : eng.start(project.code);
  const seen = new Map<string, { lo: number; hi: number; what: string }>();
  const note = (id: string, what: string, v: number) => {
    const s = seen.get(id) ?? { lo: v, hi: v, what };
    s.lo = Math.min(s.lo, v);
    s.hi = Math.max(s.hi, v);
    seen.set(id, s);
  };
  if (!error && eng.sim) {
    for (let t = 0; t < seconds * 1000; t += 20) {
      eng.step(20);
      for (const [id, r] of Object.entries(eng.result.parts)) {
        if (r.brightness !== undefined) note(id, 'brightness', r.brightness);
        if (r.on !== undefined) note(id, 'on', r.on ? 1 : 0);
        if (r.speed !== undefined) note(id, 'speed', r.speed);
      }
    }
  }
  const findings = checkCircuit(project, board, eng.result, eng.burnt, Boolean(eng.sim));
  const changes = [...seen].filter(([, s]) => s.hi - s.lo > 0.05).map(([id, s]) => (s.what === 'on' ? `${id} switched on and off` : `${id} ${s.what} changed between ${Math.round(s.lo * 100)}% and ${Math.round(s.hi * 100)}%`));
  const description = describeProject(project, board, { result: eng.result, running: Boolean(eng.sim), findings, serial: eng.sim?.rt.serialOut ?? '', error, burnt: eng.burnt });
  const problems = findings.filter((f) => f.severity !== 'info').length + (error ? 1 : 0) + eng.burnt.size;
  return { description, changes, problems, error };
}

function report(title: string, link: string, s: ReturnType<typeof simulate>, seconds: number): string {
  return [
    title,
    `Open in Diodebench: ${link}`,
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
  const server = new McpServer({ name: 'diodebench', title: 'Diodebench', version: '1.0.0', icons: ICONS, websiteUrl: site(baseUrl) }, { instructions: INSTRUCTIONS });
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool(
    'list_boards',
    {
      title: 'List boards',
      description: 'The boards Diodebench can simulate (Arduino, ESP32, Raspberry Pi Pico, STM32...), with their logic voltage and pins by kind.',
      inputSchema: {},
      annotations: readOnly,
    },
    async () =>
      text(
        boards
          .map((b) => `${b.id}: ${b.name}, ${b.logicVoltage} V logic${b.language === 'python' ? ' (runs Python: the simulator cannot run its code, circuits with batteries still work)' : ''}\n  ${pinSummary(b)}`)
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
      const lines = b.pins.map((p) => {
        const warn = [p.boot ? `careful: ${p.boot.message}` : '', p.maxCurrentMa ? `max ${p.maxCurrentMa} mA` : ''].filter(Boolean).join('; ');
        return `- ${p.id} (in code: ${p.code ?? p.id}): ${p.label}; ${p.functions.join(', ')}${warn ? `; ${warn}` : ''}`;
      });
      return text(`${b.name}, ${b.logicVoltage} V logic. Pins:\n${lines.join('\n')}`);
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
      return text(
        list
          .map((d) => {
            const props = d.props.map((p) => `${p.key}=${p.choices ? p.choices.map((c) => c.value).join('|') : `${p.min ?? ''}..${p.max ?? ''}${p.unit ? ` ${p.unit}` : ''}`} (default ${p.value})`);
            return `${d.type}: ${d.name} [${d.category}] — ${d.description}\n  terminals: ${d.terminals.map((t) => `${t.id} (${t.label})`).join(', ')}${props.length ? `\n  settings: ${props.join('; ')}` : ''}`;
          })
          .join('\n'),
      );
    },
  );

  server.registerTool(
    'build_project',
    {
      title: 'Build and test a project',
      description:
        'Builds a Diodebench project from parts, wires and Arduino code, tests it in the simulator, and returns a link that opens it in Diodebench plus what the simulator saw. Fix any problems it reports and call it again.',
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
        // lay the parts out in rows beside the board
        if (x > x0 + 520) {
          x = x0;
          y += rowH + 60;
          rowH = 0;
        }
        parts.push({ id: p.id, type: p.type, x: Math.round(x + def.w / 2), y: Math.round(y + def.h / 2), rot: 0, props });
        x += def.w + 50;
        rowH = Math.max(rowH, def.h);
      }
      const wires: StudioWire[] = [];
      args.wires.forEach((w, i) => {
        const a = parseEnd(w.from, board, parts);
        const b = parseEnd(w.to, board, parts);
        if (typeof a === 'string') errors.push(`Wire ${i + 1}: ${a}`);
        if (typeof b === 'string') errors.push(`Wire ${i + 1}: ${b}`);
        if (typeof a !== 'string' && typeof b !== 'string') wires.push({ id: `w${i}`, a, b, color: colorFor(board, a, b, i) });
      });
      if (errors.length) return fail(`Nothing was built. Please fix:\n- ${errors.join('\n- ')}`);
      let project = make(board, args.name, args.description ?? '', parts, wires, args.code);
      if (args.breadboard) project = autoBreadboard(project, board).project;
      const s = simulate(project, board, args.seconds);
      return text(report(`Built "${args.name}" on the ${board.name}.`, await linkFor(baseUrl, project), s, args.seconds));
    },
  );

  server.registerTool(
    'check_project',
    {
      title: 'Check a Diodebench project',
      description: "Opens a Diodebench share link (the user gets it from the project menu: Copy share link), runs it in the simulator and describes it: parts, connections, code, readings and problems.",
      inputSchema: {
        link: z.string().max(40000).describe('A Diodebench share link, or the code after #/workbench/'),
        seconds: z.number().min(1).max(10).default(3),
      },
      annotations: readOnly,
    },
    async ({ link, seconds }) => {
      const code = link.includes('#/workbench/') ? link.slice(link.indexOf('#/workbench/') + '#/workbench/'.length) : link.trim();
      const { project, problem } = await readShared(code.split(/[?\s]/)[0]);
      if (problem === 'newer') return fail('This project uses a part or board this connector does not know yet. Update the connector, or open the link in Diodebench.');
      if (!project) return fail('That does not look like a Diodebench share link. In Diodebench, open the project menu (☰ next to the project name) and choose Copy share link.');
      const board = boards.find((b) => b.id === project.boardId);
      if (!board) return fail(`The project uses a board this connector does not know (${project.boardId}).`);
      const s = simulate(project, board, seconds);
      return text(report(`"${project.name}" on the ${board.name}.`, await linkFor(baseUrl, project), s, seconds));
    },
  );

  server.registerTool(
    'list_examples',
    {
      title: 'List example projects',
      description: 'Ready-made Diodebench example projects (blinking LED, traffic light, night light...) with a link to open each one.',
      inputSchema: { board_id: z.string().default('arduino-uno-r3').describe('Board to build them on') },
      annotations: readOnly,
    },
    async ({ board_id }) => {
      const board = findBoard(board_id);
      if (!board) return fail(`No board "${board_id}".`);
      const lines: string[] = [];
      for (const e of EXAMPLES) {
        const p = e.build(board);
        if (!p) continue;
        lines.push(`- ${e.title} (${e.difficulty}, ${e.minutes} min): ${e.summary}\n  ${await linkFor(baseUrl, p)}`);
      }
      return text(lines.join('\n'));
    },
  );

  return server;
}
