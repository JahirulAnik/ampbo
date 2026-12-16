import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../src/engine';
import { boardStats } from '../src/learn/boardStats';
import { makeQuiz } from '../src/learn/quiz';
import { friendlyPin, lessons, pinGroup, standardResistor, type PinGroup } from '../src/learn/lessons';

const dir = join(__dirname, '../data/boards');
const boards: Board[] = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const byId = (id: string) => boards.find((b) => b.id === id)!;

describe('board stats', () => {
  it('counts the Uno pins', () => {
    const s = boardStats(byId('arduino-uno-r3'));
    expect(s).toMatchObject({ signalPins: 20, analogIn: 6, pwm: 6, inputOnly: 0, i2cBuses: 1, maxPinMa: 20 });
  });
  it('counts the ESP32 input-only pins', () => {
    expect(boardStats(byId('esp32-devkit-v1')).inputOnly).toBe(4);
  });
  it('counts two I2C buses on the Pico', () => {
    expect(boardStats(byId('raspberry-pi-pico')).i2cBuses).toBe(2);
  });
});

describe('quiz', () => {
  for (const b of boards) {
    for (const seed of [1, 2, 3, 42, 999]) {
      it(`${b.id} seed ${seed}: 8 well-formed questions`, () => {
        const qs = makeQuiz(b, seed);
        expect(qs).toHaveLength(8);
        expect(new Set(qs.map((q) => q.id)).size).toBe(8);
        for (const q of qs) {
          expect(q.options.length).toBeGreaterThanOrEqual(3);
          expect(new Set(q.options).size).toBe(q.options.length);
          expect(q.answer).toBeGreaterThanOrEqual(0);
          expect(q.answer).toBeLessThan(q.options.length);
          if (q.show?.kind === 'pin') expect(b.pins.some((p) => p.id === q.show!.id)).toBe(true);
          if (q.show?.kind === 'component') expect(b.model3d.components.some((c) => c.id === q.show!.id)).toBe(true);
        }
      });
    }
  }

  it('the right PWM answer really is a PWM pin', () => {
    const b = byId('arduino-uno-r3');
    for (let seed = 1; seed < 40; seed++) {
      const q = makeQuiz(b, seed).find((x) => x.id === 'pwm');
      if (!q) continue;
      const right = q.options[q.answer].split(' ')[0];
      expect(b.pins.find((p) => p.id === right)?.functions).toContain('pwm');
      for (const [i, o] of q.options.entries()) {
        if (i !== q.answer) expect(b.pins.find((p) => p.id === o.split(' ')[0])?.functions ?? []).not.toContain('pwm');
      }
    }
  });

  it('is repeatable with the same seed', () => {
    const b = byId('esp32-devkit-v1');
    expect(makeQuiz(b, 7)).toEqual(makeQuiz(b, 7));
  });
});

describe('lessons', () => {
  it('have unique ids', () => {
    expect(new Set(lessons.map((l) => l.id)).size).toBe(lessons.length);
  });

  it('render every block on every board without errors', () => {
    for (const b of boards) {
      for (const l of lessons) {
        for (const block of l.blocks) {
          if (block.kind === 'p' || block.kind === 'tip' || block.kind === 'warn') {
            const t = typeof block.text === 'function' ? block.text(b) : block.text;
            expect(t).not.toMatch(/undefined|NaN/);
          }
          if (block.kind === 'code') expect(block.code(b)).not.toMatch(/undefined|NaN/);
          if (block.kind === 'pins') pinGroup(b, block.group as PinGroup);
        }
      }
    }
  });

  it('pick a first LED pin that is not a serial, boot or bus pin', () => {
    for (const b of boards) {
      const p = friendlyPin(b);
      expect(p.boot).toBeUndefined();
      expect(p.functions).toContain('pwm');
      expect(p.functions.some((f) => /^(uart|spi)/.test(f))).toBe(false);
      const freeExists = b.pins.some((x) => x.functions.includes('pwm') && !x.boot && !x.functions.some((f) => /^(uart|i2c|spi)/.test(f)));
      if (freeExists) expect(p.functions.some((f) => f.startsWith('i2c'))).toBe(false);
    }
  });

  it('round resistors up to a standard value', () => {
    expect(standardResistor(250)).toBe(270);
    expect(standardResistor(108)).toBe(120);
    expect(standardResistor(220)).toBe(220);
  });

  it('use parts that exist', () => {
    const parts = readdirSync(join(__dirname, '../data/parts')).map((f) => f.replace('.json', ''));
    for (const l of lessons) for (const b of l.blocks) if (b.kind === 'build') for (const p of b.parts) expect(parts).toContain(p);
  });
});
