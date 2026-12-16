import { describe, expect, it } from 'vitest';
import { place, run, PICO, wire } from '../helpers';

describe('i2c', () => {
  it('flags an address clash', () => {
    const f = run('i2c', PICO, [place('bme280', 1), place('bme280', 2)], [
      ...wire('BME1', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
      ...wire('BME2', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
    ]);
    expect(f).toHaveLength(1);
    expect(f[0].message).toContain('0x76');
    expect(f[0].message).toContain('0x77');
  });
  it('flags SDA and SCL on different buses', () => {
    const f = run('i2c', PICO, [place('bme280')], wire('BME1', { sda: 'GP4', scl: 'GP3', vcc: '3V3', gnd: 'GND1' }));
    expect(f[0]?.message).toContain('same bus');
  });
  it('flags two pin pairs on one bus', () => {
    const f = run('i2c', PICO, [place('bme280', 1), place('bme280', 2, { i2cAddress: 119 })], [
      ...wire('BME1', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
      ...wire('BME2', { sda: 'GP0', scl: 'GP1', vcc: '3V3', gnd: 'GND1' }),
    ]);
    expect(f).toHaveLength(1);
  });
  it('accepts different addresses on one bus', () => {
    const f = run('i2c', PICO, [place('bme280', 1), place('bme280', 2, { i2cAddress: 119 })], [
      ...wire('BME1', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
      ...wire('BME2', { sda: 'GP4', scl: 'GP5', vcc: '3V3', gnd: 'GND1' }),
    ]);
    expect(f).toEqual([]);
  });
});
