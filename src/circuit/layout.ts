// Where a board sits on the Workbench canvas. Every board is drawn at the same real-world scale
// (pins 2.54 mm apart become about 12 px), so boards keep their true sizes next to each other and to parts,
// and the flat view and the 3D desk show the same places.
import type { Board, Pin } from '../engine';
import { slotPos } from './slots';

export const PX_PER_MM = 4.6;

/** Factor from the board's flat-view image to the Workbench canvas. */
export const boardScale = (b: Board) => PX_PER_MM / (b.image.body.width / b.model3d.pcb.width);

export function bodyBox(b: Board) {
  const s = boardScale(b);
  const { x, y } = b.image.body;
  return { x: x * s, y: y * s, width: b.model3d.pcb.width * PX_PER_MM, height: b.model3d.pcb.depth * PX_PER_MM };
}

/** Some boards stand upright in their flat-view image but lie down in 3D (Nano, ESP32 DevKit, Pico). */
const turned = (b: Board) => b.image.body.width < b.image.body.height !== b.model3d.pcb.width < b.model3d.pcb.depth;

const slotCache = new WeakMap<Board, Map<string, [number, number]>>();
/** Where each pin is on the real board, in millimetres. */
function pinSlots(b: Board): Map<string, [number, number]> {
  let map = slotCache.get(b);
  if (!map) {
    map = new Map();
    for (const c of b.model3d.components) c.slots?.forEach((id, j) => !map!.has(id) && map!.set(id, slotPos(c, j)));
    slotCache.set(b, map);
  }
  return map;
}

export function pinXY(b: Board, p: Pin) {
  const box = bodyBox(b);
  const at = turned(b) ? pinSlots(b).get(p.id) : undefined;
  if (at) return { x: box.x + at[0] * PX_PER_MM, y: box.y + at[1] * PX_PER_MM };
  const { body } = b.image;
  return { x: box.x + ((p.x - body.x) / body.width) * box.width, y: box.y + ((p.y - body.y) / body.height) * box.height };
}

/** The edge of the board a pin is at, as drawn on the Workbench. */
export function pinSide(b: Board, p: Pin): Pin['side'] {
  const at = turned(b) ? pinSlots(b).get(p.id) : undefined;
  return at ? (at[1] < b.model3d.pcb.depth / 2 ? 'top' : 'bottom') : p.side;
}
