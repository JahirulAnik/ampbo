import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Board } from '../../engine';
import { compDef, defaultProps } from '../../circuit/library';
import { refKey, sameRef, WIRE_COLORS, type StudioPart, type StudioProject, type StudioWire, type TermRef } from '../../circuit/project';
import type { SolveResult } from '../../circuit/solver';
import { PartGraphic } from './PartGraphics';
import { keypadKeyAt } from './PartGraphics2';
import type { OledOp } from '../../sim/runtime';
import { bodyBox, pinXY } from '../../circuit/layout';
import { magnet, partsOn, plugs, withBreadboards, seatPart } from '../../circuit/breadboard';
import { BB_H, BB_W, stripOf } from '../../circuit/breadboardLayout';

export type StudioSelection = { kind: 'part'; id: string } | { kind: 'wire'; id: string } | null;
export interface View {
  x: number;
  y: number;
  k: number;
}

const GRID = 10;

/** Pointer capture keeps drags going outside the canvas; it can fail (e.g. pointer already released). */
const capture = (el: Element, id: number) => {
  try {
    el.setPointerCapture(id);
  } catch {
    /* not critical */
  }
};
export const snap = (v: number) => Math.round(v / GRID) * GRID;


/** World position of a part terminal after rotation. */
export function termOffset(part: StudioPart, term: string): { x: number; y: number } {
  const t = compDef(part.type).terminals.find((x) => x.id === term)!;
  const a = (part.rot * Math.PI) / 180;
  return { x: part.x + t.x * Math.cos(a) - t.y * Math.sin(a), y: part.y + t.x * Math.sin(a) + t.y * Math.cos(a) };
}

export function termPos(project: StudioProject, board: Board, r: TermRef): { x: number; y: number } | null {
  if ('pin' in r) {
    const p = board.pins.find((x) => x.id === r.pin);
    return p ? pinXY(board, p) : null;
  }
  const part = project.parts.find((x) => x.id === r.part);
  return part && compDef(part.type).terminals.some((t) => t.id === r.term) ? termOffset(part, r.term) : null;
}

/** A sensible wire colour: red for +, black for ground, a bright colour for signals. */
export function autoColor(project: StudioProject, board: Board, a: TermRef, b: TermRef): string {
  const kind = (r: TermRef) => {
    if ('pin' in r) {
      const p = board.pins.find((x) => x.id === r.pin);
      if (p?.functions.includes('gnd')) return 'gnd';
      if (p?.functions.includes('power')) return 'pwr';
      return 'sig';
    }
    const part = project.parts.find((x) => x.id === r.part);
    if (part?.type === 'battery') return r.term === 'p' ? 'pwr' : 'gnd';
    if (/gnd|^n$|^k$/.test(r.term) && part?.type !== 'led') return r.term === 'gnd' ? 'gnd' : 'sig';
    return 'sig';
  };
  const ka = kind(a);
  const kb = kind(b);
  if (ka === 'gnd' || kb === 'gnd') return '#212121';
  if (ka === 'pwr' || kb === 'pwr') return '#e53935';
  return WIRE_COLORS[2 + (project.wires.length % 6)];
}

