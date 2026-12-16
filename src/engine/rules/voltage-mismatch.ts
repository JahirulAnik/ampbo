import type { Rule, RuleFinding } from './rule';

export const voltageMismatch: Rule = {
  id: 'voltage-mismatch',
  description: 'A part powered from a higher voltage must not send that voltage into a pin that cannot take it (5 V on a 3.3 V pin).',
  sourceUrl: 'https://learn.sparkfun.com/tutorials/logic-levels/all',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const part of ctx.parts) {
      const supply = ctx.supplyVoltage(part);
      if (supply === undefined) continue;
      for (const pp of part.def.pins) {
        if (pp.role === 'vcc' || pp.role === 'gnd' || pp.role === 'drive') continue; // only lines the part drives
        const pin = ctx.wiredTo(part.uid, pp.id);
        if (!pin || pin.functions.includes('power') || pin.functions.includes('gnd')) continue;
        const limit = pin.maxInputV ?? ctx.board.maxInputV;
        if (supply > limit) {
          out.push({
            severity: 'error',
            pin: pin.id,
            part: part.uid,
            message: `${part.uid} is powered from ${supply} V, so ${pp.label} can reach ${supply} V, but ${pin.id} takes at most ${limit} V. Power ${part.uid} from 3V3 or add a level shifter.`,
            sourceUrl: pin.sourceUrl ?? ctx.board.sources[0],
          });
        }
      }
    }
    return out;
  },
};
