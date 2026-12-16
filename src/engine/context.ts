import type { Board, Connection, PartPin, Pin, PlacedPart } from './types';

/** Lookups shared by all rules. Built once per check() call. */
export interface Context {
  board: Board;
  parts: PlacedPart[];
  wiring: Connection[];
  pin(id: string): Pin | undefined;
  part(uid: string): PlacedPart | undefined;
  partPin(c: Connection): PartPin | undefined;
  /** The board pin a part pin is wired to, if any. */
  wiredTo(partUid: string, partPinId: string): Pin | undefined;
  /** Supply voltage of a placed part: the voltage of the power pin its vcc is wired to. */
  supplyVoltage(part: PlacedPart): number | undefined;
}

export function makeContext(board: Board, parts: PlacedPart[], wiring: Connection[]): Context {
  const pins = new Map(board.pins.map((p) => [p.id, p]));
  const byUid = new Map(parts.map((p) => [p.uid, p]));
  const ctx: Context = {
    board,
    parts,
    wiring,
    pin: (id) => pins.get(id),
    part: (uid) => byUid.get(uid),
    partPin: (c) => byUid.get(c.part)?.def.pins.find((pp) => pp.id === c.partPin),
    wiredTo: (uid, ppId) => {
      const c = wiring.find((w) => w.part === uid && w.partPin === ppId);
      return c ? pins.get(c.pin) : undefined;
    },
    supplyVoltage: (part) => {
      const vccPin = part.def.pins.find((pp) => pp.role === 'vcc');
      if (!vccPin) return undefined;
      const p = ctx.wiredTo(part.uid, vccPin.id);
      return p?.voltage;
    },
  };
  return ctx;
}

export const isSignalRole = (role: PartPin['role']) => role !== 'vcc' && role !== 'gnd';

/** I2C bus number of a pin for the given line, e.g. "i2c1-sda" -> 1. */
export function i2cBus(pin: Pin, line: 'sda' | 'scl'): number | undefined {
  for (const f of pin.functions) {
    const m = /^i2c(\d)-(sda|scl)$/.exec(f);
    if (m && m[2] === line) return Number(m[1]);
  }
  return undefined;
}
