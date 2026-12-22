// Keeps the parts on the Workbench apart: from each other, from the board and from its USB plug.
import type { Board } from '../engine';
import { plugs } from './breadboard';
import { PX_PER_MM, bodyBox } from './layout';
import { compDef } from './library';
import type { StudioPart, StudioProject } from './project';

/** Loose parts are drawn bigger in 3D than in the flat view, so modules are easy to see. */
export const PART_3D = 1.9;

/** Parts the flat view shows from the side, legs below the body. On the 3D desk their body stands right above the legs. */
export const STANDING = new Set(['led', 'rgbled', 'npn', 'pnp', 'nmos', 'pot', 'buzzer', 'ams1117']);

/** Parts whose body lies right behind the legs on the 3D desk, so the cables plug in at the front of it. */
export const LYING = new Set(['capacitor', 'ldr', 'ntc', 'tmp36', 'dht22', 'switch', 'tilt', 'reg7805']);

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const boxesTouch = (a: Box, b: Box, gap = 0) => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;

/** The room a part takes: its body and its pins (or the body alone), `scale` times as big: 1 in the flat view, PART_3D on the desk. */
export function partBox(p: Pick<StudioPart, 'type' | 'x' | 'y' | 'rot'>, scale = 1, pins = true): Box {
  const d = compDef(p.type);
  let x = d.w / 2;
  let y = d.h / 2;
  let x0 = -x;
  let y0 = -y;
  if (scale !== 1 && (STANDING.has(p.type) || LYING.has(p.type))) {
    const cy = d.terminals.reduce((n, t) => n + t.y, 0) / d.terminals.length;
    y0 = cy - d.h * (STANDING.has(p.type) ? 0.3 : 0.85);
    y = STANDING.has(p.type) ? cy + d.h * 0.3 : cy;
  }
  if (p.type !== 'breadboard' && pins)
    for (const t of d.terminals) {
      x0 = Math.min(x0, t.x - 4);
      x = Math.max(x, t.x + 4);
      y0 = Math.min(y0, t.y - 4);
      y = Math.max(y, t.y + 4);
    }
  const a = (p.rot * Math.PI) / 180;
  const at = [
    [x0, y0],
    [x, y0],
    [x, y],
    [x0, y],
  ].map(([u, v]) => [p.x + (u * Math.cos(a) - v * Math.sin(a)) * scale, p.y + (u * Math.sin(a) + v * Math.cos(a)) * scale]);
  const xs = at.map((q) => q[0]);
  const ys = at.map((q) => q[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The board with its name and pin labels, and the desk in front of its USB port, where the plug and its cable are. */
export function boardZone(board: Board): Box[] {
  const b = bodyBox(board);
  const zone: Box[] = [{ x0: b.x - 16, y0: b.y - 30, x1: b.x + b.width + 16, y1: b.y + b.height + 16 }];
  const usb = board.model3d.components.find((c) => c.kind === 'usb-b' || c.kind === 'usb-micro' || c.kind === 'usb-c');
  if (!usb) return zone;
  const reach = 30 * PX_PER_MM;
  const half = 9 * PX_PER_MM;
  const cx = b.x + (usb.x + (usb.w ?? 0) / 2) * PX_PER_MM;
  const cy = b.y + (usb.y + (usb.d ?? 0) / 2) * PX_PER_MM;
  if (usb.facing === 'front') zone.push({ x0: cx - half, y0: b.y + b.height, x1: cx + half, y1: b.y + b.height + reach });
  else if (usb.facing === 'left') zone.push({ x0: b.x - reach, y0: cy - half, x1: b.x, y1: cy + half });
  else zone.push({ x0: b.x + b.width, y0: cy - half, x1: b.x + b.width + reach, y1: cy + half });
  return zone;
}

const GAP = 32;

/**
 * Moves parts that would lie on each other, on the board or on its USB plug in 3D to the nearest free spot.
 * Parts with enough room stay where they are. A breadboard takes the parts plugged into it along.
 */
export function spreadParts(project: StudioProject, board: Board): StudioProject {
  const on = new Map<string, string>();
  for (const p of plugs(project)) if (!on.has(p.part)) on.set(p.part, p.bb);
  const units = project.parts
    .filter((p) => !on.has(p.id))
    .map((p) => {
      const group = [p, ...(p.type === 'breadboard' ? project.parts.filter((q) => on.get(q.id) === p.id) : [])];
      const boxes = group.map((q) => partBox(q, q === p && p.type !== 'breadboard' ? PART_3D : 1));
      return {
        ids: group.map((q) => q.id),
        // the biggest things keep their place; the others make room for them
        first: p.type === 'breadboard' ? 0 : 1,
        box: { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) },
      };
    })
    .sort((a, b) => a.first - b.first || a.box.x0 + a.box.y0 / 4 - (b.box.x0 + b.box.y0 / 4));
  const zone = boardZone(board);
  const placed: Box[] = [];
  const move = new Map<string, [number, number]>();
  const at = (b: Box, dx: number, dy: number): Box => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });
  for (const u of units) {
    let spot: [number, number] = [0, 0];
    if (zone.some((z) => boxesTouch(z, u.box)) || placed.some((z) => boxesTouch(z, u.box))) {
      let best = Infinity;
      for (let i = -80; i <= 160; i++) {
        for (let j = -80; j <= 160; j++) {
          const dx = i * 10;
          const dy = j * 10;
          // right or down first, away from the board; straight moves keep rows and columns
          const cost = (dx < 0 ? -1.6 * dx : dx) + (dy < 0 ? -1.6 * dy : dy) + (dx && dy ? 20 : 0);
          if (cost >= best) continue;
          const b = at(u.box, dx, dy);
          if (zone.some((z) => boxesTouch(z, b, 6)) || placed.some((z) => boxesTouch(z, b, GAP))) continue;
          best = cost;
          spot = [dx, dy];
        }
      }
    }
    placed.push(at(u.box, ...spot));
    if (spot[0] || spot[1]) for (const id of u.ids) move.set(id, spot);
  }
  if (!move.size) return project;
  return { ...project, parts: project.parts.map((p) => (move.has(p.id) ? { ...p, x: p.x + move.get(p.id)![0], y: p.y + move.get(p.id)![1] } : p)) };
}
