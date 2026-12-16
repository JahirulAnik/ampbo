import { describe, expect, it } from 'vitest';
import { place, run, PICO, UNO, wire } from '../helpers';

describe('pin-conflict', () => {
  it('flags two parts on one pin', () => {
    const f = run('pin-conflict', UNO, [place('led'), place('buzzer')], [
      ...wire('LED1', { anode: 'D7', cathode: 'GND1' }),
      ...wire('BUZ1', { signal: 'D7', vcc: '5V', gnd: 'GND2' }),
    ]);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: 'error', pin: 'D7' });
  });
  it('lets parts share ground, power and the I2C bus', () => {
    const f = run('pin-conflict', PICO, [place('bme280', 1), place('bme280', 2, { i2cAddress: 119 })], [
      ...wire('BME1', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
      ...wire('BME2', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
    ]);
    expect(f).toEqual([]);
  });
});
