// How the light of an LED is drawn, in 2D and in 3D.
import { looks } from '../circuit/library';

export interface Light {
  /** The colour at full strength. */
  hue: string;
  /** How bright it looks, 0 (off) to 1. */
  level: number;
}

/** Red, green and blue (0 to 1) as a colour and how strong it is: a dim red light is still red, not brown. */
export function lightOf(r: number, g: number, b: number): Light {
  const level = Math.max(r, g, b);
  const [x, y, z] = [r, g, b].map((v) => Math.round((255 * v) / (level || 1)));
  return { hue: `rgb(${x}, ${y}, ${z})`, level: Math.min(1, level) };
}

/** The light of a NeoPixel, from the number in the code (0xRRGGBB). */
export function pixelLight(c: number): Light {
  const { hue, level } = lightOf((c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
  return { hue, level: looks(level) };
}

/** How much of its colour the glass of an LED shows. It starts softly from dark, and half brightness has nearly all of it. */
export const glow = (level: number) => 1 - (1 - Math.min(1, level)) ** 3;
