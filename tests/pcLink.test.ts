// The PC link: the board in CircuitNest talks to a program on the learner's PC, like a real board on a USB cable.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StudioEngine } from '../src/circuit/engine';
import { newProject } from '../src/circuit/project';
import { attachBoard, deliver, detachBoard, disconnectPc, getPcLink, linkWith, type Transport } from '../src/sim/pcLink';
import { loadBoard, UNO } from './helpers';

const ECHO = `void setup() {
  Serial.begin(9600);
  Serial.println("Hello PC");
}
void loop() {
  if (Serial.available()) {
    String text = Serial.readStringUntil('\\n');
    Serial.print("Got: ");
    Serial.println(text);
  }
}`;

/** A pretend program on the PC: remembers what the board sent it. */
function fakePc() {
  const sent: string[] = [];
  const t: Transport = { send: (x) => void sent.push(x), close: () => undefined };
  return { sent, t };
}
function startBoard(code = ECHO) {
  const eng = new StudioEngine(newProject(UNO), loadBoard(UNO));
  expect(eng.start(code)).toBeNull();
  attachBoard(eng.sim!.rt);
  return eng;
}
const runFor = (eng: StudioEngine, ms: number) => {
  for (let t = 0; t < ms; t += 20) eng.step(20);
  expect(eng.sim!.error).toBeNull();
};
const bytes = (s: string) => new TextEncoder().encode(s);

describe('PC link', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    detachBoard();
    disconnectPc();
    vi.useRealTimers();
  });

  it('the PC gets every line the sketch prints, and the sketch reads what the PC sends', () => {
    const pc = fakePc();
    linkWith(pc.t);
    const eng = startBoard();
    runFor(eng, 100);
    expect(pc.sent).toEqual(['Hello PC\n']);
    deliver(bytes('Now playing: Song A\n'), 'Now playing: Song A\n');
    runFor(eng, 100);
    expect(pc.sent).toEqual(['Hello PC\n', 'Got: Now playing: Song A\n']);
    // the Serial Monitor shows the same as on a real board
    expect(eng.sim!.rt.serialOut).toContain('Got: Now playing: Song A');
    vi.advanceTimersByTime(300);
    expect(getPcLink()).toMatchObject({ status: 'on', toPc: 2, fromPc: 1, lastFromPc: 'Now playing: Song A' });
  });

  it('text from the PC arrives as UTF-8 bytes, like on a real serial port', () => {
    linkWith(fakePc().t);
    const eng = startBoard('void setup() { Serial.begin(9600); } void loop() {}');
    deliver(bytes('é\n'), 'é');
    expect(eng.sim!.rt.serialIn).toEqual([0xc3, 0xa9, 10]);
  });

  it('a line without its end is sent after a moment', () => {
    const pc = fakePc();
    linkWith(pc.t);
    const eng = startBoard('void setup() { Serial.begin(9600); Serial.print("Temp: 21"); } void loop() {}');
    runFor(eng, 40);
    expect(pc.sent).toEqual([]);
    vi.advanceTimersByTime(300);
    expect(pc.sent).toEqual(['Temp: 21']);
  });

  it('a COM port gets the plain stream', () => {
    const pc = fakePc();
    linkWith(pc.t, 'serial');
    const eng = startBoard('void setup() { Serial.begin(9600); Serial.print("A"); Serial.print("B"); Serial.write(10); } void loop() {}');
    runFor(eng, 40);
    vi.advanceTimersByTime(20);
    expect(pc.sent.join('')).toBe('AB\n');
  });

  it('text from the PC while the board is off is lost, and counted', () => {
    linkWith(fakePc().t);
    deliver(bytes('hello\n'), 'hello');
    vi.advanceTimersByTime(300);
    expect(getPcLink().dropped).toBe(1);
  });

  it('nothing goes to the PC after the sketch stops or the link is closed', () => {
    const pc = fakePc();
    linkWith(pc.t);
    const eng = startBoard('void setup() { Serial.begin(9600); } void loop() { Serial.println("tick"); delay(100); }');
    runFor(eng, 250);
    const n = pc.sent.length;
    expect(n).toBeGreaterThan(1);
    detachBoard();
    runFor(eng, 300);
    expect(pc.sent.length).toBe(n);
    disconnectPc();
    expect(getPcLink().status).toBe('off');
  });
});
