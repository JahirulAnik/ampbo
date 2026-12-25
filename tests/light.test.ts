// How the light of LEDs is drawn: the colour of an LED that is on, and no lamps that make the 3D desk stop.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LED_HEX, looks } from '../src/circuit/library';
import { glow, lightOf, pixelLight } from '../src/ui/light';
import { glowColor } from '../src/ui/three/light';

describe('the light of an LED', () => {
  it('keeps the colour of a dim light', () => {
    expect(lightOf(1, 0, 0)).toEqual({ hue: 'rgb(255, 0, 0)', level: 1 });
    expect(lightOf(0.2, 0, 0.1)).toEqual({ hue: 'rgb(255, 0, 128)', level: 0.2 });
    expect(lightOf(0, 0, 0)).toEqual({ hue: 'rgb(0, 0, 0)', level: 0 });
  });

  it('a quarter of the light looks half as bright', () => {
    expect([-1, 0, 0.25, 1, 4].map(looks)).toEqual([0, 0, 0.5, 1, 1]);
  });

  it('shows every colour of a NeoPixel, also dim ones and those without red', () => {
    expect(pixelLight(0)).toEqual({ hue: 'rgb(0, 0, 0)', level: 0 });
    expect(pixelLight(0x0000ff)).toEqual({ hue: 'rgb(0, 0, 255)', level: 1 });
    expect(pixelLight(0x00ff00)).toEqual({ hue: 'rgb(0, 255, 0)', level: 1 });
    const dim = pixelLight(0x140000);
    expect(dim.hue).toBe('rgb(255, 0, 0)');
    expect(dim.level).toBeCloseTo(0.28, 2);
  });

  it('starts softly, without a jump', () => {
    expect(glow(0)).toBe(0);
    expect(glow(1)).toBe(1);
    for (let b = 0; b < 1; b += 0.05) {
      expect(glow(b + 0.05)).toBeGreaterThan(glow(b));
      expect(glow(b + 0.05) - glow(b)).toBeLessThan(0.15);
    }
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
