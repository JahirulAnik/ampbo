import type { Rule, RuleFinding } from './rule';

const has = (fns: string[], f: string) => fns.includes(f);

export const pinFunction: Rule = {
  id: 'pin-function',
  description: 'Each wire lands on a pin that can do the job: power to power, ground to ground, outputs on output-capable pins, analog on ADC pins, I2C on I2C pins.',
  sourceUrl: 'https://docs.arduino.cc/learn/microcontrollers/digital-pins/',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const c of ctx.wiring) {
      const pin = ctx.pin(c.pin);
      const pp = ctx.partPin(c);
      if (!pin || !pp) continue;
      const f = pin.functions;
      const src = pin.sourceUrl ?? ctx.board.sources[0];
      const err = (message: string) => out.push({ severity: 'error', pin: pin.id, part: c.part, message, sourceUrl: src });
      const isPower = has(f, 'power');
      const isGnd = has(f, 'gnd');

      if (pp.role === 'vcc') {
        if (!isPower) err(`${c.part}: ${pp.label} must go to a power pin (3V3 or 5V), not ${pin.id}.`);
        continue;
      }
      if (pp.role === 'gnd') {
        if (!isGnd) err(`${c.part}: ${pp.label} must go to a GND pin, not ${pin.id}.`);
        continue;
      }
      if (isPower || isGnd) {
        err(`${c.part}: ${pp.label} is a signal but ${pin.id} is a ${isPower ? 'power' : 'ground'} pin. This can short the supply.`);
        continue;
      }
      if ((pp.role === 'drive' || pp.role === 'bidir') && !has(f, 'digital')) {
        err(`${c.part}: ${pin.id} is input-only and cannot drive ${pp.label}. Pick a pin that can output.`);
        continue;
      }
      if (pp.role === 'sense' && !has(f, 'digital') && !has(f, 'input')) {
        err(`${c.part}: ${pin.id} cannot read signals.`);
        continue;
      }
      for (const req of pp.requires ?? []) {
        if (!has(f, req)) err(`${c.part}: ${pp.label} needs a pin with ${req.toUpperCase()}, and ${pin.id} has none.`);
      }
    }
    return out;
  },
};
