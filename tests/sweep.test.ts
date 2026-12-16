// Every example, template and mission must run cleanly on every board it can be used with.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine';
import { EXAMPLES } from '../src/circuit/examples';
import { TEMPLATES } from '../src/circuit/templates';
import { MISSIONS } from '../src/circuit/missions';
import { switchBoard } from '../src/circuit/switchBoard';
import { StudioEngine } from '../src/circuit/engine';
import { checkCircuit } from '../src/circuit/checks';
import type { StudioProject } from '../src/circuit/project';

const dir = join(__dirname, '../data/boards');
const boards: Board[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))).filter((b: Board) => b.language !== 'python');
const items: { name: string; make: (b: Board) => StudioProject | null }[] = [
  ...EXAMPLES.map((e) => ({ name: `example ${e.id}`, make: (b: Board) => e.build(b) })),
  ...TEMPLATES.map((t) => ({ name: `template ${t.id}`, make: (b: Board) => t.build(b) })),
  ...MISSIONS.map((m) => ({ name: `mission ${m.id}`, make: (b: Board) => (m.available && !m.available(b) ? null : ({ ...m.build(b), boardId: b.id } as StudioProject)) })),
];

describe('everything runs on every board', () => {
  for (const b of boards) {
    it(b.name, () => {
      for (const item of items) {
        let p = item.make(b);
        if (!p) continue;
        if (p.boardId !== b.id) {
          const r = switchBoard(p, boards.find((x) => x.id === p!.boardId)!, b);
          if (r.dropped.length) continue;
          p = r.project;
        }
        const eng = new StudioEngine(p, b);
        expect(eng.start(p.code), item.name).toBeNull();
        for (let t = 0; t < 1000; t += 20) eng.step(20);
        expect(eng.sim?.error ?? null, item.name).toBeNull();
        expect([...eng.burnt], item.name).toEqual([]);
        expect(checkCircuit(p, b, eng.result, eng.burnt, true).filter((f) => f.severity !== 'info').map((f) => f.message), `${item.name} on ${b.id}`).toEqual([]);
      }
    });
  }
});
