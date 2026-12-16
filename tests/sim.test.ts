import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { autoWire, generateSketch, type Board } from '../src/engine';
import { Simulation, SimError } from '../src/sim';
import { loadBoard, place, ESP32, MEGA, PICO, UNO } from './helpers';

const run = (src: string, boardId = UNO, parts = [] as ReturnType<typeof place>[], wiring = [] as { part: string; partPin: string; pin: string }[]) => new Simulation(src, loadBoard(boardId), parts, wiring);

const BLINK = `
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}
void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`;

describe('simulator: basics', () => {
  it('blinks the built-in LED with the right timing', () => {
    const sim = run(BLINK);
    sim.runFor(250);
    expect(sim.rt.level('D13')).toBe(1);
    sim.runFor(500);
    expect(sim.rt.level('D13')).toBe(0);
    sim.runFor(500);
    expect(sim.rt.level('D13')).toBe(1);
    expect(sim.status).toBe('running');
  });

  it('prints to the Serial Monitor, with Arduino number formatting', () => {
    const sim = run(`
void setup() {
  Serial.begin(9600);
  Serial.println("Hello");
  Serial.println(3.14159);
  Serial.println(255, HEX);
  Serial.print('A');
  Serial.println(7 / 2);
  Serial.println(7.0 / 2);
  String s = "Count: " + String(42);
  Serial.println(s);
}
void loop() {}`);
    sim.runFor(10);
    expect(sim.rt.serialOut).toBe('Hello\n3.14\nFF\nA3\n3.50\nCount: 42\n');
  });

  it('warns when printing before Serial.begin', () => {
    const sim = run(`void setup() { Serial.println("hi"); } void loop() {}`);
    sim.runFor(10);
    expect(sim.rt.serialOut).toBe('');
    expect(sim.rt.notes[0].message).toMatch(/Serial.begin/);
  });

  it('wraps a 16-bit int like a real Uno, but not on the ESP32', () => {
    const src = `void setup() { Serial.begin(9600); int x = 32767; x++; Serial.println(x); long y = 40000; Serial.println(y); } void loop() {}`;
    const uno = run(src);
    uno.runFor(5);
    expect(uno.rt.serialOut).toBe('-32768\n40000\n');
    const esp = run(src, ESP32);
    esp.runFor(5);
    expect(esp.rt.serialOut).toBe('32768\n40000\n');
  });

  it('runs functions, arrays, for loops, switch and static locals', () => {
    const sim = run(`
int leds[] = {2, 3, 4};
const int N = sizeof(leds) / sizeof(leds[0]);
int twice(int v) { return v * 2; }
int counter() { static int c = 0; c++; return c; }
void setup() {
  Serial.begin(9600);
  int sum = 0;
  for (int i = 0; i < N; i++) sum += twice(leds[i]);
  Serial.println(sum);
  switch (sum) { case 18: Serial.println("ok"); break; default: Serial.println("bad"); }
  counter(); counter();
  Serial.println(counter());
  Serial.println(map(512, 0, 1023, 0, 255));
}
void loop() {}`);
    sim.runFor(5);
    expect(sim.status).toBe('running');
    expect(sim.rt.serialOut).toBe('18\nok\n3\n127\n');
  });

  it('keeps millis() moving in a loop without delay', () => {
    const sim = run(`
unsigned long last = 0;
int ticks = 0;
void setup() { Serial.begin(9600); }
void loop() {
  if (millis() - last >= 100) { last = millis(); ticks++; Serial.println(ticks); }
}`);
    sim.runFor(1000);
    const lines = sim.rt.serialOut.trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(8);
    expect(lines.length).toBeLessThanOrEqual(11);
  });
});

