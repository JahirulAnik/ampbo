// Facts about a board, counted from its pin data (used by Compare and the lessons).
import type { Board, Pin } from '../engine';

export const isSignal = (p: Pin) => p.functions.includes('digital') || p.functions.includes('input');
export const pinsWith = (board: Board, fn: string) => board.pins.filter((p) => p.functions.includes(fn));
export const sdaPins = (board: Board) => board.pins.filter((p) => p.functions.some((f) => /^i2c\d?-sda$/.test(f)));
export const sclPins = (board: Board) => board.pins.filter((p) => p.functions.some((f) => /^i2c\d?-scl$/.test(f)));

export interface BoardStats {
  signalPins: number;
  analogIn: number;
  pwm: number;
  inputOnly: number;
  i2cBuses: number;
  serialPorts: number;
  maxPinMa: number;
  carefulPins: number;
}

export function boardStats(board: Board): BoardStats {
  const signal = board.pins.filter(isSignal);
  const buses = new Set<string>();
  for (const p of board.pins) for (const f of p.functions) {
    const m = /^i2c(\d)-sda$/.exec(f);
    if (m) buses.add(m[1]);
  }
  if (buses.size === 0 && sdaPins(board).length) buses.add('0');
  const currents = signal.map((p) => p.maxCurrentMa ?? 0).filter((n) => n > 0);
  return {
    signalPins: signal.length,
    analogIn: pinsWith(board, 'adc').length,
    pwm: pinsWith(board, 'pwm').length,
    inputOnly: signal.filter((p) => !p.functions.includes('digital')).length,
    i2cBuses: buses.size,
    serialPorts: Math.max(1, pinsWith(board, 'uart-tx').length),
    maxPinMa: currents.length ? Math.max(...currents) : 0,
    carefulPins: board.pins.filter((p) => p.boot).length,
  };
}
