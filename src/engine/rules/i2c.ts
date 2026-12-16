import { i2cBus } from '../context';
import type { Rule, RuleFinding } from './rule';

const hex = (a: number) => `0x${a.toString(16).padStart(2, '0')}`;

export const i2c: Rule = {
  id: 'i2c',
  description: 'I2C parts use SDA and SCL of the same bus, one pin pair per bus, and no two parts share an address on a bus.',
  sourceUrl: 'https://learn.sparkfun.com/tutorials/i2c/all',
  run(ctx) {
    const out: RuleFinding[] = [];
    const buses = new Map<number, { pair: string; parts: { uid: string; addr: number }[] }>();
    for (const part of ctx.parts) {
      if (!part.def.i2c) continue;
      const sdaPP = part.def.pins.find((p) => p.role === 'bus-sda');
      const sclPP = part.def.pins.find((p) => p.role === 'bus-scl');
      const sda = sdaPP && ctx.wiredTo(part.uid, sdaPP.id);
      const scl = sclPP && ctx.wiredTo(part.uid, sclPP.id);
      if (!sda || !scl) continue;
      const bSda = i2cBus(sda, 'sda');
      const bScl = i2cBus(scl, 'scl');
      if (bSda === undefined || bScl === undefined) continue; // pin-function reports it
      if (bSda !== bScl) {
        out.push({ severity: 'error', part: part.uid, pin: scl.id, message: `${part.uid}: SDA (${sda.id}) is on I2C${bSda} but SCL (${scl.id}) is on I2C${bScl}. Use a pair from the same bus.` });
        continue;
      }
      const addr = part.props.i2cAddress ?? part.def.i2c.addresses[0];
      const pair = `${sda.id}/${scl.id}`;
      const bus = buses.get(bSda);
      if (!bus) {
        buses.set(bSda, { pair, parts: [{ uid: part.uid, addr }] });
        continue;
      }
      if (bus.pair !== pair) {
        out.push({ severity: 'error', part: part.uid, pin: sda.id, message: `${part.uid} uses ${pair} but I2C${bSda} is already on ${bus.pair}. Parts on one bus share the same two pins.` });
        continue;
      }
      const clash = bus.parts.find((p) => p.addr === addr);
      if (clash) {
        const alt = part.def.i2c.addresses.find((a) => a !== addr && !bus.parts.some((p) => p.addr === a));
        out.push({
          severity: 'error',
          part: part.uid,
          pin: sda.id,
          message: `${part.uid} and ${clash.uid} both use address ${hex(addr)} on I2C${bSda}.${alt !== undefined ? ` Set ${part.uid} to ${hex(alt)}.` : ' Move one to another bus.'}`,
        });
      }
      bus.parts.push({ uid: part.uid, addr });
    }
    return out;
  },
};
