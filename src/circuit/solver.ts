// DC circuit simulator for the Project Studio.
// Modified nodal analysis with Newton-Raphson iterations, like SPICE, with Norton models for sources,
// exponential models for diodes and LEDs, Ebers-Moll for BJTs and a square-law model for the MOSFET.
// Wires are tiny resistors, so the current in every wire is known (for the flow animation).
// Pins that switch very fast (PWM, tone) are worked out pulse by pulse, and the result is the average.
import type { Board } from '../engine';
import { LED_VF, compDef, looks } from './library';
import { refKey, type StudioProject, type TermRef } from './project';
import { withBreadboards } from './breadboard';

const VT = 0.025852;
const GMIN = 1e-12;
const R_WIRE = 0.01;
const OPEN = 1e9;
const CLOSED = 0.05;

export interface PinDrive {
  mode: 'INPUT' | 'OUTPUT' | 'INPUT_PULLUP' | 'INPUT_PULLDOWN';
  /** Output level: 0 (LOW), 1 (HIGH), or between them the share of the time a fast pulse (PWM, tone) is HIGH. */
  level: number;
}

export interface BoardDrive {
  /** USB connected: the 5V and 3V3 pins are live and pins can be driven. */
  powered: boolean;
  pins: Map<string, PinDrive>;
}

export interface SolveInput {
  project: StudioProject;
  board: Board;
  drive: BoardDrive;
  /** Push buttons held down. */
  pressed: Set<string>;
  /** LEDs that burnt out earlier (they no longer conduct). */
  burnt: Set<string>;
  /** Relays switched on in the last solve (relays keep their state a little: hysteresis). */
  relaysOn: Set<string>;
  /** Previous node voltages by node key, to start from (faster, smoother). */
  guess?: Map<string, number>;
  /** Rotary encoders: how far each has turned, in quarter clicks (CLK and DT follow from it). */
  phases?: Map<string, number>;
  /** 74HC595 outputs: bits 0–7 for Q0–Q7, bit 8 for Q7'; -1 while OE switches the outputs off. */
  latches?: Map<string, number>;
}

/** Currents and voltages are the average while a pin switches very fast, as a multimeter shows them. */
export interface PartResult {
  /** Main current in amps (LED, motor, coil, collector...). */
  i?: number;
  /** LED: the highest current, during a pulse. */
  peak?: number;
  /** Voltage across the part (main pair of terminals). */
  v?: number;
  /** How bright an LED looks, 0..1. */
  brightness?: number;
  rgb?: [number, number, number];
  speed?: number;
  on?: boolean;
  powered?: boolean;
  region?: 'off' | 'active' | 'saturated' | 'on';
  ib?: number;
  power?: number;
  overcurrent?: boolean;
  /** 7-segment display: brightness of segments a–g and dp. Stepper driver: coils A–D on (1) or off (0). */
  segs?: number[];
}

export interface PinResult {
  v: number;
  /** Current out of the pin into the circuit (A). */
  i: number;
  floating: boolean;
}

export interface SolveResult {
  converged: boolean;
  /** Voltage of any terminal. */
  termV: (r: TermRef) => number;
  /** Node voltages by node key (to seed the next solve). */
  voltages: Map<string, number>;
  parts: Record<string, PartResult>;
  pins: Record<string, PinResult>;
  /** Current along each wire from end a to end b (A). */
  wires: Record<string, number>;
  /** Current drawn from each source: 'pin:5V', 'pin:3V3', battery part ids. */
  sources: Record<string, number>;
  /** Relays that are on after this solve. */
  relaysOn: Set<string>;
  /** Terminal keys that share a net (connected by wires), for checks. */
  netOf: (r: TermRef) => number;
}

// ---------- elements ----------

type Elem =
  | { k: 'R'; a: number; b: number; g: number; tag?: string }
  | { k: 'S'; p: number; n: number; v: number; g: number; tag: string }
  | { k: 'D'; a: number; c: number; is: number; nvt: number; vcrit: number; vd: number; tag: string }
  | { k: 'Q'; c: number; b: number; e: number; pnp: boolean; beta: number; vbe: number; vbc: number; tag: string }
  | { k: 'M'; d: number; g: number; s: number; vth: number; kp: number; tag: string };

const diodeParams = (vf: number, n: number, atAmps = 0.01) => {
  const nvt = n * VT;
  const is = atAmps / Math.exp(vf / nvt);
  return { is, nvt, vcrit: nvt * Math.log(nvt / (Math.SQRT2 * is)) };
};

/** SPICE junction voltage limiting, so exponentials do not explode between iterations. */
function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): number {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return arg > 0 ? vold + vt * Math.log(arg) : vcrit;
    }
    return vt * Math.log(Math.max(vnew / vt, 1e-30));
  }
  return vnew;
}

const ex = (x: number) => Math.exp(Math.min(x, 80));

/** Current of a module LED at full brightness: what it gets from a 5 V pin (25 Ω) through its own 680 Ω resistor. */
const moduleFull = (vf: number) => (5 - vf) / (25 + 680 + 6);
/** Forward voltages of the three LEDs in an RGB LED. */
const RGB_VF = { r: 1.9, g: 2.1, b: 3.0 };

