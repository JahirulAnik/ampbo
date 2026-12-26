import { compDef, defaultProps } from '../circuit/library';
import { useNear } from './near';
import { PartGraphic } from './studio/PartGraphics';

/** One part, drawn as on the Workbench. `size`: the side of the square picture; without it, it fills its box. */
export function PartPicture({ type, size }: { type: string; size?: number }) {
  const [ref, near] = useNear<SVGSVGElement>();
  const d = compDef(type);
  // small parts are drawn larger, but a resistor is never as big as a breadboard
  const span = Math.max(d.w, d.h, 60) + 26;
  return (
    <svg ref={ref} viewBox={`${-span / 2} ${-span / 2} ${span} ${span}`} width={size} height={size} aria-hidden>
      {near && <PartGraphic part={{ id: '', type, x: 0, y: 0, rot: 0, props: defaultProps(type) }} live={{ burnt: false, pressed: false, running: false }} />}
    </svg>
  );
}

export default PartPicture;
