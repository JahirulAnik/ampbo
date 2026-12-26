// The way each wire takes on the Workbench: it leaves a part on the side its pin is on, and goes around displays
// and other parts instead of across them. The flat view and the 3D desk use the same routes.
import type { Board } from '../engine';
import { partBox, type Box } from './arrange';
import { plugs, termWorld } from './breadboard';
import { pinXY } from './layout';
import { compDef } from './library';
import type { StudioPart, StudioProject, TermRef } from './project';

export interface Pt {
  x: number;
  y: number;
}

export interface Route {
  a: Pt;
  b: Pt;
  /** Which way the wire leaves each end, null when any way will do (board pins and breadboard holes). */
  outA: Pt | null;
  outB: Pt | null;
  /** The whole way: a, the corners it takes, b. */
  points: Pt[];
}

/** Room between a part and the first wire around it, and between two wires side by side. */
const FIRST = 9;
const LANE = 6;

interface End {
  at: Pt;
  out: Pt | null;
  part: StudioPart | null;
  term: string;
}

const inside = (p: Pt, b: Box, m = 0) => p.x > b.x0 - m && p.x < b.x1 + m && p.y > b.y0 - m && p.y < b.y1 + m;

/** Does the straight line from p to q touch the box (made `m` bigger on each side)? */
function crosses(p: Pt, q: Pt, b: Box, m: number): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [s, d, lo, hi] of [
    [p.x, q.x - p.x, b.x0 - m, b.x1 + m],
    [p.y, q.y - p.y, b.y0 - m, b.y1 + m],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (s <= lo || s >= hi) return false;
      continue;
    }
    const u = (lo - s) / d;
    const v = (hi - s) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 >= t1) return false;
  }
  return true;
}

/** The side of its part a terminal is on, as a direction away from the part. */
function outward(part: StudioPart, term: string): Pt {
  const d = compDef(part.type);
  const t = d.terminals.find((x) => x.id === term)!;
  const ex = Math.abs(t.x) - d.w / 2;
  const ey = Math.abs(t.y) - d.h / 2;
  const v = ey >= ex ? { x: 0, y: Math.sign(t.y) || 1 } : { x: Math.sign(t.x) || 1, y: 0 };
  const a = (part.rot * Math.PI) / 180;
  return { x: Math.round(v.x * Math.cos(a) - v.y * Math.sin(a)), y: Math.round(v.x * Math.sin(a) + v.y * Math.cos(a)) };
}

/** The shortest way from p to q that stays `m` away from the boxes, as its corners between p and q. */
function around(p: Pt, q: Pt, boxes: { box: Box; m: number }[]): Pt[] | null {
  const hit = (u: Pt, v: Pt, list: { box: Box; m: number }[]) => list.filter((o) => crosses(u, v, o.box, o.m - 0.5));
  const active = new Set(hit(p, q, boxes));
  if (!active.size) return [];
  for (let round = 0; round < 8; round++) {
    const list = [...active];
    const nodes: Pt[] = [p, q];
    for (const { box, m } of list)
      for (const c of [
        { x: box.x0 - m, y: box.y0 - m },
        { x: box.x1 + m, y: box.y0 - m },
        { x: box.x1 + m, y: box.y1 + m },
        { x: box.x0 - m, y: box.y1 + m },
      ])
        if (!list.some((o) => inside(c, o.box, o.m - 0.5))) nodes.push(c);
    const dist = nodes.map(() => Infinity);
    const from = nodes.map(() => -1);
    const done = nodes.map(() => false);
    dist[0] = 0;
    for (;;) {
      let i = -1;
      for (let k = 0; k < nodes.length; k++) if (!done[k] && dist[k] < Infinity && (i < 0 || dist[k] < dist[i])) i = k;
      if (i < 0 || i === 1) break;
      done[i] = true;
      for (let k = 0; k < nodes.length; k++) {
        if (done[k]) continue;
        // every corner costs a little, so a wire with fewer bends wins
        const d = dist[i] + Math.hypot(nodes[k].x - nodes[i].x, nodes[k].y - nodes[i].y) + 4;
        if (d < dist[k] && !hit(nodes[i], nodes[k], list).length) {
          dist[k] = d;
          from[k] = i;
        }
      }
    }
    if (from[1] < 0) return null;
    const way: Pt[] = [];
    for (let i = 1; i >= 0; i = from[i]) way.unshift(nodes[i]);
    // the other parts in the way of this one count from now on
    const more = way.slice(1).flatMap((v, i) => hit(way[i], v, boxes)).filter((o) => !active.has(o));
    if (!more.length) return way.slice(1, -1);
    more.forEach((o) => active.add(o));
  }
  return null;
}

/** What wires go around: every loose part, and parts with a big face. Wires may cross a breadboard and the small parts on it. */
function blocksOf(project: StudioProject, plugged: Set<string>, scale: number): Map<string, Box> {
  const blocks = new Map<string, Box>();
  for (const p of project.parts) {
    if (p.type === 'breadboard') continue;
    const d = compDef(p.type);
    if (!plugged.has(p.id)) blocks.set(p.id, partBox(p, scale));
    else if (d.w * d.h >= 2400) blocks.set(p.id, partBox(p));
  }
  return blocks;
}

