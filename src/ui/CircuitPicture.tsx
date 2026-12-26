// A picture of a project: its board, parts and wires as they really are. While `play` is on, the code runs in it.
import { useEffect, useMemo, useState } from 'react';
import type { Board } from '../engine';
import { StudioEngine } from '../circuit/engine';
import { PX_PER_MM, bodyBox } from '../circuit/layout';
import { compDef } from '../circuit/library';
import type { StudioProject } from '../circuit/project';
import { slotPos } from '../circuit/slots';
import { wirePaths } from '../circuit/wireRoute';
import { BoardArt, artBox } from './BoardArt';
import { PartGraphic } from './studio/PartGraphics';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const around = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

/** The space a wire takes. Its path is one curve (M C), or lines with round corners (M L Q). */
function wireBox(d: string): Box {
  const n = (d.match(/-?[\d.]+/g) ?? []).map(Number);
  let pts = n.flatMap((x, i) => (i % 2 ? [] : [{ x, y: n[i + 1] }]));
  if (d.includes('C'))
    pts = Array.from({ length: 13 }, (_, i) => {
      const t = i / 12;
      const u = 1 - t;
      const at = (k: 'x' | 'y') => u * u * u * pts[0][k] + 3 * u * u * t * pts[1][k] + 3 * u * t * t * pts[2][k] + t * t * t * pts[3][k];
      return { x: at('x'), y: at('y') };
    });
  return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
}

/** What to show: the parts and the half of the board next to them, or with `wires` the whole board and all wires. Shape: width / height. */
function frameBox(project: StudioProject, board: Board, shape: number, wires: string[] | null): Box {
  const body = bodyBox(board);
  const art = artBox(board);
  const whole: Box = { x0: body.x + art.x * PX_PER_MM, y0: body.y + art.y * PX_PER_MM, x1: body.x + (art.x + art.w) * PX_PER_MM, y1: body.y + (art.y + art.h) * PX_PER_MM };
  const parts = project.parts.map((p) => {
    const { w, h } = compDef(p.type);
    const [pw, ph] = p.rot % 180 ? [h, w] : [w, h];
    return { x0: p.x - pw / 2, y0: p.y - ph / 2, x1: p.x + pw / 2, y1: p.y + ph / 2 };
  });
  const wired = parts.length > 0 && project.wires.some((w) => 'pin' in w.a || 'pin' in w.b);
  // the board goes on beyond the left edge
  const half = wired && !wires;
  let box = parts.length ? parts.reduce(around) : whole;
  if (half) box = { ...box, x0: Math.min(box.x0, whole.x1 - 0.5 * (whole.x1 - whole.x0)) };
  else if (wired) box = [whole, ...wires!.map(wireBox)].reduce(around, box);
  const pad = 22;
  box = { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad };
  // grow the short side
  const [w, h] = [box.x1 - box.x0, box.y1 - box.y0];
  if (w / h < shape) {
    const more = h * shape - w;
    return { ...box, x0: box.x0 - more * (half ? 0.6 : 0.5), x1: box.x1 + more * (half ? 0.4 : 0.5) };
  }
  // the extra height shows more of the board, not empty space
  const high = w / shape;
  const y0 = half ? Math.max(box.y1 - high, Math.min(box.y0, (whole.y0 + whole.y1 - high) / 2)) : (box.y0 + box.y1 - high) / 2;
  return { ...box, y0, y1: y0 + high };
}

