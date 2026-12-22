// Breadboards: parts whose legs sit on the holes are connected, and holes in the same strip are one wire.
// This is done by adding hidden wires, so the solver, the checks and the code simulator need no special cases.
import { compDef } from './library';
import { BB_HOLES, BB_HOLE_BY_ID, BB_PITCH, type BbHole } from './breadboardLayout';
import type { StudioPart, StudioProject, StudioWire } from './project';

/** A leg this close to a hole (canvas units) counts as plugged in: less than half a hole pitch. */
export const SNAP_DIST = 5.4;
/** Dropping a part this close to a hole pulls it in so its leg lands exactly on the hole. */
export const MAGNET_DIST = 16;

const rot = (x: number, y: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
};

/** Canvas position of one of a part's terminals. */
export function termWorld(part: Pick<StudioPart, 'type' | 'x' | 'y' | 'rot'>, term: string): { x: number; y: number } | null {
  const t = compDef(part.type).terminals.find((u) => u.id === term);
  if (!t) return null;
  const o = rot(t.x, t.y, part.rot);
  return { x: part.x + o.x, y: part.y + o.y };
}

/** Canvas positions of every hole of a breadboard part, in a grid for fast lookup. */
function holeGrid(bb: StudioPart) {
  const cells = new Map<string, { hole: BbHole; x: number; y: number }[]>();
  for (const hole of BB_HOLES) {
    const o = rot(hole.x, hole.y, bb.rot);
    const h = { hole, x: bb.x + o.x, y: bb.y + o.y };
    const key = `${Math.floor(h.x / BB_PITCH)},${Math.floor(h.y / BB_PITCH)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(h);
  }
  return {
    near(x: number, y: number, max: number) {
      let best: { hole: BbHole; x: number; y: number; d: number } | null = null;
      const cx = Math.floor(x / BB_PITCH);
      const cy = Math.floor(y / BB_PITCH);
      const reach = Math.ceil(max / BB_PITCH);
      for (let i = -reach; i <= reach; i++) {
        for (let j = -reach; j <= reach; j++) {
          for (const h of cells.get(`${cx + i},${cy + j}`) ?? []) {
            const d = Math.hypot(h.x - x, h.y - y);
            if (d <= max && (!best || d < best.d)) best = { ...h, d };
          }
        }
      }
      return best;
    },
  };
}

export interface Plug {
  part: string;
  term: string;
  bb: string;
  hole: string;
}

/** Every part leg that sits on a breadboard hole. */
export function plugs(project: StudioProject): Plug[] {
  const bbs = project.parts.filter((p) => p.type === 'breadboard');
  if (!bbs.length) return [];
  const grids = bbs.map((b) => ({ b, g: holeGrid(b) }));
  const out: Plug[] = [];
  for (const p of project.parts) {
    if (p.type === 'breadboard') continue;
    for (const t of compDef(p.type).terminals) {
      const pos = termWorld(p, t.id)!;
      let best: { bb: string; hole: string; d: number } | null = null;
      for (const { b, g } of grids) {
        const h = g.near(pos.x, pos.y, SNAP_DIST);
        if (h && (!best || h.d < best.d)) best = { bb: b.id, hole: h.hole.id, d: h.d };
      }
      if (best) out.push({ part: p.id, term: t.id, bb: best.bb, hole: best.hole });
    }
  }
  return out;
}

/** The project with the hidden wires a breadboard adds: legs to holes, and the holes of one strip to each other. */
export function withBreadboards(project: StudioProject): StudioProject {
  if (!project.parts.some((p) => p.type === 'breadboard')) return project;
  const extra: StudioWire[] = [];
  const used = new Map<string, Set<string>>(); // "bb|strip" -> terminals in use
  const use = (bb: string, hole: string) => {
    const strip = BB_HOLE_BY_ID.get(hole)?.strip;
    if (!strip) return;
    const key = `${bb}|${strip}`;
    (used.get(key) ?? used.set(key, new Set()).get(key)!).add(hole);
  };
  const isBb = new Set(project.parts.filter((p) => p.type === 'breadboard').map((p) => p.id));
  for (const w of project.wires) for (const r of [w.a, w.b]) if ('part' in r && isBb.has(r.part)) use(r.part, r.term);
  for (const pl of plugs(project)) {
    extra.push({ id: `bbp:${pl.part}.${pl.term}`, a: { part: pl.part, term: pl.term }, b: { part: pl.bb, term: pl.hole }, color: '' });
    use(pl.bb, pl.hole);
  }
  for (const [key, set] of used) {
    const bb = key.slice(0, key.indexOf('|'));
    const ids = [...set];
    for (let i = 0; i + 1 < ids.length; i++) extra.push({ id: `bbs:${key}:${i}`, a: { part: bb, term: ids[i] }, b: { part: bb, term: ids[i + 1] }, color: '' });
  }
  return extra.length ? { ...project, wires: [...project.wires, ...extra] } : project;
}

/**
 * Where to nudge a part being dropped or dragged so that a leg lands exactly on a breadboard hole.
 * Returns the extra shift (canvas units) or null when no leg is near a hole.
 */
export function magnet(project: StudioProject, part: Pick<StudioPart, 'type' | 'x' | 'y' | 'rot'>): { dx: number; dy: number } | null {
  if (part.type === 'breadboard') return null;
  const bbs = project.parts.filter((p) => p.type === 'breadboard');
  if (!bbs.length) return null;
  let best: { dx: number; dy: number; d: number } | null = null;
  for (const b of bbs) {
    const g = holeGrid(b);
    for (const t of compDef(part.type).terminals) {
      const pos = termWorld(part, t.id)!;
      const h = g.near(pos.x, pos.y, MAGNET_DIST);
      if (h && (!best || h.d < best.d)) best = { dx: h.x - pos.x, dy: h.y - pos.y, d: h.d };
    }
  }
  return best && { dx: best.dx, dy: best.dy };
}

/** Ids of the parts plugged into a breadboard (they travel with it when it is dragged). */
export const partsOn = (project: StudioProject, bbId: string): string[] => [...new Set(plugs(project).filter((p) => p.bb === bbId).map((p) => p.part))];

/** How many of a part's legs sit on a breadboard hole. */
export function pluggedLegs(project: StudioProject, part: StudioPart): number {
  return plugs({ ...project, parts: [...project.parts.filter((p) => p.type === 'breadboard'), part] }).filter((p) => p.part === part.id).length;
}

/**
 * Moves a part so its legs land exactly on breadboard holes, when it sits close to them (after turning it,
 * or in projects saved while it was a little off). Parts away from breadboards are left alone.
 */
export function seatPart(project: StudioProject, part: StudioPart): StudioPart {
  if (part.type === 'breadboard') return part;
  const m = magnet(project, part);
  if (!m || (Math.abs(m.dx) < 0.01 && Math.abs(m.dy) < 0.01)) return part;
  const moved = { ...part, x: Math.round((part.x + m.dx) * 100) / 100, y: Math.round((part.y + m.dy) * 100) / 100 };
  return pluggedLegs(project, moved) > pluggedLegs(project, part) || pluggedLegs(project, moved) === compDef(part.type).terminals.length ? moved : part;
}

/** Every part near a breadboard, seated on its holes. Returns the same project when nothing moves. */
export function seatOnBreadboards(project: StudioProject): StudioProject {
  if (!project.parts.some((p) => p.type === 'breadboard')) return project;
  let changed = false;
  const parts = project.parts.map((p) => {
    const q = seatPart(project, p);
    if (q !== p) changed = true;
    return q;
  });
  return changed ? { ...project, parts } : project;
}
