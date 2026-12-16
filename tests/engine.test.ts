import { describe, expect, it } from 'vitest';
import { autoWire, check, generateSketch, wiringList } from '../src/engine';
import { loadBoard, place, BLUEPILL, ESP32, MEGA, NANO, NODEMCU, PI4, PICO, UNO } from './helpers';

const allParts = () => [
  place('led', 1), place('led', 2), place('button'), place('buzzer'), place('servo'),
  place('potentiometer'), place('dht22'), place('bme280'), place('relay'),
];

describe('autoWire', () => {
  for (const id of [UNO, NANO, MEGA, ESP32, PICO, BLUEPILL]) {
    it(`wires all 8 part types on ${id} with no errors or warnings`, () => {
      const board = loadBoard(id);
      const parts = allParts();
      const wiring = autoWire(board, parts, []);
      const bad = check(board, parts, wiring).filter((f) => f.severity !== 'info');
      expect(bad).toEqual([]);
    });
  }
  it('keeps existing wires', () => {
    const board = loadBoard(UNO);
    const parts = [place('led')];
    const wiring = autoWire(board, parts, [{ part: 'LED1', partPin: 'anode', pin: 'D5' }]);
    expect(wiring.find((c) => c.partPin === 'anode')?.pin).toBe('D5');
    expect(wiring).toHaveLength(2);
  });
});

describe('NodeMCU', () => {
  // Too few pins are free of boot and serial jobs for all 9 parts, so test a typical small project.
  it('wires an LED, a button and a DHT22 with no errors or warnings', () => {
    const board = loadBoard(NODEMCU);
    const parts = [place('led'), place('button'), place('dht22')];
    const wiring = autoWire(board, parts, []);
    expect(check(board, parts, wiring).filter((f) => f.severity !== 'info')).toEqual([]);
  });
});

describe('Raspberry Pi 4', () => {
  it('wires an LED, a button and a servo, and writes Python', () => {
    const board = loadBoard(PI4);
    const parts = [place('led'), place('button'), place('servo')];
    const wiring = autoWire(board, parts, []);
    expect(check(board, parts, wiring).filter((f) => f.severity !== 'info')).toEqual([]);
    const code = generateSketch(board, parts, wiring);
    expect(code).toContain('from gpiozero import');
    expect(code).toContain('LED(LED1_PIN)');
    expect(code).toContain('while True:');
    expect(code).not.toContain('void setup');
  });
  it('reports that a knob needs an analog input the Pi does not have', () => {
    const board = loadBoard(PI4);
    const parts = [place('potentiometer')];
    const wiring = autoWire(board, parts, []);
    const findings = check(board, parts, wiring);
    expect(findings.some((f) => f.severity === 'error' || f.rule === 'unwired')).toBe(true);
  });
});

describe('Arduino Nano', () => {
  it('flags an LED on the analog-only pin A6', () => {
    const board = loadBoard(NANO);
    const parts = [place('led')];
    const findings = check(board, parts, [
      { part: 'LED1', partPin: 'anode', pin: 'A6' },
      { part: 'LED1', partPin: 'cathode', pin: 'GND1' },
    ]);
    expect(findings.some((f) => f.severity === 'error' && f.pin === 'A6')).toBe(true);
  });
});

describe('done-when scenario', () => {
  it('ESP32 + LED + servo: correct pins, a warning for a bad choice, and a sketch', () => {
    const board = loadBoard(ESP32);
    const parts = [place('led'), place('servo')];
    const wiring = autoWire(board, parts, []);
    expect(check(board, parts, wiring).filter((f) => f.severity === 'error' || f.severity === 'warning')).toEqual([]);

    const bad = wiring.map((c) => (c.part === 'LED1' && c.partPin === 'anode' ? { ...c, pin: 'GPIO12' } : c));
    expect(check(board, parts, bad).some((f) => f.rule === 'boot-pin')).toBe(true);

    const code = generateSketch(board, parts, wiring);
    expect(code).toContain('#include <ESP32Servo.h>');
    expect(code).toContain('servo1.attach(SERVO1_PIN);');
    expect(code).toMatch(/const int LED1_PIN = \d+;/);
    expect(code).toContain('void setup()');
  });
});

describe('codegen', () => {
  it('initialises I2C once per bus with the board template', () => {
    const board = loadBoard(PICO);
    const parts = [place('bme280', 1), place('bme280', 2, { i2cAddress: 119 })];
    const code = generateSketch(board, parts, autoWire(board, parts, []));
    expect(code.match(/Wire\.begin\(\)/g)).toHaveLength(1);
    expect(code).toContain('0x77');
  });
  it('skips parts that are not wired', () => {
    const board = loadBoard(UNO);
    expect(generateSketch(board, [place('led')], [])).toContain('// Skipped LED1');
  });
  it('lists every wire', () => {
    const board = loadBoard(UNO);
    const parts = [place('servo')];
    const text = wiringList(board, parts, autoWire(board, parts, []));
    expect(text).toContain('Power (red)');
    expect(text).toContain('5V');
  });
});
