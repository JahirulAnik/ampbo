import { isSignalRole } from '../context';
import type { Rule, RuleFinding } from './rule';

export const bootPin: Rule = {
  id: 'boot-pin',
  description: 'Pins with a job at boot or upload time (strapping pins, USB serial) are flagged when a part uses them.',
  sourceUrl: 'https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const c of ctx.wiring) {
      const pin = ctx.pin(c.pin);
      const pp = ctx.partPin(c);
      if (!pin?.boot || !pp || !isSignalRole(pp.role)) continue;
      out.push({ severity: pin.boot.severity, pin: pin.id, part: c.part, message: `${pin.id}: ${pin.boot.message}`, sourceUrl: pin.sourceUrl ?? ctx.board.sources[0] });
    }
    return out;
  },
};
