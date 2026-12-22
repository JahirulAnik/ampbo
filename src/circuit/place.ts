// Where something new goes: a free name, a free spot and a wire colour.
import type { Board } from '../engine';
import { boardZone, boxesTouch, partBox, type Box } from './arrange';
import { plugs } from './breadboard';
import { bodyBox } from './layout';
import { WIRE_COLORS, type StudioPart, type StudioProject, type TermRef } from './project';

/** A sensible wire colour: red for +, black for ground, a bright colour for signals. */
export function autoColor(project: StudioProject, board: Board, a: TermRef, b: TermRef): string {
  const kind = (r: TermRef) => {
    if ('pin' in r) {
      const p = board.pins.find((x) => x.id === r.pin);
      if (p?.functions.includes('gnd')) return 'gnd';
      if (p?.functions.includes('power')) return 'pwr';
      return 'sig';
    }
    const part = project.parts.find((x) => x.id === r.part);
    if (part?.type === 'battery') return r.term === 'p' ? 'pwr' : 'gnd';
    if (/gnd|^n$|^k$/.test(r.term) && part?.type !== 'led') return r.term === 'gnd' ? 'gnd' : 'sig';
    return 'sig';
  };
  const ka = kind(a);
  const kb = kind(b);
  if (ka === 'gnd' || kb === 'gnd') return '#212121';
  if (ka === 'pwr' || kb === 'pwr') return '#e53935';
  return WIRE_COLORS[2 + (project.wires.length % 6)];
}

export function nextId(project: StudioProject, prefix: string): string {
  let n = 1;
  while (project.parts.some((p) => p.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** The room a part takes with its legs: in the flat view, and as big as it is on the 3D desk. */
function room(p: Pick<StudioPart, 'type' | 'x' | 'y' | 'rot'>, scale: number): Box {
  const flat = partBox(p);
  if (scale === 1 || p.type === 'breadboard') return flat;
  const desk = partBox(p, scale);
  return { x0: Math.min(flat.x0, desk.x0), y0: Math.min(flat.y0, desk.y0), x1: Math.max(flat.x1, desk.x1), y1: Math.max(flat.y1, desk.y1) };
}

/**
 * A free spot for a new part beside the board, where it overlaps nothing: first the column right of the
 * board, then further right, then below. `scale` is how much bigger loose parts are drawn (3D: PART_3D).
 */
export function freeSpot(project: StudioProject, board: Board, type: string, scale = 1): [number, number] {
  const b = bodyBox(board);
  const plugged = new Set(plugs(project).map((p) => p.part));
  // the board, with room for its name, its pin labels and the USB plug
  const taken = [...project.parts.map((p) => room(p, plugged.has(p.id) ? 1 : scale)), ...boardZone(board)];
  const own = room({ type, x: 0, y: 0, rot: 0 }, scale);
  const free = (x: number, y: number) => {
    const at = { x0: own.x0 + x, y0: own.y0 + y, x1: own.x1 + x, y1: own.y1 + y };
    return taken.every((o) => !boxesTouch(at, o, 16));
  };
  const sx = b.x + b.width + 40 - own.x0;
  const sy = b.y - 4 - own.y0;
  let best: [number, number] | null = null;
  let bestCost = Infinity;
  for (let gx = 0; gx < 60; gx++) {
    for (let gy = -10; gy < 60; gy++) {
      const x = sx + gx * 12;
      const y = sy + gy * 12;
      // close to the board wins; down a column (towards the front in 3D) before a new column, up last
      const cost = gx * 1.4 + (gy >= 0 ? gy * 0.5 : -gy * 1.5);
      if (cost < bestCost && free(x, y)) {
        best = [x, y];
        bestCost = cost;
      }
    }
  }
  return best ?? [sx, b.y + b.height + 32 - own.y0];
}
