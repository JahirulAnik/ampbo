// The lights on the 3D desk: the colour of an LED that is on, and no lamps that make the desk stop.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LED_HEX } from '../src/circuit/library';
import { glowColor, lightOf } from '../src/ui/three/light';

describe('lights on the 3D desk', () => {
  it('keeps the colour of a dim light', () => {
    expect(lightOf(1, 0, 0)).toEqual({ hue: 'rgb(255, 0, 0)', level: 1 });
    expect(lightOf(0.2, 0, 0.1)).toEqual({ hue: 'rgb(255, 0, 128)', level: 0.2 });
    expect(lightOf(0, 0, 0)).toEqual({ hue: 'rgb(0, 0, 0)', level: 0 });
  });

  it('glows in the colour of the LED, and white shows on a light desk', () => {
    for (const [name, hex] of Object.entries(LED_HEX)) {
      if (name === 'white') expect(glowColor(hex)).toBe('#cfe4ff');
      else expect(glowColor(hex), name).toBe(hex);
    }
    expect(glowColor(lightOf(0.5, 0.5, 0.5).hue)).toBe('#cfe4ff');
    expect(glowColor(lightOf(0.6, 0.5, 0).hue)).toBe('rgb(255, 213, 0)');
  });

  it('has the same lamps all the time', () => {
    // three.js prepares every material again when the number of lamps changes: the desk stopped for a second when an LED turned on
    for (const f of readdirSync('src/ui/three')) {
      const lamps = [...readFileSync(`src/ui/three/${f}`, 'utf8').matchAll(/<(\w+Light)\b/g)].map((m) => m[1]).filter((n) => !['LedLight', 'EnvironmentLight'].includes(n));
      expect(lamps, f).toEqual(f === 'Board3D.tsx' ? ['hemisphereLight', 'directionalLight', 'directionalLight'] : []);
    }
  });
});
