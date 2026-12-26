// Turns a simple parts list (from a lesson or a project idea) into a Workbench project:
// easy modules wired to safe pins, with starter code.
import { partDefs } from '../data';
import { autoWire, generateSketch, type Board, type PartProps, type PlacedPart } from '../engine';
import { BLACK, RED, SIG, frame, make, part, wire } from './templates';
import type { StudioProject } from './project';

const MAP: Record<string, [string, Record<string, string>]> = {
  led: ['ledmod', { anode: 'sig', cathode: 'gnd' }],
  button: ['button', { signal: 'a', gnd: 'b' }],
  buzzer: ['buzzmod', { signal: 'sig', vcc: 'vcc', gnd: 'gnd' }],
  servo: ['servo', { signal: 'sig', vcc: 'vcc', gnd: 'gnd' }],
  potentiometer: ['knobmod', { wiper: 'out', vcc: 'vcc', gnd: 'gnd' }],
  dht22: ['dht22', { data: 'data', vcc: 'vcc', gnd: 'gnd' }],
  bme280: ['bme280', { sda: 'sda', scl: 'scl', vcc: 'vcc', gnd: 'gnd' }],
  relay: ['relaymod', { in: 'in', vcc: 'vcc', gnd: 'gnd' }],
};

export function projectFromParts(board: Board, placed: PlacedPart[], name: string): StudioProject {
  const wiring = autoWire(board, placed, []);
  const { x0, y0 } = frame(board);
  const parts = placed.flatMap((p, i) => (MAP[p.def.id] ? [part(p.uid, MAP[p.def.id][0], x0 + (i % 3) * 110, y0 + Math.floor(i / 3) * 130)] : []));
  let sig = 0;
  const wires = wiring.flatMap((c) => {
    const m = MAP[placed.find((p) => p.uid === c.part)?.def.id ?? ''];
    const term = m?.[1][c.partPin];
    if (!term) return [];
    const pin = board.pins.find((p) => p.id === c.pin);
    const color = pin?.functions.includes('gnd') ? BLACK : pin?.functions.includes('power') ? RED : SIG[sig++ % SIG.length];
    return [wire({ pin: c.pin }, { part: c.part, term }, color)];
  });
  return make(board, name, '', parts, wires, generateSketch(board, placed, wiring));
}

/** A placed part with a free id and sensible default settings. */
function newPart(partId: string, existing: PlacedPart[]): PlacedPart {
  const def = partDefs.find((d) => d.id === partId)!;
  let n = 1;
  while (existing.some((p) => p.uid === `${def.prefix}${n}`)) n++;
  const props: PartProps = {};
  if (def.resistor) props.resistorOhms = def.resistor.default;
  if (def.i2c) {
    const taken = new Set(existing.filter((p) => p.def.id === def.id).map((p) => p.props.i2cAddress));
    props.i2cAddress = def.i2c.addresses.find((a) => !taken.has(a)) ?? def.i2c.addresses[0];
  }
  return { uid: `${def.prefix}${n}`, def, props };
}

/** A project idea of a board or a lesson as a project: its parts, wired to safe pins. */
export function ideaProject(board: Board, partIds: string[], name: string): StudioProject {
  const placed: PlacedPart[] = [];
  for (const id of partIds) placed.push(newPart(id, placed));
  return projectFromParts(board, placed, name);
}
