// Parts for bigger projects and the two newer boards: each runs real library code in the simulator.
import { describe, expect, it } from 'vitest';
import { StudioEngine } from '../src/circuit/engine';
import { defaultProps } from '../src/circuit/library';
import { newProject, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../src/circuit/project';
import { checkCircuit } from '../src/circuit/checks';
import { compileSketch } from '../src/sim/compile';
import { simProfile } from '../src/sim/profile';
import { loadBoard, UNO } from './helpers';

let wid = 0;
const part = (id: string, type: string, props: Record<string, number | string> = {}): StudioPart => ({ id, type, x: 0, y: 0, rot: 0, props: { ...defaultProps(type), ...props } });
const w = (a: TermRef, b: TermRef): StudioWire => ({ id: `w${wid++}`, a, b, color: '#000' });
const T = (p: string, t: string): TermRef => ({ part: p, term: t });
const P = (pin: string): TermRef => ({ pin });
const proj = (parts: StudioPart[], wires: StudioWire[], board = UNO): StudioProject => ({ ...newProject(board), parts, wires });

function start(p: StudioProject, code: string, board = UNO) {
  const eng = new StudioEngine(p, loadBoard(board));
  const err = eng.start(code);
  expect(err).toBeNull();
  return eng;
}
const runFor = (eng: StudioEngine, ms: number) => {
  for (let t = 0; t < ms; t += 20) eng.step(20);
  expect(eng.sim!.error).toBeNull();
};
const serialLines = (eng: StudioEngine) => eng.sim!.rt.serialOut.trim().split('\n');

describe('keypad', () => {
  const code = `#include <Keypad.h>
const byte ROWS = 4;
const byte COLS = 4;
char keys[ROWS][COLS] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rowPins[ROWS] = {9, 8, 7, 6};
byte colPins[COLS] = {5, 4, 3, 2};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);
void setup() { Serial.begin(9600); }
void loop() {
  char key = keypad.getKey();
  if (key) Serial.println(key);
}`;
  const wires = ['D9', 'D8', 'D7', 'D6'].map((pin, i) => w(P(pin), T('KEY1', `r${i + 1}`))).concat(['D5', 'D4', 'D3', 'D2'].map((pin, i) => w(P(pin), T('KEY1', `c${i + 1}`))));

  it('reports each key once while it is held', () => {
    const eng = start(proj([part('KEY1', 'keypad')], wires), code);
    runFor(eng, 60);
    eng.pressed.add('KEY1:11'); // row 2, column 2: "5"
    runFor(eng, 100);
    eng.pressed.clear();
    runFor(eng, 60);
    eng.pressed.add('KEY1:32'); // "#"
    runFor(eng, 60);
    expect(serialLines(eng)).toEqual(['5', '#']);
  });

  it('never misses a quick click, even one that goes down and up between two frames', () => {
    const eng = start(proj([part('KEY1', 'keypad')], wires), code);
    runFor(eng, 60);
    for (const key of ['KEY1:11', 'KEY1:23', 'KEY1:30']) {
      eng.press(key);
      eng.release(key); // the click is over before the next frame
      runFor(eng, 200);
    }
    expect(serialLines(eng)).toEqual(['5', 'C', '*']);
    expect(eng.pressed.size).toBe(0);
  });

  it('joins the row and column wires of a held key', () => {
    const eng = start(proj([part('KEY1', 'keypad')], wires), 'void setup(){ pinMode(9, OUTPUT); digitalWrite(9, LOW); pinMode(2, INPUT_PULLUP); } void loop(){}');
    runFor(eng, 40);
    expect(eng.result.pins.D2.v).toBeGreaterThan(4);
    eng.pressed.add('KEY1:03'); // row 1, column 4
    runFor(eng, 40);
    expect(eng.result.pins.D2.v).toBeLessThan(0.5);
  });
});

describe('rotary encoder', () => {
  it('counts clicks in both directions with plain digitalRead code', () => {
    const p = proj([part('ENC1', 'encoder')], [w(P('5V'), T('ENC1', 'vcc')), w(T('ENC1', 'gnd'), P('GND1')), w(P('D2'), T('ENC1', 'clk')), w(P('D3'), T('ENC1', 'dt')), w(P('D4'), T('ENC1', 'sw'))]);
    const eng = start(p, `int pos = 0; int lastClk;
void setup() { Serial.begin(9600); pinMode(2, INPUT); pinMode(3, INPUT); pinMode(4, INPUT_PULLUP); lastClk = digitalRead(2); }
void loop() {
  int clk = digitalRead(2);
  if (clk != lastClk && clk == LOW) { if (digitalRead(3) != clk) pos++; else pos--; Serial.println(pos); }
  lastClk = clk;
}`);
    runFor(eng, 60);
    eng.project.parts[0].props.pos = 3;
    runFor(eng, 400);
    eng.project.parts[0].props.pos = 1;
    runFor(eng, 400);
    expect(serialLines(eng)).toEqual(['1', '2', '3', '2', '1']);
  });
});

describe('MPU6050', () => {
  const wires = (ad0High = false) => [w(P('5V'), T('IMU1', 'vcc')), w(T('IMU1', 'gnd'), P('GND1')), w(P('A4'), T('IMU1', 'sda')), w(P('A5'), T('IMU1', 'scl')), ...(ad0High ? [w(P('5V'), T('IMU1', 'ad0'))] : [])];

  it('gives tilt angles with MPU6050_light', () => {
    const eng = start(proj([part('IMU1', 'mpu6050', { roll: 30, pitch: -20, spin: 90 })], wires()), `#include <Wire.h>
#include <MPU6050_light.h>
MPU6050 mpu(Wire);
void setup() { Serial.begin(9600); Wire.begin(); Serial.println(mpu.begin()); }
void loop() { mpu.update(); Serial.println(mpu.getAngleX()); Serial.println(mpu.getAngleY()); delay(1000); }`);
    runFor(eng, 1100);
    const [status, x, y] = serialLines(eng).map(Number);
    expect(status).toBe(0);
    expect(x).toBeCloseTo(30, 0);
    expect(y).toBeCloseTo(-20, 0);
  });

  it('fills sensors_event_t with Adafruit_MPU6050, and answers at 0x69 when AD0 is HIGH', () => {
    const eng = start(proj([part('IMU1', 'mpu6050', { pitch: 90, temp: 30 })], wires(true)), `#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <Wire.h>
Adafruit_MPU6050 mpu;
void setup() {
  Serial.begin(115200);
  if (!mpu.begin(0x69)) Serial.println("none");
  mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
}
void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  Serial.println(a.acceleration.x);
  Serial.println(temp.temperature);
  delay(500);
}`);
    runFor(eng, 100);
    const [ax, t] = serialLines(eng).map(Number);
    expect(ax).toBeCloseTo(-9.81, 1);
    expect(t).toBe(30);
  });

  it('answers raw Wire register reads after it is woken up', () => {
    const eng = start(proj([part('IMU1', 'mpu6050')], wires()), `#include <Wire.h>
void setup() {
  Serial.begin(9600);
  Wire.begin();
  Wire.beginTransmission(0x68); Wire.write(0x75); Wire.endTransmission(false);
  Wire.requestFrom(0x68, 1); Serial.println(Wire.read(), HEX);
  Wire.beginTransmission(0x68); Wire.write(0x6B); Wire.write(0); Wire.endTransmission(true);
}
void loop() {
  Wire.beginTransmission(0x68); Wire.write(0x3F); Wire.endTransmission(false);
  Wire.requestFrom(0x68, 2);
  int16_t az = Wire.read() << 8 | Wire.read();
  Serial.println(az);
  delay(1000);
}`);
    runFor(eng, 100);
    expect(serialLines(eng)).toEqual(['68', '16384']);
  });
});

describe('DS3231 clock', () => {
  it('keeps the time RTClib sets and counts on', () => {
    const p = proj([part('RTC1', 'ds3231')], [w(P('5V'), T('RTC1', 'vcc')), w(T('RTC1', 'gnd'), P('GND1')), w(P('A4'), T('RTC1', 'sda')), w(P('A5'), T('RTC1', 'scl'))]);
    const eng = start(p, `#include <RTClib.h>
RTC_DS3231 rtc;
char days[7][12] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
void setup() {
  Serial.begin(9600);
  if (!rtc.begin()) Serial.println("no clock");
  rtc.adjust(DateTime(2026, 12, 21, 9, 59, 58));
}
void loop() {
  DateTime now = rtc.now();
  Serial.print(days[now.dayOfTheWeek()]); Serial.print(" ");
  Serial.print(now.hour()); Serial.print(":"); Serial.print(now.minute()); Serial.print(":"); Serial.println(now.second());
  delay(3000);
}`);
    runFor(eng, 3100);
    expect(serialLines(eng)).toEqual(['Monday 9:59:58', 'Monday 10:0:1']);
  });

  it('turns F(__DATE__) and F(__TIME__) into a DateTime', () => {
    expect(() => compileSketch(`#include <RTClib.h>
RTC_DS3231 rtc;
void setup() { rtc.begin(); rtc.adjust(DateTime(F(__DATE__), F(__TIME__))); }
void loop() {}`, simProfile(loadBoard(UNO)))).not.toThrow();
  });
});

describe('stepper motor', () => {
  const wires = [w(P('5V'), T('STEP1', 'vcc')), w(T('STEP1', 'gnd'), P('GND1')), ...[8, 9, 10, 11].map((n, i) => w(P(`D${n}`), T('STEP1', `in${i + 1}`)))];

  it('turns a quarter with Stepper.h (pins IN1, IN3, IN2, IN4)', () => {
    const eng = start(proj([part('STEP1', 'stepper')], wires), `#include <Stepper.h>
Stepper motor(2048, 8, 10, 9, 11);
void setup() { motor.setSpeed(10); motor.step(512); }
void loop() {}`);
    runFor(eng, 2000);
    expect(eng.stepperAngle('STEP1')).toBeCloseTo(90, 0);
    {
      const back = start(proj([part('STEP1', 'stepper')], wires), `#include <Stepper.h>
Stepper motor(2048, 8, 10, 9, 11);
void setup() { motor.setSpeed(10); motor.step(-256); }
void loop() {}`);
      runFor(back, 1200);
      expect(back.stepperAngle('STEP1')).toBeCloseTo(-45, 0);
    }
  });

  it('stalls when driven too fast', () => {
    const eng = start(proj([part('STEP1', 'stepper')], wires), `#include <Stepper.h>
Stepper motor(2048, 8, 10, 9, 11);
void setup() { motor.setSpeed(40); motor.step(400); }
void loop() {}`);
    runFor(eng, 1000);
    expect(Math.abs(eng.stepperAngle('STEP1'))).toBeLessThan(2);
    expect(eng.sim!.rt.notes.some((n) => n.message.includes('too fast'))).toBe(true);
  });
});

describe('displays', () => {
  it('TM1637 shows a number with the colon', () => {
    const p = proj([part('DISP1', 'tm1637')], [w(P('5V'), T('DISP1', 'vcc')), w(T('DISP1', 'gnd'), P('GND1')), w(P('D2'), T('DISP1', 'clk')), w(P('D3'), T('DISP1', 'dio'))]);
    const eng = start(p, `#include <TM1637Display.h>
TM1637Display display(2, 3);
void setup() { display.setBrightness(5); display.showNumberDecEx(1230, 0b01000000, true); }
void loop() {}`);
    runFor(eng, 60);
    expect(eng.displayBytes('DISP1')).toEqual([0x06, 0x5b | 0x80, 0x4f, 0x3f, 6]);
  });

  it('MAX7219 stays dark until shutdown(0, false), then shows the rows', () => {
    const wires = [w(P('5V'), T('MTX1', 'vcc')), w(T('MTX1', 'gnd'), P('GND1')), w(P('D12'), T('MTX1', 'din')), w(P('D10'), T('MTX1', 'cs')), w(P('D11'), T('MTX1', 'clk'))];
    const eng = start(proj([part('MTX1', 'max7219')], wires), `#include <LedControl.h>
LedControl lc = LedControl(12, 11, 10, 1);
void setup() { lc.setRow(0, 0, B10100000); lc.setLed(0, 7, 7, true); }
void loop() {}`);
    runFor(eng, 40);
    expect(eng.displayBytes('MTX1')!.at(-1)).toBe(0);
    const on = start(proj([part('MTX1', 'max7219')], wires), `#include <LedControl.h>
LedControl lc = LedControl(12, 11, 10, 1);
void setup() { lc.shutdown(0, false); lc.setIntensity(0, 8); lc.setRow(0, 0, B10100000); lc.setLed(0, 7, 7, true); }
void loop() {}`);
    runFor(on, 40);
    expect(on.displayBytes('MTX1')).toEqual([0xa0, 0, 0, 0, 0, 0, 0, 1, 9]);
  });
});

describe('74HC595 shift register', () => {
  const chipWires = (id: string) => [w(P('5V'), T(id, 'vcc')), w(T(id, 'gnd'), P('GND1')), w(P('5V'), T(id, 'mr')), w(T(id, 'oe'), P('GND2'))];
  it('lights the LEDs of the byte shifted in, also through a second chip', () => {
    const parts = [part('U1', 'hc595'), part('U2', 'hc595'), part('LED1', 'ledmod'), part('LED2', 'ledmod'), part('LED3', 'ledmod')];
    const wires = [
      ...chipWires('U1'), ...chipWires('U2'),
      w(P('D11'), T('U1', 'ds')), w(P('D12'), T('U1', 'shcp')), w(P('D8'), T('U1', 'stcp')),
      w(T('U1', 'q7s'), T('U2', 'ds')), w(P('D12'), T('U2', 'shcp')), w(P('D8'), T('U2', 'stcp')),
      w(T('U1', 'q0'), T('LED1', 'sig')), w(T('U1', 'q1'), T('LED2', 'sig')), w(T('U2', 'q7'), T('LED3', 'sig')),
      ...['LED1', 'LED2', 'LED3'].map((l) => w(T(l, 'gnd'), P('GND1'))),
    ];
    const eng = start(proj(parts, wires), `const int DATA = 11, CLOCK = 12, LATCH = 8;
void setup() {
  pinMode(DATA, OUTPUT); pinMode(CLOCK, OUTPUT); pinMode(LATCH, OUTPUT);
  digitalWrite(LATCH, LOW);
  shiftOut(DATA, CLOCK, MSBFIRST, 0b10000000);  // second chip: Q7
  shiftOut(DATA, CLOCK, MSBFIRST, 0b00000001);  // first chip: Q0
  digitalWrite(LATCH, HIGH);
}
void loop() {}`);
    runFor(eng, 60);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.8);
    expect(eng.result.parts.LED2.brightness!).toBeLessThan(0.01);
    expect(eng.result.parts.LED3.brightness!).toBeGreaterThan(0.8);
  });
});

