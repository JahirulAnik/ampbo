import { describe, expect, it } from 'vitest';
import { place, run, ESP32, wire } from '../helpers';

describe('button-pullup', () => {
  it('warns on a pin with no internal pull-up', () => {
    expect(run('button-pullup', ESP32, [place('button')], wire('BTN1', { signal: 'GPIO35', gnd: 'GND1' }))[0]?.severity).toBe('warning');
  });
  it('accepts a pin with a pull-up', () => {
    expect(run('button-pullup', ESP32, [place('button')], wire('BTN1', { signal: 'GPIO27', gnd: 'GND1' }))).toEqual([]);
  });
});
