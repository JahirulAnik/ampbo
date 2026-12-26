import { bodyBox } from '../src/circuit/layout';
import { describe, expect, it } from 'vitest';
import { defaultProps } from '../src/circuit/library';
import { newProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../src/circuit/project';
import { solveSettled, type BoardDrive, type PinDrive } from '../src/circuit/solver';
import { loadBoard, UNO, ESP32 } from './helpers';

let wid = 0;
const part = (id: string, type: string, props: Record<string, number | string> = {}): StudioPart => ({ id, type, x: 0, y: 0, rot: 0, props: { ...defaultProps(type), ...props } });
const w = (a: TermRef, b: TermRef): StudioWire => ({ id: `w${wid++}`, a, b, color: '#000' });
const T = (p: string, t: string): TermRef => ({ part: p, term: t });
const P = (pin: string): TermRef => ({ pin });

function run(parts: StudioPart[], wires: StudioWire[], pins: Record<string, PinDrive> = {}, opts: { board?: string; powered?: boolean; pressed?: string[] } = {}) {
  const project: StudioProject = { ...newProject(opts.board ?? UNO), parts, wires };
  const drive: BoardDrive = { powered: opts.powered ?? true, pins: new Map(Object.entries(pins)) };
  return solveSettled({ project, board: loadBoard(opts.board ?? UNO), drive, pressed: new Set(opts.pressed ?? []), burnt: new Set(), relaysOn: new Set() });
}

describe('circuit solver', () => {
  it('LED + 220 Ω on a HIGH pin: about 12 mA, bright', () => {
    const r = run([part('R1', 'resistor', { ohms: 220 }), part('LED1', 'led', { color: 'red' })], [w(P('D9'), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))], { D9: { mode: 'OUTPUT', level: 1 } });
    expect(r.converged).toBe(true);
    const i = r.parts.LED1.i!;
    expect(i).toBeGreaterThan(0.01);
    expect(i).toBeLessThan(0.014);
    expect(r.parts.LED1.brightness).toBeGreaterThan(0.6);
    expect(r.pins.D9.i).toBeCloseTo(i, 4);
    expect(r.parts.LED1.overcurrent).toBe(false);
  });

  it('LED with no resistor on a battery burns out', () => {
    const r = run([part('B1', 'battery', { volts: 9 }), part('LED1', 'led')], [w(T('B1', 'p'), T('LED1', 'a')), w(T('LED1', 'k'), T('B1', 'n'))], {}, { powered: false });
    expect(r.parts.LED1.overcurrent).toBe(true);
  });

  it('LED is off on a LOW pin and the wire current flows', () => {
    const r = run([part('R1', 'resistor'), part('LED1', 'led')], [w(P('D9'), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))], { D9: { mode: 'OUTPUT', level: 0 } });
    expect(r.parts.LED1.brightness).toBe(0);
  });

  it('potentiometer divides the voltage', () => {
    const r = run([part('POT1', 'pot', { pos: 0.25 })], [w(P('5V'), T('POT1', 'a')), w(T('POT1', 'b'), P('GND1')), w(T('POT1', 'w'), P('A0'))]);
    expect(r.pins.A0.v).toBeCloseTo(1.25, 1);
    expect(r.pins.A0.floating).toBe(false);
  });

  it('NPN transistor switches a 6 V motor from a pin', () => {
    const parts = [part('R1', 'resistor', { ohms: 1000 }), part('Q1', 'npn'), part('M1', 'motor', { volts: 6 }), part('B1', 'battery', { volts: 6 }), part('D1', 'diode')];
    const wires = [
      w(P('D3'), T('R1', 'a')),
      w(T('R1', 'b'), T('Q1', 'b')),
      w(T('Q1', 'e'), P('GND1')),
      w(T('B1', 'n'), P('GND2')),
      w(T('B1', 'p'), T('M1', 'a')),
      w(T('M1', 'b'), T('Q1', 'c')),
      w(T('D1', 'k'), T('B1', 'p')),
      w(T('D1', 'a'), T('Q1', 'c')),
    ];
    const on = run(parts, wires, { D3: { mode: 'OUTPUT', level: 1 } });
    expect(on.converged).toBe(true);
    expect(on.parts.Q1.region).toBe('saturated');
    expect(on.parts.M1.speed!).toBeGreaterThan(0.85);
    expect(on.pins.D3.i).toBeLessThan(0.006); // only the small base current comes from the pin
    expect(on.parts.D1.i!).toBeLessThan(1e-6); // flyback diode is reverse biased
    const off = run(parts, wires, { D3: { mode: 'OUTPUT', level: 0 } });
    expect(Math.abs(off.parts.M1.speed!)).toBeLessThan(0.01);
    expect(off.parts.Q1.region).toBe('off');
  });

  it('a motor straight on a pin draws far too much current', () => {
    const r = run([part('M1', 'motor', { volts: 6 })], [w(P('D3'), T('M1', 'a')), w(T('M1', 'b'), P('GND1'))], { D3: { mode: 'OUTPUT', level: 1 } });
    expect(r.pins.D3.i).toBeGreaterThan(0.04);
  });

  it('MOSFET switches on with a HIGH gate', () => {
    const parts = [part('Q1', 'nmos'), part('M1', 'motor', { volts: 12 }), part('B1', 'battery', { volts: 12 })];
    const wires = [w(P('D5'), T('Q1', 'g')), w(T('Q1', 's'), P('GND1')), w(T('B1', 'n'), P('GND2')), w(T('B1', 'p'), T('M1', 'a')), w(T('M1', 'b'), T('Q1', 'd'))];
    const on = run(parts, wires, { D5: { mode: 'OUTPUT', level: 1 } });
    expect(on.converged).toBe(true);
    expect(on.parts.M1.speed!).toBeGreaterThan(0.95);
    expect(on.parts.Q1.region).toBe('on');
  });

  it('PNP transistor turns on when its base is pulled LOW', () => {
    const parts = [part('R1', 'resistor', { ohms: 1000 }), part('Q1', 'pnp'), part('R2', 'resistor', { ohms: 220 }), part('LED1', 'led')];
    const wires = [w(P('5V'), T('Q1', 'e')), w(P('D7'), T('R1', 'a')), w(T('R1', 'b'), T('Q1', 'b')), w(T('Q1', 'c'), T('R2', 'a')), w(T('R2', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))];
    const low = run(parts, wires, { D7: { mode: 'OUTPUT', level: 0 } });
    expect(low.parts.LED1.brightness!).toBeGreaterThan(0.5);
    const high = run(parts, wires, { D7: { mode: 'OUTPUT', level: 1 } });
    expect(high.parts.LED1.brightness!).toBeLessThan(0.05);
  });

  it('button with INPUT_PULLUP reads HIGH, then LOW when pressed', () => {
    const parts = [part('SW1', 'button')];
    const wires = [w(P('D2'), T('SW1', 'a')), w(T('SW1', 'b'), P('GND1'))];
    const up = run(parts, wires, { D2: { mode: 'INPUT_PULLUP', level: 0 } });
    expect(up.pins.D2.v).toBeGreaterThan(4.9);
    const down = run(parts, wires, { D2: { mode: 'INPUT_PULLUP', level: 0 } }, { pressed: ['SW1'] });
    expect(down.pins.D2.v).toBeLessThan(0.01);
  });

  it('a plain INPUT with only an open button floats', () => {
    const r = run([part('SW1', 'button')], [w(P('D2'), T('SW1', 'a')), w(T('SW1', 'b'), P('GND1'))], { D2: { mode: 'INPUT', level: 0 } });
    expect(r.pins.D2.floating).toBe(true);
  });

  it('relay driven by a transistor switches its contacts', () => {
    const parts = [part('R1', 'resistor', { ohms: 1000 }), part('Q1', 'npn'), part('K1', 'relay'), part('D1', 'diode'), part('LED1', 'led'), part('R2', 'resistor', { ohms: 330 })];
    const wires = [
      w(P('D8'), T('R1', 'a')),
      w(T('R1', 'b'), T('Q1', 'b')),
      w(T('Q1', 'e'), P('GND1')),
      w(P('5V'), T('K1', 'c1')),
      w(T('K1', 'c2'), T('Q1', 'c')),
      w(T('D1', 'k'), T('K1', 'c1')),
      w(T('D1', 'a'), T('K1', 'c2')),
      w(P('5V'), T('K1', 'com')),
      w(T('K1', 'no'), T('R2', 'a')),
      w(T('R2', 'b'), T('LED1', 'a')),
      w(T('LED1', 'k'), P('GND2')),
    ];
    const on = run(parts, wires, { D8: { mode: 'OUTPUT', level: 1 } });
    expect(on.parts.K1.on).toBe(true);
    expect(on.parts.LED1.brightness!).toBeGreaterThan(0.5);
    const off = run(parts, wires, { D8: { mode: 'OUTPUT', level: 0 } });
    expect(off.parts.K1.on).toBe(false);
    expect(off.parts.LED1.brightness!).toBeLessThan(0.001);
  });

  it('a wire from 5V to GND is a short circuit', () => {
    const r = run([], [w(P('5V'), P('GND1'))]);
    expect(r.sources['pin:5V']).toBeGreaterThan(10);
  });

  it('shows 5 V reaching a 3.3 V ESP32 pin', () => {
    const r = run([part('R1', 'resistor', { ohms: 10000 })], [w(P('VIN'), T('R1', 'a')), w(T('R1', 'b'), P('GPIO4'))], { GPIO4: { mode: 'INPUT', level: 0 } }, { board: ESP32 });
    expect(r.pins.GPIO4.v).toBeGreaterThan(4.5);
  });
});