export function nextId(project: StudioProject, prefix: string): string {
  let n = 1;
  while (project.parts.some((p) => p.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

interface Props {
  project: StudioProject;
  board: Board;
  result: SolveResult;
  pressed: Set<string>;
  burnt: Set<string>;
  angles: Record<string, number | undefined>;
  /** Brightness of the board's own LED (null = board has none). */
  builtin?: number | null;
  /** What each OLED part shows while running. */
  oleds?: Record<string, OledOp[] | null>;
  lcds?: Record<string, { rows: string[]; backlight: boolean } | null>;
  pixels?: Record<string, number[] | null>;
  /** TM1637 digits and MAX7219 rows, by part id. */
  bytes?: Record<string, number[] | null>;
  running: boolean;
  mode: 'edit' | 'use';
  placing: string | null;
  selection: StudioSelection;
  view: View;
  onView: (v: View) => void;
  onSelect: (s: StudioSelection) => void;
  onProject: (fn: (p: StudioProject) => StudioProject) => void;
  /** Called after a click placed a part (with its id), or when placing is cancelled. */
  onPlaced: (id?: string) => void;
  onPress: (id: string, down: boolean) => void;
  /** A part was clicked (pressed and let go without dragging): show its card. */
  onOpenPart?: (id: string) => void;
}

export function Canvas(props: Props) {
  const { project, board, result, pressed, burnt, angles, oleds, lcds, pixels, bytes, builtin, running, mode, placing, selection, view, onView, onSelect, onProject, onPlaced, onPress, onOpenPart } = props;
  const svg = useRef<SVGSVGElement>(null);
  const [wireFrom, setWireFrom] = useState<TermRef | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const drag = useRef<{ kind: 'part'; id: string; dx: number; dy: number; moved: boolean; ox: number; oy: number; attach: { id: string; x: number; y: number }[] } | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);

  const toWorld = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.k, y: (clientY - r.top - view.y) / view.k };
  };

  // Wheel zoom around the cursor (the canvas does not scroll the page).
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      const k = Math.min(3, Math.max(0.2, view.k * Math.exp(-e.deltaY * 0.0015)));
      onView({ k, x: cx - ((cx - view.x) * k) / view.k, y: cy - ((cy - view.y) * k) / view.k });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [view, onView]);

  // Keyboard: Delete removes, R rotates, Esc cancels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return;
      if (e.key === 'Escape') {
        setWireFrom(null);
        onSelect(null);
        if (placing) onPlaced();
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        if (selection.kind === 'part') onProject((p) => removePart(p, selection.id));
        else onProject((p) => ({ ...p, wires: p.wires.filter((w) => w.id !== selection.id) }));
        onSelect(null);
      }
      if ((e.key === 'r' || e.key === 'R') && selection?.kind === 'part') onProject((p) => rotatePart(p, selection.id));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, onProject, onSelect, placing, onPlaced]);

  /** Adds a part at a canvas point; if a leg is near a breadboard hole the part clicks onto it. */
  const addPart = (type: string, wx: number, wy: number): string => {
    const def = compDef(type);
    const id = nextId(project, def.prefix);
    [wx, wy] = clearOfBoard(board, type, wx, wy);
    let x = snap(wx);
    let y = snap(wy);
    const m = magnet(project, { type, x, y, rot: 0 });
    if (m) {
      x += m.dx;
      y += m.dy;
    }
    onProject((p) => ({ ...p, parts: [...p.parts, { id: nextId(p, def.prefix), type, x, y, rot: 0, props: defaultProps(type) }] }));
    return id;
  };

  const clickTerminal = (r: TermRef) => {
    if (!wireFrom) {
      setWireFrom(r);
      return;
    }
    if (sameRef(wireFrom, r)) {
      setWireFrom(null);
      return;
    }
    const a = wireFrom;
    onProject((p) => {
      if (p.wires.some((w) => (sameRef(w.a, a) && sameRef(w.b, r)) || (sameRef(w.a, r) && sameRef(w.b, a)))) return p;
      const wire: StudioWire = { id: `w${Date.now().toString(36)}${p.wires.length}`, a, b: r, color: autoColor(p, board, a, r) };
      return { ...p, wires: [...p.wires, wire] };
    });
    setWireFrom(null);
  };

  const onBgDown = (e: RPointerEvent) => {
    capture(svg.current!, e.pointerId);
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
  };

  const onMove = (e: RPointerEvent) => {
    const w = toWorld(e.clientX, e.clientY);
    setCursor(w);
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pan') {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      if (d.moved) onView({ ...view, x: d.vx + dx, y: d.vy + dy });
    } else {
      d.moved = true;
      const id = d.id;
      let nx = snap(w.x - d.dx);
      let ny = snap(w.y - d.dy);
      const moving = project.parts.find((x) => x.id === id);
      if (moving) {
        const m = magnet(project, { type: moving.type, x: nx, y: ny, rot: moving.rot });
        if (m) {
          nx += m.dx;
          ny += m.dy;
        }
      }
      const attach = new Map(d.attach.map((a) => [a.id, a]));
      onProject((p) => ({
        ...p,
        parts: p.parts.map((x) => {
          if (x.id === id) return x.x !== nx || x.y !== ny ? { ...x, x: nx, y: ny } : x;
          const a = attach.get(x.id);
          return a ? { ...x, x: a.x + (nx - d.ox), y: a.y + (ny - d.oy) } : x;
        }),
      }));
    }
  };

  const onUp = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === 'part' && !d.moved) onOpenPart?.(d.id);
    if (d?.kind === 'pan' && !d.moved) {
      if (placing) {
        const w = toWorld(e.clientX, e.clientY);
        onPlaced(addPart(placing, w.x, w.y));
      } else {
        setWireFrom(null);
        onSelect(null);
      }
    }
  };

  const showTip = (e: RPointerEvent, text: string) => {
    const r = svg.current!.getBoundingClientRect();
    setTip({ x: e.clientX - r.left + 14, y: e.clientY - r.top + 14, text });
  };

  const volts = (r: TermRef) => {
    const v = result.termV(r);
    return `${v.toFixed(2)} V`;
  };

  // Which breadboard holes have a wire or a plugged-in leg, and a voltage for any hole of a used strip.
  const plugged = new Set(plugs(project).map((q) => `${q.part}.${q.term}`));
  // parts sitting on a breadboard whose legs miss the holes: those legs are drawn red
  const bbRects = project.parts.filter((q) => q.type === 'breadboard').map((q) => (q.rot % 180 ? { x: q.x, y: q.y, w: BB_H, h: BB_W } : { x: q.x, y: q.y, w: BB_W, h: BB_H }));
  const onBoardArea = (q: StudioPart) => q.type !== 'breadboard' && bbRects.some((r) => Math.abs(q.x - r.x) < r.w / 2 && Math.abs(q.y - r.y) < r.h / 2);
  const bbUsed = new Set<string>();
  const stripHole = new Map<string, string>();
  if (project.parts.some((q) => q.type === 'breadboard')) {
    const bbIds = new Set(project.parts.filter((q) => q.type === 'breadboard').map((q) => q.id));
    for (const w of withBreadboards(project).wires) {
      for (const r of [w.a, w.b]) {
        if ('part' in r && bbIds.has(r.part)) {
          bbUsed.add(`${r.part}.${r.term}`);
          if (!stripHole.has(`${r.part}|${stripOf(r.term)}`)) stripHole.set(`${r.part}|${stripOf(r.term)}`, r.term);
        }
      }
    }
  }
  const holeTip = (bb: string, hole: string, label: string) => {
    const rep = stripHole.get(`${bb}|${stripOf(hole)}`);
    return `${bb} · ${label}${rep ? ` · ${result.termV({ part: bb, term: rep }).toFixed(2)} V` : ''}`;
  };

  /** One part. A breadboard is drawn in two layers: its body under the wires, its holes above them. */
  const renderPart = (part: StudioPart, layer: 'all' | 'body' | 'terms') => {
    const def = compDef(part.type);
    const sel = selection?.kind === 'part' && selection.id === part.id;
    const res = result.parts[part.id];
    const pressable = ['button', 'btnmod', 'joystick', 'touch', 'encoder', 'keypad'].includes(part.type);
    // parts with an on/off setting (switch, tilt, motion, obstacle) flip it with a click
    const toggle = def.props.find((pd) => pd.live && pd.kind === 'choice' && pd.choices?.length === 2);
    const interactive = mode === 'use' && (pressable || Boolean(toggle));
    return (
      <g key={part.id} transform={`translate(${part.x} ${part.y})`}>
        <g transform={`rotate(${part.rot})`}>
          {layer !== 'terms' && (
          <g
            className={`sc-part${interactive ? ' use' : ''}`}
            onPointerDown={(e) => {
              if (placing) return; // placing a part: the click goes to the work area below
              e.stopPropagation();
              onSelect({ kind: 'part', id: part.id });
              if (interactive) {
                if (part.type === 'keypad') {
                  // the key under the pointer, in the keypad's own (unrotated) coordinates
                  const wp = toWorld(e.clientX, e.clientY);
                  const a = (-part.rot * Math.PI) / 180;
                  const dx = wp.x - part.x;
                  const dy = wp.y - part.y;
                  const key = keypadKeyAt(dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a));
                  if (key) {
                    capture(e.target as Element, e.pointerId);
                    onPress(`${part.id}:${key}`, true);
                  }
                } else if (pressable) {
                  capture(e.target as Element, e.pointerId);
                  onPress(part.id, true);
                } else if (toggle) {
                  const [c0, c1] = toggle.choices!.map((c) => c.value);
                  onProject((p) => ({ ...p, parts: p.parts.map((x) => (x.id === part.id ? { ...x, props: { ...x.props, [toggle.key]: x.props[toggle.key] === c0 ? c1 : c0 } } : x)) }));
                }
                return;
              }
              const w = toWorld(e.clientX, e.clientY);
              capture(svg.current!, e.pointerId);
              drag.current = {
                kind: 'part',
                id: part.id,
                dx: w.x - part.x,
                dy: w.y - part.y,
                moved: false,
                ox: part.x,
                oy: part.y,
                // parts plugged into a breadboard travel with it
                attach: part.type === 'breadboard' ? partsOn(project, part.id).map((id) => ({ id, x: project.parts.find((q) => q.id === id)!.x, y: project.parts.find((q) => q.id === id)!.y })) : [],
              };
            }}
            onPointerUp={() => interactive && pressable && part.type !== 'keypad' && onPress(part.id, false)}
            onPointerMove={(e) => showTip(e, `${part.id} · ${def.name}${res?.i !== undefined && Math.abs(res.i) > 1e-5 ? ` · ${(Math.abs(res.i) * 1000).toFixed(1)} mA` : ''}`)}
            onPointerLeave={() => setTip(null)}
          >
            <rect x={-def.w / 2 - 6} y={-def.h / 2 - 6} width={def.w + 12} height={def.h + 12} fill="transparent" />
            <PartGraphic part={part} live={{ result: res, burnt: burnt.has(part.id), pressed: pressed.has(part.id), angle: angles[part.id], running, oled: oleds?.[part.id], lcd: lcds?.[part.id], pixels: pixels?.[part.id], bytes: bytes?.[part.id], held: part.type === 'keypad' ? ([...pressed].find((k) => k.startsWith(`${part.id}:`))?.slice(part.id.length + 1) ?? null) : null }} />
            {sel && <rect x={-def.w / 2 - 8} y={-def.h / 2 - 8} width={def.w + 16} height={def.h + 16} rx={6} fill="none" stroke="#2563eb" strokeDasharray="5 4" strokeWidth={1.5} />}
          </g>
          )}
          {layer !== 'body' && def.terminals.map((t) => {
            const ref: TermRef = { part: part.id, term: t.id };
            const hole = part.type === 'breadboard';
            const used = hole ? bbUsed.has(`${part.id}.${t.id}`) : project.wires.some((w) => sameRef(w.a, ref) || sameRef(w.b, ref)) || plugged.has(ref.part + '.' + ref.term);
            const loose = !hole && !used && onBoardArea(part);
            return (
              <circle
                key={t.id}
                className={`term${hole ? ' hole' : ''}${used ? ' used' : ''}${loose ? ' loose' : ''}${wireFrom && sameRef(wireFrom, ref) ? ' from' : ''}`}
                cx={t.x}
                cy={t.y}
                r={hole ? 3.4 : 4.5}
                onPointerDown={(e) => {
                  if (placing) return; // placing a part: the click goes to the work area below
                  e.stopPropagation();
                  clickTerminal(ref);
                }}
                onPointerMove={(e) => showTip(e, hole ? holeTip(part.id, t.id, t.label) : loose ? `${part.id} · ${t.label} · not in a hole: drag the part a little to click it in` : `${part.id} · ${t.label} · ${volts(ref)}`)}
                onPointerLeave={() => setTip(null)}
              />
            );
          })}
        </g>
        {layer !== 'terms' && (
        <text x={0} y={part.type === 'breadboard' ? -def.h / 2 - 8 : compDef(part.type).terminals.some((t) => t.y < -compDef(part.type).h / 2) ? compDef(part.type).h / 2 + 12 : -compDef(part.type).h / 2 - 12} textAnchor="middle" fontSize={10} fill="#5b5446" pointerEvents="none">
          {part.id}
        </text>
        )}
      </g>
    );
  };

  const fromPos = wireFrom ? termPos(project, board, wireFrom) : null;
  const body = bodyBox(board);
  // white boards (Nucleo) need dark pin labels
  const light = isLightColor(board.model3d.pcb.color);

  return (
    <div className="studio-canvas">
      <svg
        ref={svg}
        className={`${wireFrom ? 'wiring' : ''}${placing ? ' placing' : ''}`}
        onPointerDown={onBgDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setTip(null)}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('text/x-part')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={(e) => {
          const type = e.dataTransfer.getData('text/x-part');
          if (!type) return;
          e.preventDefault();
          const w = toWorld(e.clientX, e.clientY);
          onPlaced(addPart(type, w.x, w.y));
        }}
        role="application"
        aria-label="Circuit canvas"
      >
        <defs>
          <pattern id="grid" width={GRID * 2} height={GRID * 2} patternUnits="userSpaceOnUse">
            <circle cx={1} cy={1} r={1} fill="#d6cdb9" />
          </pattern>
          <filter id="drop" x="-15%" y="-15%" width="140%" height="140%">
            <feDropShadow dx="1.5" dy="3" stdDeviation="2.5" floodColor="#3f3a30" floodOpacity="0.25" />
          </filter>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <rect x={-5000} y={-5000} width={10000} height={10000} fill="url(#grid)" />

          {/* The board */}
          <g className="sc-board">
            <rect x={body.x - 4} y={body.y - 4} width={body.width + 8} height={body.height + 8} rx={8} fill={board.model3d.pcb.color} stroke="#00000033" filter="url(#drop)" />
            <text x={body.x + body.width / 2} y={body.y - 12} textAnchor="middle" fontSize={12} fontWeight={700} fill="#3f3a30">
              {board.name}
            </text>
            <text x={body.x + body.width / 2} y={body.y + body.height / 2} textAnchor="middle" fontSize={9} fill={light ? '#00000055' : '#ffffff66'} fontWeight={700}>
              {board.mcu}
            </text>
            {builtin !== null && builtin !== undefined && (
              <g transform={`translate(${body.x + body.width / 2 - 28} ${body.y + body.height / 2 + 14})`} pointerEvents="none">
                {builtin > 0.02 && <circle r={10 + 8 * builtin} fill="#ffb300" opacity={0.35 + 0.4 * builtin} filter="url(#glow)" />}
                <rect x={-6} y={-4} width={12} height={8} rx={1.5} fill={builtin > 0.02 ? '#ffd54f' : '#7a6a3a'} stroke="#00000055" />
                <text x={9} y={3} fontSize={6} fill={light ? '#1f2937cc' : '#ffffffcc'} fontWeight={700}>L (built-in LED)</text>
              </g>
            )}
            {board.pins.map((pin) => {
              const p = { ...pin, ...pinXY(board, pin) };
              const ref: TermRef = { pin: p.id };
              const kind = p.functions.includes('gnd') ? 'gnd' : p.functions.includes('power') ? 'pwr' : 'sig';
              const pr = result.pins[p.id];
              const high = pr && kind === 'sig' && pr.v > board.logicVoltage / 2;
              const rot = p.side === 'top' ? 90 : p.side === 'bottom' ? -90 : 0;
              const tx = p.side === 'left' ? p.x + 7 : p.side === 'right' ? p.x - 7 : p.x;
              const ty = p.side === 'top' ? p.y + 7 : p.side === 'bottom' ? p.y - 7 : p.y;
              const anchor = p.side === 'right' ? 'end' : 'start';
              return (
                <g key={p.id}>
                  <text x={tx} y={ty} fontSize={5.5} fill={light ? '#1f2937' : '#fff'} dominantBaseline="middle" textAnchor={anchor} transform={rot ? `rotate(${rot} ${tx} ${ty})` : undefined} pointerEvents="none">
                    {p.id}
                  </text>
                  <circle
                    className={`term pin ${kind}${wireFrom && sameRef(wireFrom, ref) ? ' from' : ''}${high ? ' high' : ''}`}
                    cx={p.x}
                    cy={p.y}
                    r={4}
                    onPointerDown={(e) => {
                      if (placing) return; // placing a part: the click goes to the work area below
                      e.stopPropagation();
                      clickTerminal(ref);
                    }}
                    onPointerMove={(e) => showTip(e, `${p.id} · ${p.label}${pr ? ` · ${pr.v.toFixed(2)} V` : ''}`)}
                    onPointerLeave={() => setTip(null)}
                  />
                </g>
              );
            })}
          </g>

          {/* Breadboards lie under the wires */}
          {project.parts.filter((q) => q.type === 'breadboard').map((q) => renderPart(q, 'body'))}

          {/* Wires */}
          {project.wires.map((w) => {
            const a = termPos(project, board, w.a);
            const b = termPos(project, board, w.b);
            if (!a || !b) return null;
            const d = Math.hypot(b.x - a.x, b.y - a.y);
            const sag = Math.min(60, d * 0.25);
            const path = `M${a.x} ${a.y} C${a.x} ${a.y + sag} ${b.x} ${b.y + sag} ${b.x} ${b.y}`;
            const i = result.wires[w.id] ?? 0;
            const ai = Math.abs(i);
            const sel = selection?.kind === 'wire' && selection.id === w.id;
            return (
              <g
                key={w.id}
                className="wire"
                onPointerDown={(e) => {
                  if (placing) return; // placing a part: the click goes to the work area below
                  e.stopPropagation();
                  onSelect({ kind: 'wire', id: w.id });
                }}
                onPointerMove={(e) => showTip(e, `${ai >= 0.0005 ? `${(ai * 1000).toFixed(ai < 0.01 ? 1 : 0)} mA` : 'no current'} · ${volts(w.a)}`)}
                onPointerLeave={() => setTip(null)}
              >
                <path d={path} stroke="transparent" strokeWidth={12} fill="none" />
                {sel && <path d={path} stroke="#2563eb" strokeWidth={9} fill="none" opacity={0.35} />}
                <path d={path} stroke="#3f3a3022" strokeWidth={4.5} fill="none" strokeLinecap="round" transform="translate(1.5 3)" />
                <path d={path} stroke="#00000066" strokeWidth={5.5} fill="none" strokeLinecap="round" />
                <path d={path} stroke={w.color} strokeWidth={3.6} fill="none" strokeLinecap="round" />
                <path d={path} stroke="#ffffff38" strokeWidth={1.1} fill="none" strokeLinecap="round" transform="translate(-0.6 -0.8)" />
                {ai > 0.0005 && (
                  <path
                    d={path}
                    className="flow"
                    stroke="#fffbe6"
                    strokeWidth={2}
                    fill="none"
                    strokeDasharray="3 11"
                    style={{ animationDuration: `${Math.max(0.15, Math.min(3, 0.02 / ai))}s`, animationDirection: i < 0 ? 'reverse' : 'normal' }}
                  />
                )}
              </g>
            );
          })}

          {/* Parts (a breadboard's holes are drawn here, above the wires; its body was drawn below them) */}
          {project.parts.map((part) => renderPart(part, part.type === 'breadboard' ? 'terms' : 'all'))}

          {/* Wire being drawn */}
          {fromPos && cursor && <line x1={fromPos.x} y1={fromPos.y} x2={cursor.x} y2={cursor.y} stroke="#2563eb" strokeWidth={2.5} strokeDasharray="6 5" pointerEvents="none" />}

          {/* Part being placed */}
          {placing && cursor && (
            <g transform={`translate(${snap(cursor.x) + (magnet(project, { type: placing, x: snap(cursor.x), y: snap(cursor.y), rot: 0 })?.dx ?? 0)} ${snap(cursor.y) + (magnet(project, { type: placing, x: snap(cursor.x), y: snap(cursor.y), rot: 0 })?.dy ?? 0)})`} opacity={0.55} pointerEvents="none">
              <PartGraphic part={{ id: '', type: placing, x: 0, y: 0, rot: 0, props: defaultProps(placing) }} live={{ burnt: false, pressed: false, running: false }} />
            </g>
          )}
        </g>
      </svg>
      {tip && (
        <div className="sc-tip" style={{ left: tip.x, top: tip.y }}>
          {tip.text}
        </div>
      )}
      {wireFrom && <div className="sc-hint">Now click the other end of the wire · Esc to cancel</div>}
      {placing && <div className="sc-hint">Click on the canvas to place the {compDef(placing).name}</div>}
      <div className="sc-zoom">
        <button className="icon" onClick={() => onView({ ...view, k: Math.min(3, view.k * 1.2) })} aria-label="Zoom in">＋</button>
        <button className="icon" onClick={() => onView({ ...view, k: Math.max(0.2, view.k / 1.2) })} aria-label="Zoom out">－</button>
        <button className="icon" onClick={() => onView(fitView(project, board, svg.current))} aria-label="Fit everything">⤢</button>
      </div>
    </div>
  );
}

