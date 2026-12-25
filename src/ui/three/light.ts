// The colours of the lights on the 3D desk.
import { Color } from 'three';

/** Red, green and blue (0 to 1) as a colour at full strength, and how strong it is: a dim red light is still red, not brown. */
export function lightOf(r: number, g: number, b: number): { hue: string; level: number } {
  const level = Math.max(r, g, b);
  const [x, y, z] = [r, g, b].map((v) => Math.round((255 * v) / (level || 1)));
  return { hue: `rgb(${x}, ${y}, ${z})`, level: Math.min(1, level) };
}

/** The glow around a light. For a white one it is a little blue, because white does not show on a light desk. */
export function glowColor(color: string): string {
  const { r, g, b } = new Color(color);
  return Math.min(r, g, b) > 0.7 * Math.max(r, g, b) ? '#cfe4ff' : color;
}
