import { describe, expect, it } from 'vitest';
import { compDef, defaultProps } from '../src/circuit/library';
import { BB_HOLES, BB_HOLE_BY_ID, BB_H, BB_W, BB_COLS } from '../src/circuit/breadboardLayout';
import { magnet, partsOn, plugs, termWorld, withBreadboards } from '../src/circuit/breadboard';
import { newProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../src/circuit/project';
import { solveSettled, type BoardDrive } from '../src/circuit/solver';
import { StudioEngine } from '../src/circuit/engine';
import { loadBoard, UNO } from './helpers';

let n = 0;
const bb: StudioPart = { id: 'BB1', type: 'breadboard', x: 600, y: 300, rot: 0, props: {} };
const part = (id: string, type: string, x = 0, y = 0, props: Record<string, number | string> = {}): StudioPart => ({ id, type, x, y, rot: 0, props: { ...defaultProps(type), ...props } });
const w = (a: TermRef, b: TermRef): StudioWire => ({ id: `w${n++}`, a, b, color: '#000' });
const T = (p: string, t: string): TermRef => ({ part: p, term: t });
const P = (pin: string): TermRef => ({ pin });
const holeAt = (id: string) => ({ x: bb.x + BB_HOLE_BY_ID.get(id)!.x, y: bb.y + BB_HOLE_BY_ID.get(id)!.y });
/** A part placed so that one of its terminals sits exactly on a hole. */
const placed = (id: string, type: string, term: string, hole: string, props: Record<string, number | string> = {}): StudioPart => {
  const p = part(id, type, 0, 0, props);
  const t = termWorld(p, term)!;
  const h = holeAt(hole);
  return { ...p, x: h.x - t.x, y: h.y - t.y };
};
const project = (parts: StudioPart[], wires: StudioWire[]): StudioProject => ({ ...newProject(UNO), parts: [bb, ...parts], wires });
const solve = (p: StudioProject) => {
  const drive: BoardDrive = { powered: true, pins: new Map() };
  return solveSettled({ project: p, board: loadBoard(UNO), drive, pressed: new Set(), burnt: new Set(), relaysOn: new Set() });
};

describe('breadboard part', () => {
  it('has 400 holes inside its body, with unique ids', () => {
    expect(BB_HOLES.length).toBe(BB_COLS * 10 + 100);
    expect(new Set(BB_HOLES.map((h) => h.id)).size).toBe(BB_HOLES.length);
    expect(compDef('breadboard').terminals.length).toBe(BB_HOLES.length);
    for (const h of BB_HOLES) {
      expect(Math.abs(h.x)).toBeLessThan(BB_W / 2);
      expect(Math.abs(h.y)).toBeLessThan(BB_H / 2);
    }
  });

  it('joins the holes of one column half, not the two halves', () => {
    const lit = (hole: string) => {
      const r = solve(project([part('R1', 'resistor', 100, 100, { ohms: 220 }), part('LED1', 'led', 100, 200)], [w(P('5V'), T('BB1', '10a')), w(T('BB1', hole), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))]));
      return r.parts.LED1.brightness!;
    };
    expect(lit('10e')).toBeGreaterThan(0.3); // same half
    expect(lit('10f')).toBe(0); // other half of the column
    expect(lit('11a')).toBe(0); // next column
  });

  it('joins a rail end to end', () => {
    const r = solve(project([part('R1', 'resistor', 100, 100), part('LED1', 'led', 100, 200)], [w(P('5V'), T('BB1', 'tp0')), w(T('BB1', 'tp24'), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))]));
    expect(r.parts.LED1.brightness).toBeGreaterThan(0.3);
  });

  it('connects the legs of parts that sit on the holes', () => {
    const r1 = placed('R1', 'resistor', 'a', '10c', { ohms: 220 });
    const led = placed('LED1', 'led', 'a', '20c');
    const p = project([r1, led], [w(P('5V'), T('BB1', '10a')), w(T('LED1', 'k'), P('GND1'))]);
    const found = plugs(p).map((x) => `${x.part}.${x.term}→${x.hole}`);
    expect(found).toContain('R1.a→10c');
    expect(found).toContain('LED1.a→20c');
    // the resistor's other leg lands near column 17 (80 units away): join it to the LED's column with a wire
    const rb = plugs(p).find((x) => x.part === 'R1' && x.term === 'b')!;
    expect(rb).toBeTruthy();
    const q = project([r1, led], [...p.wires, w(T('BB1', '20a'), T('BB1', rb.hole))]);
    const r = solve(q);
    expect(r.converged).toBe(true);
    expect(r.parts.LED1.brightness).toBeGreaterThan(0.3);
    expect(partsOn(q, 'BB1').sort()).toEqual(['LED1', 'R1']);
  });

  it('a part away from the board is not connected', () => {
    const p = project([part('R1', 'resistor', 100, 100)], []);
    expect(plugs(p)).toEqual([]);
    expect(withBreadboards(p).wires).toEqual([]);
  });

  it('pulls a dropped part so a leg lands exactly on a hole, and never without a breadboard', () => {
    const exact = placed('R1', 'resistor', 'a', '8d');
    const off = { ...exact, x: exact.x + 4, y: exact.y - 5 };
    expect(magnet({ ...newProject(UNO), parts: [], wires: [] }, off)).toBeNull();
    const pull = magnet(project([], []), off)!;
    expect(pull).not.toBeNull();
    const moved = { ...off, x: off.x + pull.dx, y: off.y + pull.dy };
    const onHole = ['a', 'b'].some((t) => {
      const pos = termWorld(moved, t)!;
      return BB_HOLES.some((h) => Math.hypot(bb.x + h.x - pos.x, bb.y + h.y - pos.y) < 1e-6);
    });
    expect(onHole).toBe(true);
    expect(plugs(project([moved], [])).some((x) => x.part === 'R1')).toBe(true);
  });

  it('is not counted as unconnected, and plugged legs are', () => {
    const r1 = placed('R1', 'resistor', 'a', '10c');
    const p = project([r1], []);
    const eng = new StudioEngine(p, loadBoard(UNO));
    const loose = eng.unconnected();
    expect(loose.some((x) => x.part === 'BB1')).toBe(false);
    expect(loose.some((x) => x.part === 'R1' && x.term === 'a')).toBe(false);
  });
});
