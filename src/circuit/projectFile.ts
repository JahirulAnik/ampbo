// A project as a .ampbo file: JSON that people, Claude and ChatGPT can read and change too.
// One line per part, per wire and per line of code. Reading is forgiving (what is missing gets its usual value,
// a new part without a place gets a free one) and says exactly where a mistake is.
import { boards } from '../data';
import type { Board } from '../engine';
import { PART_3D } from './arrange';
import { findPin, findTerminal, parseEnd } from './catalog';
import { LIBRARY, compDef, defaultProps } from './library';
import { autoColor, freeSpot } from './place';
import { EMPTY_SKETCH, newProject, readProject, type ProjectProblem, type StudioPart, type StudioProject, type StudioWire, type TermRef } from './project';

/** The ending of project files, and the endings from when the app had other names: those files still open. */
export const FILE_ENDING = '.ampbo';
export const OLD_ENDINGS = ['.diodebench', '.circuitnest'];

// ---------- writing ----------

/** A value on one line, with spaces so it is easy to read: { "id": "R1", "x": 40 } */
function oneLine(v: unknown): string {
  if (Array.isArray(v)) return v.length ? `[${v.map(oneLine).join(', ')}]` : '[]';
  if (typeof v === 'object' && v !== null) {
    const items = Object.entries(v).filter(([, x]) => x !== undefined);
    return items.length ? `{ ${items.map(([k, x]) => `${JSON.stringify(k)}: ${oneLine(x)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(v) ?? 'null';
}

/** The text of a project file. */
export function projectFileText(p: StudioProject): string {
  const { name, description, boardId, parts, wires, code, ...rest } = p;
  const list = (items: string[]) => (items.length ? `[\n${items.map((x) => `    ${x}`).join(',\n')}\n  ]` : '[]');
  const lines: [string, string][] = [
    ['name', oneLine(name)],
    ['description', oneLine(description)],
    ['boardId', oneLine(boardId)],
    ['parts', list(parts.map(oneLine))],
    ['wires', list(wires.map(oneLine))],
    ['code', list(code.split('\n').map(oneLine))],
    ...Object.entries(rest)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]): [string, string] => [k, oneLine(v)]),
  ];
  return `{\n${lines.map(([k, v]) => `  ${JSON.stringify(k)}: ${v}`).join(',\n')}\n}\n`;
}

// ---------- JSON that knows where everything stands ----------

interface Node {
  from: number;
  to: number;
  v: string | number | boolean | null | Node[] | Map<string, Node>;
}
class JsonError extends Error {
  constructor(
    message: string,
    public from: number,
  ) {
    super(message);
  }
}
const MAX_DEPTH = 40;