/** True for a light colour such as the white Nucleo board, which needs dark text. */
export function isLightColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

export function removePart(p: StudioProject, id: string): StudioProject {
  return { ...p, parts: p.parts.filter((x) => x.id !== id), wires: p.wires.filter((w) => !('part' in w.a && w.a.part === id) && !('part' in w.b && w.b.part === id)) };
}

/** Where to put a new part so it does not cover the board: pushed just outside it, on the nearest side. */
export function clearOfBoard(board: Board, type: string, x: number, y: number): [number, number] {
  const def = compDef(type);
  const b = bodyBox(board);
  const gap = 16;
  const left = b.x - gap - def.w / 2;
  const right = b.x + b.width + gap + def.w / 2;
  const top = b.y - gap - def.h / 2;
  const bottom = b.y + b.height + gap + def.h / 2;
  if (x <= left || x >= right || y <= top || y >= bottom) return [x, y];
  const moves: [number, number][] = [
    [left, y],
    [right, y],
    [x, top],
    [x, bottom],
  ];
  moves.sort((p, q) => Math.hypot(p[0] - x, p[1] - y) - Math.hypot(q[0] - x, q[1] - y));
  return moves[0];
}

/**
 * A free spot for a new part beside the board, where it overlaps nothing: first the column right of the
 * board, then further right, then below. `scale` is how much bigger loose parts are drawn (3D: PART_3D).
 */