describe('scale, probe and sensors', () => {
  it('HX711 weighs with tare and a calibration factor', () => {
    const p = proj([part('SCALE1', 'hx711', { grams: 0 })], [w(P('5V'), T('SCALE1', 'vcc')), w(T('SCALE1', 'gnd'), P('GND1')), w(P('D3'), T('SCALE1', 'dt')), w(P('D2'), T('SCALE1', 'sck'))]);
    const eng = start(p, `#include <HX711.h>
HX711 scale;
void setup() { Serial.begin(9600); scale.begin(3, 2); scale.tare(); scale.set_scale(420); }
void loop() { Serial.println(scale.get_units(5), 1); delay(500); }`);
    runFor(eng, 1600);
    eng.project.parts[0].props.grams = 750;
    runFor(eng, 1200);
    const vals = serialLines(eng).map(Number);
    expect(vals[0]).toBe(0);
    expect(vals.at(-1)).toBe(750);
  });

  it('DS18B20 gives the temperature after requestTemperatures()', () => {
    const p = proj([part('PROBE1', 'ds18b20', { temp: 21.5 })], [w(P('5V'), T('PROBE1', 'vcc')), w(T('PROBE1', 'gnd'), P('GND1')), w(P('D2'), T('PROBE1', 'dq'))]);
    const eng = start(p, `#include <OneWire.h>
#include <DallasTemperature.h>
#define ONE_WIRE_BUS 2
OneWire oneWire(ONE_WIRE_BUS);
DallasTemperature sensors(&oneWire);
void setup() { Serial.begin(9600); sensors.begin(); Serial.println(sensors.getDeviceCount()); }
void loop() { sensors.requestTemperatures(); Serial.println(sensors.getTempCByIndex(0)); delay(250); }`);
    runFor(eng, 900);
    expect(serialLines(eng).slice(0, 2).map(Number)).toEqual([1, 21.5]);
  });

  it('level shifter carries a 3.3 V signal to 5 V and back, keeping the 3.3 V pin safe', () => {
    const parts = [part('LS1', 'levelshift'), part('BTN1', 'button')];
    const wires = [w(P('3V3'), T('LS1', 'lv')), w(P('VBUS'), T('LS1', 'hv')), w(T('LS1', 'gnd'), P('GND1')), w(P('GP2'), T('LS1', 'lv1')), w(P('GP3'), T('LS1', 'lv2')), w(T('LS1', 'hv2'), T('BTN1', 'a')), w(T('BTN1', 'b'), P('GND2'))];
    const eng = start(proj(parts, wires, 'raspberry-pi-pico'), 'void setup(){ pinMode(2, OUTPUT); digitalWrite(2, HIGH); pinMode(3, INPUT); } void loop(){}', 'raspberry-pi-pico');
    runFor(eng, 40);
    expect(eng.result.termV(T('LS1', 'hv1'))).toBeGreaterThan(4.8);
    expect(eng.result.pins.GP3.v).toBeGreaterThan(3.1);
    expect(eng.result.pins.GP3.v).toBeLessThan(3.5);
    eng.pressed.add('BTN1');
    runFor(eng, 40);
    expect(eng.result.pins.GP3.v).toBeLessThan(0.4);
    expect(checkCircuit(eng.project, eng.board, eng.result, eng.burnt, true).filter((f) => f.severity === 'error')).toEqual([]);
  });

  it('ACS712 measures the current of a motor', () => {
    const parts = [part('CUR1', 'acs712'), part('B1', 'battery', { volts: 6 }), part('M1', 'motor', { volts: 6 })];
    const wires = [w(P('5V'), T('CUR1', 'vcc')), w(T('CUR1', 'gnd'), P('GND1')), w(T('B1', 'p'), T('CUR1', 'ipp')), w(T('CUR1', 'ipn'), T('M1', 'a')), w(T('M1', 'b'), T('B1', 'n')), w(T('B1', 'n'), P('GND2')), w(T('CUR1', 'out'), P('A0'))];
    const eng = start(proj(parts, wires), 'void setup(){ Serial.begin(9600); } void loop(){ Serial.println((analogRead(A0) * 5.0 / 1023 - 2.5) / 0.185); delay(1000); }');
    runFor(eng, 100);
    const amps = Number(serialLines(eng)[0]);
    expect(amps).toBeGreaterThan(0.2);
    expect(amps).toBeLessThan(0.3);
  });

  it('buck converter and AMS1117 make 5 V and 3.3 V from a 12 V pack', () => {
    const parts = [part('B1', 'battery', { volts: 12 }), part('PSU1', 'buck', { vout: 5 }), part('U1', 'ams1117')];
    const wires = [w(T('B1', 'p'), T('PSU1', 'inp')), w(T('B1', 'n'), T('PSU1', 'inn')), w(T('PSU1', 'outp'), T('U1', 'in')), w(T('PSU1', 'outn'), T('U1', 'gnd'))];
    const eng = new StudioEngine(proj(parts, wires), loadBoard(UNO));
    eng.step(20);
    expect(eng.result.termV(T('PSU1', 'outp')) - eng.result.termV(T('PSU1', 'outn'))).toBeCloseTo(5, 1);
    expect(eng.result.termV(T('U1', 'out')) - eng.result.termV(T('U1', 'gnd'))).toBeCloseTo(3.3, 1);
  });
});

