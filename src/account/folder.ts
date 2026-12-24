import { useSyncExternalStore } from 'react';
import { boards } from '../data';
import { isUntouchedStarter, loadProjects, onProjectsSaved, replaceProjects, type StudioProject } from '../circuit/project';
import { FILE_ENDING, OLD_ENDINGS, projectFileText, readProjectText } from '../circuit/projectFile';
import { getItem, getJson, removeItem, setItem } from '../storage';
import { accountArrived, getAccount, onAccountChange } from './account';
import { fingerprint } from './sync';
// A project folder on the learner's PC, like "Open folder" in VS Code (Chrome and Edge only).
// Each project gets its own folder: Name/Name.ampbo (circuit and code) and Name/Name.ino (opens in the Arduino IDE).
// Ampbo saves into the folder after every change and, when the tab comes back into view, opens projects put there
// and code edited in another program. It never deletes a file the learner may need.
// It works for the login it was chosen with: logged out it rests, and someone else on this PC does not get these projects.

// ---------- the parts of the File System Access API used here (a fake folder implements them in the tests) ----------

export interface FileLike {
  lastModified: number;
  text(): Promise<string>;
}
export interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<FileLike>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}
export interface DirHandleLike {
  kind: 'directory';
  name: string;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandleLike>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string, o?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterable<FileHandleLike | DirHandleLike>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}

/** What Ampbo wrote for each project: its folder, a fingerprint of the project, and when the code file was written. */
export interface FolderEntry {
  dir: string;
  /** The project's name when its folder was named: a new name in the app gives a new folder. */
  name: string;
  fp: string;
  codeTime: number;
  /** Deleted in the app (or the account): its files stay on the PC, and are not opened again. */
  gone?: boolean;
}
export type FolderIndex = Record<string, FolderEntry>;

// ---------- names ----------

/** A folder and sketch name the Arduino IDE accepts: letters, digits and _ only. */
export function sketchName(name: string): string {
  const s = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return s || 'Project';
}
const isPython = (p: StudioProject) => boards.find((b) => b.id === p.boardId)?.language === 'python';
/** The code file: Name.ino for the Arduino IDE, main.py for MicroPython boards. */
export const codeFileName = (dir: string, p: StudioProject) => (isPython(p) ? 'main.py' : `${dir}.ino`);
const projectFileName = (dir: string) => dir + FILE_ENDING;
/** The same file as versions with an older name of the app wrote it. */
const oldFileNames = (dir: string) => OLD_ENDINGS.map((e) => dir + e);
const isProjectFile = (name: string) => [FILE_ENDING, ...OLD_ENDINGS].some((e) => name.toLowerCase().endsWith(e));

