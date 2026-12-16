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
  it('keeps every part and wire, and the circuit still works, between any two boards', () => {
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
