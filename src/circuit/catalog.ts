// The boards and parts as text, and names of pins and part legs read from text.
// Claude and ChatGPT get these: through the connector, and through the guide of the VS Code extension.
import type { Board } from '../engine';
import { boards } from '../data';
import { compDef, type CompDef } from './library';
import type { StudioPart, TermRef } from './project';

export const findBoard = (id: string): Board | undefined => boards.find((b) => b.id === id.trim().toLowerCase()) ?? boards.find((b) => b.name.toLowerCase() === id.trim().toLowerCase());

/** One line per kind of pin, to see the whole board at a glance. */
export function pinSummary(b: Board): string {
  const by = (f: (fns: string[]) => boolean) => b.pins.filter((p) => f(p.functions)).map((p) => p.id);
  const list = (ids: string[]) => (ids.length ? ids.join(', ') : 'none');
  return [
    `digital: ${list(by((f) => f.includes('digital')))}`,
    `PWM (analogWrite): ${list(by((f) => f.includes('pwm')))}`,
    `analog in (analogRead): ${list(by((f) => f.includes('adc')))}`,
    `I2C: ${list(by((f) => f.some((x) => /^i2c\d?-(sda|scl)$/.test(x))))}`,
    `power: ${list(by((f) => f.some((x) => x.startsWith('power'))))}; ground: ${list(by((f) => f.includes('gnd')))}`,
  ].join('\n  ');
}

/** The board on two or more lines: id, name, voltage and its pins by kind. */
export const boardText = (b: Board): string =>
  `${b.id}: ${b.name}, ${b.logicVoltage} V logic${b.language === 'python' ? ' (runs Python: the simulator cannot run its code, circuits with batteries still work)' : ''}\n  ${pinSummary(b)}`;

/** Every pin of a board, one per line, with its name in code and warnings. */
export const pinsText = (b: Board): string =>
  b.pins
    .map((p) => {
      const warn = [p.boot ? `careful: ${p.boot.message}` : '', p.maxCurrentMa ? `max ${p.maxCurrentMa} mA` : ''].filter(Boolean).join('; ');
      return `- ${p.id} (in code: ${p.code ?? p.id}): ${p.label}; ${p.functions.join(', ')}${warn ? `; ${warn}` : ''}`;
    })
    .join('\n');

/** A breadboard has hundreds of holes: this says how they are named. */
const HOLES = 'its holes: 12c is column 12, row c (columns 1-30; in each column rows a-e are joined, and rows f-j are joined); tp0-tp24 top + rail, tn0-tn24 top − rail, bp0-bp24 bottom + rail, bn0-bn24 bottom − rail';

/** A part with its terminals and settings. */
export function partText(d: CompDef): string {
  const props = d.props.map((p) => `${p.key}=${p.choices ? p.choices.map((c) => c.value).join('|') : `${p.min ?? ''}..${p.max ?? ''}${p.unit ? ` ${p.unit}` : ''}`} (default ${p.value})`);
  const terminals = d.type === 'breadboard' ? HOLES : d.terminals.map((t) => `${t.id} (${t.label})`).join(', ');
  return `${d.type}: ${d.name} [${d.category}] — ${d.description}\n  terminals: ${terminals}${props.length ? `\n  settings: ${props.join('; ')}` : ''}`;
}

/** The leg of a part with this name ("a", "gnd", or the start of its label), or what is wrong. */
export function findTerminal(part: StudioPart, term: string): string | { problem: string } {
  const def = compDef(part.type);
  const t = def.terminals.find((x) => x.id === term) ?? (term ? def.terminals.find((x) => x.label.toLowerCase().startsWith(term.toLowerCase())) : undefined);
  if (t) return t.id;
  const names = part.type === 'breadboard' ? `The terminals are ${HOLES}` : `Its terminals: ${def.terminals.map((x) => `${x.id} (${x.label})`).join(', ')}`;
  return { problem: `${part.id} (${def.name}) has no terminal "${term}". ${names}.` };
}

/** The pin with this id or name in code ("D9", "9", "A0"), or what is wrong. */
export function findPin(board: Board, name: string): string | { problem: string } {
  const pin = board.pins.find((p) => p.id === name) ?? board.pins.find((p) => p.id.toLowerCase() === name.toLowerCase()) ?? board.pins.find((p) => (p.code ?? '').toLowerCase() === name.toLowerCase());
  return pin ? pin.id : { problem: `the ${board.name} has no pin "${name}". Its pins: ${board.pins.map((p) => p.id).join(', ')}.` };
}

/** "D9", "pin:D9" or "9": a pin of the board. "R1.a": a leg of a part. Or what is wrong with it. */
export function parseEnd(s: string, board: Board, parts: StudioPart[]): TermRef | { problem: string } {
  const raw = s.trim();
  const dot = raw.indexOf('.');
  if (dot > 0 && !raw.toLowerCase().startsWith('pin:')) {
    const id = raw.slice(0, dot);
    const part = parts.find((p) => p.id === id);
    if (!part) return { problem: `"${raw}": there is no part called ${id}. Parts: ${parts.map((p) => p.id).join(', ') || 'none'}.` };
    const term = findTerminal(part, raw.slice(dot + 1));
    return typeof term === 'string' ? { part: id, term } : { problem: `"${raw}": ${term.problem}` };
  }
  const pin = findPin(board, raw.replace(/^pin:/i, ''));
  return typeof pin === 'string' ? { pin } : { problem: `"${raw}": ${pin.problem}` };
}
