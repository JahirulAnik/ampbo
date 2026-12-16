import { describe, expect, it } from 'vitest';
import { search } from '../src/search';

const top = (q: string, n = 3) => search(q).slice(0, n).map((i) => i.id);

describe('search', () => {
  it('finds parts by everyday words', () => {
    expect(top('light')).toEqual(expect.arrayContaining(['ledmod']));
    expect(top('temperature', 5)).toEqual(expect.arrayContaining(['tmp36']));
    expect(top('distance')[0]).toBe('hcsr04');
    expect(top('screen', 4)).toEqual(expect.arrayContaining(['oled', 'lcd1602']));
    expect(top('motion')[0]).toBe('pir');
    expect(top('robot motor', 5)).toEqual(expect.arrayContaining(['l298n']));
    expect(top('ws2812')[0]).toBe('neopixel');
    expect(top('breadboard')[0]).toBe('breadboard');
    expect(top('protoboard', 3)).toEqual(expect.arrayContaining(['breadboard']));
  });
  it('forgives typos and plurals', () => {
    expect(top('servos')[0]).toBe('servo');
    expect(top('joystik')[0]).toBe('joystick');
  });
  it('finds boards, projects, missions and lessons', () => {
    expect(search('esp32', ['board']).map((i) => i.id)).toEqual(expect.arrayContaining(['esp32-devkit-v1', 'esp32-s3-devkitc-1']));
    expect(search('parking')[0].id).toBe('parking');
    expect(search('traffic light').map((i) => i.kind)).toContain('example');
    expect(search('pwm', ['lesson']).length).toBeGreaterThan(0);
  });
  it('returns nothing for nonsense', () => {
    expect(search('zzqqxx')).toEqual([]);
  });
});