function parseJson(text: string): Node {
  let i = 0;
  const fail = (message: string, at = i): never => {
    throw new JsonError(message, Math.min(at, Math.max(0, text.length - 1)));
  };
  const skip = () => {
    while (i < text.length && ' \t\r\n\uFEFF'.includes(text[i])) i++;
  };
  /** Reads what the pattern matches here (the pattern has the y flag). */
  const take = (re: RegExp) => {
    re.lastIndex = i;
    const m = re.exec(text)?.[0];
    if (m) i += m.length;
    return m;
  };
  const string = (): string => {
    const from = i;
    const raw = take(/"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y);
    if (raw === undefined) return fail('This text has no closing ", or a line break or a single \\ inside it.', from);
    return JSON.parse(raw) as string;
  };
  /** The items of a list or object. A comma after the last one is fine. */
  const items = (end: string, item: () => void) => {
    const open = i++;
    let last = i;
    for (let first = true; ; first = false) {
      skip();
      if (text[i] === end) return void i++;
      if (i >= text.length) return void fail(`The ${end === '}' ? '{' : '['} here is never closed.`, open);
      if (!first) {
        if (text[last] !== ',') fail('There is a comma missing before this.');
      }
      item();
      last = i;
      skip();
      if (text[i] === ',') {
        last = i;
        i++;
      } else last = i;
    }
  };
  const value = (depth: number): Node => {
    skip();
    const from = i;
    const c = text[i];
    if (depth > MAX_DEPTH) fail('This is nested too deep.');
    if (c === '{') {
      const v = new Map<string, Node>();
      items('}', () => {
        if (text[i] !== '"') fail('Here should be a name in quotes, like "code".');
        const key = string();
        skip();
        if (text[i] !== ':') fail(`There is a : missing after "${key}".`);
        i++;
        v.set(key, value(depth + 1));
      });
      return { from, to: i, v };
    }
    if (c === '[') {
      const v: Node[] = [];
      items(']', () => void v.push(value(depth + 1)));
      return { from, to: i, v };
    }
    if (c === '"') return { from, v: string(), to: i };
    const number = take(/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y);
    if (number !== undefined) return { from, to: i, v: Number(number) };
    const word = take(/true|false|null/y);
    if (word !== undefined) return { from, to: i, v: word === 'null' ? null : word === 'true' };
    return fail(c === undefined ? 'The file ends too early.' : 'This is not a value. A text needs quotes: "like this".');
  };
  const root = value(0);
  skip();
  if (i < text.length) fail('There is more text after the end of the project.');
  return root;
}

/** The plain value of a node. */
function plain(n: Node): unknown {
  if (n.v instanceof Map) return Object.fromEntries([...n.v].map(([k, x]) => [k, plain(x)]));
  return Array.isArray(n.v) ? n.v.map(plain) : n.v;
}

// ---------- reading ----------

/** Something wrong in the file, and where. */
export interface FileNote {
  severity: 'error' | 'warning';
  message: string;
  /** From this character of the text to that one. */
  from: number;
  to: number;
}
export interface FileReading {
  /** Missing when the file cannot be shown; then `problem` says why. */
  project?: StudioProject;
  problem?: ProjectProblem;
  notes: FileNote[];
  /** Where a part, a pin or a line of the code stands in the text. */
  find(what: { part?: string; pin?: string; line?: number }): { from: number; to: number };
}

const isMap = (n: Node | undefined): n is Node & { v: Map<string, Node> } => n?.v instanceof Map;

/** Reads the text of a project file: written by Ampbo (also older versions), by hand or by an AI assistant. */
export function readProjectText(text: string): FileReading {
  const notes: FileNote[] = [];
  const spots = { parts: new Map<string, Node>(), pins: new Map<string, Node>(), code: null as Node | null, start: { from: 0, to: Math.min(1, text.length) } };
  const find: FileReading['find'] = ({ part, pin, line }) => {
    if (line && spots.code) return (Array.isArray(spots.code.v) ? spots.code.v[line - 1] : undefined) ?? spots.code;
    return (part !== undefined ? spots.parts.get(part) : undefined) ?? (pin !== undefined ? spots.pins.get(pin) : undefined) ?? spots.start;
  };
  const note = (severity: FileNote['severity'], message: string, n: { from: number; to: number }) => void notes.push({ severity, message, from: n.from, to: n.to });
  const stop = (problem: ProjectProblem): FileReading => ({ problem, notes, find });

  let root: Node;
  try {
    root = parseJson(text);
  } catch (e) {
    if (!(e instanceof JsonError)) throw e;
    note('error', e.message, { from: e.from, to: e.from + 1 });
    return stop('damaged');
  }
  if (!isMap(root)) {
    note('error', 'A project starts with { and ends with }.', root);
    return stop('damaged');
  }
  const top = root.v;

  // the board
  const boardNode = top.get('boardId');
  const board = typeof boardNode?.v === 'string' ? boards.find((b) => b.id === boardNode.v) : undefined;
  if (!board) {
    note('error', `${boardNode ? 'This is not a board Ampbo knows.' : 'The project needs a "boardId".'} The boards: ${boards.map((b) => b.id).join(', ')}.`, boardNode ?? spots.start);
    return stop(typeof boardNode?.v === 'string' ? 'newer' : 'damaged');
  }

  let problem: ProjectProblem | null = null;
  const bad = (message: string, n: Node, kind: ProjectProblem = 'damaged') => {
    note('error', message, n);
    problem ??= kind;
  };
  const listOf = (key: string): Node[] => {
    const n = top.get(key);
    if (!n) return [];
    if (Array.isArray(n.v)) return n.v;
    bad(`"${key}" must be a list: [ ... ].`, n);
    return [];
  };

  // the parts
  const homeless = new Set<StudioPart>();
  const parts = listOf('parts').flatMap((n): StudioPart[] => {
    const idNode = isMap(n) ? n.v.get('id') : undefined;
    const typeNode = isMap(n) ? n.v.get('type') : undefined;
    if (!isMap(n) || typeof idNode?.v !== 'string' || !idNode.v || typeof typeNode?.v !== 'string') {
      bad('A part needs an "id" and a "type", like { "id": "LED1", "type": "led" }.', n);
      return [];
    }
    const id = idNode.v;
    if (spots.parts.has(id)) note('warning', `There are two parts called ${id}. The second one gets another name.`, idNode);
    else spots.parts.set(id, idNode);
    const def = LIBRARY.find((d) => d.type === typeNode.v);
    if (!def) {
      bad(`There is no part type "${typeNode.v}". The types: ${LIBRARY.map((d) => d.type).join(', ')}.`, typeNode, 'newer');
      return [];
    }
    const raw = plain(n) as Partial<StudioPart>;
    const props = readSettings(def.type, n.v.get('props'), note);
    const part: StudioPart = { ...raw, id, type: def.type, x: Number(raw.x), y: Number(raw.y), rot: [0, 90, 180, 270].includes(raw.rot as number) ? raw.rot! : 0, props };
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) homeless.add(part);
    return [part];
  });

  // the wires (when a part is not readable, its wires are not to blame)
  const quiet: Note = (severity, message, n) => problem === 'newer' || note(severity, message, n);
  const wires = listOf('wires').flatMap((n): StudioWire[] => {
    const [a, b] = ['a', 'b'].map((k) => (isMap(n) ? n.v.get(k) : undefined));
    const isEnd = (e: Node | undefined): e is Node => typeof e?.v === 'string' || (isMap(e) && (typeof e.v.get('pin')?.v === 'string' || (typeof e.v.get('part')?.v === 'string' && typeof e.v.get('term')?.v === 'string')));
    if (!isEnd(a) || !isEnd(b)) {
      bad('A wire needs two ends, like { "a": { "pin": "D9" }, "b": { "part": "R1", "term": "a" } }.', n);
      return [];
    }
    const raw = plain(n) as Partial<StudioWire>;
    return [{ ...raw, id: typeof raw.id === 'string' ? raw.id : '', a: readEnd(a, board, parts, spots.pins, quiet), b: readEnd(b, board, parts, spots.pins, quiet), color: typeof raw.color === 'string' ? raw.color : '' }];
  });

  // the code: one text, or a list of its lines
  const codeNode = top.get('code');
  spots.code = codeNode ?? null;
  let code = EMPTY_SKETCH;
  if (typeof codeNode?.v === 'string') code = codeNode.v;
  else if (Array.isArray(codeNode?.v)) {
    const wrong = codeNode.v.find((l) => typeof l.v !== 'string');
    if (wrong) bad('Every line of the code must be a text in quotes.', wrong);
    code = codeNode.v.map((l) => String(l.v)).join('\n');
  } else if (codeNode) bad('"code" must be a list with the lines of the sketch, or one text.', codeNode);
  if (problem) return stop(problem);

  const all = plain(root) as Partial<StudioProject>;
  const text2 = (v: unknown, other: string) => (typeof v === 'string' ? v : other);
  const fresh = newProject(board.id);
  const time = (v: unknown, other: number) => (Number.isFinite(v) ? (v as number) : other);
  let project: StudioProject = {
    ...all,
    id: text2(all.id, '') || fresh.id,
    name: text2(all.name, fresh.name),
    description: text2(all.description, ''),
    boardId: board.id,
    parts: parts.filter((p) => !homeless.has(p)),
    wires: [],
    code: code.replace(/\r\n/g, '\n'),
    created: time(all.created, fresh.created),
    updated: time(all.updated, time(all.created, fresh.updated)),
    // a file without any of these was not made by an older version, but by hand
    layout: Number.isFinite(all.layout) || all.created !== undefined ? all.layout : fresh.layout,
  };
  if (project.layout === undefined) delete project.layout;
  // parts without a place, in the order of the file
  for (const p of homeless) {
    const [x, y] = freeSpot(project, board, p.type, PART_3D);
    [p.x, p.y] = [Math.round(x), Math.round(y)];
    project = { ...project, parts: [...project.parts, p] };
  }
  project = { ...project, parts };
  const used = new Set(wires.map((w) => w.id));
  for (const w of wires) {
    let id = w.id;
    for (let n = 1; !id; n++) if (!used.has(`w${n}`)) used.add((id = `w${n}`));
    project = { ...project, wires: [...project.wires, { ...w, id, color: w.color || autoColor(project, board, w.a, w.b) }] };
  }
  const read = readProject(project);
  if (!read.project) {
    note('error', 'This is not a whole Ampbo project.', spots.start);
    return stop(read.problem);
  }
  return { project: read.project, notes, find };
}

