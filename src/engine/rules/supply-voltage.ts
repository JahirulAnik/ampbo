import type { Rule, RuleFinding } from './rule';

export const supplyVoltage: Rule = {
  id: 'supply-voltage',
  description: "A part's power pin gets a voltage in its supported range, and high-current parts are flagged.",
  sourceUrl: 'https://docs.arduino.cc/learn/electronics/power-pins/',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const part of ctx.parts) {
      const supply = part.def.supply;
      const vccPin = part.def.pins.find((pp) => pp.role === 'vcc');
      if (!supply || !vccPin) continue;
      const pin = ctx.wiredTo(part.uid, vccPin.id);
      if (!pin || pin.voltage === undefined) continue;
      const src = part.def.sources[0];
      if (pin.voltage < supply.min || pin.voltage > supply.max) {
        out.push({
          severity: 'error',
          pin: pin.id,
          part: part.uid,
          message: `${part.uid} needs ${supply.min}–${supply.max} V but ${pin.id} gives ${pin.voltage} V.`,
          sourceUrl: src,
        });
        continue;
      }
      const peak = supply.peakCurrentMa;
      if (peak === undefined) continue;
      if (pin.maxCurrentMa !== undefined && peak > pin.maxCurrentMa) {
        out.push({
          severity: 'warning',
          pin: pin.id,
          part: part.uid,
          message: `${part.uid} can draw ${peak} mA but ${pin.id} supplies about ${pin.maxCurrentMa} mA. Use an external supply and connect its GND to the board.`,
          sourceUrl: src,
        });
      } else if (peak >= 300) {
        out.push({
          severity: 'info',
          pin: pin.id,
          part: part.uid,
          message: `${part.uid} can draw up to ${peak} mA. On USB power the board may reset when it moves; an external 5 V supply with shared GND is safer.`,
          sourceUrl: src,
        });
      }
    }
    return out;
  },
};