const pluggedIn = (project: StudioProject) => new Set(plugs(project).map((p) => p.part));

/**
 * Routes for all wires. In 3D loose parts are bigger (`scale`) and board pins have their own places (`pinAt`),
 * both in canvas units.
 */
export function routeWires(project: StudioProject, board: Board, scale = 1, pinAt?: (id: string) => Pt | null): Map<string, Route> {
  const parts = new Map(project.parts.map((p) => [p.id, p]));
  const plugged = pluggedIn(project);
  const size = (p: StudioPart) => (plugged.has(p.id) || p.type === 'breadboard' ? 1 : scale);
  const blocks = blocksOf(project, plugged, scale);
  const end = (r: TermRef): End | null => {
    if ('pin' in r) {
      const pin = board.pins.find((x) => x.id === r.pin);
      const at = pinAt ? pinAt(r.pin) : pin ? pinXY(board, pin) : null;
      return at && { at, out: null, part: null, term: r.pin };
    }
    const p = parts.get(r.part);
    const t = p && termWorld(p, r.term);
    if (!p || !t) return null;
    const k = size(p);
    const at = { x: p.x + (t.x - p.x) * k, y: p.y + (t.y - p.y) * k };
    return { at, out: blocks.has(p.id) ? outward(p, r.term) : null, part: p, term: r.term };
  };

  const ends = project.wires.map((w) => ({ id: w.id, a: end(w.a), b: end(w.b) }));
  // the wires on one side of a part, so they can run side by side
  const sides = new Map<string, { term: string; along: number }[]>();
  const sideKey = (e: End) => `${e.part!.id}|${e.out!.x},${e.out!.y}`;
  for (const w of ends)
    for (const e of [w.a, w.b])
      if (e?.out) {
        const list = sides.get(sideKey(e)) ?? sides.set(sideKey(e), []).get(sideKey(e))!;
        if (!list.some((x) => x.term === e.term)) list.push({ term: e.term, along: e.out.x ? e.at.y : e.at.x });
      }
  for (const list of sides.values()) list.sort((p, q) => p.along - q.along);
  /** The pin nearest to where the wires come from gets the inner lane, so they do not cross. */
  const lane = (e: End, other: Pt): number => {
    if (!e.out) return 0;
    const list = sides.get(sideKey(e))!;
    const i = list.findIndex((x) => x.term === e.term);
    const box = blocks.get(e.part!.id)!;
    const before = e.out.x ? other.y < (box.y0 + box.y1) / 2 : other.x < (box.x0 + box.x1) / 2;
    return before ? i : list.length - 1 - i;
  };

  /** Free room in front of a pin, up to the next part. */
  const gap = (e: End, own: Box): number => {
    let free = Infinity;
    for (const [id, o] of blocks) {
      if (id === e.part!.id) continue;
      const d = e.out!.x
        ? e.at.y > o.y0 && e.at.y < o.y1 && (e.out!.x < 0 ? own.x0 - o.x1 : o.x0 - own.x1)
        : e.at.x > o.x0 && e.at.x < o.x1 && (e.out!.y < 0 ? own.y0 - o.y1 : o.y0 - own.y1);
      if (d !== false && d > 0) free = Math.min(free, d);
    }
    return free;
  };

  const out = new Map<string, Route>();
  for (const { id, a, b } of ends) {
    if (!a || !b) continue;
    const room = Math.max(FIRST + LANE * lane(a, b.at), FIRST + LANE * lane(b, a.at));
    let points: Pt[] | null = null;
    for (const m of [room, FIRST, 4]) {
      /** Straight out of the part, to the edge of the room around it. */
      const stub = (e: End, other: Pt): Pt => {
        if (!e.out) return e.at;
        const box = blocks.get(e.part!.id)!;
        const free = gap(e, box);
        // in a narrow gap between two parts the wires share the room there is
        const d = free < m + 4 ? (free * (lane(e, other) + 1)) / (sides.get(sideKey(e))!.length + 1) : m;
        return e.out.x ? { x: e.out.x < 0 ? box.x0 - d : box.x1 + d, y: e.at.y } : { x: e.at.x, y: e.out.y < 0 ? box.y0 - d : box.y1 + d };
      };
      const p = stub(a, b.at);
      const q = stub(b, a.at);
      const boxes = [...blocks].flatMap(([, box]) => {
        // an end close to another part: less room there, and a part that covers the end does not block it
        const near = Math.min(...[p, q].map((e) => Math.max(box.x0 - e.x, e.x - box.x1, box.y0 - e.y, e.y - box.y1)));
        return near <= 0 ? [] : [{ box, m: Math.min(m, near) }];
      });
      const way = around(p, q, boxes);
      if (way) {
        points = [a.at, ...(a.out ? [p] : []), ...way, ...(b.out ? [q] : []), b.at];
        break;
      }
    }
    out.set(id, { a: a.at, b: b.at, outA: a.out, outB: b.out, points: points ?? [a.at, b.at] });
  }
  return out;
}

