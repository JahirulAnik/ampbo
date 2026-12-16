// Where a board sits on the Workbench canvas. Every board is drawn at the same real-world scale
// (pins 2.54 mm apart become about 12 px), so boards keep their true sizes next to each other and to parts.
import type { Board, Pin } from '../engine';

export const PX_PER_MM = 4.6;

/** Factor from the board's flat-view image to the Workbench canvas. */
export const boardScale = (b: Board) => PX_PER_MM / (b.image.body.width / b.model3d.pcb.width);

export function bodyBox(b: Board) {
  const s = boardScale(b);
  const { x, y, width, height } = b.image.body;
  return { x: x * s, y: y * s, width: width * s, height: height * s };
}

export function pinXY(b: Board, p: Pin) {
  const s = boardScale(b);
  return { x: p.x * s, y: p.y * s };
}
