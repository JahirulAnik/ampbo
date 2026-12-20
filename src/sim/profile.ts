// How a board looks to a running sketch: pin numbers, int size, ADC range and the built-in LED.
import type { Board } from '../engine';

export interface SimProfile {
  board: Board;
  /** AVR boards (Uno, Nano, Mega) have 16-bit int and 32-bit double. */
  avr: boolean;
  intBits: 16 | 32;
  adcMax: number;
  /** Named constants a sketch can use: A0, D4, PC13, LED_BUILTIN, ... */
  constants: Record<string, number>;
  /** Arduino pin number -> board pin id. */
  pinByNum: Map<number, string>;
  /** Board pin id -> Arduino pin number. */
  numByPin: Map<string, number>;
  /** Pins that read analog values. */
  adcPins: Set<string>;
  /** On-board LED: the pin number that drives it, and the 3D part that lights up. */
  builtin: { num: number; component: string; activeLow: boolean } | null;
}

/** Pin number of the on-board LED and the 3D part that shows it. Pico's GP25 is not on a header. */
const BUILTIN: Record<string, { code: string; component: string; activeLow?: boolean }> = {
  'arduino-uno-r3': { code: '13', component: 'led-l' },
  'arduino-nano': { code: '13', component: 'led-l' },
  'arduino-mega-2560': { code: '13', component: 'led-l' },
  'esp32-devkit-v1': { code: '2', component: 'led-blue' },
  'nodemcu-esp8266': { code: 'D4', component: 'led-d4', activeLow: true },
  'raspberry-pi-pico': { code: '25', component: 'led' },
  'raspberry-pi-pico-w': { code: '25', component: 'led' },
  'arduino-uno-r4-wifi': { code: '13', component: 'led-l' },
  'arduino-leonardo': { code: '13', component: 'led-l' },
  'wemos-d1-mini': { code: 'D4', component: 'led-d4', activeLow: true },
  'stm32-blue-pill': { code: 'PC13', component: 'led-pc13', activeLow: true },
  'esp32-s3-devkitc-1': { code: '48', component: 'rgb' },
  'stm32-nucleo-f401re': { code: 'D13', component: 'ld2' },
  'raspberry-pi-pico-2': { code: '25', component: 'led' },
};

const NODEMCU: Record<string, number> = { D0: 16, D1: 5, D2: 4, D3: 0, D4: 2, D5: 14, D6: 12, D7: 13, D8: 15, RX: 3, TX: 1, A0: 17 };

/** Arduino's number for a pin code. */
function numberFor(board: Board, code: string, analogBase: number): number | null {
  if (/^\d+$/.test(code)) return parseInt(code, 10);
  if (/ESP8266/.test(board.mcu) && code in NODEMCU) return NODEMCU[code];
  // Nucleo boards name their Arduino pins D0, D1 ... like the silkscreen
  const d = /^D(\d+)$/.exec(code);
  if (d) return parseInt(d[1], 10);
  const a = /^A(\d+)$/.exec(code);
  if (a) return analogBase + parseInt(a[1], 10);
  const st = /^P([A-H])(\d+)$/.exec(code);
  // STM32 port pins. Boards that also have D0, D1 ... count them from 200 so the two never clash.
  if (st) return (hasDPins(board) ? 200 : 0) + (st[1].charCodeAt(0) - 65) * 16 + parseInt(st[2], 10);
  return null;
}

const hasDPins = (board: Board) => !/ESP8266/.test(board.mcu) && board.pins.some((p) => /^D\d+$/.test(p.code ?? ''));

export function simProfile(board: Board): SimProfile {
  const avr = /^ATmega/i.test(board.mcu);
  const digital = board.pins.filter((p) => /^D\d+$/.test(p.id)).length;
  const analogBase = avr ? digital : 100;
  const constants: Record<string, number> = {};
  const pinByNum = new Map<number, string>();
  const numByPin = new Map<string, number>();
  const adcPins = new Set<string>();
  for (const p of board.pins) {
    if (!p.code) continue;
    const n = numberFor(board, p.code, analogBase);
    if (n === null) continue;
    pinByNum.set(n, p.id);
    numByPin.set(p.id, n);
    if (!/^\d+$/.test(p.code)) constants[p.code] = n;
    if (p.alias) constants[p.alias] = n;
    if (p.functions.includes('adc')) adcPins.add(p.id);
  }
  if (/ESP8266/.test(board.mcu)) Object.assign(constants, NODEMCU);
  const b = BUILTIN[board.id];
  let builtin: SimProfile['builtin'] = null;
  if (b) {
    const num = numberFor(board, b.code, analogBase)!;
    builtin = { num, component: b.component, activeLow: Boolean(b.activeLow) };
    constants.LED_BUILTIN = num;
  }
  const adcBits = /^ESP32/.test(board.mcu) ? 12 : 10;
  return { board, avr, intBits: avr ? 16 : 32, adcMax: 2 ** adcBits - 1, constants, pinByNum, numByPin, adcPins, builtin };
}
