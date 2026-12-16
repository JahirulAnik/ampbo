import { readFileSync } from 'node:fs';
import { check } from '../src/engine/check';
import { rules } from '../src/engine/rules';
import type { Board, Connection, PartDef, PlacedPart } from '../src/engine/types';

export const UNO = 'arduino-uno-r3';
export const ESP32 = 'esp32-devkit-v1';
export const PICO = 'raspberry-pi-pico';
export const NANO = 'arduino-nano';
export const MEGA = 'arduino-mega-2560';
export const NODEMCU = 'nodemcu-esp8266';
export const BLUEPILL = 'stm32-blue-pill';
export const PI4 = 'raspberry-pi-4';

export const loadBoard = (id: string): Board => JSON.parse(readFileSync(`data/boards/${id}.json`, 'utf8'));
export const loadPart = (id: string): PartDef => JSON.parse(readFileSync(`data/parts/${id}.json`, 'utf8'));

export function place(partId: string, n = 1, props: PlacedPart['props'] = {}): PlacedPart {
  const def = loadPart(partId);
  return { uid: `${def.prefix}${n}`, def, props };
}

/** Shorthand: wire('LED1', { anode: 'D3', cathode: 'GND1' }). */
export function wire(part: string, map: Record<string, string>): Connection[] {
  return Object.entries(map).map(([partPin, pin]) => ({ part, partPin, pin }));
}

/** Findings of a single rule. */
export function run(ruleId: string, boardId: string, parts: PlacedPart[], wiring: Connection[]) {
  const rule = rules.find((r) => r.id === ruleId);
  if (!rule) throw new Error(`no rule ${ruleId}`);
  return check(loadBoard(boardId), parts, wiring, [rule]);
}