describe('simulator: circuit', () => {
  it('reads a pressed button through INPUT_PULLUP', () => {
    const parts = [place('button'), place('led')];
    const wiring = [
      { part: 'BTN1', partPin: 'signal', pin: 'D2' },
      { part: 'BTN1', partPin: 'gnd', pin: 'GND1' },
      { part: 'LED1', partPin: 'anode', pin: 'D9' },
      { part: 'LED1', partPin: 'cathode', pin: 'GND2' },
    ];
    const sim = run(`
void setup() { pinMode(2, INPUT_PULLUP); pinMode(9, OUTPUT); }
void loop() { digitalWrite(9, digitalRead(2) == LOW ? HIGH : LOW); }`, UNO, parts, wiring);
    sim.runFor(50);
    expect(sim.rt.partState(parts[1]).level).toBe(0);
    sim.rt.pressed.add('BTN1');
    sim.runFor(50);
    expect(sim.rt.partState(parts[1]).level).toBe(1);
  });

  it('reads a knob and dims an LED with PWM', () => {
    const parts = [place('potentiometer'), place('led')];
    const wiring = [
      { part: 'POT1', partPin: 'wiper', pin: 'A0' },
      { part: 'LED1', partPin: 'anode', pin: 'D9' },
      { part: 'LED1', partPin: 'cathode', pin: 'GND1' },
    ];
    const sim = run(`void setup() {} void loop() { analogWrite(9, analogRead(A0) / 4); }`, UNO, parts, wiring);
    sim.rt.knob.set('POT1', 0.25);
    sim.runFor(20);
    expect(sim.rt.partState(parts[1]).level).toBeCloseTo(63 / 255, 2);
  });

  it('moves a servo', () => {
    const parts = [place('servo')];
    const wiring = [{ part: 'SERVO1', partPin: 'signal', pin: 'D9' }];
    const sim = run(`#include <Servo.h>
Servo s;
void setup() { s.attach(9); }
void loop() { s.write(0); delay(1000); s.write(180); delay(1000); }`, UNO, parts, wiring);
    sim.runFor(500);
    expect(sim.rt.partState(parts[0]).angle).toBe(0);
    sim.runFor(1000);
    expect(sim.rt.partState(parts[0]).angle).toBe(180);
  });
});

describe('simulator: friendly errors', () => {
  const err = (src: string) => {
    try {
      run(src);
    } catch (e) {
      return e as SimError;
    }
    throw new Error('expected an error');
  };
  it('points at a missing semicolon', () => {
    const e = err(`void setup() {\n  pinMode(13, OUTPUT)\n}\nvoid loop() {}`);
    expect(e.line).toBe(2);
    expect(e.message).toMatch(/semicolon/);
  });
  it('suggests the right spelling', () => {
    const e = err(`void setup() { pinmode(13, OUTPUT); } void loop() {}`);
    expect(e.message).toMatch(/pinMode/);
  });
  it('catches "=" in a condition', () => {
    const e = err(`int x; void setup() { if (x = 5) {} } void loop() {}`);
    expect(e.message).toMatch(/==/);
  });
  it('needs setup and loop', () => {
    expect(err(`void setup() {}`).message).toMatch(/loop/);
  });
  it('names unsupported libraries', () => {
    expect(err(`#include <FastLED.h>\nvoid setup() {} void loop() {}`).message).toMatch(/FastLED/);
  });
  it('reports runtime errors with a line', () => {
    const sim = run(`int a[3];\nvoid setup() {\n  a[5] = 1;\n}\nvoid loop() {}`);
    sim.runFor(5);
    expect(sim.status).toBe('error');
    expect(sim.error!.line).toBe(3);
    expect(sim.error!.message).toMatch(/out of range/);
  });
  it('rejects pins the board does not have', () => {
    const sim = run(`void setup() { pinMode(70, OUTPUT); } void loop() {}`);
    sim.runFor(5);
    expect(sim.error!.message).toMatch(/does not exist/);
  });
});

describe('simulator: generated starter code runs on every Arduino board', () => {
  const dir = join(__dirname, '../data/boards');
  const boards: Board[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
  for (const b of boards.filter((x) => x.language !== 'python')) {
    it(b.id, () => {
      const parts = [place('led'), place('button'), place('buzzer'), place('servo'), place('dht22'), place('bme280')];
      const wiring = autoWire(b, parts, []);
      const src = generateSketch(b, parts, wiring);
      const sim = new Simulation(src, b, parts, wiring);
      sim.runFor(3000);
      expect(sim.error).toBeNull();
      expect(sim.status).toBe('running');
      expect(sim.rt.serialOut).toMatch(/BME1 found at 0x76/);
      expect(sim.rt.serialOut).toMatch(/DHT1: 22\.50 C/);
    });
  }
  it('also runs on the Mega and Pico boards by name', () => {
    expect(loadBoard(MEGA).name).toMatch(/Mega/);
    expect(loadBoard(PICO).name).toMatch(/Pico/);
  });
});