describe('new boards', () => {
  it('Nucleo-F401RE: D13, PA5 and LED_BUILTIN are the same pin with the green LED', () => {
    const board = loadBoard('stm32-nucleo-f401re');
    const prof = simProfile(board);
    expect(prof.constants.D13).toBe(prof.constants.PA5);
    expect(prof.constants.LED_BUILTIN).toBe(prof.constants.D13);
    expect(prof.pinByNum.get(prof.constants.PC10)).toBe('PC10');
    expect(new Set(Object.values(prof.constants)).size).toBe(new Set(board.pins.filter((p) => p.code).map((p) => p.id)).size);
    const p = proj([part('LED1', 'ledmod')], [w(P('PB7'), T('LED1', 'sig')), w(T('LED1', 'gnd'), P('GND1'))], board.id);
    const eng = start(p, 'void setup(){ pinMode(PB7, OUTPUT); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(PB7, HIGH); digitalWrite(PA5, HIGH); } void loop(){}', board.id);
    runFor(eng, 40);
    expect(eng.result.parts.LED1.brightness!).toBeGreaterThan(0.5);
    expect(eng.builtinLevel()).toBe(1);
  });

  it('Pico 2 blinks its LED on GP25', () => {
    const eng = start(proj([], [], 'raspberry-pi-pico-2'), 'void setup(){ pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); } void loop(){}', 'raspberry-pi-pico-2');
    runFor(eng, 40);
    expect(eng.builtinLevel()).toBe(1);
  });
});
