// Light and dark: the button, the device's own setting, other tabs, and the two colour lists in src/styles/tokens.css.
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'board-explorer:theme';
let store: Map<string, string>;
let device: { matches: boolean; tell: () => void; addEventListener: (type: string, fn: () => void) => void };
let otherTab: (key: string | null) => void;
let html: { dataset: { theme?: string } };

/** A pretend page: a device that is light or dark, a browser storage, and the <html> element. */
function page(dark: boolean, stored?: string) {
  store = new Map(stored === undefined ? [] : [[KEY, stored]]);
  const told = new Set<() => void>();
  const tabs = new Set<(e: { key: string | null }) => void>();
  device = { matches: dark, tell: () => told.forEach((fn) => fn()), addEventListener: (_, fn) => void told.add(fn) };
  otherTab = (key) => tabs.forEach((fn) => fn({ key }));
  html = { dataset: {} };
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('matchMedia', () => device);
  vi.stubGlobal('window', { matchMedia: () => device, addEventListener: (_: string, fn: (e: { key: string | null }) => void) => void tabs.add(fn) });
  vi.stubGlobal('document', { documentElement: html });
}
const start = async () => {
  const theme = await import('../src/theme');
  theme.startTheme();
  return theme;
};

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('the light and dark button', () => {
  it('looks like the device until you choose', async () => {
    page(false);
    const { getTheme } = await start();
    expect([getTheme(), html.dataset.theme]).toEqual(['light', 'light']);
    device.matches = true;
    device.tell();
    expect([getTheme(), html.dataset.theme]).toEqual(['dark', 'dark']);
    expect(store.size).toBe(0);
  });

  it('remembers your choice, also when the device changes', async () => {
    page(false);
    const { getTheme, toggleTheme } = await start();
    toggleTheme();
    expect([getTheme(), html.dataset.theme, store.get(KEY)]).toEqual(['dark', 'dark', 'dark']);
    device.tell();
    expect(getTheme()).toBe('dark');
    vi.resetModules(); // the page is opened again
    expect((await start()).getTheme()).toBe('dark');
  });

  it('follows the device again when you go back to its colours', async () => {
    page(true);
    const { getTheme, toggleTheme } = await start();
    toggleTheme();
    expect([getTheme(), store.get(KEY)]).toEqual(['light', 'light']);
    toggleTheme();
    expect([getTheme(), store.get(KEY)]).toEqual(['dark', undefined]);
    device.matches = false;
    device.tell();
    expect(getTheme()).toBe('light');
  });

  it('changes in every open tab', async () => {
    page(false);
    const { getTheme } = await start();
    store.set(KEY, 'dark');
    otherTab('board-explorer:projects');
    expect(getTheme()).toBe('light');
    otherTab(KEY);
    expect(getTheme()).toBe('dark');
  });

  it('works when the browser stores nothing', async () => {
    page(false);
    const no = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no });
    const { getTheme, toggleTheme } = await start();
    toggleTheme();
    expect(getTheme()).toBe('dark');
    toggleTheme();
    expect(getTheme()).toBe('light');
  });

  it('starts the same way in index.html, before the app is loaded', async () => {
    const early = readFileSync('index.html', 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1];
    for (const dark of [false, true]) {
      for (const stored of [undefined, 'light', 'dark', 'purple']) {
        page(dark, stored);
        new Function(early)();
        const first = html.dataset.theme;
        vi.resetModules();
        const { getTheme } = await start();
        expect(first, `device ${dark ? 'dark' : 'light'}, stored ${stored}`).toBe(getTheme());
      }
    }
  });
});

describe('the colours', () => {
  const css = ['tokens.css', ...readdirSync('src/styles').filter((f) => f !== 'tokens.css')].map((f) => readFileSync(`src/styles/${f}`, 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const names = (selector: string) => {
    const from = css.indexOf(`${selector} {`);
    expect(from, selector).toBeGreaterThan(-1);
    return new Map([...css.slice(from, css.indexOf('\n}', from)).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  };
  const light = names(':root');
  const dark = names(":root[data-theme='dark']");
  /** Light or dark as a number, from #rgb or #rrggbb (WCAG relative luminance). */
  const luminance = (hex: string) => {
    const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1, 7);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it('are all used', () => {
    const everything = [css, ...['src/ui', 'src/ui/studio', 'vscode/page'].flatMap((d) => readdirSync(d).filter((f) => /\.(tsx|css)$/.test(f)).map((f) => readFileSync(`${d}/${f}`, 'utf8')))].join('\n');
    expect([...light.keys()].filter((n) => !everything.includes(`var(${n})`))).toEqual([]);
  });

  it('has a light value for every name that is used, and no dark name without a light one', () => {
    const own = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...css.matchAll(/var\((--[\w-]+)\s*\)/g)].map((m) => m[1]));
    for (const f of ['src/ui/BoardArt.tsx', 'src/ui/CircuitPicture.tsx', 'src/ui/studio/Canvas.tsx', 'vscode/page/page.css']) for (const m of readFileSync(f, 'utf8').matchAll(/var\((--[\w-]+)\)/g)) used.add(m[1]);
    expect([...used].filter((n) => !own.has(n))).toEqual([]);
    expect([...dark.keys()].filter((n) => !light.has(n))).toEqual([]);
  });

  it.each([
    ['light', light],
    ['dark', new Map([...light, ...dark])],
  ])('text is easy to read: %s', (_, c) => {
    const pairs = [
      ...['--ink', '--ink-2', '--muted', '--brand', '--error', '--warning', '--ok'].flatMap((ink) => ['--bg', '--paper'].map((back) => [ink, back])),
      ...['--ink', '--ink-2'].flatMap((ink) => ['--well', '--brand-soft', '--field'].map((back) => [ink, back])),
      ['--error', '--error-bg'], ['--warning', '--warning-bg'], ['--ok', '--ok-bg'], ['--info', '--info-bg'],
      ['--head-ink', '--head'], ['--head-ink-2', '--head'], ['--head-ink', '--head-2'], ['--canvas-ink', '--canvas'], ['--canvas-ink-2', '--canvas'], ['--code-ink', '--code'],
    ];
    const weak = pairs.map(([text, back]) => [text, back, contrast(c.get(text)!, c.get(back)!)] as const).filter(([, , r]) => !(r >= 4.5));
    expect(weak).toEqual([]);
    for (const fill of ['--brand-fill', '--brand-2', '--error-fill', '--tip']) expect(contrast('#ffffff', c.get(fill)!), `white on ${fill}`).toBeGreaterThan(4.5);
  });
});

describe('the texts and buttons', () => {
  it('have line icons, no emojis', () => {
    const files = ['src', 'vscode', 'connector'].flatMap((d) => (readdirSync(d, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/dist|node_modules/.test(f)).map((f) => `${d}/${f}`));
    expect(files.length).toBeGreaterThan(80);
    // the triangle is printed on the chips of the 3D board
    expect(files.filter((f) => !f.endsWith('textures.ts') && /[\u2600-\u27bf\u25a0-\u25ff\u{1f000}-\u{1faff}]/u.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