type Note = (severity: FileNote['severity'], message: string, n: Node) => unknown;

/** The settings of a part: what is missing or impossible gets its usual value. */
function readSettings(type: string, n: Node | undefined, note: Note): StudioPart['props'] {
  const def = compDef(type);
  const props = defaultProps(type);
  if (!isMap(n)) return props;
  for (const [key, x] of n.v) {
    const d = def.props.find((p) => p.key === key);
    if (typeof x.v !== 'string' && !(typeof x.v === 'number' && Number.isFinite(x.v))) {
      note('warning', `"${key}" must be a number or a text.`, x);
      continue;
    }
    if (!d) {
      note('warning', `${def.name} has no setting "${key}".${def.props.length ? ` Its settings: ${def.props.map((p) => p.key).join(', ')}.` : ''}`, x);
      props[key] = x.v;
      continue;
    }
    if (d.choices) {
      const choice = d.choices.find((c) => String(c.value) === String(x.v));
      if (choice) props[key] = choice.value;
      else note('warning', `"${key}" must be one of ${d.choices.map((c) => c.value).join(', ')}.`, x);
    } else if (typeof d.value === 'number') {
      if (Number.isFinite(Number(x.v)) && x.v !== '') props[key] = Number(x.v);
      else note('warning', `"${key}" must be a number.`, x);
    } else props[key] = x.v;
  }
  return props;
}

