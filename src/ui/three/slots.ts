import type { BoardComponent } from '../../engine';

export const PITCH = 2.54;

/** Board position (mm) of a header's j-th hole. */
export function slotPos(c: BoardComponent, j: number): [number, number] {
  return c.vertical ? [c.x, c.y + j * PITCH] : [c.x + j * PITCH, c.y];
}

/** Which way a header's printed pin names sit: +1 or -1 across the header. Default: toward the board centre. */
export function labelDir(c: BoardComponent, width: number, depth: number): number {
  if (c.labelSide) return c.labelSide;
  return c.vertical ? (c.x < width / 2 ? 1 : -1) : c.y < depth / 2 ? 1 : -1;
}
