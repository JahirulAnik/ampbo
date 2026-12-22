import { useSyncExternalStore } from 'react';
import { getJson, isTextList, setItem } from './storage';
// Which missions and lessons are finished. Kept in this browser, and also in the account when logged in.

export interface Progress {
  /** Ids of finished Workbench missions. */
  missions: string[];
  /** Ids of finished lessons on the Learn page. */
  lessons: string[];
}

const KEYS: Record<keyof Progress, string> = { missions: 'board-explorer:missions-done', lessons: 'board-explorer:lessons-done' };
export const NO_PROGRESS: Progress = { missions: [], lessons: [] };
export const sameProgress = (a: Progress, b: Progress) => JSON.stringify([a.missions, a.lessons]) === JSON.stringify([b.missions, b.lessons]);

let last: Progress = NO_PROGRESS;
/** What is finished now. The same object comes back as long as nothing changed. */
export function getProgress(): Progress {
  const now: Progress = { missions: getJson<string[]>(KEYS.missions, [], isTextList), lessons: getJson<string[]>(KEYS.lessons, [], isTextList) };
  if (!sameProgress(now, last)) last = now;
  return last;
}

/** Progress from the account: anything that is not a list of ids counts as nothing. */
export function readProgress(raw: unknown): Progress {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown) => (isTextList(v) ? (v as string[]) : []);
  return { missions: list(o.missions), lessons: list(o.lessons) };
}

/** Everything finished in one or the other. A finished lesson never becomes unfinished. */
export const joinProgress = (a: Progress, b: Progress): Progress => ({
  missions: [...new Set([...a.missions, ...b.missions])],
  lessons: [...new Set([...a.lessons, ...b.lessons])],
});

const listeners = new Set<() => void>();
const doneListeners = new Set<() => void>();
export function useProgress(): Progress {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    window.addEventListener('storage', fn); // finished in another tab
    return () => {
      listeners.delete(fn);
      window.removeEventListener('storage', fn);
    };
  }, getProgress);
}

/** Stores progress that came from the account. */
export function replaceProgress(p: Progress) {
  if (sameProgress(p, getProgress())) return;
  setItem(KEYS.missions, JSON.stringify(p.missions));
  setItem(KEYS.lessons, JSON.stringify(p.lessons));
  for (const fn of listeners) fn();
}

export function markDone(kind: keyof Progress, id: string) {
  const now = getProgress();
  if (now[kind].includes(id)) return;
  replaceProgress({ ...now, [kind]: [...now[kind], id] });
  for (const fn of doneListeners) fn();
}

/** Calls fn when the learner finishes something (the account uses it to save it online). */
export function onProgress(fn: () => void): () => void {
  doneListeners.add(fn);
  return () => doneListeners.delete(fn);
}