function unique(base: string, taken: Set<string>): string {
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}_${n}`.toLowerCase())) return `${base}_${n}`;
}

// ---------- small file helpers ----------

async function list(dir: DirHandleLike): Promise<(FileHandleLike | DirHandleLike)[]> {
  const out: (FileHandleLike | DirHandleLike)[] = [];
  for await (const e of dir.values()) out.push(e);
  return out;
}
async function writeText(dir: DirHandleLike, name: string, text: string): Promise<FileHandleLike> {
  const h = await dir.getFileHandle(name, { create: true });
  const w = await h.createWritable();
  await w.write(text);
  await w.close();
  return h;
}
async function readFile(h: FileHandleLike): Promise<{ found: StudioProject; time: number } | null> {
  try {
    const file = await h.getFile();
    const { project } = readProjectText(await file.text());
    return project ? { found: project, time: file.lastModified } : null;
  } catch {
    return null;
  }
}

// ---------- writing ----------

/** Saves every changed project into the folder. Returns the new index and how many projects were written. */
export async function writeFolder(root: DirHandleLike, projects: StudioProject[], index: FolderIndex): Promise<{ index: FolderIndex; written: number }> {
  const next: FolderIndex = { ...index };
  const existing = new Set((await list(root)).filter((e) => e.kind === 'directory').map((e) => e.name.toLowerCase()));
  let written = 0;
  for (const p of projects) {
    if (isUntouchedStarter(p)) continue;
    const entry = next[p.id];
    const fp = fingerprint(p);
    const wanted = sketchName(p.name);
    let dir = entry?.dir;
    // a new project, or renamed in the app: a folder with the new name, never one that belongs to something else
    if (!dir || sketchName(entry!.name).toLowerCase() !== wanted.toLowerCase()) {
      const taken = new Set([...existing, ...Object.entries(next).filter(([id]) => id !== p.id).map(([, e]) => e.dir.toLowerCase())]);
      dir = unique(wanted, taken);
    }
    if (entry && !entry.gone && entry.fp === fp && entry.dir === dir) continue;
    const folder = await root.getDirectoryHandle(dir, { create: true });
    await writeText(folder, projectFileName(dir), projectFileText(p));
    // the project is in the new file now: one with an older ending beside it would only confuse
    for (const old of oldFileNames(dir)) await folder.removeEntry(old).catch(() => undefined);
    const code = await writeText(folder, codeFileName(dir, p), p.code);
    next[p.id] = { dir, name: p.name, fp, codeTime: (await code.getFile()).lastModified };
    existing.add(dir.toLowerCase());
    written++;
    // renamed: the old folder goes only if it holds nothing but the files Ampbo wrote there
    if (entry && entry.dir !== dir) await removeIfOurs(root, entry.dir, p);
  }
  // deleted in the app: keep the files, remember not to open them again
  const ids = new Set(projects.map((p) => p.id));
  for (const id of Object.keys(next)) if (!ids.has(id) && !next[id].gone) next[id] = { ...next[id], gone: true };
  return { index: next, written };
}

async function removeIfOurs(root: DirHandleLike, dir: string, p: StudioProject) {
  try {
    const folder = await root.getDirectoryHandle(dir);
    const ours = new Set([projectFileName(dir), ...oldFileNames(dir), codeFileName(dir, p), 'main.py', `${dir}.ino`]);
    const entries = await list(folder);
    if (entries.every((e) => e.kind === 'file' && ours.has(e.name))) await root.removeEntry(dir, { recursive: true });
  } catch {
    // already gone, or not allowed: leave it
  }
}

// ---------- reading ----------

export interface ScanResult {
  projects: StudioProject[];
  index: FolderIndex;
  /** Names of projects found in the folder and added. */
  added: string[];
  /** Names of projects whose code was changed in another program. */
  codeChanged: string[];
  changed: boolean;
}

/** Opens projects put into the folder and code changed in another program (Arduino IDE, VS Code). */
export async function scanFolder(root: DirHandleLike, projects: StudioProject[], index: FolderIndex): Promise<ScanResult> {
  const next: FolderIndex = { ...index };
  const list2 = [...projects];
  const added: string[] = [];
  const codeChanged: string[] = [];
  let changed = false;
  const at = (id: string) => list2.findIndex((p) => p.id === id);

  const consider = async (fileHandle: FileHandleLike, dir: DirHandleLike | null) => {
    const read = await readFile(fileHandle);
    if (!read || next[read.found.id]?.gone) return;
    let { found } = read;
    let i = at(found.id);
    // changed by hand, or by Claude or ChatGPT: they do not write down when
    const last = next[found.id];
    if (i >= 0 && last?.codeTime && read.time > last.codeTime && read.time > (list2[i].updated ?? 0) && fingerprint(found) !== last.fp) found = { ...found, updated: Math.max(read.time, (list2[i].updated ?? 0) + 1) };
    if (i < 0) {
      list2.unshift(found);
      added.push(found.name);
      changed = true;
      i = 0;
    } else if ((found.updated ?? 0) > (list2[i].updated ?? 0) && fingerprint(found) !== fingerprint(list2[i])) {
      list2[i] = found; // a newer copy was put into the folder
      changed = true;
    }
    if (!dir) return;
    const p = list2[i];
    // a folder Ampbo did not write in this browser (put there, or chosen again): it belongs to this project now,
    // and is written again on the next save; a folder renamed on the PC is followed
    const known = next[p.id];
    if (!known) next[p.id] = { dir: dir.name, name: p.name, fp: '', codeTime: 0 };
    else if (known.dir !== dir.name) next[p.id] = { ...known, dir: dir.name };
    // the code file edited in another program
    const entries = await list(dir);
    const codeHandle = (entries.find((e) => e.kind === 'file' && e.name === codeFileName(dir.name, p)) ??
      entries.find((e) => e.kind === 'file' && (isPython(p) ? e.name === 'main.py' : e.name.endsWith('.ino')))) as FileHandleLike | undefined;
    if (!codeHandle) return;
    const file = await codeHandle.getFile();
    const entry = next[p.id];
    if (file.lastModified <= entry.codeTime) return;
    // without a record of the last write, only a code file newer than the project counts
    const newer = entry.codeTime > 0 || file.lastModified > (p.updated ?? 0);
    next[p.id] = { ...entry, codeTime: file.lastModified };
    const text = await file.text();
    if (newer && text !== p.code && text.trim()) {
      list2[i] = { ...p, code: text, updated: Date.now() };
      codeChanged.push(p.name);
      changed = true;
    }
  };

  for (const e of await list(root)) {
    if (e.kind === 'file' && isProjectFile(e.name)) await consider(e, null);
    if (e.kind !== 'directory') continue;
    const inner = await list(e);
    const file = (inner.find((x) => x.kind === 'file' && x.name === projectFileName(e.name)) ?? inner.find((x) => x.kind === 'file' && isProjectFile(x.name))) as
      | FileHandleLike
      | undefined;
    if (file) await consider(file, e);
  }
  return { projects: list2, index: next, added, codeChanged, changed };
}

// ---------- the connected folder (state for the UI) ----------

export interface FolderState {
  /** unsupported: this browser cannot use a folder. none: no folder chosen. ask: chosen before, the browser needs an OK again. */
  status: 'unsupported' | 'none' | 'ask' | 'on';
  name?: string;
  savedAt?: number;
  /** A short message about the last thing that happened. */
  note?: string;
  error?: string;
}

const INDEX_KEY = 'board-explorer:folder-index';
const supported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window && window.self === window.top;
let state: FolderState = { status: supported() ? 'none' : 'unsupported' };
const listeners = new Set<() => void>();
function set(patch: Partial<FolderState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export function useFolder(): FolderState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

/** The folder in use, and the one this browser remembers (the same, unless its owner is not logged in). */
let root: DirHandleLike | null = null;
let remembered: DirHandleLike | null = null;
/** Files are read and written: the owner is logged in and the account's projects have arrived. */
let active = false;

// the chosen folder is kept in IndexedDB (the browser remembers it; localStorage cannot hold it),
// under the app's earlier name: with a new one, everybody would have to choose the folder again
function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('diodebench', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('handles', mode);
      const r = fn(tx.objectStore('handles'));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      tx.oncomplete = () => db.close();
    };
  });
}
const readIndex = () => getJson<FolderIndex>(INDEX_KEY, {}, (v) => typeof v === 'object' && !Array.isArray(v));
const writeIndex = (i: FolderIndex) => setItem(INDEX_KEY, JSON.stringify(i));

let busy: Promise<void> = Promise.resolve();
/** Runs folder work one job at a time. */
function queue(job: () => Promise<void>): Promise<void> {
  busy = busy.then(job).catch((e) => problem(e));
  return busy;
}
function problem(e: unknown) {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') set({ status: 'ask', error: undefined });
  else if (name === 'NotFoundError') set({ status: 'none', name: undefined, error: 'The folder was moved or deleted. Choose it again.' });
  else set({ error: `Could not save in the folder: ${(e as Error)?.message ?? String(e)}` });
}

async function save() {
  if (!root || !active || state.status !== 'on') return;
  const r = await writeFolder(root, loadProjects(), readIndex());
  writeIndex(r.index);
  set({ savedAt: Date.now(), error: undefined });
}
/** Projects deleted while the folder was resting (on another computer): their files stay, and are not opened again. */
function markGone() {
  const here = new Set(loadProjects().map((p) => p.id));
  writeIndex(Object.fromEntries(Object.entries(readIndex()).map(([id, e]) => [id, here.has(id) ? e : { ...e, gone: true }])));
}
async function scan(): Promise<string | undefined> {
  if (!root || !active || state.status !== 'on') return;
  const r = await scanFolder(root, loadProjects(), readIndex());
  writeIndex(r.index);
  if (r.changed) replaceProjects(r.projects);
  const parts = [
    r.added.length ? `Opened from the folder: ${r.added.join(', ')}.` : '',
    r.codeChanged.length ? `New code from the folder for ${r.codeChanged.join(', ')}.` : '',
  ].filter(Boolean);
  return parts.join(' ') || undefined;
}

let saveTimer = 0;
let lastScan = 0;
let started = false;

const OWNER_KEY = 'board-explorer:folder-owner';
/**
 * Who may use the remembered folder: the login it was chosen with (a folder from before that was stored: the next one).
 * It waits for the account's projects: otherwise one deleted on another computer would come back from its file.
 */
export function folderAccess(a: { status: string; userId?: string; sync: string }, owner: string | null, arrived: boolean): 'none' | 'wait' | 'use' {
  if (a.status === 'off') return 'use';
  if (a.status !== 'in' || (owner !== null && owner !== a.userId)) return 'none';
  return !arrived || a.sync === 'idle' || a.sync === 'saving' ? 'wait' : 'use';
}

/** Takes the folder into use when its owner is logged in, and lets go of it when they are not. */
async function follow() {
  const a = getAccount();
  const access = folderAccess(a, getItem(OWNER_KEY), accountArrived());
  if (access === 'none') {
    if (!root) return;
    const last = active && saveTimer ? loadProjects() : null;
    clearTimeout(saveTimer);
    saveTimer = 0;
    active = false;
    const folder = root;
    // the last changes still go into the files, although the projects leave this browser now
    if (last) void queue(async () => void writeIndex((await writeFolder(folder, last, readIndex())).index));
    root = null;
    set({ status: 'none', name: undefined, note: undefined, error: undefined, savedAt: undefined });
    return;
  }
  if (!root) {
    if (!remembered) return;
    const h = remembered;
    root = h;
    const perm = (await h.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt' as PermissionState)) ?? 'granted';
    if (root !== h) return; // logged out meanwhile
    set({ name: h.name, status: perm === 'granted' ? 'on' : 'ask' });
    return follow(); // the account may be ready by now
  }
  if (access !== 'use' || active || state.status !== 'on') return;
  active = true;
  if (a.userId) setItem(OWNER_KEY, a.userId);
  markGone();
  await checkFolder();
}

/** Called once when the app starts: finds the folder chosen before. */
export function startFolder() {
  if (started || state.status === 'unsupported') return;
  started = true;
  onProjectsSaved(() => {
    if (!active) return;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = 0;
      void queue(save);
    }, 800);
  });
  onAccountChange(() => void follow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && active && state.status === 'on' && Date.now() - lastScan > 4000) void checkFolder();
  });
  void idb<DirHandleLike | undefined>('readonly', (s) => s.get('projects') as IDBRequest<DirHandleLike | undefined>)
    .then((h) => {
      remembered = h ?? null;
      return follow();
    })
    .catch(() => undefined);
}

/** Lets the learner pick the folder (must run from a click). */
export async function connectFolder(): Promise<void> {
  const pick = (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandleLike> }).showDirectoryPicker;
  let h: DirHandleLike;
  try {
    h = await pick({ id: 'ampbo-projects', mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    if ((e as Error).name !== 'AbortError') set({ error: `That folder cannot be used: ${(e as Error).message}` });
    return;
  }
  const same = root && root.name === h.name;
  const a = getAccount();
  if (a.status !== 'in' && a.status !== 'off') return; // logged out while choosing
  root = remembered = h;
  active = true;
  if (a.userId) setItem(OWNER_KEY, a.userId);
  if (!same) writeIndex({});
  await idb('readwrite', (s) => s.put(h, 'projects')).catch(() => undefined);
  set({ status: 'on', name: h.name, error: undefined, note: undefined });
  await checkFolder(true);
}

/** Asks the browser again for the folder chosen before (must run from a click). */
export async function allowFolder(): Promise<void> {
  if (!root) return;
  const perm = (await root.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as PermissionState)) ?? 'granted';
  if (perm !== 'granted') return;
  set({ status: 'on', error: undefined });
  await (active ? checkFolder() : follow());
}

/** Opens what is new in the folder, then saves everything there. */
export function checkFolder(first = false): Promise<void> {
  lastScan = Date.now();
  return queue(async () => {
    const note = await scan();
    await save();
    const count = Object.values(readIndex()).filter((e) => !e.gone).length;
    if (note) set({ note });
    else if (first) set({ note: count ? `Your ${count === 1 ? 'project is' : `${count} projects are`} saved in “${state.name}”.` : `Projects you make are saved in “${state.name}”.` });
  });
}

/** Stops using the folder. The files stay on the PC. */
export async function disconnectFolder() {
  root = remembered = null;
  active = false;
  clearTimeout(saveTimer);
  saveTimer = 0;
  removeItem(OWNER_KEY);
  writeIndex({});
  await idb('readwrite', (s) => s.delete('projects')).catch(() => undefined);
  set({ status: 'none', name: undefined, note: undefined, error: undefined, savedAt: undefined });
}
