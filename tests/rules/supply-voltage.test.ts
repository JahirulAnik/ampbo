import { describe, expect, it } from 'vitest';
import { place, run, ESP32, UNO, wire } from '../helpers';

describe('supply-voltage', () => {
  it('flags a servo on 3.3 V', () => {
    const f = run('supply-voltage', ESP32, [place('servo')], wire('SERVO1', { signal: 'GPIO13', vcc: '3V3', gnd: 'GND1' }));
    expect(f[0]?.severity).toBe('error');
  });
  it('flags a 3.3 V sensor on 5 V', () => {
    const f = run('supply-voltage', UNO, [place('bme280')], wire('BME1', { sda: 'A4', scl: 'A5', vcc: '5V', gnd: 'GND1' }));
    expect(f[0]?.severity).toBe('error');
  });
  it('notes the servo peak current on 5 V', () => {
    const f = run('supply-voltage', UNO, [place('servo')], wire('SERVO1', { signal: 'D9', vcc: '5V', gnd: 'GND1' }));
    expect(f).toHaveLength(1);
    expect(f[0].severity).toBe('info');
  });
});