export function solve(input: SolveInput): SolveResult {
  const { board, drive, pressed, burnt } = input;
  // legs on a breadboard and the strips inside it become hidden wires
  const project = withBreadboards(input.project);
  const nodes = new Map<string, number>(); // node key -> index (0 = ground)
  const keys: string[] = ['gnd'];
  const node = (key: string): number => {
    let i = nodes.get(key);
    if (i === undefined) {
      i = keys.length;
      keys.push(key);
      nodes.set(key, i);
    }
    return i;
  };
  const pinById = new Map(board.pins.map((p) => [p.id, p]));
  const T = (r: TermRef): number => {
    if ('pin' in r) {
      const p = pinById.get(r.pin);
      if (p?.functions.includes('gnd')) return 0;
      return node(`pin:${r.pin}`);
    }
    return node(`${r.part}.${r.term}`);
  };
  const t = (part: string, term: string) => T({ part, term });
  const elems: Elem[] = [];
  const R = (a: number, b: number, ohms: number, tag?: string) => elems.push({ k: 'R', a, b, g: 1 / Math.max(ohms, 1e-4), tag });
  const S = (p: number, n: number, v: number, ohms: number, tag: string) => {
    const e = { k: 'S' as const, p, n, v, g: 1 / ohms, tag };
    elems.push(e);
    return e;
  };
  const D = (a: number, c: number, vf: number, n: number, tag: string) => {
    const dp = diodeParams(vf, n);
    elems.push({ k: 'D', a, c, ...dp, vd: 0, tag });
  };

  // Wires
  for (const w of project.wires) R(T(w.a), T(w.b), R_WIRE, `wire:${w.id}`);

  // Board pins
  const logic = board.logicVoltage;
  /** Pins that switch very fast, and the share of the time each one is HIGH. */
  const pulsed: { pin: Elem & { k: 'S' }; share: number }[] = [];
  const capacitors: { c: Elem & { k: 'S' }; uf: number }[] = [];
  if (drive.powered) {
    for (const p of board.pins) {
      if (p.functions.includes('gnd')) continue;
      const n = node(`pin:${p.id}`);
      if (p.functions.includes('power-5v')) S(n, 0, p.voltage ?? 5, 0.1, `pin:${p.id}`);
      else if (p.functions.includes('power-3v3')) S(n, 0, 3.3, 0.4, `pin:${p.id}`);
      else if (p.functions.includes('power')) S(n, 0, p.voltage ?? logic, 0.2, `pin:${p.id}`);
      else {
        const d = drive.pins.get(p.id);
        if (!d) continue;
        if (d.mode === 'OUTPUT') {
          const pin = S(n, 0, d.level * logic, 25, `pin:${p.id}`);
          if (d.level > 0 && d.level < 1) pulsed.push({ pin, share: d.level });
        } else if (d.mode === 'INPUT_PULLUP' && !p.noPullup) S(n, 0, logic, 35000, `pin:${p.id}`);
        else if (d.mode === 'INPUT_PULLDOWN') R(n, 0, 35000, `pin:${p.id}`);
      }
    }
  }

  // Parts
  /** State a part decided in the previous solve: "id=key" or "id=key:value". */
  const state = (id: string, key: string): string | undefined => {
    for (const x of input.relaysOn) if (x === `${id}=${key}` || x.startsWith(`${id}=${key}:`)) return x.slice(id.length + key.length + 2) || 'on';
    return undefined;
  };
  /** A knob-like divider: frac = how far mid sits from a (0) towards b (1). */
  const divider = (a: number, mid: number, b: number, frac: number, total: number, tag?: string) => {
    R(a, mid, total * frac + 1, tag);
    R(mid, b, total * (1 - frac) + 1);
  };
  const relayCoil = new Map<string, string>();
  for (const part of project.parts) {
    const id = part.id;
    const P = part.props;
    switch (part.type) {
      case 'resistor':
        R(t(id, 'a'), t(id, 'b'), Number(P.ohms), id);
        break;
      case 'diode':
        D(t(id, 'a'), t(id, 'k'), 0.72, 1.8, id);
        break;
      case 'capacitor':
        capacitors.push({ c: S(t(id, 'p'), t(id, 'n'), 0, OPEN, id), uf: Number(P.uf) });
        break;
      case 'led':
        if (burnt.has(id)) R(t(id, 'a'), t(id, 'k'), OPEN, id);
        else {
          // LED with a little internal resistance
          const mid = node(`${id}#mid`);
          D(t(id, 'a'), mid, LED_VF[String(P.color)] ?? 2, 2, id);
          R(mid, t(id, 'k'), 6);
        }
        break;
      case 'rgbled':
        if (burnt.has(id)) break;
        for (const [term, vf] of Object.entries(RGB_VF)) {
          const mid = node(`${id}#${term}`);
          D(t(id, term), mid, vf, 2, `${id}:${term}`);
          R(mid, t(id, 'k'), 8);
        }
        break;
      case 'button':
        R(t(id, 'a'), t(id, 'b'), pressed.has(id) ? CLOSED : OPEN, id);
        break;
      case 'switch':
        R(t(id, 'com'), t(id, 'a'), P.pos === 'a' ? CLOSED : OPEN, `${id}:a`);
        R(t(id, 'com'), t(id, 'b'), P.pos === 'b' ? CLOSED : OPEN, `${id}:b`);
        break;
      case 'pot': {
        const r = Number(P.ohms);
        const pos = Number(P.pos);
        R(t(id, 'a'), t(id, 'w'), r * (1 - pos) + 1, `${id}:aw`);
        R(t(id, 'w'), t(id, 'b'), r * pos + 1, `${id}:wb`);
        break;
      }
      case 'ldr':
        R(t(id, 'a'), t(id, 'b'), 10 ** (6 - 3 * Number(P.light)), id);
        break;
      case 'npn':
      case 'pnp':
        elems.push({ k: 'Q', c: t(id, 'c'), b: t(id, 'b'), e: t(id, 'e'), pnp: part.type === 'pnp', beta: Number(P.beta) || 150, vbe: 0, vbc: 0, tag: id });
        break;
      case 'nmos':
        elems.push({ k: 'M', d: t(id, 'd'), g: t(id, 'g'), s: t(id, 's'), vth: 1.8, kp: 8, tag: id });
        D(t(id, 's'), t(id, 'd'), 0.8, 1.5, `${id}:body`);
        R(t(id, 'g'), t(id, 's'), 1e10);
        break;
      case 'motor':
        R(t(id, 'a'), t(id, 'b'), Number(P.volts) / 0.25, id);
        break;
      case 'buzzer':
        R(t(id, 'p'), t(id, 'n'), 150, id);
        break;
      case 'servo':
        R(t(id, 'vcc'), t(id, 'gnd'), 50, id);
        R(t(id, 'sig'), t(id, 'gnd'), 1e6);
        break;
      case 'relay': {
        R(t(id, 'c1'), t(id, 'c2'), 70, id);
        const on = input.relaysOn.has(id);
        R(t(id, 'com'), t(id, 'no'), on ? CLOSED : OPEN, `${id}:no`);
        R(t(id, 'com'), t(id, 'nc'), on ? OPEN : CLOSED, `${id}:nc`);
        relayCoil.set(id, id);
        break;
      }
      case 'battery': {
        const v = Number(P.volts);
        S(t(id, 'p'), t(id, 'n'), v, v === 9 ? 1.5 : 0.3, id);
        break;
      }
      case 'ledmod':
      case 'rgbmod': {
        const chans: [string, number][] = part.type === 'ledmod' ? [['sig', LED_VF[String(P.color)] ?? 2]] : Object.entries(RGB_VF);
        for (const [term, vf] of chans) {
          const m1 = node(`${id}#${term}1`);
          const m2 = node(`${id}#${term}2`);
          R(t(id, term), m1, 680); // module resistor: about 4 mA from a 5 V pin, 2 mA from 3.3 V
          D(m1, m2, vf, 2, part.type === 'ledmod' ? id : `${id}:${term}`);
          R(m2, t(id, 'gnd'), 6);
        }
        break;
      }
      case 'btnmod':
        R(t(id, 'out'), t(id, 'gnd'), 10000, `${id}:pd`);
        R(t(id, 'vcc'), t(id, 'out'), pressed.has(id) ? CLOSED : OPEN, id);
        R(t(id, 'vcc'), t(id, 'gnd'), 1e5);
        break;
      case 'knobmod': {
        const pos = Number(P.pos);
        R(t(id, 'gnd'), t(id, 'out'), 10000 * pos + 1, `${id}:a`);
        R(t(id, 'out'), t(id, 'vcc'), 10000 * (1 - pos) + 1, `${id}:b`);
        break;
      }
      case 'buzzmod':
        R(t(id, 'sig'), t(id, 'gnd'), 10000, id);
        R(t(id, 'vcc'), t(id, 'gnd'), input.relaysOn.has(id) ? 170 : 1e5);
        break;
      case 'relaymod': {
        const on = input.relaysOn.has(id);
        R(t(id, 'in'), t(id, 'gnd'), 10000, id);
        R(t(id, 'vcc'), t(id, 'gnd'), on ? 70 : 1e5);
        R(t(id, 'com'), t(id, 'no'), on ? CLOSED : OPEN, `${id}:no`);
        R(t(id, 'com'), t(id, 'nc'), on ? OPEN : CLOSED, `${id}:nc`);
        break;
      }
      case 'oled':
        R(t(id, 'vcc'), t(id, 'gnd'), 300, id);
        R(t(id, 'sda'), t(id, 'vcc'), 10000);
        R(t(id, 'scl'), t(id, 'vcc'), 10000);
        break;
      case 'hcsr04':
        R(t(id, 'vcc'), t(id, 'gnd'), 330, id);
        R(t(id, 'trig'), t(id, 'gnd'), 1e5);
        R(t(id, 'echo'), t(id, 'gnd'), 1e5);
        break;
      case 'neopixel':
        R(t(id, 'vcc'), t(id, 'gnd'), 600, id);
        R(t(id, 'din'), t(id, 'gnd'), 1e6);
        break;
      case 'seg7':
        for (const seg of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']) {
          const m1 = node(`${id}#${seg}1`);
          const m2 = node(`${id}#${seg}2`);
          R(t(id, seg), m1, 680);
          D(m1, m2, 1.9, 2, `${id}:${seg}`);
          R(m2, t(id, 'gnd'), 6);
        }
        break;
      case 'lcd1602':
        R(t(id, 'vcc'), t(id, 'gnd'), 250, id);
        R(t(id, 'sda'), t(id, 'vcc'), 4700);
        R(t(id, 'scl'), t(id, 'vcc'), 4700);
        break;
      case 'joystick':
        divider(t(id, 'gnd'), t(id, 'vrx'), t(id, 'vcc'), Number(P.x), 10000, `${id}:x`);
        divider(t(id, 'gnd'), t(id, 'vry'), t(id, 'vcc'), Number(P.y), 10000, `${id}:y`);
        R(t(id, 'sw'), t(id, 'gnd'), pressed.has(id) ? CLOSED : OPEN, id);
        break;
      case 'touch':
        R(t(id, 'vcc'), t(id, 'gnd'), 1e5, id);
        R(t(id, 'out'), t(id, 'vcc'), pressed.has(id) ? 100 : OPEN);
        R(t(id, 'out'), t(id, 'gnd'), pressed.has(id) ? OPEN : 100);
        break;
      case 'tilt':
        R(t(id, 'a'), t(id, 'b'), P.tilted === 'upright' ? CLOSED : OPEN, id);
        break;
      case 'pir': {
        R(t(id, 'vcc'), t(id, 'gnd'), 5000, id);
        const on = state(id, 'pw') && P.motion === 'yes';
        if (on) S(t(id, 'out'), t(id, 'gnd'), 3.3, 100, `${id}:out`);
        else R(t(id, 'out'), t(id, 'gnd'), 1000);
        break;
      }
      case 'irobstacle':
      case 'flame': {
        R(t(id, 'vcc'), t(id, 'gnd'), 2000, id);
        const det = part.type === 'irobstacle' ? P.near === 'yes' : Number(P.level) > 0.5;
        const dout = part.type === 'irobstacle' ? 'out' : 'do';
        // the comparator pulls the output LOW when it detects something, else a 10 kΩ pull-up holds it HIGH
        R(t(id, dout), t(id, 'gnd'), det ? 100 : OPEN);
        R(t(id, dout), t(id, 'vcc'), 10000);
        if (part.type === 'flame') divider(t(id, 'gnd'), t(id, 'ao'), t(id, 'vcc'), 0.95 - 0.85 * Number(P.level), 10000);
        break;
      }
      case 'soil':
        R(t(id, 'vcc'), t(id, 'gnd'), 5000, id);
        divider(t(id, 'gnd'), t(id, 'ao'), t(id, 'vcc'), 0.9 - 0.7 * Number(P.level), 10000);
        break;
      case 'sound':
        R(t(id, 'vcc'), t(id, 'gnd'), 5000, id);
        divider(t(id, 'gnd'), t(id, 'ao'), t(id, 'vcc'), 0.05 + 0.9 * Number(P.level), 10000);
        break;
      case 'gas':
        R(t(id, 'vcc'), t(id, 'gnd'), 33, id); // heater, about 150 mA at 5 V
        divider(t(id, 'gnd'), t(id, 'ao'), t(id, 'vcc'), 0.05 + 0.9 * Number(P.level), 10000);
        break;
      case 'tmp36': {
        R(t(id, 'vs'), t(id, 'gnd'), 1e5, id);
        if (state(id, 'pw')) S(t(id, 'vout'), t(id, 'gnd'), 0.5 + 0.01 * Number(P.temp), 50, `${id}:out`);
        else R(t(id, 'vout'), t(id, 'gnd'), 1e5);
        break;
      }
      case 'ntc': {
        const T = Number(P.temp) + 273.15;
        R(t(id, 'a'), t(id, 'b'), 10000 * Math.exp(3950 * (1 / T - 1 / 298.15)), id);
        break;
      }
      case 'l298n': {
        R(t(id, 'vs'), t(id, 'gnd'), 20000, id);
        for (const [pa, pb] of [['out1', 'out2'], ['out3', 'out4']] as const) {
          const ch = pa === 'out1' ? 'A' : 'B';
          const st = state(id, ch);
          if (!st) continue;
          const [dir, v] = st.split(':').map(Number);
          // H-bridge: drives the motor with the battery voltage (minus about 1.4 V lost in the driver)
          S(dir > 0 ? t(id, pa) : t(id, pb), dir > 0 ? t(id, pb) : t(id, pa), v, 1, `${id}:${ch}`);
        }
        for (const inp of ['in1', 'in2', 'in3', 'in4', 'ena', 'enb']) R(t(id, inp), t(id, 'gnd'), 1e5);
        const v5 = state(id, '5V');
        if (v5) S(t(id, 'v5'), t(id, 'gnd'), 5, 0.5, `${id}:5V`);
        break;
      }
      case 'reg7805': {
        R(t(id, 'in'), t(id, 'gnd'), 2e4, id);
        const v = state(id, 'out');
        if (v) S(t(id, 'out'), t(id, 'gnd'), Number(v), 0.2, `${id}:out`);
        break;
      }
      case 'dht22':
        R(t(id, 'vcc'), t(id, 'gnd'), 3300, id);
        R(t(id, 'data'), t(id, 'vcc'), 10000);
        break;
      case 'bme280':
        R(t(id, 'vcc'), t(id, 'gnd'), 1e5, id);
        R(t(id, 'sda'), t(id, 'vcc'), 10000);
        R(t(id, 'scl'), t(id, 'vcc'), 10000);
        break;
      // ---------- parts for bigger projects (library3) ----------
      case 'keypad':
        // a held key joins its row wire to its column wire
        for (const k of pressed) {
          const m = k.startsWith(`${id}:`) ? /^(\d)(\d)$/.exec(k.slice(id.length + 1)) : null;
          if (m) R(t(id, `r${Number(m[1]) + 1}`), t(id, `c${Number(m[2]) + 1}`), CLOSED, `${id}:${m[1]}${m[2]}`);
        }
        break;
      case 'encoder': {
        const ph = input.phases?.get(id) ?? Math.round(Number(P.pos)) * 4;
        const q = ((ph % 4) + 4) % 4;
        // 10 kΩ pull-ups on the module; the contacts pull CLK, then DT, to GND during a click
        R(t(id, 'clk'), t(id, 'vcc'), 10000);
        R(t(id, 'dt'), t(id, 'vcc'), 10000);
        R(t(id, 'clk'), t(id, 'gnd'), q === 1 || q === 2 ? CLOSED : OPEN, `${id}:a`);
        R(t(id, 'dt'), t(id, 'gnd'), q === 2 || q === 3 ? CLOSED : OPEN, `${id}:b`);
        R(t(id, 'sw'), t(id, 'gnd'), pressed.has(id) ? CLOSED : OPEN, id);
        break;
      }
      case 'mpu6050': {
        R(t(id, 'vcc'), t(id, 'gnd'), 1200, id);
        // the GY-521 has its own 3.3 V regulator; its I2C pull-ups go to that, not to VCC
        const reg = node(`${id}#3v3`);
        const rv = state(id, 'reg');
        if (rv) S(reg, 0, Number(rv), 5, `${id}:reg`);
        R(reg, t(id, 'gnd'), 1e6);
        R(t(id, 'sda'), reg, 2200);
        R(t(id, 'scl'), reg, 2200);
        R(t(id, 'ad0'), t(id, 'gnd'), 4700);
        break;
      }
      case 'ds3231':
        R(t(id, 'vcc'), t(id, 'gnd'), 3300, id);
        for (const term of ['sda', 'scl', 'sqw', 'k32']) R(t(id, term), t(id, 'vcc'), 4700);
        break;
      case 'tm1637':
        R(t(id, 'vcc'), t(id, 'gnd'), 400, id);
        R(t(id, 'clk'), t(id, 'vcc'), 10000);
        R(t(id, 'dio'), t(id, 'vcc'), 10000);
        break;
      case 'max7219':
        R(t(id, 'vcc'), t(id, 'gnd'), 330, id);
        break;
      case 'hc595': {
        R(t(id, 'vcc'), t(id, 'gnd'), 1e5, id);
        const latch = input.latches?.get(id) ?? 0;
        if (latch >= 0) {
          // push-pull outputs: each joins its pin to VCC (1) or GND (0) through about 50 Ω
          const outs = ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q7s'];
          outs.forEach((q, k) => R(t(id, q), (latch >> k) & 1 ? t(id, 'vcc') : t(id, 'gnd'), 50, `${id}:${q}`));
        }
        break;
      }
      case 'levelshift':
        R(t(id, 'gnd'), t(id, 'gnd2'), CLOSED);
        for (const k of [1, 2, 3, 4]) {
          const lv = t(id, `lv${k}`);
          const hv = t(id, `hv${k}`);
          R(lv, t(id, 'lv'), 10000);
          R(hv, t(id, 'hv'), 10000);
          // BSS138: gate on LV, source on the LV pin, drain on the HV pin, with its body diode
          elems.push({ k: 'M', d: hv, g: t(id, 'lv'), s: lv, vth: 1.4, kp: 3, tag: `${id}:${k}` });
          D(lv, hv, 0.7, 1.5, `${id}:body${k}`);
        }
        break;
      case 'hx711':
        R(t(id, 'vcc'), t(id, 'gnd'), 3300, id);
        break;
      case 'ds18b20':
        R(t(id, 'vcc'), t(id, 'gnd'), 1e5, id);
        R(t(id, 'dq'), t(id, 'vcc'), 4700);
        break;
      case 'hall': {
        R(t(id, 'vcc'), t(id, 'gnd'), 2000, id);
        R(t(id, 'out'), t(id, 'gnd'), P.magnet === 'yes' ? 100 : OPEN);
        R(t(id, 'out'), t(id, 'vcc'), 10000);
        break;
      }
      case 'water':
        R(t(id, 'vcc'), t(id, 'gnd'), 5000, id);
        divider(t(id, 'gnd'), t(id, 'ao'), t(id, 'vcc'), 0.02 + 0.62 * Number(P.level), 10000);
        break;
      case 'acs712': {
        R(t(id, 'ipp'), t(id, 'ipn'), R_WIRE, `${id}:ip`);
        R(t(id, 'vcc'), t(id, 'gnd'), 500, id);
        const ov = state(id, 'o');
        if (ov) S(t(id, 'out'), t(id, 'gnd'), Number(ov), 50, `${id}:out`);
        else R(t(id, 'out'), t(id, 'gnd'), 1e5);
        break;
      }
      case 'stepper': {
        // ULN2003 inputs: about 3 kΩ into the transistor bases; each coil that is on draws about 100 mA
        for (const k of [1, 2, 3, 4]) R(t(id, `in${k}`), t(id, 'gnd'), 3000);
        const mask = Number(state(id, 'c') ?? 0);
        const on = [0, 1, 2, 3].filter((k) => (mask >> k) & 1).length;
        R(t(id, 'vcc'), t(id, 'gnd'), on ? 50 / on : 1e5, id);
        break;
      }
      case 'pump':
        R(t(id, 'a'), t(id, 'b'), 28, id);
        break;
      case 'ams1117': {
        R(t(id, 'in'), t(id, 'gnd'), 2e4, id);
        const v = state(id, 'out');
        if (v) S(t(id, 'out'), t(id, 'gnd'), Number(v), 0.2, `${id}:out`);
        break;
      }
      case 'buck': {
        R(t(id, 'inp'), t(id, 'inn'), 2e4, id);
        R(t(id, 'inn'), t(id, 'outn'), CLOSED);
        const v = state(id, 'out');
        if (v) S(t(id, 'outp'), t(id, 'outn'), Number(v), 0.05, `${id}:out`);
        break;
      }
    }
    // Make sure every terminal has a node, even unconnected ones.
    for (const term of compDef(part.type).terminals) t(id, term.id);
  }

  const N = keys.length;
  let v: Float64Array = new Float64Array(N);
  if (input.guess) keys.forEach((k, i) => (v[i] = input.guess!.get(k) ?? 0));
  v[0] = 0;

  // ---------- Newton-Raphson ----------
  const M = N - 1;
  const A = new Float64Array(M * M);
  const rhs = new Float64Array(M);
  let converged = true;

  const stampG = (a: number, b: number, g: number) => {
    if (a) A[(a - 1) * M + a - 1] += g;
    if (b) A[(b - 1) * M + b - 1] += g;
    if (a && b) {
      A[(a - 1) * M + b - 1] -= g;
      A[(b - 1) * M + a - 1] -= g;
    }
  };
  /** Current source of `i` amps flowing from node a to node b through the element. */
  const stampI = (a: number, b: number, i: number) => {
    if (a) rhs[a - 1] -= i;
    if (b) rhs[b - 1] += i;
  };
  /** Nonlinear element: terminal currents I (into the device) and Jacobian J at linearization point V0. */
  const stampNL = (terms: number[], I: number[], J: number[][], V0: number[]) => {
    for (let k = 0; k < terms.length; k++) {
      const tk = terms[k];
      if (!tk) continue;
      let lin = I[k];
      for (let j = 0; j < terms.length; j++) {
        lin -= J[k][j] * V0[j];
        const tj = terms[j];
        if (tj) A[(tk - 1) * M + tj - 1] += J[k][j];
      }
      rhs[tk - 1] -= lin;
    }
  };

  const bjt = (q: Elem & { k: 'Q' }, vb: number, vc: number, ve: number) => {
    const s = q.pnp ? -1 : 1;
    const is = 1e-14;
    const vcrit = VT * Math.log(VT / (Math.SQRT2 * is));
    const rawBe = s * (vb - ve);
    const rawBc = s * (vb - vc);
    const vbe = pnjlim(rawBe, q.vbe, VT, vcrit);
    const vbc = pnjlim(rawBc, q.vbc, VT, vcrit);
    const limited = Math.abs(vbe - rawBe) > 1e-9 || Math.abs(vbc - rawBc) > 1e-9;
    q.vbe = vbe;
    q.vbc = vbc;
    const ebe = ex(vbe / VT);
    const ebc = ex(vbc / VT);
    const bf = q.beta;
    const br = 1;
    const ict = is * (ebe - ebc);
    const ibe = (is / bf) * (ebe - 1);
    const ibc = (is / br) * (ebc - 1);
    const gbe = (is / VT) * ebe;
    const gbc = (is / VT) * ebc;
    // currents into the device: [C, B, E] in the NPN frame
    const Ic = ict - ibc;
    const Ib = ibe + ibc;
    const Ie = -(ict + ibe);
    // derivatives with respect to [Vc, Vb, Ve] in the NPN frame
    const dIct = [gbc, gbe - gbc, -gbe];
    const dIbe = [0, gbe / bf, -gbe / bf];
    const dIbc = [-gbc / br, gbc / br, 0];
    const J = [
      [dIct[0] - dIbc[0], dIct[1] - dIbc[1], dIct[2] - dIbc[2]],
      [dIbe[0] + dIbc[0], dIbe[1] + dIbc[1], dIbe[2] + dIbc[2]],
      [-(dIct[0] + dIbe[0]), -(dIct[1] + dIbe[1]), -(dIct[2] + dIbe[2])],
    ];
    // linearization point in the NPN frame: Ve, Vb = Ve + vbe, Vc = Vb - vbc
    const veN = s * ve;
    const V0n = [veN + vbe - vbc, veN + vbe, veN];
    if (!q.pnp) return { I: [Ic, Ib, Ie], J, V0: V0n, limited };
    // PNP: I(V) = -I'(-V); the Jacobian is the same, the point is mirrored.
    return { I: [-Ic, -Ib, -Ie], J, V0: V0n.map((x) => -x), limited };
  };

  const mosfet = (m: Elem & { k: 'M' }, vd: number, vg: number, vs: number) => {
    // Swap drain and source when reversed; the device is symmetric.
    const rev = vd < vs;
    const [D_, S_] = rev ? [vs, vd] : [vd, vs];
    const vgs = vg - S_;
    const vds = D_ - S_;
    const vov = vgs - m.vth;
    let id = 0;
    let gm = 0;
    let gds = 1e-9;
    if (vov > 0) {
      if (vds < vov) {
        id = m.kp * (vov * vds - (vds * vds) / 2);
        gm = m.kp * vds;
        gds = m.kp * (vov - vds) + 1e-9;
      } else {
        id = (m.kp / 2) * vov * vov;
        gm = m.kp * vov;
        gds = 1e-9;
      }
    }
    // currents into the device at [d, g, s] in the swapped frame
    const If = [id, 0, -id];
    const Jf = [
      [gds, gm, -(gm + gds)],
      [0, 0, 0],
      [-gds, -gm, gm + gds],
    ];
    if (!rev) return { I: If, J: Jf, V0: [vd, vg, vs] };
    // map back: real drain = swapped source
    return {
      I: [If[2], 0, If[0]],
      J: [
        [Jf[2][2], Jf[2][1], Jf[2][0]],
        [0, 0, 0],
        [Jf[0][2], Jf[0][1], Jf[0][0]],
      ],
      V0: [vd, vg, vs],
    };
  };

  // Islands: pieces of the circuit that meet only at ground, so they do not change each other.
  const isle = new UnionFind(N);
  const grounded: number[] = [];
  for (const e of elems) {
    const ends = e.k === 'R' ? [e.a, e.b] : e.k === 'S' ? [e.p, e.n] : e.k === 'D' ? [e.a, e.c] : e.k === 'Q' ? [e.c, e.b, e.e] : [e.d, e.g, e.s];
    const free = ends.filter((n) => n);
    for (const n of free) isle.union(n, free[0]);
    if (free.length < ends.length) grounded.push(...free);
  }
  // An island with no path to ground (a battery, a switch and an LED, away from the board) floats:
  // anchor one of its nodes to ground. A single tie carries no current, so the result is
  // unchanged, but Newton-Raphson then settles properly.
  const anchors: number[] = [];
  const held = new Set(grounded.map((n) => isle.find(n)));
  for (let i = 1; i < N; i++) {
    const r = isle.find(i);
    if (held.has(r)) continue;
    held.add(r);
    anchors.push(i);
  }

  /** The node voltages with the sources as they are now, starting from the voltages `v`. */
  const settle = (v: Float64Array): Float64Array => {
    for (let iter = 0; iter < 200; iter++) {
      // Set when a junction voltage was limited this round: the answer is not final yet.
      let limited = false;
      A.fill(0);
      rhs.fill(0);
      for (let i = 1; i < N; i++) A[(i - 1) * M + i - 1] += GMIN;
      for (const i of anchors) A[(i - 1) * M + i - 1] += 1e-3;
      for (const e of elems) {
        switch (e.k) {
          case 'R':
            stampG(e.a, e.b, e.g);
            break;
          case 'S':
            // Norton: conductance g in parallel with a current source pushing v*g from n to p.
            stampG(e.p, e.n, e.g);
            stampI(e.n, e.p, e.v * e.g);
            break;
          case 'D': {
            const raw = v[e.a] - v[e.c];
            const vd = pnjlim(raw, e.vd, e.nvt, e.vcrit);
            if (Math.abs(vd - raw) > 1e-9) limited = true;
            e.vd = vd;
            const ev = ex(vd / e.nvt);
            const id = e.is * (ev - 1);
            const gd = (e.is / e.nvt) * ev + GMIN;
            stampNL([e.a, e.c], [id, -id], [[gd, -gd], [-gd, gd]], [v[e.c] + vd, v[e.c]]);
            break;
          }
          case 'Q': {
            const r = bjt(e, v[e.b], v[e.c], v[e.e]);
            if (r.limited) limited = true;
            stampNL([e.c, e.b, e.e], r.I, r.J, r.V0);
            break;
          }
          case 'M': {
            const r = mosfet(e, v[e.d], v[e.g], v[e.s]);
            stampNL([e.d, e.g, e.s], r.I, r.J, r.V0);
            break;
          }
        }
      }
      const x = solveLinear(A, rhs, M);
      if (!x) break;
      let maxDelta = 0;
      const nv = new Float64Array(N);
      for (let i = 1; i < N; i++) {
        let next = x[i - 1];
        // damp very large jumps
        const d = next - v[i];
        if (Math.abs(d) > 10) next = v[i] + Math.sign(d) * 10;
        maxDelta = Math.max(maxDelta, Math.abs(next - v[i]));
        nv[i] = next;
      }
      v = nv;
      if (maxDelta < 1e-6 && iter > 1 && !limited) return v;
    }
    converged = false;
    return v;
  };

  // PWM and tone() switch a pin on and off hundreds of times a second. The average voltage does not tell what an LED or
  // a transistor does: a blue LED is dark at 2.5 V, but it shines with 5 V half of the time. So the circuit is worked out
  // for each part of a pulse: first all these pins are HIGH, then one after the other goes LOW. Every island goes through
  // its own pulse, so six LEDs on six pins take no longer than one.
  if (pulsed.length && capacitors.length) {
    // a capacitor keeps its average voltage during a pulse (2 ms), a big one more than a small one
    v = settle(v);
    for (const { c, uf } of capacitors) Object.assign(c, { v: v[c.p] - v[c.n], g: uf / 500 });
  }
  const shares = new Map<number, number[]>();
  for (const { pin, share } of pulsed) shares.set(isle.find(pin.p), [...(shares.get(isle.find(pin.p)) ?? []), share]);
  for (const [k, list] of shares) shares.set(k, [...new Set(list)].sort((a, b) => a - b));
  /** When part i of a pulse ends for the island of node n. */
  const end = (n: number, i: number) => (i < 0 ? 0 : (shares.get(isle.find(n))?.[i] ?? 1));
  const pulse = Array.from({ length: Math.max(0, ...[...shares.values()].map((list) => list.length)) + 1 }, (_, i) => {
    for (const { pin, share } of pulsed) pin.v = share >= end(pin.p, i) ? logic : 0;
    return (v = settle(v));
  });
  /** The average over a pulse of something that follows from the voltages in the island of node n. */
  const mean = (n: number, f: (v: Float64Array) => number) => pulse.reduce((sum, x, i) => sum + (end(n, i) - end(n, i - 1)) * f(x), 0);
  /** The voltages during the part of a pulse where it is highest. */
  const strongest = (f: (v: Float64Array) => number) => pulse.reduce((a, b) => (f(b) > f(a) ? b : a));
  v = v.map((_, n) => mean(n, (x) => x[n]));
  for (const { pin, share } of pulsed) pin.v = share * logic;
  for (const { c } of capacitors) Object.assign(c, { v: 0, g: 1 / OPEN });

  // ---------- results ----------
  const voltages = new Map<string, number>();
  keys.forEach((k, i) => voltages.set(k, v[i]));
  const termV = (r: TermRef) => {
    if ('pin' in r && pinById.get(r.pin)?.functions.includes('gnd')) return 0;
    const i = nodes.get(refKey(r));
    return i === undefined ? 0 : v[i];
  };

  const parts: Record<string, PartResult> = {};
  const wires: Record<string, number> = {};
  const sources: Record<string, number> = {};
  const pins: Record<string, PinResult> = {};
  const diodeI = new Map<string, number>();
  const diodePeak = new Map<string, number>();
  for (const e of elems) {
    if (e.k === 'R' && e.tag?.startsWith('wire:')) wires[e.tag.slice(5)] = (v[e.a] - v[e.b]) * e.g;
    if (e.k === 'S') sources[e.tag] = (e.v - (v[e.p] - v[e.n])) * e.g;
    if (e.k === 'D') {
      const amps = (x: Float64Array) => e.is * (ex((x[e.a] - x[e.c]) / e.nvt) - 1);
      diodeI.set(e.tag, mean(e.a, amps));
      diodePeak.set(e.tag, Math.max(...pulse.map(amps)));
    }
  }

  // Nets (terminals joined by wires) for floating-input detection and checks.
  const uf = new UnionFind(N);
  for (const e of elems) if (e.k === 'R' && e.tag?.startsWith('wire:')) uf.union(e.a, e.b);
  const netLoad = new Map<number, number>();
  const addLoad = (n: number, g: number) => {
    const r = uf.find(n);
    netLoad.set(r, (netLoad.get(r) ?? 0) + g);
  };
  for (const e of elems) {
    if (e.k === 'R' && e.tag?.startsWith('wire:')) continue;
    if (e.k === 'R') {
      if (e.g > 1e-7) {
        addLoad(e.a, e.g);
        addLoad(e.b, e.g);
      }
    } else if (e.k === 'S') {
      addLoad(e.p, e.g);
      addLoad(e.n, e.g);
    } else if (e.k === 'D') {
      addLoad(e.a, 1e-3);
      addLoad(e.c, 1e-3);
    } else if (e.k === 'Q') {
      for (const n of [e.c, e.b, e.e]) addLoad(n, 1e-3);
    } else if (e.k === 'M') {
      addLoad(e.d, 1e-3);
      addLoad(e.s, 1e-3);
    }
  }
  addLoad(0, 1);

  for (const p of board.pins) {
    if (p.functions.includes('gnd')) continue;
    const n = nodes.get(`pin:${p.id}`);
    if (n === undefined) continue;
    const src = sources[`pin:${p.id}`];
    const d = drive.pins.get(p.id);
    // An input with no pull resistor, on a net where nothing else conducts, "floats".
    const plainInput = !d || d.mode === 'INPUT';
    const load = netLoad.get(uf.find(n)) ?? 0;
    pins[p.id] = { v: v[n], i: src ?? 0, floating: plainInput && load < 1e-7 };
  }

  const relaysOn = new Set<string>();
  for (const part of project.parts) {
    const id = part.id;
    const P = part.props;
    const tv = (term: string) => termV({ part: id, term });
    const res: PartResult = {};
    switch (part.type) {
      case 'led': {
        const i = diodeI.get(id) ?? 0;
        res.i = i;
        res.peak = diodePeak.get(id) ?? 0;
        res.v = tv('a') - tv('k');
        // 15 mA is full brightness
        res.brightness = looks(i / 0.015);
        res.overcurrent = i > 0.04;
        break;
      }
      case 'rgbled': {
        const c = (k: string) => looks((diodeI.get(`${id}:${k}`) ?? 0) / 0.015);
        res.rgb = [c('r'), c('g'), c('b')];
        const most = (amps: Map<string, number>) => Math.max(...['r', 'g', 'b'].map((k) => amps.get(`${id}:${k}`) ?? 0));
        const imax = most(diodeI);
        res.i = imax;
        res.peak = most(diodePeak);
        res.overcurrent = imax > 0.04;
        break;
      }
      case 'diode':
        res.i = diodeI.get(id) ?? 0;
        res.v = tv('a') - tv('k');
        break;
      case 'resistor':
        res.v = tv('a') - tv('b');
        res.i = res.v / Number(P.ohms);
        res.power = mean(t(id, 'a'), (x) => (x[t(id, 'a')] - x[t(id, 'b')]) ** 2) / Number(P.ohms);
        break;
      case 'motor': {
        const vv = tv('a') - tv('b');
        res.v = vv;
        res.i = vv / (Number(P.volts) / 0.25);
        res.speed = Math.max(-1.3, Math.min(1.3, vv / Number(P.volts)));
        break;
      }
      case 'buzzer': {
        const vv = tv('p') - tv('n');
        res.v = vv;
        res.i = vv / 150;
        res.on = vv > 2.5;
        break;
      }
      case 'relay': {
        const i = (tv('c1') - tv('c2')) / 70;
        res.i = i;
        const was = input.relaysOn.has(id);
        res.on = Math.abs(i) > (was ? 0.025 : 0.04);
        if (res.on) relaysOn.add(id);
        break;
      }
      case 'servo': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv > 4.2;
        break;
      }
      case 'ledmod':
        res.i = diodeI.get(id) ?? 0;
        res.brightness = looks(res.i / moduleFull(LED_VF[String(P.color)] ?? 2));
        break;
      case 'rgbmod': {
        const c = (k: 'r' | 'g' | 'b') => looks((diodeI.get(`${id}:${k}`) ?? 0) / moduleFull(RGB_VF[k]));
        res.rgb = [c('r'), c('g'), c('b')];
        break;
      }
      case 'btnmod':
        res.v = tv('out') - tv('gnd');
        break;
      case 'knobmod':
        res.v = tv('out') - tv('gnd');
        break;
      case 'buzzmod': {
        const vcc = tv('vcc') - tv('gnd');
        res.v = vcc;
        res.powered = vcc > 3;
        res.on = res.powered && tv('sig') - tv('gnd') > 1.5;
        if (res.on) relaysOn.add(id);
        break;
      }
      case 'relaymod': {
        const vcc = tv('vcc') - tv('gnd');
        res.v = vcc;
        res.powered = vcc > 4;
        res.on = res.powered && tv('in') - tv('gnd') > 2;
        if (res.on) relaysOn.add(id);
        break;
      }
      case 'oled': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 2.8 && vv <= 5.8;
        break;
      }
      case 'hcsr04': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 4.3 && vv <= 5.6;
        break;
      }
      case 'neopixel': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 3.5 && vv <= 5.8;
        break;
      }
      case 'seg7': {
        res.segs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'].map((k) => looks((diodeI.get(`${id}:${k}`) ?? 0) / moduleFull(1.9)));
        break;
      }
      case 'lcd1602': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        // 5 V LCDs; 3.3 V versions exist for 3.3 V boards
        res.powered = vv >= 3 && vv <= 5.8;
        break;
      }
      case 'joystick':
        res.v = tv('vrx') - tv('gnd');
        break;
      case 'touch':
        res.v = tv('out') - tv('gnd');
        res.on = pressed.has(id);
        break;
      case 'pir':
      case 'tmp36': {
        const vv = part.type === 'pir' ? tv('vcc') - tv('gnd') : tv('vs') - tv('gnd');
        res.v = vv;
        res.powered = part.type === 'pir' ? vv >= 4.5 && vv <= 20 : vv >= 2.7 && vv <= 5.5;
        if (res.powered) relaysOn.add(`${id}=pw`);
        res.on = part.type === 'pir' && res.powered && P.motion === 'yes';
        break;
      }
      case 'irobstacle':
      case 'flame':
      case 'soil':
      case 'sound':
      case 'gas': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 3 && vv <= 5.6;
        res.i = vv / (part.type === 'gas' ? 33 : 2000);
        break;
      }
      case 'l298n': {
        const g = tv('gnd');
        const vs = tv('vs') - g;
        res.v = vs;
        res.powered = vs > 4.5;
        const high = (term: string) => tv(term) - g > Math.min(2.3, logic * 0.6);
        const enLevel = (term: string) => {
          // an unconnected ENA/ENB has its jumper on: full speed
          const wired = project.wires.some((w) => [w.a, w.b].some((r) => 'part' in r && r.part === id && r.term === term));
          return wired ? Math.max(0, Math.min(1, (tv(term) - g) / logic)) : 1;
        };
        for (const [ch, i1, i2, en] of [['A', 'in1', 'in2', 'ena'], ['B', 'in3', 'in4', 'enb']] as const) {
          const dir = high(i1) && !high(i2) ? 1 : high(i2) && !high(i1) ? -1 : 0;
          const level = Math.round(enLevel(en) * 10) / 10;
          const v = Math.round(Math.max(0, vs - 1.4) * level * 4) / 4;
          if (res.powered && dir && v > 0) relaysOn.add(`${id}=${ch}:${dir}:${v}`);
        }
        if (vs > 7) relaysOn.add(`${id}=5V`);
        break;
      }
      case 'reg7805': {
        const vin = tv('in') - tv('gnd');
        res.v = vin;
        const out = Math.round(Math.max(0, Math.min(5, vin - 2)) * 10) / 10;
        res.powered = out >= 4.9;
        if (out > 0.5) relaysOn.add(`${id}=out:${out}`);
        res.power = Math.max(0, vin - 5) * Math.abs(sources[`${id}:out`] ?? 0);
        break;
      }
      case 'dht22': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 3 && vv <= 6;
        break;
      }
      case 'bme280': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 1.7 && vv <= 3.8;
        res.overcurrent = vv > 3.8;
        break;
      }
      case 'keypad':
        res.on = [...pressed].some((k) => k.startsWith(`${id}:`));
        break;
      case 'encoder':
        res.v = tv('vcc') - tv('gnd');
        res.on = pressed.has(id);
        break;
      case 'mpu6050': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 2.4 && vv <= 6;
        if (vv > 0.5) relaysOn.add(`${id}=reg:${Math.round(Math.min(3.3, vv - 0.1) * 10) / 10}`);
        break;
      }
      case 'ds3231':
      case 'tm1637':
      case 'hx711':
      case 'ds18b20':
      case 'water': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        const [lo, hi] = part.type === 'ds3231' ? [2.3, 5.5] : part.type === 'hx711' ? [2.6, 5.5] : [3, 5.6];
        res.powered = vv >= lo && vv <= hi;
        break;
      }
      case 'max7219': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 4 && vv <= 5.6;
        break;
      }
      case 'hc595': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 2 && vv <= 6;
        break;
      }
      case 'hall': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 3 && vv <= 5.6;
        res.on = res.powered && P.magnet === 'yes';
        break;
      }
      case 'acs712': {
        const vv = tv('vcc') - tv('gnd');
        const amps = Math.round(((tv('ipp') - tv('ipn')) / R_WIRE) * 100) / 100;
        res.i = amps;
        res.v = vv;
        res.powered = vv >= 4.5 && vv <= 5.5;
        if (vv > 1) relaysOn.add(`${id}=o:${Math.max(0, Math.min(vv, vv / 2 + 0.185 * (vv / 5) * amps)).toFixed(3)}`);
        res.overcurrent = Math.abs(amps) > 5.5;
        break;
      }
      case 'stepper': {
        const vv = tv('vcc') - tv('gnd');
        res.v = vv;
        res.powered = vv >= 4;
        const g = tv('gnd');
        const coils = [1, 2, 3, 4].map((k) => (res.powered && tv(`in${k}`) - g > 1.6 ? 1 : 0));
        res.segs = coils;
        const mask = coils.reduce((a: number, c, k) => a | (c << k), 0);
        if (mask) relaysOn.add(`${id}=c:${mask}`);
        res.i = res.powered ? (coils.filter(Boolean).length * vv) / 50 : 0;
        break;
      }
      case 'pump': {
        const vv = tv('a') - tv('b');
        res.v = vv;
        res.i = vv / 28;
        res.speed = Math.max(-1.3, Math.min(1.3, vv / 5));
        break;
      }
      case 'ams1117': {
        const vin = tv('in') - tv('gnd');
        res.v = vin;
        const out = Math.round(Math.max(0, Math.min(3.3, vin - 1.1)) * 10) / 10;
        res.powered = out >= 3.2;
        if (out > 0.5) relaysOn.add(`${id}=out:${out}`);
        res.power = Math.max(0, vin - 3.3) * Math.abs(sources[`${id}:out`] ?? 0);
        break;
      }
      case 'buck': {
        const vin = tv('inp') - tv('inn');
        const set = Number(P.vout);
        res.v = vin;
        const out = Math.round((vin >= set + 1.5 ? set : Math.max(0, vin - 1.5)) * 10) / 10;
        res.powered = out >= set - 0.05;
        if (out > 0.5) relaysOn.add(`${id}=out:${out}`);
        break;
      }
      case 'npn':
      case 'pnp': {
        const s = part.type === 'pnp' ? -1 : 1;
        const is = 1e-14;
        const beta = Number(P.beta) || 150;
        const [b, c, e] = ['b', 'c', 'e'].map((term) => t(id, term));
        const at = (x: Float64Array) => {
          const ebe = ex((s * (x[b] - x[e])) / VT);
          const ebc = ex((s * (x[b] - x[c])) / VT);
          return { ic: is * (ebe - ebc) - is * (ebc - 1), ib: (is / beta) * (ebe - 1) + is * (ebc - 1), vce: s * (x[c] - x[e]) };
        };
        res.i = s * mean(b, (x) => at(x).ic);
        res.ib = s * mean(b, (x) => at(x).ib);
        res.v = s * (tv('c') - tv('e'));
        res.power = mean(b, (x) => Math.abs(at(x).ic * at(x).vce));
        const on = at(strongest((x) => at(x).ic));
        res.region = on.ic < 1e-5 ? 'off' : on.vce < 0.3 ? 'saturated' : 'active';
        break;
      }
      case 'nmos': {
        const [g, d, s] = ['g', 'd', 's'].map((term) => t(id, term));
        const at = (x: Float64Array) => {
          const vds = x[d] - x[s];
          const vov = x[g] - x[s] - 1.8;
          return { i: vov <= 0 ? 0 : vds < vov ? 8 * (vov * vds - (vds * vds) / 2) : 4 * vov * vov, vds, vov };
        };
        res.i = mean(d, (x) => at(x).i);
        res.v = tv('d') - tv('s');
        res.power = mean(d, (x) => Math.abs(at(x).i * at(x).vds));
        const on = at(strongest((x) => at(x).i));
        res.region = on.i < 1e-5 ? 'off' : on.vds < on.vov ? 'on' : 'active';
        break;
      }
      case 'battery':
        res.i = sources[id];
        res.v = tv('p') - tv('n');
        break;
      case 'pot':
      case 'ldr':
        res.v = part.type === 'pot' ? tv('w') : tv('a') - tv('b');
        break;
    }
    parts[id] = res;
  }

  return {
    converged,
    termV,
    voltages,
    parts,
    pins,
    wires,
    sources,
    relaysOn,
    netOf: (r) => {
      if ('pin' in r && pinById.get(r.pin)?.functions.includes('gnd')) return uf.find(0);
      const i = nodes.get(refKey(r));
      return i === undefined ? -1 : uf.find(i);
    },
  };
}

