// "Put it on a breadboard": moves the project's small parts onto a breadboard and rewires them the way
// people do on a real one. Every leg gets its own column strip, ground and power go along the side rails,
// and short jumpers join the strips. The circuit stays exactly the same; only where things sit changes.
import type { Board } from '../engine';
import { compDef } from './library';
import { spreadParts } from './arrange';
import { bodyBox } from './layout';
import { BB_COLS, BB_H, BB_HOLES, BB_HOLE_BY_ID, BB_PITCH, BB_RAIL_LEN, BB_ROW_Y, colX, railX } from './breadboardLayout';
import { plugs, withBreadboards } from './breadboard';
import { refKey, WIRE_COLORS, type StudioPart, type StudioProject, type StudioWire, type TermRef } from './project';

/** Parts that stay beside the breadboard (too big, screw terminals or leads): they get jumper wires instead. */
export const OFF_BREADBOARD = new Set(['breadboard', 'relaymod', 'relay', 'motor', 'servo', 'battery', 'seg7', 'l298n']);

export interface AutoBreadboardResult {
  project: StudioProject;
  /** Names of the parts now on the breadboard. */
  placed: string[];
  /** Parts left beside it, with the reason. */
  beside: string[];
  /** True when a new breadboard was added. */
  addedBoard: boolean;
}

type Rot = StudioPart['rot'];
const rotate = (x: number, y: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: Math.round(x * Math.cos(a) - y * Math.sin(a)), y: Math.round(x * Math.sin(a) + y * Math.cos(a)) };
};

/** How a part can sit on the board: all legs in one row, whole hole steps apart. */
function fits(type: string, rot: Rot) {
  const def = compDef(type);
  const legs = def.terminals.map((t) => ({ id: t.id, ...rotate(t.x, t.y, rot) }));
  if (!legs.every((l) => l.y === legs[0].y)) return null;
  const x0 = Math.min(...legs.map((l) => l.x));
  if (!legs.every((l) => (l.x - x0) % BB_PITCH === 0)) return null;
  const span = (Math.max(...legs.map((l) => l.x)) - x0) / BB_PITCH;
  const [w, h] = rot % 180 ? [def.h, def.w] : [def.w, def.h];
  const left = Math.min(-w / 2, x0);
  const right = Math.max(w / 2, x0 + span * BB_PITCH);
  return { legs, x0, span, legY: legs[0].y, left, right, h };
}

export const canGoOnBreadboard = (type: string) => !OFF_BREADBOARD.has(type) && ([0, 90, 180, 270] as Rot[]).some((r) => fits(type, r));

class Union {
  private up = new Map<string, string>();
  find(a: string): string {
    let r = a;
    while (this.up.has(r) && this.up.get(r) !== r) r = this.up.get(r)!;
    this.up.set(a, r);
    return r;
  }
  join(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.up.set(ra, rb);
  }
}

