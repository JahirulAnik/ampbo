import type { Rule, RuleFinding } from './rule';

export const adc2Wifi: Rule = {
  id: 'adc2-wifi',
  description: 'On the ESP32, ADC2 pins cannot be read while WiFi is on.',
  sourceUrl: 'https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/adc_oneshot.html',
  run(ctx) {
    const out: RuleFinding[] = [];
    for (const c of ctx.wiring) {
      const pp = ctx.partPin(c);
      const pin = ctx.pin(c.pin);
      if (pin?.adc2 && pp?.requires?.includes('adc')) {
        out.push({ severity: 'info', pin: pin.id, part: c.part, message: `${pin.id} is on ADC2: analogRead() fails while WiFi is on. Use an ADC1 pin (GPIO32–39) if you need WiFi.` });
      }
    }
    return out;
  },
};
