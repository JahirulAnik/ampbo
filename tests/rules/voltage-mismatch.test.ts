import { describe, expect, it } from 'vitest';
import { place, run, ESP32, UNO, wire } from '../helpers';

describe('voltage-mismatch', () => {
  it('flags a 5 V-powered DHT22 data line on an ESP32 pin', () => {
    const f = run('voltage-mismatch', ESP32, [place('dht22')], wire('DHT1', { data: 'GPIO4', vcc: 'VIN', gnd: 'GND1' }));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ severity: 'error', pin: 'GPIO4' });
  });
  it('flags a 5 V potentiometer wiper on an ESP32 ADC pin', () => {
    const f = run('voltage-mismatch', ESP32, [place('potentiometer')], wire('POT1', { wiper: 'GPIO34', vcc: 'VIN', gnd: 'GND1' }));
    expect(f[0]?.severity).toBe('error');
  });
  it('accepts 3.3 V parts on the ESP32 and 5 V parts on the Uno', () => {
    expect(run('voltage-mismatch', ESP32, [place('dht22')], wire('DHT1', { data: 'GPIO4', vcc: '3V3', gnd: 'GND1' }))).toEqual([]);
    expect(run('voltage-mismatch', UNO, [place('dht22')], wire('DHT1', { data: 'D4', vcc: '5V', gnd: 'GND1' }))).toEqual([]);
  });
  it('ignores lines the board drives', () => {
    expect(run('voltage-mismatch', ESP32, [place('servo')], wire('SERVO1', { signal: 'GPIO13', vcc: 'VIN', gnd: 'GND1' }))).toEqual([]);
  });
});
