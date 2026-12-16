import { isSignalRole } from '../context';
import type { Rule, RuleFinding } from './rule';

export const pinConflict: Rule = {
  id: 'pin-conflict',
  description: 'Only one part uses a signal pin. I2C parts may share the SDA and SCL pins.',
  sourceUrl: 'https://docs.arduino.cc/learn/microcontrollers/digital-pins/',
  run(ctx) {
    const out: RuleFinding[] = [];
    const users = new Map<string, { part: string; bus: boolean }[]>();
    for (const c of ctx.wiring) {
      const pp = ctx.partPin(c);
      const pin = ctx.pin(c.pin);
      if (!pp || !pin || !isSignalRole(pp.role)) continue;
      if (pin.functions.includes('power') || pin.functions.includes('gnd')) continue;
      const list = users.get(pin.id) ?? [];
      list.push({ part: `${c.part}.${pp.label}`, bus: pp.role.startsWith('bus-') });
      users.set(pin.id, list);
    }
    for (const [pinId, list] of users) {
      if (list.length < 2 || list.every((u) => u.bus)) continue;
      out.push({ severity: 'error', pin: pinId, message: `${pinId} is used by ${list.map((u) => u.part).join(' and ')}. Give each part its own pin.` });
    }
    return out;
  },
};
