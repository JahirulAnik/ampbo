import type { Rule, RuleFinding } from './rule';

export const buttonPullup: Rule = {
  id: 'button-pullup',
  description: 'A part that relies on the internal pull-up is not on a pin without one.',
  sourceUrl: 'https://docs.arduino.cc/tutorials/generic/digital-input-pullup/',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const c of ctx.wiring) {
      const pp = ctx.partPin(c);
      const pin = ctx.pin(c.pin);
      if (pp?.needsPullup && pin?.noPullup) {
        out.push({ severity: 'warning', pin: pin.id, part: c.part, message: `${pin.id} has no internal pull-up, so ${c.part} will read random values. Add a 10 kΩ resistor from ${pin.id} to 3V3 or pick another pin.`, sourceUrl: pin.sourceUrl });
      }
    }
    return out;
  },
};