/** Solves A x = b (A is M×M, row-major) with partial pivoting. Returns null if singular. */
function solveLinear(A: Float64Array, b: Float64Array, M: number): Float64Array | null {
  const a = A.slice();
  const x = b.slice();
  for (let col = 0; col < M; col++) {
    let piv = col;
    let best = Math.abs(a[col * M + col]);
    for (let r = col + 1; r < M; r++) {
      const val = Math.abs(a[r * M + col]);
      if (val > best) {
        best = val;
        piv = r;
      }
    }
    if (best < 1e-30) return null;
    if (piv !== col) {
      for (let c = 0; c < M; c++) {
        const tmp = a[col * M + c];
        a[col * M + c] = a[piv * M + c];
        a[piv * M + c] = tmp;
      }
      const tb = x[col];
      x[col] = x[piv];
      x[piv] = tb;
    }
    const d = a[col * M + col];
    for (let r = col + 1; r < M; r++) {
      const f = a[r * M + col] / d;
      if (!f) continue;
      for (let c = col; c < M; c++) a[r * M + c] -= f * a[col * M + c];
      x[r] -= f * x[col];
    }
  }
  for (let r = M - 1; r >= 0; r--) {
    let s = x[r];
    for (let c = r + 1; c < M; c++) s -= a[r * M + c] * x[c];
    x[r] = s / a[r * M + r];
  }
  return x;
}

class UnionFind {
  p: Int32Array;
  constructor(n: number) {
    this.p = Int32Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.p[i] !== i) {
      this.p[i] = this.p[this.p[i]];
      i = this.p[i];
    }
    return i;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p[ra] = rb;
  }
}

/** Solves, then re-solves while relays change state (a relay's contacts change the circuit). */
export function solveSettled(input: SolveInput): SolveResult {
  let res = solve(input);
  for (let k = 0; k < 4; k++) {
    const same = res.relaysOn.size === input.relaysOn.size && [...res.relaysOn].every((r) => input.relaysOn.has(r));
    if (same) break;
    input = { ...input, relaysOn: res.relaysOn, guess: res.voltages };
    res = solve(input);
  }
  return res;
}
