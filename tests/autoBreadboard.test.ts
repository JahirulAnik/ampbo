// "Put it on a breadboard" must never change the circuit: the same things stay joined and everything runs the same.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine';
import { EXAMPLES } from '../src/circuit/examples';
import { TEMPLATES } from '../src/circuit/templates';
import { MISSIONS } from '../src/circuit/missions';
import { switchBoard } from '../src/circuit/switchBoard';
import { StudioEngine } from '../src/circuit/engine';
import { compDef } from '../src/circuit/library';
import { plugs, withBreadboards } from '../src/circuit/breadboard';
import { autoBreadboard, canGoOnBreadboard } from '../src/circuit/autoBreadboard';
import { refKey, type StudioProject } from '../src/circuit/project';

const dir = join(__dirname, '../data/boards');
const boards: Board[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))).filter((b: Board) => b.language !== 'python');
const items: { name: string; make: (b: Board) => StudioProject | null }[] = [
  ...EXAMPLES.map((e) => ({ name: `example ${e.id}`, make: (b: Board) => e.build(b) })),
  ...TEMPLATES.map((t) => ({ name: `template ${t.id}`, make: (b: Board) => t.build(b) })),
  ...MISSIONS.map((m) => ({ name: `mission ${m.id}`, make: (b: Board) => (m.available && !m.available(b) ? null : ({ ...m.build(b), boardId: b.id } as StudioProject)) })),
];

/** For every board pin and part leg (breadboards left out): the sorted list of things it is joined to. */
function groups(p: StudioProject): Record<string, string> {
  const up = new Map<string, string>();
  const find = (a: string): string => {
    while (up.has(a) && up.get(a) !== a) a = up.get(a)!;
    return a;
  };
  const isBb = new Set(p.parts.filter((x) => x.type === 'breadboard').map((x) => x.id));
  for (const w of withBreadboards(p).wires) {
    const a = find(refKey(w.a));
    const b = find(refKey(w.b));
    if (a !== b) up.set(a, b);
  }
  const keys = new Set<string>();
  for (const w of p.wires) for (const r of [w.a, w.b]) if ('pin' in r) keys.add(refKey(r));
  for (const x of p.parts) if (!isBb.has(x.id)) for (const t of compDef(x.type).terminals) keys.add(`${x.id}.${t.id}`);
  const byRoot = new Map<string, string[]>();
  for (const k of keys) (byRoot.get(find(k)) ?? byRoot.set(find(k), []).get(find(k))!).push(k);
  const out: Record<string, string> = {};
  for (const list of byRoot.values()) for (const k of list) out[k] = [...list].sort().join(' ');
  return out;
}

function run(p: StudioProject, b: Board) {
  const eng = new StudioEngine(p, b);
  expect(eng.start(p.code)).toBeNull();
  for (let t = 0; t < 600; t += 20) eng.step(20);
  const round = (v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 10) / 10 + 0 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);
  const parts = Object.fromEntries(Object.entries(eng.result.parts).filter(([id]) => !id.startsWith("BB")));
  return { parts: round(parts), burnt: [...eng.burnt], error: eng.sim?.error ?? null };
}

describe('Put it on a breadboard', () => {
  for (const b of boards.filter((x) => ['arduino-uno-r3', 'esp32-devkit-v1', 'raspberry-pi-pico'].includes(x.id))) {
    it(`keeps every circuit the same on the ${b.name}`, { timeout: 120_000 }, () => {
      let placedAny = 0;
      for (const item of items) {
        let p = item.make(b);
        if (!p) continue;
        if (p.boardId !== b.id) {
          const r = switchBoard(p, boards.find((x) => x.id === p!.boardId)!, b);
          if (r.dropped.length) continue;
          p = r.project;
        }
        const r = autoBreadboard(p, b);
        placedAny += r.placed.length;
        expect(groups(r.project), item.name).toEqual(groups(p));
        // every part that was moved sits with all its legs in holes
        const plugged = plugs(r.project);
        for (const part of r.project.parts) {
          if (part.type === 'breadboard' || !canGoOnBreadboard(part.type) || !r.placed.some((n) => n.startsWith(`${part.id} `))) continue;
          expect(plugged.filter((x) => x.part === part.id).length, `${item.name} ${part.id}`).toBe(compDef(part.type).terminals.length);
        }
        expect(run(r.project, b), item.name).toEqual(run(p, b));
        // doing it again changes nothing
        expect(autoBreadboard(r.project, b).placed, item.name).toEqual([]);
      }
      expect(placedAny).toBeGreaterThan(20);
    });
  }

  it('leaves big parts beside the board and says why', () => {
    const uno = boards.find((x) => x.id === 'arduino-uno-r3')!;
    const servo = EXAMPLES.find((e) => e.build(uno).parts.some((p) => p.type === 'servo'));
    if (!servo) return;
    const r = autoBreadboard(servo.build(uno), uno);
    expect(r.beside.some((s) => s.includes('Servo') || s.includes('servo'))).toBe(true);
  });

  it('uses the ground rail for ground shared by several parts', () => {
    const uno = boards.find((x) => x.id === 'arduino-uno-r3')!;
    const tl = EXAMPLES.find((e) => e.id === 'traffic-light') ?? EXAMPLES[1];
    const r = autoBreadboard(tl.build(uno), uno);
    const bb = r.project.parts.find((p) => p.type === 'breadboard')!;
    const railWires = r.project.wires.filter((w) => [w.a, w.b].some((e) => 'part' in e && e.part === bb.id && /^[tb]n\d+$/.test(e.term)));
    expect(railWires.length).toBeGreaterThanOrEqual(2);
  });
});
