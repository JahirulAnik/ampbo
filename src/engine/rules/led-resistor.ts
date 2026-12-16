import type { Rule, RuleFinding } from './rule';

export const ledResistor: Rule = {
  id: 'led-resistor',
  description: 'An LED needs a series resistor that keeps the current within the pin limit.',
  sourceUrl: 'https://learn.sparkfun.com/tutorials/light-emitting-diodes-leds/all',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const part of ctx.parts) {
      const r = part.def.resistor;
      if (!r) continue;
      const drive = part.def.pins.find((pp) => pp.role === 'drive');
      const pin = drive && ctx.wiredTo(part.uid, drive.id);
      if (!pin) continue;
      const ohms = part.props.resistorOhms ?? r.default;
      if (!ohms) {
        out.push({ severity: 'error', pin: pin.id, part: part.uid, message: `${part.uid} has no series resistor: the LED and ${pin.id} can burn out. Add a 220 Ω resistor.` });
        continue;
      }
      const ma = ((ctx.board.logicVoltage - r.forwardVoltage) / ohms) * 1000;
      if (pin.maxCurrentMa !== undefined && ma > pin.maxCurrentMa) {
        out.push({
          severity: 'warning',
          pin: pin.id,
          part: part.uid,
          message: `${part.uid} draws about ${ma.toFixed(0)} mA through ${ohms} Ω, above the ${pin.maxCurrentMa} mA limit of ${pin.id}. Use a larger resistor.`,
        });
      }
    }
    return out;
  },
};
