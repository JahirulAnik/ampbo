import { boards } from '../data';
import type { Board } from '../engine';
import { bodyBox, boardScale } from './layout';
import { partBox, spreadParts } from './arrange';
import { plugs, seatOnBreadboards } from './breadboard';
import { LIBRARY } from './library';
import { getItem, getJson, removeItem, setItem, setStorageProblem } from '../storage';
// A Studio project: the board, the parts placed around it, the wires between any two terminals, and the code.

/** One end of a wire: a terminal of a part, or a pin of the board. */
export type TermRef = { part: string; term: string } | { pin: string };

export interface StudioPart {
  id: string;
  type: string;
  x: number;
  y: number;
  rot: 0 | 90 | 180 | 270;
  props: Record<string, number | string>;
}

export interface StudioWire {
  id: string;
  a: TermRef;
  b: TermRef;
  color: string;
}

export interface StudioProject {
  id: string;
  name: string;
  description: string;
  boardId: string;
  parts: StudioPart[];
  wires: StudioWire[];
  code: string;
  created: number;
  updated: number;
  /** Set when the project was started from a mission. */
  mission?: string;
  /** Set when the project is a copy of an example project. */
  from?: string;
  /** Canvas layout version: 3 = boards drawn at real-world scale (4.6 px per mm), 4 = and with their real height. */
  layout?: number;
  /** One of the two projects the Workbench makes on a first visit. */
  starter?: boolean;
}

/** A starter project nobody has changed: it is not saved in the account (every new computer makes its own). */
export const isUntouchedStarter = (p: StudioProject) => Boolean(p.starter) && p.updated === p.created;

export const refKey = (r: TermRef): string => ('pin' in r ? `pin:${r.pin}` : `${r.part}.${r.term}`);
export const sameRef = (a: TermRef, b: TermRef) => refKey(a) === refKey(b);