export function freeSpot(project: StudioProject, board: Board, type: string, scale = 1): [number, number] {
  const def = compDef(type);
  const b = bodyBox(board);
  const plugged = new Set(plugs(project).map((p) => p.part));
  const boxes = project.parts.map((p) => {
    const d = compDef(p.type);
    const k = p.type === 'breadboard' || plugged.has(p.id) ? 1 : scale;
    const turned = p.rot % 180 !== 0;
    const w = (turned ? d.h : d.w) * k;
    const h = (turned ? d.w : d.h) * k;
    return { x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 };
  });
  // the board, with room for its name and pin labels
  boxes.push({ x0: b.x - 16, y0: b.y - 30, x1: b.x + b.width + 16, y1: b.y + b.height + 16 });
  const w = (type === 'breadboard' ? def.w : def.w * scale) + 32;
  const h = (type === 'breadboard' ? def.h : def.h * scale) + 32;
  const free = (x: number, y: number) => boxes.every((o) => x + w / 2 <= o.x0 || x - w / 2 >= o.x1 || y + h / 2 <= o.y0 || y - h / 2 >= o.y1);
  const sx = b.x + b.width + 24 + w / 2;
  const sy = b.y + h / 2 - 20;
  let best: [number, number] | null = null;
  let bestCost = Infinity;
  for (let gx = 0; gx < 60; gx++) {
    for (let gy = -10; gy < 60; gy++) {
      const x = sx + gx * 12;
      const y = sy + gy * 12;
      // close to the board wins; down a column (towards the front in 3D) before a new column, up last
      const cost = gx * 1.4 + (gy >= 0 ? gy * 0.5 : -gy * 1.5);
      if (cost < bestCost && free(x, y)) {
        best = [x, y];
        bestCost = cost;
      }
    }
  }
  return best ?? [sx, b.y + b.height + h];
}

