import type { Rule, RuleFinding } from './rule';

export const unwired: Rule = {
  id: 'unwired',
  description: 'Every pin of every part is connected to the board.',
  sourceUrl: 'https://docs.arduino.cc/learn/starting-guide/getting-started-arduino/',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const part of ctx.parts) {
      for (const pp of part.def.pins) {
        if (!ctx.wiredTo(part.uid, pp.id)) {
          out.push({ severity: 'warning', part: part.uid, message: `${part.uid}: ${pp.label} is not connected yet.`, sourceUrl: part.def.sources[0] });
        }
      }
    }
    return out;
  },
};
