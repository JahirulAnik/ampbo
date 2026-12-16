import { describe, expect, it } from 'vitest';
import { place, run, ESP32, wire } from '../helpers';

describe('adc2-wifi', () => {
  it('notes analog reads on ADC2', () => {
    expect(run('adc2-wifi', ESP32, [place('potentiometer')], wire('POT1', { wiper: 'GPIO27', vcc: '3V3', gnd: 'GND1' }))[0]?.severity).toBe('info');
  });
  it('accepts ADC1', () => {
    expect(run('adc2-wifi', ESP32, [place('potentiometer')], wire('POT1', { wiper: 'GPIO34', vcc: '3V3', gnd: 'GND1' }))).toEqual([]);
  });
});
