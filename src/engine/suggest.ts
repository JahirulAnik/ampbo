import { i2cBus, makeContext } from './context';
import type { Board, Connection, PartPin, Pin, PlacedPart } from './types';

const SPECIAL = /^(i2c|spi|uart|dac)/;

/** Whether a board pin can host a part pin, ignoring conflicts. */
export function pinSuits(pin: Pin, pp: PartPin): boolean {
  const f = pin.functions;
  if (pp.role === 'vcc') return f.includes('power');
  if (pp.role === 'gnd') return f.includes('gnd');
  if (f.includes('power') || f.includes('gnd')) return false;
  if ((pp.role === 'drive' || pp.role === 'bidir') && !f.includes('digital')) return false;
  if (pp.role === 'sense' && !f.includes('digital') && !f.includes('input')) return false;
  if (pp.needsPullup && pin.noPullup) return false;
  return (pp.requires ?? []).every((r) => f.includes(r));
}

/** Lower is better: avoid boot pins, ADC2, and pins with bus functions we may need later. */
function cost(pin: Pin, pp: PartPin): number {
  let c = 0;
  if (pin.boot) c += 1000;
  if (pin.adc2 && pp.requires?.includes('adc')) c += 50;
  if (pin.notes.some((n) => /on-board LED/i.test(n))) c += 5;
  c += pin.functions.filter((f) => SPECIAL.test(f)).length;
  if (pin.functions.includes('adc') && !pp.requires?.includes('adc')) c += 2; // keep ADC pins for analog parts
  return c;
}

/**
 * Fills in every unconnected part pin with a safe choice and returns the full wiring.
 * Existing wires are kept. Pins that cannot be placed stay unconnected (the unwired rule reports them).
 */
export function autoWire(board: Board, parts: PlacedPart[], wiring: Connection[]): Connection[] {
  const result = [...wiring];
  const ctx = () => makeContext(board, parts, result);
  const used = new Set<string>();
  for (const c of result) {
    const pp = makeContext(board, parts, result).partPin(c);
    if (pp && pp.role !== 'vcc' && pp.role !== 'gnd' && !pp.role.startsWith('bus-')) used.add(c.pin);
  }
  const wired = (uid: string, ppId: string) => result.some((c) => c.part === uid && c.partPin === ppId);
  const add = (part: string, partPin: string, pin: string) => result.push({ part, partPin, pin });

  // 1. Power and ground first: signal choices depend on the supply voltage.
  for (const part of parts) {
    for (const pp of part.def.pins) {
      if (wired(part.uid, pp.id)) continue;
      if (pp.role === 'gnd') {
        const g = board.pins.find((p) => p.functions.includes('gnd'));
        if (g) add(part.uid, pp.id, g.id);
      } else if (pp.role === 'vcc' && part.def.supply) {
        const { min, max, peakCurrentMa } = part.def.supply;
        const candidates = board.pins
          .filter((p) => p.functions.includes('power') && p.voltage !== undefined && p.voltage >= min && p.voltage <= max)
          .filter((p) => peakCurrentMa === undefined || p.maxCurrentMa === undefined || peakCurrentMa <= p.maxCurrentMa)
          .sort((a, b) => Math.abs(a.voltage! - board.logicVoltage) - Math.abs(b.voltage! - board.logicVoltage));
        if (candidates[0]) add(part.uid, pp.id, candidates[0].id);
      }
    }
  }

  // 2. I2C: one pin pair per bus, shared by all I2C parts.
  for (const part of parts) {
    if (!part.def.i2c) continue;
    const sdaPP = part.def.pins.find((p) => p.role === 'bus-sda');
    const sclPP = part.def.pins.find((p) => p.role === 'bus-scl');
    if (!sdaPP || !sclPP || (wired(part.uid, sdaPP.id) && wired(part.uid, sclPP.id))) continue;
    let pair: [Pin, Pin] | undefined;
    const c = ctx();
    for (const other of parts) {
      if (other === part || !other.def.i2c) continue;
      const s = other.def.pins.find((p) => p.role === 'bus-sda');
      const k = other.def.pins.find((p) => p.role === 'bus-scl');
      const sp = s && c.wiredTo(other.uid, s.id);
      const kp = k && c.wiredTo(other.uid, k.id);
      if (sp && kp) { pair = [sp, kp]; break; }
    }
    if (!pair) {
      const free = (p: Pin) => !used.has(p.id) && !p.boot;
      for (const sp of board.pins.filter((p) => free(p) && pinSuits(p, sdaPP))) {
        const bus = i2cBus(sp, 'sda');
        const kp = board.pins.find((p) => free(p) && pinSuits(p, sclPP) && i2cBus(p, 'scl') === bus);
        if (kp) { pair = [sp, kp]; break; }
      }
    }
    if (!pair) continue;
    if (!wired(part.uid, sdaPP.id)) add(part.uid, sdaPP.id, pair[0].id);
    if (!wired(part.uid, sclPP.id)) add(part.uid, sclPP.id, pair[1].id);
    used.add(pair[0].id);
    used.add(pair[1].id);
  }

  // 3. Other signals: cheapest free pin that suits the part pin.
  const c = ctx();
  for (const part of parts) {
    const supply = c.supplyVoltage(part);
    for (const pp of part.def.pins) {
      if (wired(part.uid, pp.id) || pp.role === 'vcc' || pp.role === 'gnd' || pp.role.startsWith('bus-')) continue;
      const best = board.pins
        .filter((p) => !used.has(p.id) && pinSuits(p, pp))
        .filter((p) => pp.role === 'drive' || supply === undefined || supply <= (p.maxInputV ?? board.maxInputV))
        .map((p, i) => ({ p, k: cost(p, pp) * 1000 + i }))
        .sort((a, b) => a.k - b.k)[0];
      if (best) {
        add(part.uid, pp.id, best.p.id);
        used.add(best.p.id);
      }
    }
  }
  return result;
}
