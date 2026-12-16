import { describe, expect, it } from 'vitest';
import { place, run, UNO, ESP32, wire } from '../helpers';

describe('led-resistor', () => {
  it('flags an LED without a resistor', () => {
    const f = run('led-resistor', UNO, [place('led', 1, { resistorOhms: 0 })], wire('LED1', { anode: 'D3', cathode: 'GND1' }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: 'error', pin: 'D3', part: 'LED1' });
  });
  it('warns when the resistor lets too much current through', () => {
    // (5 V - 2 V) / 100 ohm = 30 mA > 20 mA
    const f = run('led-resistor', UNO, [place('led', 1, { resistorOhms: 100 })], wire('LED1', { anode: 'D3', cathode: 'GND1' }));
    expect(f[0]?.severity).toBe('warning');
  });
  it('accepts 220 ohm', () => {
    expect(run('led-resistor', UNO, [place('led')], wire('LED1', { anode: 'D3', cathode: 'GND1' }))).toEqual([]);
    expect(run('led-resistor', ESP32, [place('led')], wire('LED1', { anode: 'GPIO4', cathode: 'GND1' }))).toEqual([]);
  });
});
