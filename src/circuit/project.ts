import { boards } from '../data';
import { bodyBox } from './layout';
import { seatOnBreadboards } from './breadboard';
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
  /** Canvas layout version: 3 = boards drawn at real-world scale (4.6 px per mm). */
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
  return { id: `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, description: '', boardId, parts: [], wires: [], code: EMPTY_SKETCH, created: now, updated: now, layout: 3 };
}

// ---------- storage ----------

const KEY = 'board-explorer:projects';

/** Adds a project to the saved list and makes it the open one (used before opening the Workbench). */
export function openProject(p: StudioProject) {
  saveProjects([p, ...loadProjects()]);
  localStorage.setItem('board-explorer:project-current', p.id);
}

/** Makes an already saved project the one the Workbench opens. */
export function selectProject(id: string) {
  localStorage.setItem('board-explorer:project-current', id);
}

/** Projects saved before boards were drawn at real-world scale: move the parts next to the (smaller) board. */
function upgradeLayout(p: StudioProject): StudioProject {
  if (p.layout === 3) return p;
  const b = boards.find((x) => x.id === p.boardId);
  if (!b) return { ...p, layout: 3 };
  const nb = bodyBox(b);
  // layout 2 drew boards at 7.1 px per mm; before that, at the flat-view image size
  const k = p.layout === 2 ? 7.1 / (b.image.body.width / b.model3d.pcb.width) : 1;
  const old = { x: b.image.body.x * k, y: b.image.body.y * k, width: b.image.body.width * k };
  const dx = nb.x + nb.width - (old.x + old.width);
  const dy = nb.y - old.y;
  const sx = Math.round(dx / 10) * 10;
  const sy = Math.round(dy / 10) * 10;
  return { ...p, layout: 3, parts: p.parts.map((x) => ({ ...x, x: x.x + sx, y: x.y + sy })) };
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
  return changed ? { ...p, parts } : p;
}

export function loadProjects(): StudioProject[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    // parts left half a hole off a breadboard (by older versions) click back onto the holes
    return Array.isArray(list) ? list.filter(isProject).map(upgradeLayout).map(uniqueIds).map(seatOnBreadboards) : [];
  } catch {
    return [];
  }
}

/** Sent on window when projects were replaced from elsewhere (the account), so open pages reload them. */
export const PROJECTS_CHANGED = 'circuitnest:projects-changed';
const saveListeners = new Set<() => void>();

/** Calls fn after every save of the project list (the account uses it to save online). Returns a function that stops it. */
export function onProjectsSaved(fn: () => void): () => void {
  saveListeners.add(fn);
  return () => saveListeners.delete(fn);
}

export function saveProjects(list: StudioProject[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  for (const fn of saveListeners) fn();
}

/** Stores projects that came from elsewhere (the account, the folder on the PC) and tells open pages to load them again. */
export function replaceProjects(list: StudioProject[]) {
  saveProjects(list);
  window.dispatchEvent(new Event(PROJECTS_CHANGED));
}

/** Basic shape check for projects read from storage, files or links. */
export function isProject(p: unknown): p is StudioProject {
  const x = p as StudioProject;
  return Boolean(x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.boardId === 'string' && Array.isArray(x.parts) && Array.isArray(x.wires) && typeof x.code === 'string');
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

export async function decodeProject(s: string): Promise<StudioProject | null> {
  try {
    const kind = s[0];
    let bytes: Uint8Array = fromB64(s.slice(1));
    if (kind === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    const p = { ...newProject(data.boardId), ...data, id: newProject('x').id };
    return isProject(p) ? p : null;
  } catch {
    return null;
  }
}
