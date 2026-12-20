// "Wire it for me": connects a part's unconnected pins to suitable, free board pins.
// It prefers the pins the part's example code uses (moved to this board), so the example runs as is.
import type { Board, Pin } from '../engine';
import { boards } from '../data';
import { compDef, defaultProps } from './library';
import { PART_WIRING } from './partDocs';
import { newProject, sameRef, type StudioProject, type StudioWire, type TermRef } from './project';
import { switchBoard } from './switchBoard';

/** Board terminals that belong to the part's own circuit (motor outputs, relay contacts...), never to the board. */
const NOT_TO_BOARD: Record<string, string[]> = {
  relaymod: ['com', 'no', 'nc'],
  relay: ['com', 'no', 'nc', 'c1', 'c2'],
  l298n: ['out1', 'out2', 'out3', 'out4', 'vs', 'v5', 'ena', 'enb'],
  hc595: ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q7s'],
  acs712: ['ipp', 'ipn'],
};
/** Terminals that are fine unconnected: skipped without a word. */
const OPTIONAL: Record<string, string[]> = {
  mpu6050: ['xda', 'xcl', 'ad0', 'int'],
  ds3231: ['k32', 'sqw'],
};
/** Raw parts have no single right way to wire them: the user decides. */
const MANUAL = new Set(['breadboard', 'resistor', 'diode', 'capacitor', 'led', 'rgbled', 'npn', 'pnp', 'nmos', 'motor', 'battery', 'switch', 'reg7805', 'ldr', 'ntc', 'buzzer', 'relay', 'levelshift', 'pump', 'ams1117', 'buck']);
const NEEDS_5V = new Set(['hcsr04', 'pir', 'gas', 'servo', 'relaymod', 'neopixel', 'max7219', 'stepper', 'acs712']);
const ANALOG = new Set(['ao', 'vrx', 'vry', 'vout', 'w']);
const PWM = new Set(['sig', 'din', 'r', 'g', 'b']);

export const canAutoWire = (type: string) => !MANUAL.has(type);

const cost = (p: Pin) =>
  (p.boot ? 10 : 0) + (p.functions.some((f) => /^uart/.test(f)) ? 4 : 0) + (p.functions.some((f) => /^spi/.test(f)) ? 2 : 0) + (p.functions.some((f) => /^i2c/.test(f)) ? 1.5 : 0);

export interface AutoWireResult {
  project: StudioProject;
  /** "SIG → D9" for each new wire. */
  made: string[];
  /** Terminals left for the user (no free pin, or not meant for the board). */
  left: string[];
}

export function autoWirePart(project: StudioProject, board: Board, partId: string): AutoWireResult {
  const part = project.parts.find((p) => p.id === partId)!;
  const def = compDef(part.type);
  const wired = (term: string) => project.wires.some((w) => sameRef(w.a, { part: partId, term }) || sameRef(w.b, { part: partId, term }));
  const usedPins = new Set(project.wires.flatMap((w) => [w.a, w.b]).filter((r): r is { pin: string } => 'pin' in r).map((r) => r.pin));
  const pinOf = (id: string) => board.pins.find((p) => p.id === id);
  const isSignal = (p: Pin) => !p.functions.some((f) => f === 'gnd' || f.startsWith('power'));
  const free = (p: Pin) => !usedPins.has(p.id);

  // Pins the example code uses on this board.
  const preferred = new Map<string, string>();
  const ex = PART_WIRING[part.type];
  if (ex) {
    const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
    let p: StudioProject = { ...newProject(uno.id), parts: [{ id: 'X', type: part.type, x: 0, y: 0, rot: 0, props: defaultProps(part.type) }], wires: Object.entries(ex).map(([term, pin], i) => ({ id: `e${i}`, a: { pin }, b: { part: 'X', term }, color: '' })) };
    if (board.id !== uno.id) p = switchBoard(p, uno, board).project;
    for (const w of p.wires) if ('pin' in w.a && 'part' in w.b) preferred.set(w.b.term, w.a.pin);
  }

  const gnds = board.pins.filter((p) => p.functions.includes('gnd'));
  const v5 = board.pins.find((p) => p.functions.includes('power-5v'));
  const v33 = board.pins.find((p) => p.functions.includes('power-3v3'));
  const i2c = (kind: 'sda' | 'scl') => board.pins.find((p) => p.functions.includes(`i2c0-${kind}`)) ?? board.pins.find((p) => p.functions.some((f) => new RegExp(`^i2c\\d?-${kind}$`).test(f)));

  const made: string[] = [];
  const left: string[] = [];
  const wires: StudioWire[] = [];
  let gi = 0;
  for (const t of def.terminals) {
    if (wired(t.id) || OPTIONAL[part.type]?.includes(t.id)) continue;
    if (NOT_TO_BOARD[part.type]?.includes(t.id)) {
      left.push(t.label);
      continue;
    }
    let target: Pin | undefined;
    const want = preferred.get(t.id);
    if (want && pinOf(want) && (!isSignal(pinOf(want)!) || free(pinOf(want)!))) target = pinOf(want);
    else if (t.id === 'gnd' || t.id === 'k' || (t.id === 'b' && part.type === 'button') || (part.type === 'hc595' && t.id === 'oe')) target = gnds[gi++ % Math.max(1, gnds.length)];
    else if (['vcc', 'vs', 'p'].includes(t.id) || (part.type === 'pot' && t.id === 'a') || (part.type === 'hc595' && t.id === 'mr')) {
      target = part.type === 'bme280' || (board.logicVoltage < 4 && !NEEDS_5V.has(part.type)) ? v33 ?? v5 : v5 ?? v33;
    } else if (t.id === 'sda' || t.id === 'scl') target = i2c(t.id);
    else {
      const analog = ANALOG.has(t.id) || (part.type === 'knobmod' && t.id === 'out');
      const pool = board.pins
        .filter((p) => isSignal(p) && free(p) && !wires.some((w) => 'pin' in w.a && w.a.pin === p.id))
        .filter((p) => (analog ? p.functions.includes('adc') && !p.adc2 : p.functions.includes('digital')))
        .sort((a, b) => cost(a) - cost(b) - (PWM.has(t.id) ? (a.functions.includes('pwm') ? 0.5 : 0) - (b.functions.includes('pwm') ? 0.5 : 0) : 0));
      target = pool[0];
    }
    if (!target) {
      left.push(t.label);
      continue;
    }
    if (isSignal(target)) usedPins.add(target.id);
    const a: TermRef = { pin: target.id };
    const b: TermRef = { part: partId, term: t.id };
    const kind = target.functions.includes('gnd') ? '#212121' : target.functions.some((f) => f.startsWith('power')) ? '#e53935' : ['#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#06b6d4'][wires.length % 5];
    wires.push({ id: `aw${Date.now().toString(36)}${wires.length}`, a, b, color: kind });
    made.push(`${t.id.toUpperCase()} → ${target.id}${target.code && target.code !== target.id && isSignal(target) ? ` (pin ${target.code} in code)` : ''}`);
  }
  return { project: { ...project, wires: [...project.wires, ...wires] }, made, left };
}
