// A sketch, also one from a shared link, may never freeze or crash the page (or the Claude connector).
import { describe, expect, it } from 'vitest';
import { StudioEngine } from '../src/circuit/engine';
import { newProject } from '../src/circuit/project';
import { compileSketch } from '../src/sim/compile';
import { simProfile } from '../src/sim/profile';
import { loadBoard, UNO } from './helpers';

const compile = (code: string, board = UNO) => compileSketch(code, simProfile(loadBoard(board)));
const sketch = (setup: string, globals = '', loop = '') => `${globals}\nvoid setup() { Serial.begin(9600); ${setup} }\nvoid loop() { ${loop} }`;
/** Runs a sketch and returns what it printed, or the error it stopped with. */
function run(code: string, ms = 300, board = UNO) {
  const eng = new StudioEngine(newProject(board), loadBoard(board));
  const err = eng.start(code);
  if (err) return `error: ${err.message}`;
  for (let t = 0; t < ms; t += 20) eng.step(20);
  return eng.sim!.error ? `error: ${eng.sim!.error.message}` : eng.sim!.rt.serialOut;
}
const quick = (fn: () => unknown, ms = 1500) => {
  const t0 = performance.now();
  try {
    fn();
  } catch {
    // an error message is fine, waiting is not
  }
  expect(performance.now() - t0).toBeLessThan(ms);
};

describe('sketches cannot freeze the page', () => {
  const LCD = '#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);';
  const nest = (open: string, inner: string, close: string, n: number) => open.repeat(n) + inner + close.repeat(n);

  it.each([
    ['calls inside calls', sketch(`${nest('lcd.print(', '1', ')', 100)};`, LCD)],
    ['isinf inside isinf', sketch(`${nest('isinf(', '1', ')', 100)};`)],
    ['array elements inside array elements', sketch(`int x = ${nest('a[', '0', ']', 100)};`, 'int a[4];')],
    ['rows inside rows', sketch(`int x = ${nest('m[', '0', '][0]', 100)};`, 'int m[4][4];')],
    ['thousands of brackets', sketch(`int x = ${nest('(', '1', ')', 5000)};`)],
    ['thousands of blocks', sketch(nest('{', '', '}', 5000))],
    ['thousands of signs', sketch(`int x = ${'- '.repeat(5000)}1;`)],
    ['#defines that multiply', `#define A ${'1+'.repeat(5000)}1\n${sketch(`long x = ${'A+'.repeat(3000)}1;`)}`],
  ])('%s', (_, code) => quick(() => compile(code)));

  it('a normal amount of nesting still works', () => {
    expect(run(sketch(`Serial.print(${nest('(', '7', ')', 60)});`))).toBe('7');
    expect(run(sketch('Serial.print(max(1, max(2, max(3, max(4, 5)))));'))).toBe('5');
  });
});

describe('sketches cannot use up all memory', () => {
  it('arrays must fit into the board, with a message that explains it', () => {
    expect(run(sketch('', 'long a[400000000];'))).toMatch(/Not enough memory: this array needs 1525\.9 MB, but the Arduino Uno R3 has 2 KB of RAM/);
    expect(run(sketch('', 'int m[100000][100000];'))).toMatch(/Not enough memory/);
    expect(run(sketch('int big[5000]; big[0] = 1;'))).toMatch(/Not enough memory/);
    expect(run(sketch('', 'int a[600];\nint b[600];'))).toMatch(/your arrays need 2\.3 KB/);
    expect(run(sketch('', '#include <Servo.h>\nServo s[1000000];'))).toMatch(/at most 64 Servo/);
  });

  it('arrays that fit are fine', () => {
    expect(run(sketch('a[899] = 5; Serial.print(a[899]);', 'int a[900];'))).toBe('5');
    // boards with more memory allow more
    expect(run(sketch('a[4999] = 5; Serial.print(a[4999]);', 'int a[5000];'), 300, 'esp32-devkit-v1')).toBe('5');
  });

  it('text that doubles forever stops with a message', () => {
    expect(run(sketch('', 'String s = "abcdefgh";', 's += s;'))).toMatch(/This text got too long/);
  });

  it('displays with impossible sizes and screens that are never cleared stay small', () => {
    expect(run(sketch('lcd.init(); Serial.print("ok");', '#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 30000, 30000);'))).toBe('ok');
    const oled = '#include <Wire.h>\n#include <Adafruit_GFX.h>\n#include <Adafruit_SSD1306.h>\nAdafruit_SSD1306 d(128, 64, &Wire, -1);';
    const eng = new StudioEngine(newProject(UNO), loadBoard(UNO));
    expect(eng.start(sketch('d.begin(SSD1306_SWITCHCAPVCC, 0x3C);', oled, 'd.drawPixel(1, 1, 1);'))).toBeNull();
    for (let t = 0; t < 2000; t += 20) eng.step(20);
    expect(eng.sim!.rt.oleds[0].pending.length).toBeGreaterThan(0);
    expect(eng.sim!.rt.oleds[0].pending.length).toBeLessThanOrEqual(5000);
  });

  it('the TM1637 library only writes its 4 digits', () => {
    expect(run(sketch('d.showNumberDec(12, false, 2000000000, 0); Serial.print("ok");', '#include <TM1637Display.h>\nTM1637Display d(2, 3);'), 300, 'esp32-devkit-v1')).toBe('ok');
  });
});

describe('small mistakes found on the way', () => {
  const M = 'int m[3][2] = {{1, 2}, {3, 4}, {5, 6}};';
  it('i++ inside a row index counts once', () => {
    expect(run(sketch('int i = 0; int x = m[i++][1]; Serial.print(x); Serial.print(i);', M))).toBe('21');
    expect(run(sketch('int i = 0; m[i++][1] = 9; Serial.print(m[0][1]); Serial.print(i);', M))).toBe('91');
    expect(run(sketch('int i = 1; m[i++][0] += 10; Serial.print(m[1][0]); Serial.print(i);', M))).toBe('132');
    expect(run(sketch('int i = 0; int y = m[i++][0]++; Serial.print(y); Serial.print(m[0][0]); Serial.print(i);', M))).toBe('121');
  });
  it('names every JavaScript object has are not treated as known', () => {
    expect(run(sketch('int x = constructor;'))).toMatch(/"constructor" is not declared/);
    expect(run(sketch('int x = toString(5);'))).toMatch(/"toString\(\)" is not declared/);
    expect(run(sketch('int valueOf = 3; Serial.print(valueOf);'))).toBe('3');
  });
});
