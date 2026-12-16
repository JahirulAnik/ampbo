import { describe, expect, it } from 'vitest';
import { place, run, ESP32, UNO, wire } from '../helpers';

describe('pin-function', () => {
  it('flags an output on an input-only pin', () => {
    const f = run('pin-function', ESP32, [place('led')], wire('LED1', { anode: 'GPIO34', cathode: 'GND1' }));
    expect(f[0]?.message).toContain('input-only');
  });
  it('flags an analog part on a pin without ADC', () => {
    const f = run('pin-function', UNO, [place('potentiometer')], wire('POT1', { wiper: 'D7', vcc: '5V', gnd: 'GND1' }));
    expect(f[0]?.message).toContain('ADC');
  });
  it('flags a signal on a power pin and power on a GPIO', () => {
    const f = run('pin-function', UNO, [place('buzzer')], wire('BUZ1', { signal: '5V', vcc: 'D4', gnd: 'GND1' }));
    expect(f).toHaveLength(2);
  });
  it('flags I2C on pins without I2C', () => {
    const f = run('pin-function', UNO, [place('bme280')], wire('BME1', { sda: 'D2', scl: 'D3', vcc: '3V3', gnd: 'GND1' }));
    expect(f).toHaveLength(2);
  });
  it('accepts suitable pins', () => {
    expect(run('pin-function', UNO, [place('potentiometer')], wire('POT1', { wiper: 'A0', vcc: '5V', gnd: 'GND1' }))).toEqual([]);
  });
});
