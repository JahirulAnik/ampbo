// The colours of the lights on the 3D desk.
import { Color } from 'three';

/** The glow around a light. For a white one it is a little blue, because white does not show on a light desk. */
export function glowColor(color: string): string {
  const { r, g, b } = new Color(color);
  return Math.min(r, g, b) > 0.7 * Math.max(r, g, b) ? '#cfe4ff' : color;
}
