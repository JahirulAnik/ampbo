// The EEPROM of a project stays when the sketch, the page or the browser is started again, like on a real board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/circuit/project';
import { loadBoard, UNO } from './helpers';

// on a busy computer a long test can need more than the usual 5 seconds
vi.setConfig({ testTimeout: 20_000 });

const store = new Map<string, string>();
const KEY = 'board-explorer:eeprom';
const UNO_R4 = 'arduino-uno-r4-wifi';
let page: EventTarget;
let P: typeof import('../src/circuit/project');
let E: typeof import('../src/circuit/eepromStore');
let G: typeof import('../src/circuit/engine');

/** Opens the page (again): everything that was only in memory is gone. */
async function open() {
  page = new EventTarget();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    window: page,
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  });
  vi.resetModules();
  P = await import('../src/circuit/project');
  E = await import('../src/circuit/eepromStore');
  G = await import('../src/circuit/engine');
}
const close = () => page.dispatchEvent(new Event('pagehide'));

beforeEach(async () => {
  vi.useFakeTimers();
  store.clear();
  await open();
});
afterEach(() => {
  vi.useRealTimers();
  for (const k of ['localStorage', 'window', 'document']) delete (globalThis as Record<string, unknown>)[k];
});

/** Counts the starts of the board in byte 0. */
const COUNTER = `#include <EEPROM.h>
void setup() {
  Serial.begin(9600);
  byte n = EEPROM.read(0);
  if (n == 255) n = 0;
  EEPROM.write(0, ++n);
  Serial.print(n);
}
void loop() {}`;
const proj = (name: string, extra: Partial<StudioProject> = {}): StudioProject => ({ ...P.newProject(UNO, name), code: COUNTER, ...extra });
/** Presses Run, waits a moment and presses Stop, as the Workbench does. */
function run(p: StudioProject): string {
  const eng = new G.StudioEngine(p, loadBoard(p.boardId));
  eng.eepromStore = E.projectEeprom(p);
  const err = eng.start(p.code);
  if (err) return err.message;
  for (let i = 0; i < 5; i++) eng.step(16);
  const out = eng.sim!.rt.serialOut;
  eng.stop();
  return out;
}
const kept = () => (JSON.parse(store.get(KEY) ?? '[]') as [string, string][]).map(([id]) => id.split('/')[0]);

describe('the EEPROM of a project', () => {
  it('stays when the sketch starts again, and when the page is loaded again', async () => {
    const p = proj('Counter');
    P.saveProjects([p]);
    expect([run(p), run(p)]).toEqual(['1', '2']);
    vi.runAllTimers();
    await open();
    expect(run(p)).toBe('3');
    // closing the tab right after a change is no problem
    close();
    await open();
    expect(run(p)).toBe('4');
  });

  it('belongs to one board of one project', () => {
    const a = proj('A');
    const b = proj('B');
    P.saveProjects([a, b]);
    expect([run(a), run(a), run(b), run(a)]).toEqual(['1', '2', '1', '3']);
    // another board is another chip
    expect([run({ ...a, boardId: UNO_R4 }), run(a)]).toEqual(['1', '4']);
  });

  it('goes away with its project', async () => {
    const [a, b] = [proj('A'), proj('B')];
    P.saveProjects([a, b]);
    run(a);
    run(b);
    vi.runAllTimers();
    expect(kept().sort()).toEqual([a.id, b.id].sort());
    P.saveProjects([b]);
    vi.runAllTimers();
    expect(kept()).toEqual([b.id]);
    // also when the tab closes right after that
    P.saveProjects([a]);
    close();
    expect(store.has(KEY)).toBe(false);
  });

  it('stays when this version cannot open the project', () => {
    const p = proj('From a newer version');
    P.saveProjects([p]);
    run(p);
    vi.runAllTimers();
    store.set('board-explorer:projects', JSON.stringify([{ ...p, parts: [{ id: 'X1', type: 'time-machine', x: 0, y: 0, rot: 0, props: {} }] }]));
    P.saveProjects(P.loadProjects());
    vi.runAllTimers();
    expect(P.unreadableProjects()).toHaveLength(1);
    expect(kept()).toEqual([p.id]);
  });

  it('never fills the browser: the values used last stay, and an erased EEPROM takes no room', () => {
    const fill = (v: number) => `#include <EEPROM.h>\nvoid setup() { for (int i = 0; i < 8192; i++) EEPROM.write(i, ${v}); }\nvoid loop() {}`;
    const list = Array.from({ length: 12 }, (_, i) => proj(`P${i}`, { boardId: UNO_R4, code: fill(7) }));
    P.saveProjects(list);
    for (const p of list) {
      run(p);
      vi.runAllTimers();
    }
    expect(store.get(KEY)!.length).toBeLessThan(105_000);
    expect(kept()).toEqual(list.slice(-9).reverse().map((p) => p.id));
    run({ ...list[11], code: fill(255) });
    vi.runAllTimers();
    expect(kept()).not.toContain(list[11].id);
  });

  it('starts empty when the stored values are damaged', async () => {
    const p = proj('Counter');
    P.saveProjects([p]);
    for (const bad of ['{', '5', '[1, null, ["a"]]', JSON.stringify([[`${p.id}/${p.boardId}`, '%%%']]), JSON.stringify([[`${p.id}/${p.boardId}`, 12]])]) {
      store.set(KEY, bad);
      await open();
      expect(run(p), bad).toBe('1');
      vi.runAllTimers();
      store.delete(KEY);
    }
  });
});