/** Runs the project for a moment, so the picture shows it working: LEDs on, text on the screens. */
function useEngine(project: StudioProject, board: Board, play: boolean, still: boolean): StudioEngine | null {
  const [eng, setEng] = useState<StudioEngine | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (still) return;
    // in small pieces, when the browser has time, so a page with many pictures never stops
    const later = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 30));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    let e: StudioEngine | null = null;
    let ms = 0;
    const piece = (idle?: IdleDeadline) => {
      try {
        if (!e) {
          e = new StudioEngine(project, board);
          if (board.language !== 'python') e.start(project.code);
        } else {
          do {
            e.step(50);
            ms += 50;
          } while (ms < 700 && (idle?.timeRemaining() ?? 0) > 8);
        }
        if (ms < 700) id = later(piece) as number;
        else setEng(e);
      } catch {
        // a project that cannot run keeps its picture without lights
      }
    };
    let id = later(piece) as number;
    return () => cancel(id);
  }, [project, board, still]);
  useEffect(() => {
    if (!play || !eng) return;
    let raf = 0;
    let last = performance.now();
    let painted = 0;
    const frame = (t: number) => {
      eng.step(Math.min(60, t - last));
      last = t;
      if (t - painted > 45) {
        painted = t;
        tick((n) => n + 1);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [play, eng]);
  return eng;
}

interface Props {
  project: StudioProject;
  board: Board;
  /** The code runs in the picture. */
  play?: boolean;
  /** Only the drawing: for small pictures. */
  still?: boolean;
  /** Width / height. */
  shape?: number;
  /** The whole board with all wires. Without it, half of the board and bigger parts. */
  whole?: boolean;
}

export function CircuitPicture({ project, board, play = false, still = false, shape = 1.6, whole = false }: Props) {
  const body = bodyBox(board);
  const pins = useMemo(() => {
    const at = new Map<string, { x: number; y: number }>();
    for (const c of board.model3d.components) c.slots?.forEach((id, j) => at.has(id) || at.set(id, { x: body.x + slotPos(c, j)[0] * PX_PER_MM, y: body.y + slotPos(c, j)[1] * PX_PER_MM }));
    return at;
  }, [board, body.x, body.y]);
  const paths = useMemo(() => wirePaths(project, board, (id) => pins.get(id) ?? null), [project, board, pins]);
  const box = useMemo(() => frameBox(project, board, shape, whole ? [...paths.values()] : null), [project, board, shape, whole, paths]);
  const eng = useEngine(project, board, play, still);
  const parts = [...project.parts].sort((a, b) => Number(b.type === 'breadboard') - Number(a.type === 'breadboard'));
  const draw = (p: StudioProject['parts'][number]) => (
    <g key={p.id} transform={`translate(${p.x} ${p.y}) rotate(${p.rot})`}>
      <PartGraphic
        part={p}
        live={{
          result: eng?.result.parts[p.id],
          burnt: false,
          pressed: false,
          running: Boolean(eng),
          angle: p.type === 'servo' ? eng?.servoAngle(p.id) : p.type === 'stepper' ? eng?.stepperAngle(p.id) : undefined,
          oled: p.type === 'oled' ? eng?.oledScreen(p.id) : undefined,
          lcd: p.type === 'lcd1602' ? eng?.lcdScreen(p.id) : undefined,
          pixels: p.type === 'neopixel' ? eng?.pixelColors(p.id) : undefined,
          bytes: p.type === 'tm1637' || p.type === 'max7219' ? eng?.displayBytes(p.id) : undefined,
        }}
      />
    </g>
  );
  return (
    <svg viewBox={`${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <g transform={`translate(${body.x} ${body.y}) scale(${PX_PER_MM})`}>
        <BoardArt board={board} />
      </g>
      {parts.filter((p) => p.type === 'breadboard').map(draw)}
      {project.wires.map((w) => {
        const d = paths.get(w.id);
        return (
          d && (
            <g key={w.id} fill="none" strokeLinecap="round">
              <path d={d} style={{ stroke: 'var(--wire-edge)' }} strokeWidth={5.4} />
              <path d={d} stroke={w.color} strokeWidth={3.8} />
            </g>
          )
        );
      })}
      {parts.filter((p) => p.type !== 'breadboard').map(draw)}
    </svg>
  );
}

export default CircuitPicture;
