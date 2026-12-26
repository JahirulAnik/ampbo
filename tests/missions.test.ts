import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine';
import { MISSIONS, Observer } from '../src/circuit/missions';
import { StudioEngine } from '../src/circuit/engine';
import { checkCircuit } from '../src/circuit/checks';

const dir = join(__dirname, '../data/boards');
const boards: Board[] = readdirSync(dir)
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Board)
  .filter((b) => b.language !== 'python');

/** Plays a mission like a learner: sets it up, runs it, presses buttons, turns knobs, moves sliders. */
function play(board: Board, id: string) {
  const m = MISSIONS.find((x) => x.id === id)!;
  const p = m.build(board);
  const eng = new StudioEngine(p, board);
  const err = eng.start(p.code);
  const obs = new Observer();
  const frame = () => {
    eng.step(20);
    const angles: Record<string, number | undefined> = {};
    let oledText = '';
    for (const part of p.parts) {
      if (part.type === 'servo') angles[part.id] = eng.servoAngle(part.id);
      if (part.type === 'oled') oledText = (eng.oledScreen(part.id) ?? []).map((o) => (o.k === 'text' ? o.text : '')).join(' ');
    }
    obs.frame(p, eng.result, { builtin: eng.builtinLevel(), serial: eng.sim?.rt.serialOut ?? '', angles, pressed: eng.pressed, oledText });
  };
  for (let t = 0; t < 4000; t += 20) {
    // press and release every button, turn every knob
    for (const part of p.parts) {
      if (part.type === 'btnmod') {
        if (t % 1000 === 200) eng.pressed.add(part.id);
        if (t % 1000 === 700) eng.pressed.delete(part.id);
      }
      if (part.type === 'knobmod') part.props.pos = (t % 2000) / 2000;
    }
    frame();
  }
  return { m, p, eng, err, obs };
}

describe('missions', () => {
  it('have unique ids', () => expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(MISSIONS.length));
  for (const board of boards) {
    it(`every mission sets up, runs safely and completes on the ${board.name}`, () => {
      for (const mission of MISSIONS.filter((m) => !m.available || m.available(board))) {
        const { m, p, eng, err, obs } = play(board, mission.id);
        expect(err, `${m.id} compile`).toBeNull();
        expect(eng.sim!.error, `${m.id} runtime`).toBeNull();
        const bad = checkCircuit(p, board, eng.result, eng.burnt, true).filter((f) => f.severity === 'error');
        expect(bad, `${m.id} safety`).toEqual([]);
        for (const need of m.needs) expect(p.parts.some((x) => x.type === need), `${m.id} needs ${need}`).toBe(true);
        expect(m.done(obs.o, p), `${m.id} done on ${board.id}: ${JSON.stringify({ ...obs.o, levels: undefined })}`).toBe(true);
      }
    });
  }
});


import { projectFromParts } from '../src/circuit/fromParts';
import { place } from './helpers';

describe('project ideas open as working Workbench projects', () => {
  for (const board of boards) {
    it(board.name, () => {
      for (const ideas of [['led', 'button', 'buzzer'], ['potentiometer', 'servo'], ['dht22', 'bme280'], ['relay', 'led', 'led']]) {
        const counts = new Map<string, number>();
        const placed = ideas.map((id) => { const n = (counts.get(id) ?? 0) + 1; counts.set(id, n); return place(id, n); });
        const p = projectFromParts(board, placed, 'idea');
        expect(p.parts.length).toBe(ideas.length);
        const eng = new StudioEngine(p, board);
        expect(eng.start(p.code), ideas.join()).toBeNull();
        for (let i = 0; i < 20; i++) eng.step(20);
        expect(eng.sim!.error).toBeNull();
        expect(checkCircuit(p, board, eng.result, eng.burnt, true).filter((f) => f.severity === 'error'), `${ideas} on ${board.id}`).toEqual([]);
        expect(eng.unconnected().filter((u) => !['no', 'com', 'nc'].includes(u.term)), ideas.join()).toEqual([]);
      }
    });
  }
});

import { EXAMPLES, exampleBoard } from '../src/circuit/examples';

describe('example projects', () => {
  it('have unique ids', () => expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length));
  it('are shown on different boards that fit them', () => {
    expect(new Set(EXAMPLES.map((e) => e.board))).toEqual(new Set(boards.map((b) => b.id)));
    // the distance sensor answers with 5 V, too much for a 3.3 V pin
    for (const e of EXAMPLES) if (e.build(exampleBoard(e)).parts.some((p) => p.type === 'hcsr04')) expect(exampleBoard(e).logicVoltage, e.id).toBe(5);
  });
  for (const board of boards) {
    it(`every example builds, runs and passes the safety checks on the ${board.name}`, () => {
      for (const ex of EXAMPLES) {
        const p = ex.build(board);
        const eng = new StudioEngine(p, board);
        expect(eng.start(p.code), `${ex.id} compile on ${board.id}`).toBeNull();
        for (let i = 0; i < 150; i++) eng.step(20);
        expect(eng.sim!.error, `${ex.id} runtime on ${board.id}`).toBeNull();
        expect(checkCircuit(p, board, eng.result, eng.burnt, true).filter((f) => f.severity === 'error'), `${ex.id} on ${board.id}`).toEqual([]);
        expect(eng.unconnected().filter((u) => !['no', 'com', 'nc', 'a', 'b'].includes(u.term) || !/^(K|S)\d/.test(u.part)), `${ex.id} loose ends`).toEqual([]);
      }
    });
  }
  it('screens show something', () => {
    const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
    for (const id of ['distance-screen', 'weather']) {
      const p = EXAMPLES.find((e) => e.id === id)!.build(uno);
      const eng = new StudioEngine(p, uno);
      eng.start(p.code);
      for (let i = 0; i < 150; i++) eng.step(20);
      const text = (eng.oledScreen('OLED1') ?? []).map((o) => (o.k === 'text' ? o.text : '')).join(' ');
      expect(text, id).toMatch(id === 'weather' ? /22\.5\s+C/ : /50\s+cm/);
    }
  });
});
