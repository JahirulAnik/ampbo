// The clock of a running sketch keeps time with the real one, also when loop() never waits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudioEngine } from '../src/circuit/engine';
import { newProject } from '../src/circuit/project';
import { loadBoard, UNO } from './helpers';

function start(code: string) {
  const eng = new StudioEngine(newProject(UNO), loadBoard(UNO));
  expect(eng.start(code)).toBeNull();
  return eng;
}
/** Runs `ms` of real time as the page does: one step for every picture. */
function watch(eng: StudioEngine, ms: number, fps = 60, speed = 1) {
  const pictures = Math.round((ms * fps) / 1000);
  for (let i = 0; i < pictures; i++) eng.step((1000 / fps) * speed);
  expect(eng.sim!.error).toBeNull();
  return eng.sim!.rt;
}
/** What the computer's own clock shows. It stands still, so these tests do not depend on how busy the computer is. */
let computer = 0;
beforeEach(() => {
  computer = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => computer);
});
afterEach(() => vi.restoreAllMocks());

const SKETCHES = {
  'an empty loop()': 'void setup() {} void loop() {}',
  'a loop() that works all the time': 'int n = 0; void setup() {} void loop() { for (int i = 0; i < 50; i++) n += analogRead(A0); }',
  'a loop() with delay()': 'void setup() {} void loop() { delay(7); }',
  'while (true) in setup()': 'void setup() { while (true) { } } void loop() {}',
};

describe('the clock of a sketch', () => {
  it.each(Object.entries(SKETCHES))('is right with %s', (_, code) => {
    for (const [fps, speed] of [[60, 1], [144, 1], [60, 0.25], [60, 4], [10, 1]]) {
      expect(watch(start(code), 2000, fps, speed).now, `${fps} pictures a second at ${speed}× speed`).toBeCloseTo(2000 * speed, 3);
    }
  });

  it('a stopwatch without delay() counts real seconds', () => {
    const rt = watch(start(`unsigned long last = 0; int seconds = 0;
void setup() { Serial.begin(9600); }
void loop() { if (millis() - last >= 1000) { last = millis(); seconds++; Serial.println(seconds); } }`), 30_500);
    expect(rt.serialOut.trim().split('\n').pop()).toBe('30');
  });

  it.each([5, 10, 100])('a beat every %i ms is on time', (every) => {
    const rt = watch(start(`unsigned long last = 0; long beats = 0;
void setup() { Serial.begin(9600); }
void loop() { if (millis() - last >= ${every}) { last = millis(); beats++; } if (millis() >= 5000) { Serial.print(beats); while (true) delay(100); } }`), 5200);
    expect(Math.abs(Number(rt.serialOut) - 5000 / every)).toBeLessThan((5000 / every) * 0.03);
  });

  it('catches up when the computer was busy for a moment', () => {
    const eng = start(SKETCHES['an empty loop()']);
    watch(eng, 500);
    vi.spyOn(performance, 'now').mockImplementation(() => (computer += 5)); // everything takes very long
    expect(watch(eng, 50).now).toBeLessThan(540);
    vi.spyOn(performance, 'now').mockImplementation(() => computer);
    expect(watch(eng, 450).now).toBeCloseTo(1000, 3);
  });

  it('runs slower on a computer that is always too slow, and does not race afterwards', () => {
    const eng = start(SKETCHES['an empty loop()']);
    vi.spyOn(performance, 'now').mockImplementation(() => (computer += 5));
    const slow = watch(eng, 2000).now;
    expect(slow).toBeLessThan(1000);
    vi.spyOn(performance, 'now').mockImplementation(() => computer);
    expect(watch(eng, 1000).now - slow).toBeLessThan(1101);
  });

  it('an interrupt function that waits does not make it faster, and it never goes back', () => {
    const eng = start(`unsigned long before = 0;
void slow() { delayMicroseconds(9000); }
void setup() { Serial.begin(9600); pinMode(3, OUTPUT); attachInterrupt(digitalPinToInterrupt(3), slow, RISING); }
void loop() { digitalWrite(3, HIGH); digitalWrite(3, LOW); delay(1); if (millis() < before) Serial.print("back"); before = millis(); }`);
    let last = 0;
    for (let i = 0; i < 125; i++) {
      const { now } = watch(eng, 16, 62.5);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(last).toBeGreaterThan(1980);
    expect(last).toBeLessThan(2020);
    expect(eng.sim!.rt.serialOut).toBe('');
  });
});