export const WIRE_COLORS = ['#e53935', '#212121', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#06b6d4', '#ec4899', '#f8fafc'];

export const EMPTY_SKETCH = `// Your project's code. Press Run to try it on the virtual board.
void setup() {
  Serial.begin(9600);
}

void loop() {
}
`;

export function newProject(boardId: string, name = 'My project'): StudioProject {
  const now = Date.now();
  return { id: `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, description: '', boardId, parts: [], wires: [], code: EMPTY_SKETCH, created: now, updated: now, layout: 4 };
}

// ---------- storage ----------

const KEY = 'board-explorer:projects';

const CURRENT_KEY = 'board-explorer:project-current';
/** Makes an already saved project the one the Workbench opens. */
export const selectProject = (id: string) => void setItem(CURRENT_KEY, id);
export const selectedProject = () => getItem(CURRENT_KEY) ?? '';

const MADE_KEY = 'board-explorer:project-made';
/** Remembers a project the way the app made it (from an example, a lesson, a link), to see later whether anyone worked on it. */
export const rememberMade = (p: StudioProject) => void setItem(MADE_KEY, JSON.stringify({ id: p.id, updated: p.updated }));
/** Nobody worked on this project since the app made it: it can be made again the same way, so nothing is lost without it. */
export function isUntouched(p: StudioProject): boolean {
  const made = getJson<{ id?: string; updated?: number } | null>(MADE_KEY, null);
  return isUntouchedStarter(p) || (made?.id === p.id && made.updated === p.updated);
}
/** From now on that project counts as theirs (it is in their account). */
export const forgetMade = () => removeItem(MADE_KEY);

/** Projects saved before boards were drawn at real-world scale: move the parts next to the (smaller) board. */
function upgradeLayout(p: StudioProject): StudioProject {
  if (p.layout === 4) return p;
  const b = boards.find((x) => x.id === p.boardId);
  if (!b) return { ...p, layout: 4 };
  if (p.layout === 3) return upgradeHeight(p, b);
  const nb = bodyBox(b);
  // layout 2 drew boards at 7.1 px per mm; before that, at the flat-view image size
  const k = p.layout === 2 ? 7.1 / (b.image.body.width / b.model3d.pcb.width) : 1;
  const old = { x: b.image.body.x * k, y: b.image.body.y * k, width: b.image.body.width * k };
  const dx = nb.x + nb.width - (old.x + old.width);
  const dy = nb.y - old.y;
  const sx = Math.round(dx / 10) * 10;
  const sy = Math.round(dy / 10) * 10;
  return upgradeHeight({ ...p, layout: 3, parts: p.parts.map((x) => ({ ...x, x: x.x + sx, y: x.y + sy })) }, b);
}

/** Layout 3 drew some boards too tall (Nano, ESP32 DevKit, Pico) or too short (Uno): what is below the board follows its edge. */
function upgradeHeight(p: StudioProject, b: Board): StudioProject {
  const box = bodyBox(b);
  const oldEnd = box.y + b.image.body.height * boardScale(b);
  const dy = Math.round((box.y + box.height - oldEnd) / 10) * 10;
  const below = new Set(p.parts.filter((x) => partBox(x).y0 > oldEnd - 10).map((x) => x.id));
  // parts on a breadboard go where it goes
  for (const { part, bb } of plugs(p)) {
    if (below.has(bb)) below.add(part);
    else below.delete(part);
  }
  if (!dy || !below.size) return { ...p, layout: 4 };
  return spreadParts({ ...p, layout: 4, parts: p.parts.map((x) => (below.has(x.id) ? { ...x, y: x.y + dy } : x)) }, b);
}

/** Two parts with the same name (an older bug) would share wires: give the later one a new name. */
function uniqueIds(p: StudioProject): StudioProject {
  const seen = new Set<string>();
  let changed = false;
  const parts = p.parts.map((x) => {
    if (!seen.has(x.id)) {
      seen.add(x.id);
      return x;
    }
    const prefix = x.id.replace(/\d+$/, '');
    let n = 1;
    while (seen.has(`${prefix}${n}`) || p.parts.some((q) => q.id === `${prefix}${n}`)) n++;
    seen.add(`${prefix}${n}`);
    changed = true;
    return { ...x, id: `${prefix}${n}` };
  });
  // wires too: "Wire it" once gave two of them the same id
  const seenWires = new Set<string>();
  const wires = p.wires.map((w) => {
    let id = w.id;
    for (let n = 2; seenWires.has(id); n++) id = `${w.id}-${n}`;
    seenWires.add(id);
    if (id === w.id) return w;
    changed = true;
    return { ...w, id };
  });
  return changed ? { ...p, parts, wires } : p;
}

// ---------- reading one project ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRef = (r: unknown) => isObj(r) && (typeof r.pin === 'string' || (typeof r.part === 'string' && typeof r.term === 'string'));
const isPart = (x: unknown) => isObj(x) && typeof x.id === 'string' && typeof x.type === 'string';
const isSetting = (v: unknown) => typeof v === 'string' || Number.isFinite(v);
const isWire = (w: unknown) => isObj(w) && typeof w.id === 'string' && isRef(w.a) && isRef(w.b);
const PART_TYPES = new Set(LIBRARY.map((d) => d.type));

/** Checks the shape of a project read from storage, a file, a link or the account, down to its parts and wires. */
export function isProject(p: unknown): p is StudioProject {
  return (
    isObj(p) &&
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.boardId === 'string' &&
    typeof p.code === 'string' &&
    Array.isArray(p.parts) &&
    p.parts.every(isPart) &&
    Array.isArray(p.wires) &&
    p.wires.every(isWire)
  );
}

/** damaged: not a whole project. newer: it uses a part or board that a newer version of the app added. */
export type ProjectProblem = 'damaged' | 'newer';
export type ReadResult = { project: StudioProject; problem?: undefined } | { project?: undefined; problem: ProjectProblem };

/** A part with everything it needs: a missing or impossible value becomes the usual one. A complete part comes back unchanged. */
function wholePart(x: StudioPart): StudioPart {
  const props = isObj(x.props) ? x.props : {};
  if (props === x.props && Object.values(props).every(isSetting) && [x.x, x.y, x.rot].every(Number.isFinite)) return x;
  const num = (v: number) => (Number.isFinite(v) ? v : 0);
  return { ...x, x: num(x.x), y: num(x.y), rot: num(x.rot) as StudioPart['rot'], props: Object.fromEntries(Object.entries(props).filter(([, v]) => isSetting(v))) };
}

/** Small things older versions did not store get their usual value. A complete project comes back unchanged. */
function fillGaps(p: StudioProject): StudioProject {
  const whole = p.parts.map(wholePart);
  const parts = whole.every((x, i) => x === p.parts[i]) ? p.parts : whole;
  const wires = p.wires.every((w) => typeof w.color === 'string') ? p.wires : p.wires.map((w) => ({ ...w, color: typeof w.color === 'string' ? w.color : WIRE_COLORS[4] }));
  if (parts === p.parts && wires === p.wires && typeof p.description === 'string') return p;
  return { ...p, parts, wires, description: typeof p.description === 'string' ? p.description : '' };
}

/**
 * Reads one project from anywhere. A project this version cannot use is reported, never changed and never thrown away:
 * one bad project must not affect the others.
 */
export function readProject(raw: unknown): ReadResult {
  if (!isProject(raw)) return { problem: 'damaged' };
  if (!boards.some((b) => b.id === raw.boardId) || raw.parts.some((x) => !PART_TYPES.has(x.type))) return { problem: 'newer' };
  try {
    // parts left half a hole off a breadboard (by older versions) click back onto the holes
    return { project: seatOnBreadboards(uniqueIds(upgradeLayout(fillGaps(raw)))) };
  } catch {
    return { problem: 'damaged' };
  }
}

/** What to tell someone who opens such a project. */
export const problemText = (problem: ProjectProblem, what: string) =>
  problem === 'newer'
    ? `${what} uses a part or board this version of Diodebench does not know yet. Reload the page to get the newest version, then open it again.`
    : `${what} does not contain a whole Diodebench project.`;

// ---------- all saved projects ----------

/** A stored project this version cannot open. It stays in storage untouched. */
export interface UnreadableProject {
  id: string | null;
  name: string;
  updated: number;
  problem: ProjectProblem;
  raw: unknown;
}

function readStored(): { projects: StudioProject[]; unreadable: UnreadableProject[] } {
  const projects: StudioProject[] = [];
  const unreadable: UnreadableProject[] = [];
  const text = getItem(KEY);
  let list: unknown = [];
  try {
    list = JSON.parse(text ?? '[]');
  } catch {
    // not even a list any more: keep a copy, so it can still be rescued
    if (text) setItem(`${KEY}-damaged`, text);
  }
  for (const raw of Array.isArray(list) ? list : []) {
    const r = readProject(raw);
    if (r.project) projects.push(r.project);
    else {
      const o = isObj(raw) ? raw : {};
      unreadable.push({ id: typeof o.id === 'string' ? o.id : null, name: typeof o.name === 'string' && o.name ? o.name : 'Unnamed project', updated: Number(o.updated) || 0, problem: r.problem, raw });
    }
  }
  return { projects, unreadable };
}

/** Every project this version can open. Changes still waiting to be saved are saved first, so nothing reads old data. */
export function loadProjects(): StudioProject[] {
  flushProjects();
  return readStored().projects;
}

/** Stored projects this version cannot open (damaged, or made with a newer version). */
export function unreadableProjects(): UnreadableProject[] {
  flushProjects();
  return readStored().unreadable;
}

/** Sent on window when projects were replaced from elsewhere (the account), so open pages reload them. */
export const PROJECTS_CHANGED = 'diodebench:projects-changed';
const saveListeners = new Set<() => void>();

/** Calls fn after every save of the project list (the account uses it to save online). Returns a function that stops it. */
export function onProjectsSaved(fn: () => void): () => void {
  saveListeners.add(fn);
  return () => saveListeners.delete(fn);
}

/**
 * Saves the project list. Stored projects this version cannot open are kept as they are,
 * except the ones in `forget` (deleted by the learner, or safe in an account they are logging out of).
 */
export function saveProjects(list: StudioProject[], forget: (u: UnreadableProject) => boolean = () => false) {
  dropWaiting();
  const ids = new Set(list.map((p) => p.id));
  const kept = readStored().unreadable.filter((u) => !(u.id !== null && ids.has(u.id)) && !forget(u));
  setStorageProblem(!setItem(KEY, JSON.stringify([...list, ...kept.map((u) => u.raw)])));
  for (const fn of saveListeners) fn();
}

// ---------- saving in a moment ----------

let waiting: { list: StudioProject[]; timer: ReturnType<typeof setTimeout> } | null = null;
function dropWaiting() {
  if (waiting) clearTimeout(waiting.timer);
  waiting = null;
}
/** Saves a moment later, so many small changes in a row are saved once. */
export function saveProjectsSoon(list: StudioProject[]) {
  dropWaiting();
  waiting = { list, timer: setTimeout(flushProjects, 300) };
}
/** Saves what is still waiting, now: before another page reads the projects, and before the tab closes. */
export function flushProjects() {
  if (waiting) saveProjects(waiting.list);
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('pagehide', flushProjects);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushProjects());
}

/**
 * Stores projects that came from elsewhere (the account, the folder on the PC) and tells open pages to load them again.
 * With `open`, the Workbench also switches to that project.
 */
export function replaceProjects(list: StudioProject[], forget?: (u: UnreadableProject) => boolean, open?: string) {
  saveProjects(list, forget);
  if (open) selectProject(open);
  window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED, { detail: { open } }));
}

// ---------- sharing ----------

const toB64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Encodes a project for a share link (compressed when the browser can). */
export async function encodeProject(p: StudioProject): Promise<string> {
  const { id: _id, created: _c, updated: _u, ...rest } = p;
  const bytes = new TextEncoder().encode(JSON.stringify(rest));
  try {
    if (typeof CompressionStream !== 'undefined') return `z${toB64(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
  } catch {
    // an older runtime without 'deflate-raw': fall back to the plain form, which every version can open
  }
  return `j${toB64(bytes)}`;
}

export async function readShared(s: string): Promise<ReadResult> {
  try {
    const kind = s[0];
    let bytes: Uint8Array = fromB64(s.slice(1));
    if (kind === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isObj(data) || typeof data.boardId !== 'string') return { problem: 'damaged' };
    return readProject({ ...newProject(data.boardId), ...data, id: newProject('x').id });
  } catch {
    return { problem: 'damaged' };
  }
}

/** The project in a share link, or null when this version cannot use it. */
export async function decodeProject(s: string): Promise<StudioProject | null> {
  return (await readShared(s)).project ?? null;
}
