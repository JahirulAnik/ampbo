// The Breadboard part: where its holes are and which holes are connected inside.
// A half-size board: 30 columns of two 5-hole strips (a-e and f-j, split by the middle gap) and four
// power rails (two along the top, two along the bottom), each connected along its whole length.

export const BB_PITCH = 12; // canvas units between holes (about 2.54 mm)
export const BB_COLS = 30;
export const BB_W = 384;
export const BB_H = 216;
export const BB_ROWS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;
export const BB_ROW_Y: Record<string, number> = { a: -60, b: -48, c: -36, d: -24, e: -12, f: 12, g: 24, h: 36, i: 48, j: 60 };
export const BB_RAILS = { tp: -96, tn: -84, bp: 84, bn: 96 } as const;
export const BB_RAIL_LEN = 25;

export interface BbHole {
  /** Terminal id: "12c" is column 12, row c; "tp3" is the 4th hole of the top + rail. */
  id: string;
  label: string;
  /** Position relative to the part centre, before rotation. */
  x: number;
  y: number;
  /** Holes with the same strip are connected inside the board. */
  strip: string;
  rail?: 'tp' | 'tn' | 'bp' | 'bn';
}

export const colX = (col: number) => (col - (BB_COLS + 1) / 2) * BB_PITCH;
export const railX = (j: number) => -150 + j * BB_PITCH + Math.floor(j / 5) * 6;

const RAIL_NAME = { tp: 'top + rail', tn: 'top − rail', bp: 'bottom + rail', bn: 'bottom − rail' } as const;

export const BB_HOLES: BbHole[] = (() => {
  const out: BbHole[] = [];
  for (let col = 1; col <= BB_COLS; col++) {
    for (const row of BB_ROWS) {
      out.push({ id: `${col}${row}`, label: `column ${col}, row ${row}`, x: colX(col), y: BB_ROW_Y[row], strip: `c${col}${row <= 'e' ? 't' : 'b'}` });
    }
  }
  for (const rail of ['tp', 'tn', 'bp', 'bn'] as const) {
    for (let j = 0; j < BB_RAIL_LEN; j++) out.push({ id: `${rail}${j}`, label: RAIL_NAME[rail], x: railX(j), y: BB_RAILS[rail], strip: rail, rail });
  }
  return out;
})();

export const BB_HOLE_BY_ID = new Map(BB_HOLES.map((h) => [h.id, h]));
export const stripOf = (term: string): string => BB_HOLE_BY_ID.get(term)?.strip ?? term;