import { StudioEngine } from '../src/circuit/engine';
import { checkCircuit } from '../src/circuit/checks';

describe('Studio engine: code + circuit', () => {
  const project = (parts: StudioPart[], wires: StudioWire[], board = UNO): StudioProject => ({ ...newProject(board), parts, wires });

  it('blinks an LED through a resistor', () => {
    const eng = new StudioEngine(project([part('R1', 'resistor'), part('LED1', 'led')], [w(P('D9'), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))]), loadBoard(UNO));
    expect(eng.start('void setup(){ pinMode(9, OUTPUT); } void loop(){ digitalWrite(9, HIGH); delay(500); digitalWrite(9, LOW); delay(500); }')).toBeNull();
    eng.step(100);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.5);
    for (let t = 0; t < 600; t += 20) eng.step(20);
    expect(eng.result.parts.LED1.brightness!).toBeLessThan(0.01);
  });

  it('reads a button through the circuit and drives a motor with a transistor', () => {
    const parts = [part('SW1', 'button'), part('R1', 'resistor', { ohms: 1000 }), part('Q1', 'npn'), part('M1', 'motor'), part('B1', 'battery'), part('D1', 'diode')];
    const wires = [
      w(P('D2'), T('SW1', 'a')), w(T('SW1', 'b'), P('GND1')),
      w(P('D3'), T('R1', 'a')), w(T('R1', 'b'), T('Q1', 'b')), w(T('Q1', 'e'), P('GND2')),
      w(T('B1', 'p'), T('M1', 'a')), w(T('M1', 'b'), T('Q1', 'c')), w(T('B1', 'n'), P('GND2')),
      w(T('D1', 'k'), T('B1', 'p')), w(T('D1', 'a'), T('Q1', 'c')),
    ];
    const eng = new StudioEngine(project(parts, wires), loadBoard(UNO));
    eng.start('void setup(){ pinMode(2, INPUT_PULLUP); pinMode(3, OUTPUT); } void loop(){ digitalWrite(3, digitalRead(2) == LOW); }');
    for (let t = 0; t < 60; t += 20) eng.step(20);
    expect(Math.abs(eng.result.parts.M1.speed!)).toBeLessThan(0.05);
    eng.pressed.add('SW1');
    for (let t = 0; t < 60; t += 20) eng.step(20);
    expect(eng.result.parts.M1.speed!).toBeGreaterThan(0.8);
    const findings = checkCircuit(eng.project, eng.board, eng.result, eng.burnt, true);
    expect(findings.filter((f) => f.severity !== 'info')).toEqual([]);
  });

  it('warns about a missing flyback diode and burns an LED with no resistor', () => {
    const parts = [part('R1', 'resistor', { ohms: 1000 }), part('Q1', 'npn'), part('M1', 'motor'), part('B1', 'battery'), part('LED1', 'led')];
    const wires = [
      w(P('5V'), T('R1', 'a')), w(T('R1', 'b'), T('Q1', 'b')), w(T('Q1', 'e'), P('GND1')),
      w(T('B1', 'p'), T('M1', 'a')), w(T('M1', 'b'), T('Q1', 'c')), w(T('B1', 'n'), P('GND1')),
      w(P('5V'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND2')),
    ];
    const eng = new StudioEngine(project(parts, wires), loadBoard(UNO));
    eng.start('void setup(){} void loop(){}');
    eng.step(20);
    const f = checkCircuit(eng.project, eng.board, eng.result, eng.burnt, true);
    expect(f.some((x) => x.part === 'M1' && /flyback/.test(x.message))).toBe(true);
    expect(f.some((x) => x.part === 'LED1' && /burnt/.test(x.message))).toBe(true);
    expect(eng.burnt.has('LED1')).toBe(true);
  });

  it('reads a DHT22 and a BME280 wired in the circuit', () => {
    const parts = [part('DHT1', 'dht22', { temp: 31 }), part('BME1', 'bme280')];
    const wires = [
      w(P('5V'), T('DHT1', 'vcc')), w(T('DHT1', 'gnd'), P('GND1')), w(T('DHT1', 'data'), P('D4')),
      w(P('3V3'), T('BME1', 'vcc')), w(T('BME1', 'gnd'), P('GND1')), w(T('BME1', 'sda'), P('A4')), w(T('BME1', 'scl'), P('A5')),
    ];
    const eng = new StudioEngine(project(parts, wires), loadBoard(UNO));
    eng.start(`#include <DHT.h>
DHT d(4, DHT22);
void setup(){ Serial.begin(9600); d.begin(); Wire.begin(); Wire.beginTransmission(0x76); Serial.println(Wire.endTransmission()); Serial.println(d.readTemperature()); }
void loop(){}`);
    eng.step(20);
    expect(eng.sim!.rt.serialOut).toBe('0\n31.00\n');
  });

  it('a BME280 on 5 V is destroyed', () => {
    const eng = new StudioEngine(project([part('BME1', 'bme280')], [w(P('5V'), T('BME1', 'vcc')), w(T('BME1', 'gnd'), P('GND1'))]), loadBoard(UNO));
    eng.start('void setup(){} void loop(){}');
    eng.step(20);
    expect(eng.burnt.has('BME1')).toBe(true);
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine';
import { TEMPLATES } from '../src/circuit/templates';

describe('Studio templates', () => {
  const boards: Board[] = readdirSync(join(__dirname, '../data/boards')).map((f) => JSON.parse(readFileSync(join(__dirname, '../data/boards', f), 'utf8')));
  for (const b of boards.filter((x) => x.language !== 'python')) {
    it(`every template builds, runs and passes the safety checks on the ${b.name}`, () => {
      for (const t of TEMPLATES) {
        const p = t.build(b);
        const eng = new StudioEngine(p, b);
        expect(eng.start(p.code), `${t.id} code`).toBeNull();
        for (let i = 0; i < 30; i++) eng.step(20);
        expect(eng.sim!.error, `${t.id} runtime`).toBeNull();
        const bad = checkCircuit(p, b, eng.result, eng.burnt, true).filter((f) => f.severity === 'error');
        expect(bad, `${t.id} on ${b.id}`).toEqual([]);
        expect(eng.unconnected().filter((u) => !u.part.startsWith('S') && !(u.part.startsWith('K') && ['no', 'nc'].includes(u.term))), `${t.id} loose ends`).toEqual([]);
      }
    });
  }
});

import { decodeProject, encodeProject } from '../src/circuit/project';

describe('sharing', () => {
  it('a project survives a share link round trip', async () => {
    const b = loadBoard(UNO);
    const p = TEMPLATES.find((t) => t.id === 'motor')!.build(b);
    const code = await encodeProject(p);
    expect(code.length).toBeLessThan(3000);
    const back = await decodeProject(code);
    expect(back).not.toBeNull();
    expect(back!.parts).toEqual(p.parts);
    expect(back!.wires).toEqual(p.wires);
    expect(back!.code).toBe(p.code);
    expect(back!.id).not.toBe(p.id);
    expect(await decodeProject('zgarbage!!')).toBeNull();
  });
});

import { switchBoard } from '../src/circuit/switchBoard';

describe('switching boards', () => {
  const boards: Board[] = readdirSync(join(__dirname, '../data/boards')).map((f) => JSON.parse(readFileSync(join(__dirname, '../data/boards', f), 'utf8')));
  const arduinoBoards = boards.filter((b) => b.language !== 'python');
  it('keeps every part and wire, and the circuit still works, between any two boards', { timeout: 120_000 }, () => {
    for (const from of arduinoBoards) {
      for (const t of TEMPLATES) {
        const p = t.build(from);
        for (const to of arduinoBoards) {
          if (to.id === from.id) continue;
          const r = switchBoard(p, from, to);
          expect(r.project.parts.length, `${t.id} ${from.id}→${to.id}`).toBe(p.parts.length);
          expect(r.dropped, `${t.id} ${from.id}→${to.id}`).toEqual([]);
          expect(r.project.wires.length).toBe(p.wires.length);
          // parts stay clear of the new board
          const tb = bodyBox(to);
          const right = tb.x + tb.width;
          for (const part of r.project.parts) expect(part.x, `${t.id} ${part.id} on ${to.id}`).toBeGreaterThan(right);
          // and the moved project still runs with no safety errors
          const eng = new StudioEngine(r.project, to);
          expect(eng.start(r.project.code), `${t.id} code on ${to.id}`).toBeNull();
          for (let i = 0; i < 10; i++) eng.step(20);
          const bad = checkCircuit(r.project, to, eng.result, eng.burnt, true).filter((f) => f.severity === 'error');
          expect(bad, `${t.id} ${from.id}→${to.id}`).toEqual([]);
        }
      }
    }
  });
  it('moves a PWM wire to a free PWM pin', () => {
    const esp = loadBoard(ESP32);
    const uno = loadBoard(UNO);
    const p = TEMPLATES.find((t) => t.id === 'led')!.build(esp);
    const r = switchBoard(p, esp, uno);
    const pinIds = r.project.wires.flatMap((w) => [w.a, w.b]).filter((x): x is { pin: string } => 'pin' in x).map((x) => x.pin);
    const pin = uno.pins.find((x) => pinIds.includes(x.id) && !x.functions.includes('gnd'))!;
    expect(pin.functions).toContain('pwm');
    // the code follows the wire
    expect(r.project.code).toContain(`const int LED_PIN = ${pin.code};`);
  });

  it('the blinking LED still blinks after moving from the ESP32 to the Blue Pill', () => {
    const esp = loadBoard(ESP32);
    const bp = loadBoard('stm32-blue-pill');
    const r = switchBoard(TEMPLATES.find((t) => t.id === 'led')!.build(esp), esp, bp);
    const eng = new StudioEngine(r.project, bp);
    eng.start(r.project.code);
    eng.step(100);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.3);
  });
});

describe('dimming with analogWrite()', () => {
  const led = (color = 'red', ohms = 220) => ({ parts: [part('R1', 'resistor', { ohms }), part('LED1', 'led', { color })], wires: [w(P('D9'), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))] });
  /** The circuit while analogWrite() has these values on these pins. */
  const at = (c: { parts: StudioPart[]; wires: StudioWire[] }, values: Record<string, number>) => run(c.parts, c.wires, Object.fromEntries(Object.entries(values).map(([pin, v]) => [pin, { mode: 'OUTPUT', level: v / 255 }])));

  it('an LED shines a little at small values, and gets brighter all the way', () => {
    for (const color of ['red', 'yellow', 'green', 'blue', 'white']) {
      const seen = [0, 1, 10, 25, 60, 128, 200, 255].map((v) => at(led(color), { D9: v }).parts.LED1.brightness!);
      expect(seen[0], color).toBeLessThan(0.001);
      expect(seen[2], color).toBeGreaterThan(0.1);
      seen.slice(1).forEach((b, i) => expect(b, `${color} ${i}`).toBeGreaterThan(seen[i] + 0.02));
    }
  });

  it('gets the full current for its share of the time', () => {
    const on = at(led(), { D9: 255 });
    const dim = at(led(), { D9: 51 });
    expect(dim.parts.LED1.i!).toBeCloseTo(on.parts.LED1.i! / 5, 6);
    expect(dim.parts.LED1.peak!).toBeCloseTo(on.parts.LED1.i!, 6);
    expect(dim.parts.R1.power!).toBeCloseTo(on.parts.R1.power! / 5, 6);
    // the current is the same everywhere in the loop
    expect(dim.pins.D9.i).toBeCloseTo(dim.parts.LED1.i!, 6);
    for (const i of Object.values(dim.wires)) expect(Math.abs(i)).toBeCloseTo(dim.parts.LED1.i!, 6);
  });

  it('an LED from 5V to the pin works the other way round: LOW is on', () => {
    const c = { parts: led().parts, wires: [w(P('5V'), T('R1', 'a')), w(T('R1', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('D9'))] };
    expect(at(c, { D9: 204 }).parts.LED1.i!).toBeCloseTo(at(c, { D9: 0 }).parts.LED1.i! / 5, 5);
  });

  it('mixes colours: a little green makes red orange', () => {
    const c = { parts: [part('RGB1', 'rgbmod')], wires: [w(P('D9'), T('RGB1', 'r')), w(P('D10'), T('RGB1', 'g')), w(P('D11'), T('RGB1', 'b')), w(T('RGB1', 'gnd'), P('GND1'))] };
    const [r, g, b] = at(c, { D9: 255, D10: 60, D11: 0 }).parts.RGB1.rgb!;
    expect(r).toBeCloseTo(1, 2);
    expect(g).toBeGreaterThan(0.4);
    expect(g).toBeLessThan(0.6);
    expect(b).toBeLessThan(0.01);
  });

  it('LEDs on their own pins do not change each other', () => {
    const pins = ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'];
    const c = { parts: pins.map((p) => part(`L${p}`, 'ledmod')), wires: pins.flatMap((p) => [w(P(p), T(`L${p}`, 'sig')), w(T(`L${p}`, 'gnd'), P('GND1'))]) };
    const all = at(c, Object.fromEntries(pins.map((p, i) => [p, 20 + 40 * i])));
    pins.forEach((p, i) => expect(all.parts[`L${p}`].i!, p).toBeCloseTo(at(c, { [p]: 20 + 40 * i }).parts[`L${p}`].i!, 7));
  });

  it('a transistor switches a motor fully on and off: the speed follows the value', () => {
    const parts = [part('R1', 'resistor', { ohms: 1000 }), part('Q1', 'npn'), part('M1', 'motor', { volts: 6 }), part('B1', 'battery', { volts: 6 }), part('D1', 'diode')];
    const wires = [
      w(P('D3'), T('R1', 'a')), w(T('R1', 'b'), T('Q1', 'b')), w(T('Q1', 'e'), P('GND1')), w(T('B1', 'n'), P('GND2')),
      w(T('B1', 'p'), T('M1', 'a')), w(T('M1', 'b'), T('Q1', 'c')), w(T('D1', 'k'), T('B1', 'p')), w(T('D1', 'a'), T('Q1', 'c')),
    ];
    const c = { parts, wires };
    const slow = at(c, { D3: 102 });
    expect(slow.parts.M1.speed!).toBeCloseTo(at(c, { D3: 255 }).parts.M1.speed! * 0.4, 3);
    expect(slow.parts.Q1.region).toBe('saturated');
    expect(slow.parts.Q1.power!).toBeLessThan(0.05);
    expect(checkCircuit({ ...newProject(UNO), parts, wires }, loadBoard(UNO), slow, new Set(), true).filter((f) => f.severity !== 'info')).toEqual([]);
  });

  it('a big capacitor makes one steady voltage of the pulses', () => {
    const c = (uf?: number) => ({
      parts: [part('R1', 'resistor', { ohms: 1000 }), part('R2', 'resistor', { ohms: 220 }), part('LED1', 'led'), ...(uf ? [part('C1', 'capacitor', { uf })] : [])],
      wires: [w(P('D9'), T('R1', 'a')), w(T('R1', 'b'), T('R2', 'a')), w(T('R2', 'b'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1')), w(T('R1', 'b'), P('A0')), ...(uf ? [w(T('R1', 'b'), T('C1', 'p')), w(T('C1', 'n'), P('GND1'))] : [])],
    });
    // 1.5 V is not enough for a red LED
    expect(at(c(100), { D9: 76 }).parts.LED1.brightness!).toBeLessThan(0.03);
    expect(at(c(100), { D9: 76 }).pins.A0.v).toBeCloseTo((5 * 76) / 255, 1);
    expect(at(c(), { D9: 76 }).parts.LED1.brightness!).toBeGreaterThan(0.2);
  });

  it('an LED without a resistor is in danger at every value, and burns out at half', () => {
    const c = { parts: [part('LED1', 'led')], wires: [w(P('D9'), T('LED1', 'a')), w(T('LED1', 'k'), P('GND1'))] };
    const found = (v: number) => {
      const eng = new StudioEngine({ ...newProject(UNO), ...c }, loadBoard(UNO));
      eng.start(`void setup() { analogWrite(9, ${v}); } void loop() {}`);
      eng.step(20);
      return checkCircuit(eng.project, eng.board, eng.result, eng.burnt, true).filter((f) => f.part === 'LED1').map((f) => f.message).join();
    };
    expect(found(10)).toMatch(/gets pulses of \d\d mA/);
    expect(found(128)).toMatch(/burnt out/);
  });
});

describe('easy modules', () => {
  const proj = (parts: StudioPart[], wires: StudioWire[]): StudioProject => ({ ...newProject(UNO), parts, wires });
  it('LED module lights from a pin with no extra resistor, safely', () => {
    const eng = new StudioEngine(proj([part('LED1', 'ledmod')], [w(P('D9'), T('LED1', 'sig')), w(T('LED1', 'gnd'), P('GND1'))]), loadBoard(UNO));
    eng.start('void setup(){ pinMode(9, OUTPUT); digitalWrite(9, HIGH); } void loop(){}');
    eng.step(20);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.8);
    expect(checkCircuit(eng.project, eng.board, eng.result, eng.burnt, true).filter((f) => f.severity !== 'info')).toEqual([]);
  });
  it('button module reads HIGH when pressed and drives a buzzer module', () => {
    const parts = [part('BTN1', 'btnmod'), part('BUZ1', 'buzzmod')];
    const wires = [
      w(P('5V'), T('BTN1', 'vcc')), w(T('BTN1', 'gnd'), P('GND1')), w(T('BTN1', 'out'), P('D2')),
      w(P('5V'), T('BUZ1', 'vcc')), w(T('BUZ1', 'gnd'), P('GND2')), w(T('BUZ1', 'sig'), P('D8')),
    ];
    const eng = new StudioEngine(proj(parts, wires), loadBoard(UNO));
    eng.start('void setup(){ pinMode(2, INPUT); pinMode(8, OUTPUT); } void loop(){ digitalWrite(8, digitalRead(2)); }');
    for (let i = 0; i < 3; i++) eng.step(20);
    expect(eng.result.parts.BUZ1.on).toBe(false);
    eng.pressed.add('BTN1');
    for (let i = 0; i < 3; i++) eng.step(20);
    expect(eng.result.parts.BUZ1.on).toBe(true);
  });
  it('distance sensor and OLED work with real library code', () => {
    const parts = [part('SONAR1', 'hcsr04', { cm: 37 }), part('OLED1', 'oled')];
    const wires = [
      w(P('5V'), T('SONAR1', 'vcc')), w(T('SONAR1', 'gnd'), P('GND1')), w(T('SONAR1', 'trig'), P('D9')), w(T('SONAR1', 'echo'), P('D10')),
      w(P('5V'), T('OLED1', 'vcc')), w(T('OLED1', 'gnd'), P('GND2')), w(T('OLED1', 'sda'), P('A4')), w(T('OLED1', 'scl'), P('A5')),
    ];
    const eng = new StudioEngine(proj(parts, wires), loadBoard(UNO));
    const err = eng.start(`#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
void setup() {
  Serial.begin(9600);
  pinMode(9, OUTPUT); pinMode(10, INPUT);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
}
void loop() {
  digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);
  long cm = pulseIn(10, HIGH) / 58;
  Serial.println(cm);
  display.clearDisplay();
  display.setTextSize(2);
  display.setTextColor(SSD1306_WHITE);
  display.setCursor(0, 0);
  display.print(cm);
  display.println(" cm");
  display.display();
  delay(200);
}`);
    expect(err).toBeNull();
    for (let i = 0; i < 20; i++) eng.step(20);
    expect(eng.sim!.error).toBeNull();
    expect(eng.sim!.rt.serialOut.split('\n')[0]).toBe('37');
    const screen = eng.oledScreen('OLED1')!;
    expect(screen.map((o) => (o.k === 'text' ? o.text : '')).join('')).toBe('37 cm');
  });
  it('relay module switches its contacts with IN HIGH', () => {
    const parts = [part('K1', 'relaymod'), part('B1', 'battery', { volts: 6 }), part('M1', 'motor')];
    const wires = [w(P('5V'), T('K1', 'vcc')), w(T('K1', 'gnd'), P('GND1')), w(P('D7'), T('K1', 'in')), w(T('B1', 'p'), T('K1', 'com')), w(T('K1', 'no'), T('M1', 'a')), w(T('M1', 'b'), T('B1', 'n'))];
    const eng = new StudioEngine(proj(parts, wires), loadBoard(UNO));
    eng.start('void setup(){ pinMode(7, OUTPUT); digitalWrite(7, HIGH); } void loop(){}');
    for (let i = 0; i < 3; i++) eng.step(20);
    expect(eng.result.parts.K1.on).toBe(true);
    expect(eng.result.parts.M1.speed!).toBeGreaterThan(0.8);
  });
});

import { LIBRARY } from '../src/circuit/library';

describe('more parts', () => {
  const proj = (parts: StudioPart[], wires: StudioWire[], board = UNO): StudioProject => ({ ...newProject(board), parts, wires });
  const run = (p: StudioProject, code: string, ms = 400, board = UNO) => {
    const eng = new StudioEngine(p, loadBoard(board));
    const err = eng.start(code);
    expect(err).toBeNull();
    for (let t = 0; t < ms; t += 20) eng.step(20);
    expect(eng.sim!.error).toBeNull();
    return eng;
  };

  it('every part solves on its own and every type is unique', () => {
    expect(new Set(LIBRARY.map((d) => d.type)).size).toBe(LIBRARY.length);
    for (const d of LIBRARY) {
      const eng = new StudioEngine(proj([part('X1', d.type)], []), loadBoard(UNO));
      eng.start('void setup(){} void loop(){}');
      eng.step(20);
      expect(eng.result.parts.X1, d.type).toBeDefined();
    }
  });

  it('LCD shows text from LiquidCrystal_I2C code', () => {
    const p = proj([part('LCD1', 'lcd1602')], [w(P('5V'), T('LCD1', 'vcc')), w(T('LCD1', 'gnd'), P('GND1')), w(P('A4'), T('LCD1', 'sda')), w(P('A5'), T('LCD1', 'scl'))]);
    const eng = run(p, `#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() { lcd.init(); lcd.backlight(); lcd.setCursor(0, 0); lcd.print("Hello!"); lcd.setCursor(0, 1); lcd.print(42); lcd.print(" C"); }
void loop() {}`);
    expect(eng.lcdScreen('LCD1')!.rows.map((r) => r.trimEnd())).toEqual(['Hello!', '42 C']);
  });

  it('NeoPixel ring lights in the colours the code sets', () => {
    const p = proj([part('PIX1', 'neopixel', { count: 8 })], [w(P('5V'), T('PIX1', 'vcc')), w(T('PIX1', 'gnd'), P('GND1')), w(P('D6'), T('PIX1', 'din'))]);
    const eng = run(p, `#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel ring(8, 6, NEO_GRB + NEO_KHZ800);
void setup() { ring.begin(); ring.setPixelColor(0, ring.Color(255, 0, 0)); ring.setPixelColor(1, 0, 0, 255); ring.show(); }
void loop() {}`);
    const c = eng.pixelColors('PIX1')!;
    expect(c[0]).toBe(0xff0000);
    expect(c[1]).toBe(0x0000ff);
    expect(c[2]).toBe(0);
  });

  it('7-segment display lights the segments the pins drive', () => {
    const segs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const wires = [w(T('SEG1', 'gnd'), P('GND1')), ...segs.map((s, i) => w(P(`D${i + 2}`), T('SEG1', s)))];
    const eng = run(proj([part('SEG1', 'seg7')], wires), 'void setup(){ for (int i = 2; i <= 8; i++) pinMode(i, OUTPUT); digitalWrite(3, HIGH); digitalWrite(4, HIGH); } void loop(){}');
    const lit = eng.result.parts.SEG1.segs!.map((x) => x > 0.5);
    expect(lit.slice(0, 7)).toEqual([false, true, true, false, false, false, false]); // "1"
  });

  it('joystick, PIR, TMP36 and NTC give the right readings', () => {
    const parts = [part('JOY1', 'joystick', { x: 1, y: 0.25 }), part('PIR1', 'pir', { motion: 'yes' }), part('TEMP1', 'tmp36', { temp: 30 }), part('NTC1', 'ntc', { temp: 25 }), part('R1', 'resistor', { ohms: 10000 })];
    const wires = [
      w(P('5V'), T('JOY1', 'vcc')), w(T('JOY1', 'gnd'), P('GND1')), w(T('JOY1', 'vrx'), P('A0')), w(T('JOY1', 'vry'), P('A1')),
      w(P('5V'), T('PIR1', 'vcc')), w(T('PIR1', 'gnd'), P('GND1')), w(T('PIR1', 'out'), P('D2')),
      w(P('5V'), T('TEMP1', 'vs')), w(T('TEMP1', 'gnd'), P('GND2')), w(T('TEMP1', 'vout'), P('A2')),
      w(P('5V'), T('NTC1', 'a')), w(T('NTC1', 'b'), P('A3')), w(P('A3'), T('R1', 'a')), w(T('R1', 'b'), P('GND2')),
    ];
    const eng = run(proj(parts, wires), `void setup(){ Serial.begin(9600); pinMode(2, INPUT); }
void loop(){ Serial.println(analogRead(A0)); Serial.println(analogRead(A1)); Serial.println(digitalRead(2)); Serial.println(analogRead(A2) * 5.0 / 1023 * 100 - 50); Serial.println(analogRead(A3)); delay(10000); }`);
    const [x, y, pir, temp, ntc] = eng.sim!.rt.serialOut.trim().split('\n').map(Number);
    expect(x).toBeGreaterThan(1010);
    expect(y).toBeGreaterThan(240);
    expect(y).toBeLessThan(270);
    expect(pir).toBe(1);
    expect(temp).toBeGreaterThan(29);
    expect(temp).toBeLessThan(31);
    expect(ntc).toBeGreaterThan(500);
    expect(ntc).toBeLessThan(525); // 10 kΩ against 10 kΩ = half
  });

  it('L298N drives two motors forwards and backwards from a battery', () => {
    const parts = [part('DRV1', 'l298n'), part('B1', 'battery', { volts: 12 }), part('M1', 'motor', { volts: 12 }), part('M2', 'motor', { volts: 12 })];
    const wires = [
      w(T('B1', 'p'), T('DRV1', 'vs')), w(T('B1', 'n'), T('DRV1', 'gnd')), w(T('DRV1', 'gnd'), P('GND1')),
      w(P('D4'), T('DRV1', 'in1')), w(P('D5'), T('DRV1', 'in2')), w(P('D6'), T('DRV1', 'in3')), w(P('D7'), T('DRV1', 'in4')),
      w(T('DRV1', 'out1'), T('M1', 'a')), w(T('DRV1', 'out2'), T('M1', 'b')), w(T('DRV1', 'out3'), T('M2', 'a')), w(T('DRV1', 'out4'), T('M2', 'b')),
    ];
    const eng = run(proj(parts, wires), 'void setup(){ for (int i = 4; i <= 7; i++) pinMode(i, OUTPUT); digitalWrite(4, HIGH); digitalWrite(7, HIGH); } void loop(){}');
    expect(eng.result.parts.M1.speed!).toBeGreaterThan(0.8);
    expect(eng.result.parts.M2.speed!).toBeLessThan(-0.8);
  });

  it('7805 turns 9 V into 5 V for an LED module', () => {
    const parts = [part('U1', 'reg7805'), part('B1', 'battery', { volts: 9 }), part('LED1', 'ledmod')];
    const wires = [w(T('B1', 'p'), T('U1', 'in')), w(T('B1', 'n'), T('U1', 'gnd')), w(T('U1', 'out'), T('LED1', 'sig')), w(T('LED1', 'gnd'), T('U1', 'gnd'))];
    const eng = new StudioEngine(proj(parts, wires), loadBoard(UNO));
    eng.step(20);
    expect(eng.result.termV({ part: 'U1', term: 'out' }) - eng.result.termV({ part: 'U1', term: 'gnd' })).toBeCloseTo(5, 0);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.8);
  });
});

import { PART_CODE } from '../src/circuit/partDocs';
import { compileSketch } from '../src/sim/compile';
import { simProfile } from '../src/sim/profile';

describe('Parts page examples', () => {
  it('every example sketch compiles for the Uno', () => {
    for (const [type, code] of Object.entries(PART_CODE)) {
      expect(() => compileSketch(code, simProfile(loadBoard(UNO))), type).not.toThrow();
    }
  });
});

import { PART_WIRING } from '../src/circuit/partDocs';
import { defaultProps as dp } from '../src/circuit/library';

describe('Parts page "Try it"', () => {
  it('every wired example runs on the Uno without errors', () => {
    for (const [type, wiring] of Object.entries(PART_WIRING)) {
      const parts = [{ id: 'X1', type, x: 0, y: 0, rot: 0 as const, props: dp(type) }];
      const wires = Object.entries(wiring).map(([term, pin], i) => ({ id: `w${i}`, a: { pin }, b: { part: 'X1', term }, color: '#000' }));
      const code = PART_CODE[type].replace(/\bA0\b/g, 'A0');
      const eng = new StudioEngine({ ...newProject(UNO), parts, wires }, loadBoard(UNO));
      expect(eng.start(code), type).toBeNull();
      for (let t = 0; t < 300; t += 20) eng.step(20);
      expect(eng.sim!.error, type).toBeNull();
      expect(checkCircuit(eng.project, eng.board, eng.result, eng.burnt, true).filter((f) => f.severity === 'error'), type).toEqual([]);
    }
  });
});

import { wireHint } from '../src/circuit/partDocs';

describe('Parts page "How to wire it"', () => {
  it('has a place for every pin of every part', () => {
    const parts = LIBRARY.filter((d) => d.type !== 'breadboard');
    expect(parts.flatMap((d) => d.terminals.filter((t) => !wireHint(d.type, t.id)).map((t) => `${d.type}.${t.id}`))).toEqual([]);
  });

  it('says the same as the wired example', () => {
    for (const [type, wiring] of Object.entries(PART_WIRING)) {
      for (const [term, pin] of Object.entries(wiring)) {
        expect(wireHint(type, term), `${type}.${term} is on ${pin}`).toMatch(pin.startsWith('GND') ? /GND/ : /^[DA]\d|^SD|^SC/.test(pin) ? /pin/ : /5V|3V3|supply/);
      }
    }
  });

  it('never sends a motor, a coil or a supply straight to a pin, and an LED only through a resistor', () => {
    const power = [['motor', 'a'], ['motor', 'b'], ['pump', 'a'], ['npn', 'c'], ['npn', 'e'], ['pnp', 'e'], ['nmos', 'd'], ['relay', 'c1'], ['relay', 'c2'], ['reg7805', 'in'], ['reg7805', 'out'], ['l298n', 'vs']];
    for (const [type, term] of power) expect(wireHint(type, term), `${type}.${term}`).not.toMatch(/^an? (digital|analog|PWM) pin/);
    for (const [type, term] of [['led', 'a'], ['rgbled', 'r'], ['rgbled', 'g'], ['rgbled', 'b'], ['npn', 'b']]) expect(wireHint(type, term), `${type}.${term}`).toContain('resistor');
  });
});

describe('"Try it" on every board', () => {
  const all: Board[] = readdirSync(join(__dirname, '../data/boards')).map((f) => JSON.parse(readFileSync(join(__dirname, '../data/boards', f), 'utf8'))).filter((b: Board) => b.language !== 'python');
  const uno = loadBoard(UNO);
  for (const to of all) {
    it(to.name, () => {
      for (const [type, wiring] of Object.entries(PART_WIRING)) {
        let p: StudioProject = { ...newProject(UNO), parts: [{ id: 'X1', type, x: 900, y: 100, rot: 0, props: dp(type) }], wires: Object.entries(wiring).map(([term, pin], i) => ({ id: `w${i}`, a: { pin }, b: { part: 'X1', term }, color: '#000' })), code: PART_CODE[type] };
        let dropped: string[] = [];
        if (to.id !== UNO) ({ project: p, dropped } = switchBoard(p, uno, to));
        if (dropped.length) continue; // the board lacks a pin this part needs (e.g. a second analog input): Try it says so
        const eng = new StudioEngine(p, to);
        expect(eng.start(p.code), `${type} compile`).toBeNull();
        for (let t = 0; t < 200; t += 20) eng.step(20);
        expect(eng.sim!.error, `${type} runtime`).toBeNull();
        expect(checkCircuit(p, to, eng.result, eng.burnt, true).filter((f) => f.severity !== 'info').map((f) => f.message), type).toEqual([]);
      }
    });
  }
});

import { autoWirePart, canAutoWire } from '../src/circuit/autowire';

describe('"Wire it for me"', () => {
  const all: Board[] = readdirSync(join(__dirname, '../data/boards')).map((f) => JSON.parse(readFileSync(join(__dirname, '../data/boards', f), 'utf8'))).filter((b: Board) => b.language !== 'python');
  it('wires every module safely on every board, two at a time without sharing pins', () => {
    const types = LIBRARY.filter((d) => canAutoWire(d.type)).map((d) => d.type);
    for (const b of all) {
      for (let i = 0; i < types.length; i++) {
        const t1 = types[i];
        const t2 = types[(i + 3) % types.length];
        let p: StudioProject = { ...newProject(b.id), parts: [part('A1', t1), part('B1', t2)] };
        p = autoWirePart(p, b, 'A1').project;
        p = autoWirePart(p, b, 'B1').project;
        const signalPins = p.wires.flatMap((w) => [w.a, w.b]).filter((r): r is { pin: string } => 'pin' in r).map((r) => r.pin).filter((id) => !b.pins.find((x) => x.id === id)!.functions.some((f) => f === 'gnd' || f.startsWith('power')));
        // a pin is shared only when both parts sit on the I2C bus
        const shared = signalPins.filter((x, j) => signalPins.indexOf(x) !== j && !b.pins.find((y) => y.id === x)!.functions.some((f) => f.startsWith('i2c')));
        expect(shared, `${t1}+${t2} on ${b.id}`).toEqual([]);
        const eng = new StudioEngine(p, b);
        eng.start('void setup(){} void loop(){}');
        eng.step(20);
        const errs = checkCircuit(p, b, eng.result, eng.burnt, true).filter((f) => f.severity === 'error');
        expect(errs.map((f) => f.message), `${t1}+${t2} on ${b.id}`).toEqual([]);
      }
    }
  });
});
