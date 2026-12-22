// The EEPROM of each project, kept in this browser: a real board keeps these values too when it is switched off.
import type { EepromStore } from '../sim/eeprom';
import { getJson, removeItem, setItem } from '../storage';
import { loadProjects, onProjectsSaved, unreadableProjects, type StudioProject } from './project';

const KEY = 'board-explorer:eeprom';
/** Room for all projects together, in characters. The browser's storage is there for the projects themselves. */
const MAX_CHARS = 100_000;
/** The values are stored this long after a change, so a sketch that writes many of them is not slowed down. */
const SOON_MS = 300;
/** Values of projects that are gone are removed this long after a save: saves come often while someone builds. */
const TIDY_MS = 1000;

/** By project and board (another board is another chip): the values without the empty end, the last one used first. */
type Kept = [id: string, data: string][];

const load = (): Kept => getJson<Kept>(KEY, [], Array.isArray).filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string');
const waiting = new Map<string, Uint8Array>();
let timer: ReturnType<typeof setTimeout> | undefined;
let tidying: ReturnType<typeof setTimeout> | undefined;

function toText(bytes: Uint8Array): string {
  let n = bytes.length;
  while (n && bytes[n - 1] === 255) n--;
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromText(s: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function store(list: Kept) {
  let room = MAX_CHARS;
  const fits = list.filter(([, data]) => data && (room -= data.length) >= 0);
  if (fits.length) setItem(KEY, JSON.stringify(fits));
  else removeItem(KEY);
}

/** Stores what is still waiting, now. */
export function flushEeprom() {
  clearTimeout(timer);
  if (!waiting.size) return;
  const list = load().filter(([id]) => !waiting.has(id));
  for (const [id, bytes] of waiting) list.unshift([id, toText(bytes)]);
  waiting.clear();
  store(list);
}

/** Values of projects that are gone (deleted, or taken along by an account that logged out) go too. */
function forgetGone() {
  clearTimeout(tidying);
  tidying = undefined;
  if (!load().length && !waiting.size) return;
  const ids = new Set([...loadProjects(), ...unreadableProjects()].map((p) => p.id));
  const gone = (key: string) => !ids.has(key.slice(0, key.lastIndexOf('/')));
  const list = load();
  for (const key of [...waiting.keys()]) if (gone(key)) waiting.delete(key);
  if (list.some(([id]) => gone(id))) store(list.filter(([id]) => !gone(id)));
}
onProjectsSaved(() => {
  tidying ??= setTimeout(forgetGone, TIDY_MS);
});
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    flushEeprom();
    if (tidying) forgetGone();
  });
}

/** The EEPROM of a project, for the engine. */
export function projectEeprom(p: StudioProject): EepromStore {
  const id = `${p.id}/${p.boardId}`;
  return {
    load: () => {
      const now = waiting.get(id);
      if (now) return now;
      const kept = load().find((x) => x[0] === id);
      return kept ? fromText(kept[1]) : null;
    },
    save: (bytes) => {
      waiting.set(id, bytes.slice());
      clearTimeout(timer);
      timer = setTimeout(flushEeprom, SOON_MS);
    },
  };
}
