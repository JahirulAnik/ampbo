// A board seen from above, drawn from the same data as the 3D board. Units: millimetres.
import { memo, type ReactNode } from 'react';
import type { Board, BoardComponent } from '../engine';
import { PITCH, slotPos } from '../circuit/slots';
import { useNear } from './near';

const GOLD = '#d9b25a';
const TIN = '#d3d7da';
const TIN_DARK = '#a7adb2';
const BLACK = '#1c1d1f';

/** What sticks out over the edge of the board (a USB socket) counts too. */
export function artBox(board: Board): { x: number; y: number; w: number; h: number } {
  const { pcb, components } = board.model3d;
  const xs = [0, pcb.width];
  const ys = [0, pcb.depth];
  for (const c of components) {
    if (c.bottom || !c.w || !c.d) continue;
    xs.push(c.x, c.x + c.w);
    ys.push(c.y, c.y + c.d);
  }
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** The holes or pins of a header, one square for each. */
function Header({ c }: { c: BoardComponent }) {
  const n = c.slots?.length ?? 0;
  const at = Array.from({ length: n }, (_, j) => slotPos(c, j));
  const long = (n - 1) * PITCH + 2.5;
  const [w, h] = c.vertical ? [2.5, long] : [long, 2.5];
  if (c.kind === 'header-castellated')
    return (
      <>
        {at.map(([x, y], j) => (
          <g key={j}>
            <circle cx={x} cy={y} r={0.95} fill={GOLD} />
            <circle cx={x} cy={y} r={0.45} fill="#0006" />
          </g>
        ))}
      </>
    );
  const pins = c.kind !== 'header-female';
  return (
    <>
      <rect x={c.x - 1.25} y={c.y - 1.25} width={w} height={h} rx={0.3} fill={BLACK} />
      {at.map(([x, y], j) => (
        <rect key={j} x={x - 0.42} y={y - 0.42} width={0.84} height={0.84} rx={0.12} fill={pins ? GOLD : '#4a4c50'} />
      ))}
    </>
  );
}

/** A chip with its legs. */
function Chip({ c, legsOnTop }: { c: BoardComponent; legsOnTop?: boolean }) {
  const [w, d] = [c.w!, c.d!];
  const legs: ReactNode[] = [];
  const leg = (x: number, y: number, lw: number, lh: number) => legs.push(<rect key={legs.length} x={x} y={y} width={lw} height={lh} fill={TIN} />);
  if (legsOnTop) for (let x = 1.2; x < w - 0.8; x += PITCH) { leg(c.x + x, c.y - 0.6, 1, 1); leg(c.x + x, c.y + d - 0.4, 1, 1); }
  else for (let s = 0.7; s < Math.min(w, d) - 0.5; s += 0.9) {
    if (w <= d * 1.6) { leg(c.x + s * (w / Math.min(w, d)), c.y - 0.5, 0.4, d + 1); }
    if (d <= w * 1.6) leg(c.x - 0.5, c.y + s * (d / Math.min(w, d)), w + 1, 0.4);
  }
  return (
    <>
      {legs}
      <rect x={c.x} y={c.y} width={w} height={d} rx={0.4} fill={BLACK} />
      <circle cx={c.x + 1} cy={c.y + d - 1} r={0.35} fill="#fff3" />
    </>
  );
}

function Part({ c }: { c: BoardComponent }) {
  if (c.slots) return <Header c={c} />;
  const { x, y, w = 0, d = 0 } = c;
  const [cx, cy] = [x + w / 2, y + d / 2];
  const box = (fill: string, rx = 0.6, more: object = {}) => <rect x={x} y={y} width={w} height={d} rx={rx} fill={fill} {...more} />;
  switch (c.kind) {
    case 'ic':
    case 'soc':
      return <Chip c={c} />;
    case 'ic-dip':
      return <Chip c={c} legsOnTop />;
    case 'regulator':
      return (
        <>
          <rect x={x + w * 0.1} y={y - 1} width={w * 0.8} height={d + 1.8} fill={TIN} />
          {box(BLACK, 0.4)}
        </>
      );
    case 'module': {
      // the antenna is printed on the bare end of the module
      const a = Math.min(c.antenna ?? 0, w / 2);
      return (
        <>
          {box('#22262a', 0.5)}
          <rect x={x + a + 0.8} y={y + 1} width={w - a - 1.6} height={d - 2} rx={0.6} fill={TIN} stroke={TIN_DARK} strokeWidth={0.25} />
          {a > 2 && <path d={`M${x + a * 0.8} ${y + 1.6} H${x + 1.2} v${(d - 3.2) / 5} H${x + a * 0.8} v${(d - 3.2) / 5} H${x + 1.2} v${(d - 3.2) / 5} H${x + a * 0.8} v${(d - 3.2) / 5} H${x + 1.2} v${(d - 3.2) / 5} H${x + a * 0.8}`} fill="none" stroke={GOLD} strokeWidth={0.45} />}
        </>
      );
    }
    case 'usb-b':
    case 'usb-micro':
    case 'usb-c':
    case 'hdmi-micro':
    case 'rj45':
      return (
        <>
          {box(TIN, 0.8, { stroke: TIN_DARK, strokeWidth: 0.3 })}
          <rect x={x + w * 0.12} y={y + d * 0.14} width={w * 0.76} height={d * 0.72} rx={0.5} fill="none" stroke={TIN_DARK} strokeWidth={0.25} />
        </>
      );
    case 'usb-a-stack':
      return (
        <>
          {box(TIN, 0.6, { stroke: TIN_DARK, strokeWidth: 0.3 })}
          <rect x={x + w - 2.6} y={y + 1.6} width={2} height={d - 3.2} fill={c.color ?? '#1f5fd6'} />
        </>
      );
    case 'crystal':
      return box(TIN, Math.min(w, d) / 2.2, { stroke: TIN_DARK, strokeWidth: 0.3 });
    case 'button':
      return (
        <>
          {box(TIN, 0.6)}
          <circle cx={cx} cy={cy} r={Math.min(w, d) * 0.3} fill={c.color ?? '#333'} />
        </>
      );
    case 'cap':
      return (
        <>
          <circle cx={cx} cy={cy} r={w / 2} fill={TIN} stroke={TIN_DARK} strokeWidth={0.3} />
          <path d={`M${cx - w / 2} ${cy} A${w / 2} ${w / 2} 0 0 1 ${cx} ${cy - w / 2} Z`} fill={BLACK} />
        </>
      );
    case 'led':
      return (
        <>
          {Array.from({ length: c.rows ?? 1 }, (_, i) => (
            <rect key={i} x={x} y={y + i * 2} width={w} height={d} rx={0.15} fill={c.color ?? '#ffeb3b'} />
          ))}
        </>
      );
    case 'pins-male': {
      const [n, m] = [c.cols ?? 1, c.rows ?? 1];
      return (
        <>
          {box(BLACK, 0.3)}
          {Array.from({ length: n * m }, (_, i) => (
            <rect key={i} x={x + (i % n) * (w / n) + w / n / 2 - 0.4} y={y + Math.floor(i / n) * (d / m) + d / m / 2 - 0.4} width={0.8} height={0.8} fill={GOLD} />
          ))}
        </>
      );
    }
    case 'pads':
      return box('none', 0.5, { stroke: GOLD, strokeWidth: 0.5 });
    case 'cap-smd':
      return box('#c08a3e', 0.4);
    case 'ffc':
      return box('#e9e6dc', 0.4, { stroke: BLACK, strokeWidth: 0.4 });
    case 'jumper':
      return box(c.color ?? '#262626', 0.4);
    default:
      return box(BLACK, 0.6);
  }
}

const SMD = { r: ['#17181a', 1.6, 0.85], c: ['#b9925c', 1.6, 0.85], 'c-big': ['#b9925c', 2.2, 1.3] } as const;

/** The board itself. Put it in an <svg> or a <g> whose unit is one millimetre. */
export const BoardArt = memo(function BoardArt({ board }: { board: Board }) {
  const { pcb, components, smd = [] } = board.model3d;
  return (
    <g>
      <rect width={pcb.width} height={pcb.depth} rx={pcb.radius ?? 1.5} fill={pcb.color} stroke="var(--board-edge)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {pcb.holes?.map((h, i) => (
        <g key={i}>
          <circle cx={h.x} cy={h.y} r={h.r + 0.7} fill={TIN} opacity={0.75} />
          <circle className="art-hole" cx={h.x} cy={h.y} r={h.r} />
        </g>
      ))}
      {smd.map((s, i) => {
        const [fill, l, b] = SMD[s.type];
        const [w, h] = s.rot ? [b, l] : [l, b];
        return <rect key={i} x={s.x} y={s.y} width={w} height={h} fill={fill} />;
      })}
      {components.filter((c) => !c.bottom).map((c) => (
        <Part key={c.id} c={c} />
      ))}
      {pcb.title && (
        <text x={pcb.title.x} y={pcb.title.y} fontSize={pcb.title.size} fontWeight={700} textAnchor="middle" dominantBaseline="central" fill={pcb.silk}>
          {pcb.title.text}
        </text>
      )}
    </g>
  );
});

/** A picture of one board that fills its box. With `real`, boards keep their true sizes beside each other: the CSS value --mm is the length of a millimetre. */
export function BoardPicture({ board, real }: { board: Board; real?: boolean }) {
  const [ref, near] = useNear<SVGSVGElement>();
  const b = artBox(board);
  const [w, h] = [b.w + 0.8, b.h + 0.8];
  return (
    <svg ref={ref} viewBox={`${b.x - 0.4} ${b.y - 0.4} ${w} ${h}`} style={real ? { width: `calc(var(--mm) * ${w})`, height: `calc(var(--mm) * ${h})` } : undefined} aria-hidden>
      {near && <BoardArt board={board} />}
    </svg>
  );
}