/** One end of a wire. An end that does not exist is reported, and kept as it stands. */
function readEnd(n: Node, board: Board, parts: StudioPart[], pins: Map<string, Node>, note: Note): TermRef {
  if (typeof n.v === 'string') {
    const end = parseEnd(n.v, board, parts);
    if (!('problem' in end)) {
      if ('pin' in end && !pins.has(end.pin)) pins.set(end.pin, n);
      return end;
    }
    note('error', `This wire goes nowhere: ${end.problem}`, n);
    return { pin: n.v };
  }
  const raw = plain(n) as { pin?: string; part?: string; term?: string };
  if (raw.pin !== undefined) {
    const pin = findPin(board, raw.pin);
    if (typeof pin !== 'string') note('error', `This wire goes nowhere: ${pin.problem}`, n);
    const id = typeof pin === 'string' ? pin : raw.pin;
    if (!pins.has(id)) pins.set(id, n);
    return { pin: id };
  }
  const part = parts.find((p) => p.id === raw.part);
  const term = part ? findTerminal(part, raw.term!) : { problem: `there is no part called ${raw.part}. Parts: ${parts.map((p) => p.id).join(', ') || 'none'}.` };
  if (typeof term !== 'string') note('error', `This wire goes nowhere: ${term.problem}`, n);
  return { part: raw.part!, term: typeof term === 'string' ? term : raw.term! };
}
