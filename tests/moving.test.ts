// Moving things around must never knock a part off its breadboard holes.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine';
import { compDef } from '../src/circuit/library';
import { plugs, seatOnBreadboards } from '../src/circuit/breadboard';
import { autoBreadboard } from '../src/circuit/autoBreadboard';
import { switchBoard } from '../src/circuit/switchBoard';
import { StudioEngine } from '../src/circuit/engine';
import { checkCircuit } from '../src/circuit/checks';
import { EXAMPLES } from '../src/circuit/examples';
import { TEMPLATES } from '../src/circuit/templates';
import { rotatePart } from '../src/ui/studio/Canvas';
import type { StudioProject } from '../src/circuit/project';
import { loadBoard, UNO, BLUEPILL } from './helpers';

const boards: Board[] = readdirSync('data/boards').map((f) => JSON.parse(readFileSync(join('data/boards', f), 'utf8'))).filter((b: Board) => b.language !== 'python');
const pluggedLegs = (p: StudioProject) => plugs(p).length;
const allLegs = (p: StudioProject, ids: string[]) => ids.reduce((n, id) => n + compDef(p.parts.find((x) => x.id === id)!.type).terminals.length, 0);

describe('parts stay on their breadboard holes', () => {
  it('when the project moves to another board', () => {
    const uno = loadBoard(UNO);
    for (const item of [...EXAMPLES.map((e) => e.build(uno)), ...TEMPLATES.map((t) => t.build(uno))]) {
      const r = autoBreadboard(item, uno);
      if (!r.placed.length) continue;
      const before = pluggedLegs(r.project);
      for (const b of boards) {
        if (b.id === UNO) continue;
        const moved = switchBoard(r.project, uno, b).project;
        expect(pluggedLegs(moved), `${item.name} → ${b.id}`).toBe(before);
      }
    }
  });

  it('when a part on the breadboard is turned', () => {
    const uno = loadBoard(UNO);
    const r = autoBreadboard(TEMPLATES.find((t) => t.id === 'led')!.build(uno), uno);
    let p = r.project;
    for (const id of ['LED1', 'R1']) {
      for (let k = 0; k < 4; k++) {
        p = rotatePart(p, id);
        expect(plugs(p).filter((x) => x.part === id).length, `${id} turned ${(k + 1) * 90}°`).toBe(compDef(p.parts.find((x) => x.id === id)!.type).terminals.length);
      }
    }
  });

  it('repairs a saved project whose parts ended up half a hole off', () => {
    const saved: StudioProject[] = JSON.parse(readFileSync('tests/fixtures-user-projects.json', 'utf8'));
    const broken = saved.find((p) => p.name === 'Button and LED')!;
    expect(pluggedLegs(broken)).toBeLessThan(allLegs(broken, ['SW1', 'R1', 'LED1']));
    const fixed = seatOnBreadboards(broken);
    expect(pluggedLegs(fixed)).toBe(allLegs(fixed, ['SW1', 'R1', 'LED1']));
    // and it works: hold the button, the LED lights
    const b = loadBoard(BLUEPILL);
    const eng = new StudioEngine(fixed, b);
    expect(eng.start(fixed.code)).toBeNull();
    for (let t = 0; t < 200; t += 20) eng.step(20);
    expect(eng.result.parts.LED1.brightness).toBe(0);
    eng.pressed.add('SW1');
    for (let t = 0; t < 200; t += 20) eng.step(20);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.4);
  });

  it('leaves a project that is already right exactly as it is', () => {
    const uno = loadBoard(UNO);
    const r = autoBreadboard(TEMPLATES.find((t) => t.id === 'button')!.build(uno), uno);
    expect(seatOnBreadboards(r.project)).toBe(r.project);
  });

  it('warns about a part that is not connected to anything', () => {
    const saved: StudioProject[] = JSON.parse(readFileSync('tests/fixtures-user-projects.json', 'utf8'));
    const broken = saved.find((p) => p.name === 'Button and LED')!;
    const b = loadBoard(BLUEPILL);
    const eng = new StudioEngine(broken, b);
    const found = checkCircuit(broken, b, eng.result, eng.burnt, false).filter((f) => f.severity === 'warning').map((f) => f.part);
    expect(found).toContain('LED1');
    expect(found).toContain('SW1');
  });
});
