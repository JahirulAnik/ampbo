import { describe, expect, it } from 'vitest';
import { place, run, UNO, wire } from '../helpers';

describe('unwired', () => {
  it('reports each unconnected part pin', () => {
    expect(run('unwired', UNO, [place('servo')], wire('SERVO1', { signal: 'D9' }))).toHaveLength(2);
  });
  it('is quiet when everything is connected', () => {
    expect(run('unwired', UNO, [place('servo')], wire('SERVO1', { signal: 'D9', vcc: '5V', gnd: 'GND1' }))).toEqual([]);
  });
});