export function autoBreadboard(project: StudioProject, board: Board): AutoBreadboardResult {
  const name = (p: StudioPart) => `${p.id} (${compDef(p.type).name})`;
  const already = new Set(plugs(project).map((p) => p.part));
  const beside: string[] = [];
  const todo: StudioPart[] = [];
  for (const p of project.parts) {
    if (p.type === 'breadboard' || already.has(p.id)) continue;
    if (!canGoOnBreadboard(p.type)) beside.push(`${name(p)}: stays beside the breadboard, wired with jumpers`);
    else todo.push(p);
  }

  // The breadboard: an existing straight one, or a new one under the board.
  let bb = project.parts.find((p) => p.type === 'breadboard' && p.rot === 0);
  let addedBoard = false;
  let parts = project.parts;
  if (!bb) {
    if (!todo.length) return { project, placed: [], beside, addedBoard };
    const box = bodyBox(board);
    let n = 1;
    while (parts.some((p) => p.id === `BB${n}`)) n++;
    bb = { id: `BB${n}`, type: 'breadboard', x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height + 40 + BB_H / 2 + 60), rot: 0, props: {} };
    parts = [...parts, bb];
    addedBoard = true;
  }
  const board0 = bb;

  // Holes already taken (by legs of parts on it, or by wires).
  const taken = new Set<string>();
  for (const pl of plugs({ ...project, parts })) if (pl.bb === board0.id) taken.add(pl.hole);
  for (const w of project.wires) for (const r of [w.a, w.b]) if ('part' in r && r.part === board0.id) taken.add(r.term);
  const stripBusy = (col: number, half: 't' | 'b') => [...'abcdefghij'].some((row) => (half === 't' ? row <= 'e' : row > 'e') && taken.has(`${col}${row}`));

  // Place the parts: top half first (legs in row e, body above), then the bottom half (legs in row f, body below).
  const used: Record<'t' | 'b', [number, number][]> = { t: [], b: [] };
  for (const pl of plugs({ ...project, parts })) {
    if (pl.bb !== board0.id) continue;
    const h = BB_HOLE_BY_ID.get(pl.hole);
    if (h && !h.rail) used[h.y < 0 ? 't' : 'b'].push([h.x - 6, h.x + 6]);
  }
  const moved = new Map<string, StudioPart>();
  const legHole = new Map<string, string>(); // "part.term" -> hole id
  for (const p of todo) {
    let done = false;
    // the way the part is turned now comes first, so a display stays upright
    for (const rot of [p.rot, 0, 90, 180, 270] as Rot[]) {
      for (const half of ['t', 'b'] as const) {
        const f = fits(p.type, rot);
        // the body goes away from the middle gap: legs at the bottom of the part on top, at its top below
        if (!f || (half === 't' ? f.legY < 0 : f.legY > 0)) continue;
        // a body that would cover its own strips goes to the outer row, so the holes for its wires stay free
        const covers = Math.abs(f.legY) + f.h / 2 > 1.5 * BB_PITCH;
        const row = half === 't' ? (covers ? 'a' : 'e') : covers ? 'j' : 'f';
        const rows = { row, y: BB_ROW_Y[row] };
        for (let col = 1; col + f.span <= BB_COLS && !done; col++) {
          const cx = colX(col) - f.x0;
          const lo = cx + f.left - 4;
          const hi = cx + f.right + 4;
          if (used[half].some(([a, b]) => lo < b && hi > a)) continue;
          const cols = f.legs.map((l) => col + (l.x - f.x0) / BB_PITCH);
          if (cols.some((c) => stripBusy(c, half))) continue;
          used[half].push([lo, hi]);
          const np: StudioPart = { ...p, rot, x: board0.x + cx, y: board0.y + rows.y - f.legY };
          moved.set(p.id, np);
          f.legs.forEach((l, i) => {
            const hole = `${cols[i]}${rows.row}`;
            legHole.set(`${p.id}.${l.id}`, hole);
            taken.add(hole);
          });
          // the rail holes under it are out of reach
          const [y0, y1] = [rows.y - f.legY - f.h / 2, rows.y - f.legY + f.h / 2];
          for (const h of BB_HOLES) if (h.rail && h.x > lo && h.x < hi && h.y > y0 - 4 && h.y < y1 + 4) taken.add(h.id);
          done = true;
        }
        if (done) break;
      }
      if (done) break;
    }
    if (!done) beside.push(`${name(p)}: no room left on the breadboard`);
  }
  if (!moved.size) return { project, placed: [], beside, addedBoard: false };
  parts = parts.map((p) => moved.get(p.id) ?? p);

  // Which terminals are joined, before (the whole circuit) and without the wires we are about to replace.
  const isMovedTerm = (r: TermRef) => 'part' in r && moved.has(r.part);
  const all = new Union();
  for (const w of withBreadboards(project).wires) all.join(refKey(w.a), refKey(w.b));
  const removed = project.wires.filter((w) => isMovedTerm(w.a) || isMovedTerm(w.b));
  const kept = project.wires.filter((w) => !removed.includes(w));
  const keptU = new Union();
  for (const w of withBreadboards({ ...project, parts: project.parts.filter((p) => !moved.has(p.id)), wires: kept }).wires) keptU.join(refKey(w.a), refKey(w.b));

  // Ground and power nets use the rails.
  const pinFns = (id: string) => board.pins.find((p) => p.id === id)?.functions ?? [];
  const netKind = new Map<string, 'gnd' | 'power'>();
  for (const w of withBreadboards(project).wires) {
    for (const r of [w.a, w.b]) {
      if (!('pin' in r)) continue;
      const fns = pinFns(r.pin);
      const root = all.find(refKey(r));
      if (fns.includes('gnd')) netKind.set(root, 'gnd');
      else if (fns.some((f) => f.startsWith('power')) && !netKind.has(root)) netKind.set(root, 'power');
    }
  }

  // Group the pieces of each net: strips of moved legs, and the other things the removed wires went to.
  interface Net {
    strips: string[]; // hole ids of the legs
    anchors: Map<string, TermRef>; // kept-connectivity group -> one terminal of it
  }
  const nets = new Map<string, Net>();
  const net = (root: string) => nets.get(root) ?? nets.set(root, { strips: [], anchors: new Map() }).get(root)!;
  for (const w of removed) {
    for (const [r, other] of [
      [w.a, w.b],
      [w.b, w.a],
    ] as const) {
      const root = all.find(refKey(r));
      if (isMovedTerm(r)) {
        const hole = legHole.get(refKey(r));
        if (hole && !net(root).strips.includes(hole)) net(root).strips.push(hole);
        // a leg of a part that did not fit still joins through its own terminal
        if (!hole) net(root).anchors.set(keptU.find(refKey(r)), r);
      } else {
        const g = keptU.find(refKey(r));
        const prev = net(root).anchors.get(g);
        // prefer a board pin as the group's end
        if (!prev || (!('pin' in prev) && 'pin' in r)) net(root).anchors.set(g, r);
      }
      void other;
    }
  }

  // Free holes: outer rows first (a, then b... on top; j, then i... below).
  const freeHole = (legHoleId: string): string => {
    const h = BB_HOLE_BY_ID.get(legHoleId)!;
    const col = legHoleId.replace(/[a-j]$/, '');
    const order = h.y < 0 ? ['a', 'b', 'c', 'd', 'e'] : ['j', 'i', 'h', 'g', 'f'];
    for (const row of order) {
      const id = `${col}${row}`;
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
    return legHoleId;
  };
  const railHole = (rail: string, nearX: number): string => {
    let best = -1;
    for (let j = 0; j < BB_RAIL_LEN; j++) {
      if (taken.has(`${rail}${j}`)) continue;
      if (best < 0 || Math.abs(railX(j) - nearX) < Math.abs(railX(best) - nearX)) best = j;
    }
    const id = `${rail}${best < 0 ? 0 : best}`;
    taken.add(id);
    return id;
  };

  const wires: StudioWire[] = [...kept];
  const stamp = Date.now().toString(36);
  let k = 0;
  const hole = (term: string): TermRef => ({ part: board0.id, term });
  const add = (a: TermRef, b: TermRef, color: string) => wires.push({ id: `w${stamp}b${k++}`, a, b, color });
  let colorI = 0;
  let powerRails = 0;
  for (const [root, n] of nets) {
    const kind = netKind.get(root);
    const anchors = [...n.anchors.values()];
    const items = n.strips.length + anchors.length;
    if (items < 2) continue;
    const useRails = n.strips.length >= 2 && (kind === 'gnd' || (kind === 'power' && powerRails++ === 0));
    const color = kind === 'gnd' ? '#212121' : kind === 'power' ? '#e53935' : WIRE_COLORS[2 + (colorI++ % 6)];
    if (useRails) {
      const sign = kind === 'gnd' ? 'n' : 'p';
      const ends: Record<'t' | 'b', string | null> = { t: null, b: null };
      for (const s of n.strips) {
        const half = BB_HOLE_BY_ID.get(s)!.y < 0 ? 't' : 'b';
        const r = railHole(`${half}${sign}`, BB_HOLE_BY_ID.get(s)!.x);
        ends[half] ??= r;
        add(hole(freeHole(s)), hole(r), color);
      }
      // the board (or other parts) join the rail at its left end
      const first = ends.t ? 't' : 'b';
      for (const a of anchors) add(a, hole(railHole(`${first}${sign}`, -10_000)), color);
      if (ends.t && ends.b) add(hole(railHole(`t${sign}`, 10_000)), hole(railHole(`b${sign}`, 10_000)), color);
    } else {
      const order = [...anchors.map((a) => ({ ref: a, x: -Infinity })), ...n.strips.map((s) => ({ ref: null as TermRef | null, x: BB_HOLE_BY_ID.get(s)!.x + (BB_HOLE_BY_ID.get(s)!.y > 0 ? 1000 : 0), s }))];
      order.sort((a, b) => a.x - b.x);
      const end = (o: (typeof order)[number]): TermRef => o.ref ?? hole(freeHole((o as { s: string }).s));
      for (let i = 0; i + 1 < order.length; i++) add(end(order[i]), end(order[i + 1]), color);
    }
  }

  return {
    // parts beside the breadboard make room for it
    project: spreadParts({ ...project, parts, wires, updated: Date.now() }, board),
    placed: [...moved.values()].map(name),
    beside,
    addedBoard,
  };
}
