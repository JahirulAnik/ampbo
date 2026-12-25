// Electrical safety checks for a Studio project, from the solved circuit.
import type { Board } from '../engine';
import { compDef, ohms } from './library';
import { withBreadboards } from './breadboard';
import type { StudioProject, TermRef } from './project';
import type { SolveResult } from './solver';

export interface CircuitFinding {
  severity: 'error' | 'warning' | 'info';
  message: string;
  part?: string;
  pin?: string;
}

const mA = (a: number) => `${Math.round(Math.abs(a) * 1000)} mA`;

export function checkCircuit(project: StudioProject, board: Board, res: SolveResult, burnt: Set<string>, powered: boolean): CircuitFinding[] {
  const out: CircuitFinding[] = [];
  const add = (f: CircuitFinding) => out.push(f);
  const pinById = new Map(board.pins.map((p) => [p.id, p]));

  // Short circuits and overloaded supplies
  for (const [src, i] of Object.entries(res.sources)) {
    const name = src.startsWith('pin:') ? `the ${src.slice(4)} pin` : src;
    const isPin = src.startsWith('pin:');
    const pin = isPin ? pinById.get(src.slice(4)) : undefined;
    const isRail = pin?.functions.includes('power');
    if (Math.abs(i) > 2) add({ severity: 'error', message: `Short circuit: ${name} is pushing ${mA(i)}. Something connects + straight to GND (or to another supply).`, part: isPin ? undefined : src, pin: pin?.id });
    else if (isRail && pin?.functions.includes('power-3v3') && Math.abs(i) > 0.3) add({ severity: 'error', message: `The 3V3 pin is giving ${mA(i)}: its small regulator can supply only a few hundred mA. Use 5V or a separate supply.`, pin: pin.id });
    else if (isRail && Math.abs(i) > 0.5) add({ severity: 'warning', message: `${name} is giving ${mA(i)}: USB can supply about 500 mA. Power motors from a battery instead.`, pin: pin?.id });
  }

  // Pins
  for (const [id, r] of Object.entries(res.pins)) {
    const pin = pinById.get(id);
    if (!pin || pin.functions.includes('power')) continue;
    const max = (pin.maxCurrentMa ?? 20) / 1000;
    if (Math.abs(r.i) > 2 * max) add({ severity: 'error', message: `${id} has to give ${mA(r.i)}, but a pin can give only about ${mA(max)}. Drive this load with a transistor, and check for a missing resistor.`, pin: id });
    else if (Math.abs(r.i) > max * 1.05) add({ severity: 'warning', message: `${id} gives ${mA(r.i)}, more than the recommended ${mA(max)}. Use a bigger resistor.`, pin: id });
    const maxIn = pin.maxInputV ?? board.maxInputV;
    if (r.v > maxIn + 0.2) add({ severity: 'error', message: `${id} sees ${r.v.toFixed(1)} V, but this ${board.logicVoltage} V board's pins take at most ${maxIn} V. Use a voltage divider or a level shifter.`, pin: id });
    if (r.v < -0.4) add({ severity: 'error', message: `${id} sees ${r.v.toFixed(1)} V: pins must never go below 0 V (GND). Check the battery direction.`, pin: id });
  }

  for (const part of project.parts) {
    const r = res.parts[part.id] ?? {};
    switch (part.type) {
      case 'led':
      case 'rgbled': {
        // analogWrite() makes pulses: the average can be small while each pulse is too strong
        const i = r.peak ?? 0;
        if (burnt.has(part.id)) add({ severity: 'error', message: `${part.id} burnt out: too much current flowed through it. Add a resistor (220 Ω is a good start), then press "Repair burnt parts".`, part: part.id });
        else if (i > 0.022) add({ severity: 'warning', message: `${part.id} gets ${i > 1.1 * (r.i ?? 0) ? 'pulses of ' : ''}${mA(i)}: it will not last long. Use a bigger resistor (aim for 10–20 mA).`, part: part.id });
        break;
      }
      case 'resistor':
        if (Math.abs(r.power ?? 0) > 0.25) add({ severity: 'error', message: `${part.id} (${ohms(Number(part.props.ohms))}) turns ${(r.power! * 1000).toFixed(0)} mW into heat, more than a normal ¼ W resistor can take. It will burn.`, part: part.id });
        break;
      case 'diode':
        if ((r.i ?? 0) > 1) add({ severity: 'error', message: `${part.id} carries ${mA(r.i!)}: it is probably the wrong way round and shorting the supply. The stripe goes to +.`, part: part.id });
        break;
      case 'npn':
      case 'pnp':
        if (Math.abs(r.ib ?? 0) > 0.03) add({ severity: 'error', message: `${part.id}'s base gets ${mA(r.ib!)}. Put a resistor (about 1 kΩ) between the pin and the base.`, part: part.id });
        if ((r.power ?? 0) > 0.5) add({ severity: 'error', message: `${part.id} turns ${(r.power! * 1000).toFixed(0)} mW into heat (max about 500 mW): ${r.region === 'active' ? 'it is only half on. Use a smaller base resistor, or a MOSFET.' : 'the load needs too much current for this transistor.'}`, part: part.id });
        else if (r.region === 'active' && Math.abs(r.i ?? 0) > 0.05) add({ severity: 'warning', message: `${part.id} is only half on (not saturated), so it gets warm. A smaller base resistor turns it fully on.`, part: part.id });
        break;
      case 'nmos':
        if ((r.power ?? 0) > 1.5) add({ severity: 'warning', message: `${part.id} gets hot (${r.power!.toFixed(1)} W): drive its gate fully HIGH.`, part: part.id });
        break;
      case 'bme280':
        if (burnt.has(part.id)) add({ severity: 'error', message: `${part.id} was destroyed by more than 3.6 V. Power it from 3V3, then press "Repair burnt parts".`, part: part.id });
        break;
      case 'servo':
        if ((r.v ?? 0) > 0.5 && !r.powered) add({ severity: 'warning', message: `${part.id} gets only ${(r.v ?? 0).toFixed(1)} V: servos need about 5 V.`, part: part.id });
        break;
      case 'motor':
      case 'relay': {
        // Inductive loads switched by a transistor need a flyback diode across them.
        const [t1, t2] = part.type === 'motor' ? ['a', 'b'] : ['c1', 'c2'];
        const n1 = res.netOf({ part: part.id, term: t1 });
        const n2 = res.netOf({ part: part.id, term: t2 });
        const switched = project.parts.some((q) => ['npn', 'pnp', 'nmos'].includes(q.type) && ['c', 'd'].some((term) => [n1, n2].includes(res.netOf({ part: q.id, term }))));
        const hasDiode = project.parts.some((d) => {
          if (d.type !== 'diode') return false;
          const a = res.netOf({ part: d.id, term: 'a' });
          const k = res.netOf({ part: d.id, term: 'k' });
          return (a === n1 && k === n2) || (a === n2 && k === n1);
        });
        if (switched && !hasDiode) add({ severity: 'warning', message: `${part.id} is switched by a transistor but has no flyback diode. When it switches off, a voltage spike can kill the transistor: put a diode across it, stripe to +.`, part: part.id });
        break;
      }
    }
  }

  // Board GND shared with a battery that feeds parts the board controls
  const batteries = project.parts.filter((p) => p.type === 'battery');
  if (powered && batteries.length) {
    const gnd: TermRef = { pin: board.pins.find((p) => p.functions.includes('gnd'))?.id ?? 'GND1' };
    for (const b of batteries) {
      const used = project.wires.some((w) => [w.a, w.b].some((r) => 'part' in r && r.part === b.id));
      if (used && res.netOf({ part: b.id, term: 'n' }) !== res.netOf(gnd)) add({ severity: 'info', message: `${b.id}'s − is not connected to the board's GND. If the board controls anything on the battery side, connect the two grounds.`, part: b.id });
    }
  }

  if (!res.converged) add({ severity: 'warning', message: 'The simulator could not settle this circuit exactly; readings may be approximate.' });
  // Parts with nothing connected (often: dropped near a breadboard but not on its holes)
  const joined = new Set(withBreadboards(project).wires.flatMap((w) => [w.a, w.b]).filter((r): r is { part: string; term: string } => 'part' in r).map((r) => r.part));
  for (const p of project.parts) {
    if (p.type === 'breadboard' || joined.has(p.id)) continue;
    add({ severity: 'warning', message: `${p.id} (${compDef(p.type).name}) is not connected to anything yet. Put its legs on breadboard holes, or wire it.`, part: p.id });
  }
  return out;
}
