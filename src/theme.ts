import { useSyncExternalStore } from 'react';
import { getItem, removeItem, setItem } from './storage';
// Light or dark. The button at the top changes it and the choice is remembered; without a choice the site looks like the device.
// index.html does the same before the first picture, so a dark page never flashes white. The colours are in styles.css.

export type Theme = 'light' | 'dark';
const KEY = 'board-explorer:theme';

const device = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
const deviceTheme = (): Theme => (device?.matches ? 'dark' : 'light');
const chosen = (): Theme | null => {
  const t = getItem(KEY);
  return t === 'light' || t === 'dark' ? t : null;
};

let theme: Theme = 'light';
const listeners = new Set<() => void>();
/** Shows the page in these colours. */
export function showTheme(t: Theme) {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = t;
  if (t === theme) return;
  theme = t;
  for (const fn of listeners) fn();
}
const follow = () => showTheme(chosen() ?? deviceTheme());

export const getTheme = () => theme;
/** Light or dark, for what style sheets cannot colour (the 3D desk). */
export function useTheme(): Theme {
  return useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, getTheme);
}

/** The button: the other colours. Back at what the device shows, there is nothing to remember: the site follows the device again. */
export function toggleTheme() {
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  if (next === deviceTheme()) removeItem(KEY);
  else setItem(KEY, next);
  showTheme(next);
}

/** Called once when the website starts: from then on it also follows the device and the other tabs. */
export function startTheme() {
  follow();
  device?.addEventListener('change', follow);
  if (typeof window !== 'undefined') window.addEventListener('storage', (e) => (e.key === KEY || e.key === null) && follow());
}
