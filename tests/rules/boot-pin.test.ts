import { describe, expect, it } from 'vitest';
import { place, run, ESP32, UNO, wire } from '../helpers';

describe('boot-pin', () => {
  it('flags an ESP32 strapping pin', () => {
    const f = run('boot-pin', ESP32, [place('led')], wire('LED1', { anode: 'GPIO12', cathode: 'GND1' }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ pin: 'GPIO12', severity: 'warning' });
  });
  it('flags the Uno serial pins', () => {
    expect(run('boot-pin', UNO, [place('button')], wire('BTN1', { signal: 'D0', gnd: 'GND1' }))).toHaveLength(1);
  });
  it('accepts ordinary pins', () => {
    expect(run('boot-pin', ESP32, [place('led')], wire('LED1', { anode: 'GPIO4', cathode: 'GND1' }))).toEqual([]);
  });
});