export function rotatePart(p: StudioProject, id: string): StudioProject {
  // turned parts that sit on a breadboard click back onto its holes
  return { ...p, parts: p.parts.map((x) => (x.id === id ? seatPart(p, { ...x, rot: ((x.rot + 90) % 360) as StudioPart['rot'] }) : x)) };
}

/** A view that shows the board and every part. */
export function fitView(project: StudioProject, board: Board, el: Element | null): View {
  const w = el?.clientWidth ?? 800;
  const h = el?.clientHeight ?? 560;
  const body = bodyBox(board);
  let x0 = body.x - 30;
  let y0 = body.y - 75; // room for the 2D/3D switch above the board
  let x1 = body.x + body.width + 30;
  let y1 = body.y + body.height + 30;
  for (const p of project.parts) {
    const d = compDef(p.type);
    const r = Math.max(d.w, d.h) / 2 + 30;
    x0 = Math.min(x0, p.x - r);
    y0 = Math.min(y0, p.y - r);
    x1 = Math.max(x1, p.x + r);
    y1 = Math.max(y1, p.y + r);
  }
  const k = Math.min(2, Math.max(0.2, Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.95));
  return { k, x: (w - (x1 - x0) * k) / 2 - x0 * k, y: (h - (y1 - y0) * k) / 2 - y0 * k };
}

export const wireKey = refKey;
