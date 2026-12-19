// The text "Ask AI" and the Claude connector give to an AI must describe the project correctly.
import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../src/circuit/templates';
import { autoBreadboard } from '../src/circuit/autoBreadboard';
import { StudioEngine } from '../src/circuit/engine';
import { aiQuestion, connectionGroups, describeProject } from '../src/circuit/describe';
import { loadBoard, UNO } from './helpers';

describe('describing a project for an AI', () => {
  const uno = loadBoard(UNO);
  const led = TEMPLATES.find((t) => t.id === 'led')!.build(uno);

  it('lists the board, the parts with their settings, and what is joined', () => {
    const text = describeProject(led, uno);
    expect(text).toContain('Board: Arduino Uno R3 (5 V logic)');
    expect(text).toMatch(/R1: Resistor \(\d+ Ω\)/);
    expect(text).toMatch(/LED1: LED \(colour: Red/i);
    // the pin, the resistor and the LED form joined groups, with the board pin first
    const groups = connectionGroups(led).members;
    expect(groups.some((g) => g.startsWith('pin ') && g.includes('R1'))).toBe(true);
    expect(groups.some((g) => g.includes('GND') && g.includes('LED1 Cathode'))).toBe(true);
    expect(text).toContain('```cpp');
  });

  it('sees through a breadboard: holes are not listed, the joined legs are', () => {
    const p = autoBreadboard(led, uno).project;
    const groups = connectionGroups(p).members;
    expect(groups.join('\n')).not.toContain('hole');
    expect(groups.some((g) => g.includes('R1') && g.includes('LED1 Anode'))).toBe(true);
    expect(connectionGroups(p).unconnected).toEqual([]);
  });

  it('adds the readings while running, and the question, and can leave the code out', () => {
    const eng = new StudioEngine(led, uno);
    expect(eng.start(led.code)).toBeNull();
    for (let t = 0; t < 300; t += 20) eng.step(20);
    const text = aiQuestion(led, uno, 'Why is it dim?', { result: eng.result, running: true, includeCode: false });
    expect(text).toContain('My question: Why is it dim?');
    expect(text).toMatch(/LED1: LED .*→ .*(brightness|current)/);
    expect(text).not.toContain('```cpp');
    expect(text).toContain('was running the code');
  });

  it('names parts that are not connected', () => {
    const lonely = { ...led, wires: [] };
    expect(connectionGroups(lonely).unconnected.length).toBe(4);
    expect(describeProject(lonely, uno)).toContain('Not connected to anything');
  });
});
