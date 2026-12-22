import { useSyncExternalStore } from 'react';
// The browser's storage, made safe. It can be full, blocked by strict privacy settings, or hold a damaged value;
// none of that may break the app. What cannot be stored is kept in memory, so it still works until the tab closes.

const memory = new Map<string, string>();

export function getItem(key: string): string | null {
  const kept = memory.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Stores a value. Returns false when the browser could not store it (it is kept in memory instead). */
export function setItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
    return true;
  } catch {
    memory.set(key, value);
    return false;
  }
}

export function removeItem(key: string) {
  memory.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // blocked: there is nothing stored
  }
}

/** A stored JSON value, or the fallback when it is missing, damaged or not what `ok` expects. */
export function getJson<T>(key: string, fallback: T, ok: (v: unknown) => boolean = () => true): T {
  try {
    const raw = getItem(key);
    if (raw === null) return fallback;
    const v: unknown = JSON.parse(raw);
    return v !== null && ok(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
export const isTextList = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');

// ---------- "your storage is full" ----------

let problem = false;
const listeners = new Set<() => void>();
/** Told after every save of the projects: true when they could not be stored. */
export function setStorageProblem(on: boolean) {
  if (on === problem) return;
  problem = on;
  for (const fn of listeners) fn();
}
export const hasStorageProblem = () => problem;
export function useStorageProblem(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => problem,
  );
}
