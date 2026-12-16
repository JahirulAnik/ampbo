import type { Board, BoardComponent, Pin } from '../engine';

/** What the user tapped on the board: a pin, or a part of the board such as the USB port. */
export type Selection = { kind: 'pin'; id: string } | { kind: 'component'; id: string } | { kind: 'other'; id: string } | null;

export type PinStatus = 'error' | 'warning' | 'used';
export type ViewName = 'angle' | 'top' | 'front';

export const sameSelection = (a: Selection, b: Selection) => a?.kind === b?.kind && a?.id === b?.id;

/** Board parts in the order they are numbered on the 3D view. */
export const numberedComponents = (board: Board): BoardComponent[] => board.model3d.components;

/** Short text printed next to a pin on the board, like the white silkscreen on a real PCB. */
export function silkLabel(slot: string, pin?: Pin): string {
  if (slot.startsWith('~')) return slot.slice(1).replace('3V3_EN', 'EN');
  let m = /^GPIO(\d+)$/.exec(slot) ?? /^GP(\d+)$/.exec(slot);
  if (m) return m[1];
  m = /^D(\d+)$/.exec(slot);
  if (m) return `${pin?.functions.includes('pwm') ? '~' : ''}${m[1]}`;
  if (/^GND\d+$/.test(slot)) return 'GND';
  return slot;
}