/**
 * A jumper cable in 3D: its places on the desk (from the route) with a height for each. A long cable comes down from
 * its plugs and lies on the desk (`desk`), so it hides nothing behind it. A short one, or one on a breadboard
 * (`desk` null), is a small arc. Both pass above whatever `tallAt` says stands in between.
 */
export function cableLine(plan: Pt[], ya: number, yb: number, desk: number | null, tallAt: (x: number, z: number) => number): [number, number, number][] {
  const len = plan.slice(1).map((p, i) => Math.hypot(p.x - plan[i].x, p.y - plan[i].y));
  const total = len.reduce((n, l) => n + l, 0) || 1;
  const steps = Math.max(4, Math.min(60, Math.ceil(total / 4)));
  const step = total / steps;
  const flat = Array.from({ length: steps - 1 }, (_, i) => {
    let s = ((i + 1) / steps) * total;
    let k = 0;
    while (k < len.length - 1 && s > len[k]) s -= len[k++];
    const t = len[k] ? s / len[k] : 0;
    return { x: plan[k].x + (plan[k + 1].x - plan[k].x) * t, z: plan[k].y + (plan[k + 1].y - plan[k].y) * t };
  });
  const lift = Math.min(13, 4 + total * 0.12);
  const over = flat.map((p) => tallAt(p.x, p.z));
  const y = flat.map((_, i) => {
    const t = (i + 1) / steps;
    // it climbs before the obstacle and comes down after it
    const need = Math.max(...over.map((h, j) => h - Math.abs(i - j) * step * 0.6));
    if (desk === null || total < 40) return Math.max(ya + 3 + (yb - ya) * t + lift * Math.sin(Math.PI * t), need);
    const down = (from: number, s: number) => from + 4 - (s * s) / (s + 10);
    return Math.max(desk + 0.6, down(ya, t * total), down(yb, (1 - t) * total), need);
  });
  const [a, b] = [plan[0], plan[plan.length - 1]];
  return [[a.x, ya, a.y], [a.x, ya + 4, a.y], ...flat.map((p, i): [number, number, number] => [p.x, y[i], p.z]), [b.x, yb + 4, b.y], [b.x, yb, b.y]];
}

/** The routes of the flat view as SVG paths: a loose curve where there is room for it, else around the corners. `pinAt` as in routeWires. */
export function wirePaths(project: StudioProject, board: Board, pinAt?: (id: string) => Pt | null): Map<string, string> {
  const boxes = [...blocksOf(project, pluggedIn(project), 1).values()];
  const f = (n: number) => Math.round(n * 10) / 10;
  const out = new Map<string, string>();
  for (const [id, { a, b, outA, outB, points }] of routeWires(project, board, 1, pinAt)) {
    const sag = Math.min(60, Math.hypot(b.x - a.x, b.y - a.y) * 0.25);
    const reach = Math.max(12, sag);
    // a wire hangs down from a board pin, and leaves a part on the side its pin is on
    const c1 = outA ? { x: a.x + outA.x * reach, y: a.y + outA.y * reach } : { x: a.x, y: a.y + sag };
    const c2 = outB ? { x: b.x + outB.x * reach, y: b.y + outB.y * reach } : { x: b.x, y: b.y + sag };
    let clear = true;
    for (let i = 1; i < 32 && clear; i++) {
      const t = i / 32;
      const u = 1 - t;
      const at = (p: number, q: number, s: number, v: number) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * s + t * t * t * v;
      const p = { x: at(a.x, c1.x, c2.x, b.x), y: at(a.y, c1.y, c2.y, b.y) };
      // right at its own pins a wire is on its part
      if (Math.hypot(p.x - a.x, p.y - a.y) > 14 && Math.hypot(p.x - b.x, p.y - b.y) > 14) clear = !boxes.some((box) => inside(p, box, 3));
    }
    if (clear) {
      out.set(id, `M${f(a.x)} ${f(a.y)} C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(b.x)} ${f(b.y)}`);
      continue;
    }
    // the corners, rounded
    let path = `M${f(a.x)} ${f(a.y)}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [p, q, s] = [points[i - 1], points[i], points[i + 1]];
      const l1 = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const l2 = Math.hypot(s.x - q.x, s.y - q.y) || 1;
      const k = Math.min(10, l1 / 2, l2 / 2);
      path += ` L${f(q.x + ((p.x - q.x) * k) / l1)} ${f(q.y + ((p.y - q.y) * k) / l1)} Q${f(q.x)} ${f(q.y)} ${f(q.x + ((s.x - q.x) * k) / l2)} ${f(q.y + ((s.y - q.y) * k) / l2)}`;
    }
    out.set(id, `${path} L${f(b.x)} ${f(b.y)}`);
  }
  return out;
}
