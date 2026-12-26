// The Workbench in 3D: every part of a project on the desk around the board, with jumper cables
// from board pins to part pins. Positions come from the 2D canvas (PX_PER_MM pixels per millimetre),
// so the 3D bench always matches the 2D one. Coordinates here are board millimetres (like Scene).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { Board } from '../../engine';
import { LED_HEX, compDef, resistorBands } from '../../circuit/library';
import { PX_PER_MM, bodyBox } from '../../circuit/layout';
import type { StudioPart, StudioProject, TermRef } from '../../circuit/project';
import type { SolveResult } from '../../circuit/solver';
import type { OledOp } from '../../sim/runtime';
import { LYING, PART_3D, STANDING, partBox } from '../../circuit/arrange';
import { slotPos } from '../../circuit/slots';
import { cableLine, routeWires } from '../../circuit/wireRoute';
import { BB_H, BB_HOLES, BB_HOLE_BY_ID, BB_RAILS, BB_W } from '../../circuit/breadboardLayout';
import { plugs } from '../../circuit/breadboard';
import { AdvancedBody } from './advancedBodies';
import { glow, lightOf, pixelLight } from '../light';
import { glowColor } from './light';
import { LedLight } from './parts';

export interface BenchState {
  project: StudioProject;
  result: SolveResult;
  pressed: Set<string>;
  /** LEDs that got too much current: black instead of coloured. */
  burnt?: Set<string>;
  angles: Record<string, number | undefined>;
  oleds: Record<string, OledOp[] | null | undefined>;
  lcds?: Record<string, { rows: string[]; backlight: boolean } | null | undefined>;
  pixels?: Record<string, number[] | null | undefined>;
  /** TM1637 digits and MAX7219 rows, by part id. */
  bytes?: Record<string, number[] | null | undefined>;
  onPress: (id: string, down: boolean) => void;
  /** Editing in 3D (Edit mode): drag parts, and click two terminals to add a wire. Null in Use mode. */
  edit?: BenchEdit | null;
  /** True while a part is being dragged: the view keeps its framing so the part stays under the mouse. */
  dragging?: boolean;
  /** Receives a function that turns a screen point into a canvas point on the desk or a breadboard (for drops from the parts list). */
  setPicker?: (pick: ((clientX: number, clientY: number) => [number, number] | null) | null) => void;
}

export interface BenchEdit {
  selected: string | null;
  /** First end of a wire being drawn. */
  wireFrom: TermRef | null;
  onSelect: (id: string | null) => void;
  /** A part was clicked without dragging: show its card. */
  onClickPart?: (id: string) => void;
  /** New canvas position of a dragged part's centre. */
  onDrag: (id: string, x: number, y: number, phase: 'start' | 'move' | 'end') => void;
  onTerminal: (r: TermRef) => void;
  /** A part type chosen in the parts list: the next click on the desk or a breadboard places it there. */
  placing: string | null;
  onPlace: (x: number, y: number) => void;
  /** The small toolbar above the selected part. */
  onDetails?: (id: string) => void;
  onRotate?: (id: string) => void;
  onRemove?: (id: string) => void;
  /** "Wire it for me", for parts that can be wired automatically. */
  onAutoWire?: (id: string) => void;
  canAutoWire?: (type: string) => boolean;
}

export { PART_3D };

/** The plug sleeve slides a little over the pin tip, so the cable looks plugged in, not hovering. */
const PIN_LIFT = -0.6;

/** Height of the breadboard's top face above the desk. */
const BB_TOP = 3.2 * PART_3D - 0.6;

/** How far a part plugged into a breadboard sits below its pin tops: the pins go into the holes. */
const SINK = 2.6;

/** Parts with a leg in a breadboard hole. They are drawn at their real size, so every leg lines up with its hole. */
export function onBreadboard(project: StudioProject): Set<string> {
  return new Set(plugs(project).map((p) => p.part));
}

/** Board-millimetre position of a canvas point. */
export function toMM(board: Board, x: number, y: number): [number, number] {
  const b = bodyBox(board);
  return [(x - b.x) / PX_PER_MM, (y - b.y) / PX_PER_MM];
}

/** Bounds (mm) of everything on the bench, board included. */
export function benchBounds(board: Board, project: StudioProject) {
  const { width, depth } = board.model3d.pcb;
  let x0 = 0;
  let z0 = 0;
  let x1 = width;
  let z1 = depth;
  const plugged = onBreadboard(project);
  for (const p of project.parts) {
    const [x, z] = toMM(board, p.x, p.y);
    const def = compDef(p.type);
    const r = (Math.max(def.w, def.h) / PX_PER_MM / 2) * (p.type === 'breadboard' || plugged.has(p.id) ? 1 : PART_3D) + 4;
    x0 = Math.min(x0, x - r);
    z0 = Math.min(z0, z - r);
    x1 = Math.max(x1, x + r);
    z1 = Math.max(z1, z + r);
  }
  // keep free desk to the right of the board in view, where new parts go
  x1 = Math.max(x1, width * 1.9);
  z0 = Math.min(z0, -depth * 0.12);
  // and a strip at the front, so the view buttons at the bottom do not cover the nearest parts
  z1 = Math.max(z1 + 12, depth * 1.12);
  return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, size: Math.max(x1 - x0, z1 - z0) };
}

/** Canvas position of a board-millimetre point (the inverse of toMM). */
export function fromMM(board: Board, x: number, z: number): [number, number] {
  const b = bodyBox(board);
  return [b.x + x * PX_PER_MM, b.y + z * PX_PER_MM];
}

/** The breadboard hole nearest to a point (board mm), if the point is on one. */
function holeAt(board: Board, bb: StudioPart, x: number, z: number): string | null {
  const [mx, mz] = toMM(board, bb.x, bb.y);
  const a = (-bb.rot * Math.PI) / 180;
  const dx = (x - mx) * PX_PER_MM;
  const dz = (z - mz) * PX_PER_MM;
  const ux = dx * Math.cos(a) - dz * Math.sin(a);
  const uz = dx * Math.sin(a) + dz * Math.cos(a);
  let best: string | null = null;
  let bd = 7; // canvas units: a little more than half a hole step
  for (const h of BB_HOLES) {
    const d = Math.hypot(h.x - ux, h.y - uz);
    if (d < bd) {
      bd = d;
      best = h.id;
    }
  }
  return best;
}

/** 3D tops of all board pins (where a jumper plugs in). */
function pinAnchors(board: Board): Map<string, THREE.Vector3> {
  const T = board.model3d.pcb.thickness;
  const out = new Map<string, THREE.Vector3>();
  for (const c of board.model3d.components) {
    if (!c.slots) continue;
    // the same heights the board model draws (see pinTop in Board3D)
    const top = c.kind === 'header-female' || c.kind === 'header-up' ? T + c.h : c.kind === 'header-male' ? T + 1.4 : T + 0.2;
    c.slots.forEach((slot, j) => {
      if (slot.startsWith('~') || out.has(slot)) return;
      const [x, z] = slotPos(c, j);
      out.set(slot, new THREE.Vector3(x, top, z));
    });
  }
  return out;
}

/** World (board-mm) position of a part terminal: the tip of its pin, just above the desk. */
function termPoint(board: Board, part: StudioPart, term: string, desk: number, plugged: boolean): THREE.Vector3 | null {
  const t = compDef(part.type).terminals.find((x) => x.id === term);
  if (!t) return null;
  const a = (part.rot * Math.PI) / 180;
  const ox = (t.x * Math.cos(a) - t.y * Math.sin(a)) / PX_PER_MM;
  const oz = (t.x * Math.sin(a) + t.y * Math.cos(a)) / PX_PER_MM;
  const [mx, mz] = toMM(board, part.x, part.y);
  if (part.type === 'breadboard') return new THREE.Vector3(mx + ox, desk + BB_TOP, mz + oz);
  if (plugged) return new THREE.Vector3(mx + ox, desk + BB_TOP - SINK + 3.2, mz + oz);
  return new THREE.Vector3(mx + ox * PART_3D, desk + 3.2 * PART_3D - 0.6, mz + oz * PART_3D);
}

export function BenchParts({ board, bench, desk, labels = true }: { board: Board; bench: BenchState; desk: number; labels?: boolean }) {
  const anchors = useMemo(() => pinAnchors(board), [board]);
  const { project, result } = bench;
  const plugged = useMemo(() => onBreadboard(project), [project]);
  const edit = bench.edit ?? null;
  const root = useRef<THREE.Group>(null);
  const controls = useThree((st) => st.controls) as unknown as { enabled: boolean } | null;
  const camera = useThree((st) => st.camera);
  const gl = useThree((st) => st.gl);
  // the part being dragged: offset from the mouse to its centre (mm), where the press started, the hole under it
  const drag = useRef<{ id: string; dx: number; dz: number; sx: number; sy: number; moved: boolean; hole: string | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<{ key: string; label: string; pos: THREE.Vector3 } | null>(null);
  const toLocal = (world: THREE.Vector3) => root.current!.worldToLocal(world.clone());
  /** Where the mouse points on the desk, or on a breadboard's top when it is over one (so drops land under the mouse). */
  const surfacePoint = (e: ThreeEvent<PointerEvent>, ignore?: string): THREE.Vector3 | null => {
    const top = e.intersections.find((i) => i.object.userData.bbTop && i.object.userData.bbTop !== ignore);
    if (top) return top.point.clone();
    return e.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -desk), new THREE.Vector3());
  };

  const endDrag = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(false);
    if (controls) controls.enabled = true;
    edit?.onDrag(d.id, 0, 0, 'end');
    // a click (no drag) on a breadboard hole starts or ends a wire there
    if (!d.moved && d.hole) edit?.onTerminal({ part: d.id, term: d.hole });
    else if (!d.moved) edit?.onClickPart?.(d.id);
  };
  // Dropping a part from the parts list: screen point -> canvas point on a breadboard's top or the desk.
  const { setPicker } = bench;
  useEffect(() => {
    if (!setPicker) return;
    setPicker((cx, cy) => {
      if (!root.current) return null;
      const r = gl.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
      const top = ray.intersectObject(root.current, true).find((h) => h.object.userData.bbTop);
      const hit = top ? top.point.clone() : ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -desk), new THREE.Vector3());
      if (!hit) return null;
      const l = root.current.worldToLocal(hit);
      return fromMM(board, l.x, l.z);
    });
    return () => setPicker(null);
  }, [setPicker, camera, gl, board, desk]);

  // the latest endDrag (it reads the latest edit callbacks)
  const endRef = useRef(endDrag);
  endRef.current = endDrag;

  /** Placing a part chosen in the parts list: put it where the mouse points (desk or breadboard top). */
  const placeFrom = (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    if (!edit?.placing || !root.current) return;
    e.stopPropagation();
    const hit = surfacePoint(e as ThreeEvent<PointerEvent>);
    if (!hit) return;
    const l = toLocal(hit);
    const [x, y] = fromMM(board, l.x, l.z);
    edit.onPlace(x, y);
  };
  const pressPart = (e: ThreeEvent<PointerEvent>, part: StudioPart) => (edit?.placing ? placeFrom(e) : startDrag(e, part));

  const startDrag = (e: ThreeEvent<PointerEvent>, part: StudioPart) => {
    if (!edit || e.button !== 0 || edit.placing) return;
    e.stopPropagation();
    const hit = surfacePoint(e, part.type === 'breadboard' ? part.id : undefined);
    if (!hit || !root.current) return;
    const l = toLocal(hit);
    const [px, pz] = toMM(board, part.x, part.y);
    const top = part.type === 'breadboard' ? toLocal(e.point) : null;
    drag.current = { id: part.id, dx: px - l.x, dz: pz - l.z, sx: e.clientX, sy: e.clientY, moved: false, hole: top ? holeAt(board, part, top.x, top.z) : null };
    if (controls) controls.enabled = false;
    // listen for the release right away: a quick click can let go before React has re-rendered
    const up = () => {
      window.removeEventListener('pointerup', up);
      endRef.current();
    };
    window.addEventListener('pointerup', up);
    setDragging(true);
    // a press on a breadboard hole may be a click (to wire); the board is only picked up once it moves
    if (!drag.current.hole) edit.onDrag(part.id, part.x, part.y, 'start');
  };
  const moveDrag = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d || !edit) return;
    e.stopPropagation();
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
    if (!d.moved && d.hole) {
      const p = project.parts.find((q) => q.id === d.id);
      if (p) edit.onDrag(d.id, p.x, p.y, 'start');
    }
    d.moved = true;
    setHover(null);
    const hit = surfacePoint(e, project.parts.find((q) => q.id === d.id)?.type === 'breadboard' ? d.id : undefined);
    if (!hit) return;
    const l = toLocal(hit);
    const [x, y] = fromMM(board, l.x + d.dx, l.z + d.dz);
    edit.onDrag(d.id, x, y, 'move');
  };
  const termHandlers = (key: string, label: string, pos: THREE.Vector3, ref: TermRef) =>
    edit && !edit.placing
      ? {
          onPointerDown: (e: ThreeEvent<PointerEvent>) => e.stopPropagation(),
          onClick: (e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (e.delta <= 6) edit.onTerminal(ref);
          },
          onPointerOver: (e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
            setHover({ key, label, pos });
          },
          onPointerOut: () => {
            document.body.style.cursor = '';
            setHover((h) => (h?.key === key ? null : h));
          },
        }
      : {};
  const end = (r: TermRef): THREE.Vector3 | null => {
    if ('pin' in r) {
      const a = anchors.get(r.pin);
      return a ? a.clone().setY(a.y + PIN_LIFT) : null;
    }
    const part = project.parts.find((p) => p.id === r.part);
    return part ? termPoint(board, part, r.term, desk, plugged.has(part.id)) : null;
  };
  const from = edit?.wireFrom && !('pin' in edit.wireFrom) ? end(edit.wireFrom) : null;
  const breadboards = project.parts.filter((p) => p.type === 'breadboard');
  /** The breadboards and loose parts on the desk (mm) with the height a cable needs above them. */
  const over = project.parts.filter((p) => !plugged.has(p.id)).map((p): Over => {
    const bb = p.type === 'breadboard';
    const b = partBox(p, bb ? 1 : PART_3D, false);
    return [...toMM(board, b.x0, b.y0), ...toMM(board, b.x1, b.y1), desk + (bb ? BB_TOP + 7 : 10)];
  });
  // The names of parts step aside when they would cover a display that shows something.
  const names = useRef(new Map<string, HTMLElement>());
  const nameRef = (id: string) => (el: HTMLElement | null) => void (el ? names.current.set(id, el) : names.current.delete(id));
  const faces = project.parts
    .filter((p) => bench.oleds[p.id] || bench.lcds?.[p.id] || (p.type !== 'neopixel' && bench.bytes?.[p.id]))
    .map((p) => {
      const on = plugged.has(p.id);
      const b = partBox(p, on ? 1 : PART_3D, false);
      const [x0, z0] = toMM(board, b.x0, b.y0);
      const [x1, z1] = toMM(board, b.x1, b.y1);
      const y = desk + (on ? BB_TOP + 4 : 5 * PART_3D);
      return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, y, z));
    });
  // the way of every cable, around displays and other parts
  const routes = useMemo(
    () =>
      routeWires(project, board, PART_3D, (id) => {
        const a = anchors.get(id);
        if (!a) return null;
        const [x, y] = fromMM(board, a.x, a.z);
        return { x, y };
      }),
    [project, board, anchors],
  );
  return (
    <group ref={root}>
      {project.parts.map((p) =>
        p.type === 'breadboard' ? (
          <Breadboard
            key={p.id}
            board={board}
            part={p}
            desk={desk}
            selected={edit?.selected === p.id}
            onDown={edit ? (e) => pressPart(e, p) : undefined}
            onHover={
              edit
                ? (e) => {
                    if (drag.current) return;
                    const l = toLocal(e.point);
                    const h = holeAt(board, p, l.x, l.z);
                    const info = h ? BB_HOLE_BY_ID.get(h) : null;
                    document.body.style.cursor = h ? 'pointer' : 'grab';
                    setHover(h && info ? { key: `h:${p.id}.${h}`, label: `${p.id}, ${info.label}`, pos: termPoint(board, p, h, desk, false)! } : null);
                  }
                : undefined
            }
            onLeave={() => {
              document.body.style.cursor = '';
              setHover((h) => (h?.key.startsWith(`h:${p.id}.`) ? null : h));
            }}
          />
        ) : (
          <Part3D key={p.id} board={board} part={p} desk={desk} bench={bench} plugged={plugged.has(p.id)} selected={edit?.selected === p.id} onDown={edit ? (e) => pressPart(e, p) : undefined} />
        ),
      )}
      {labels && <NamesOffScreens root={root} names={names} faces={faces} />}
      {/* The board's name at its back edge */}
      {labels && (
        <Html position={[board.model3d.pcb.width * 0.5, desk + 14, -3]} center zIndexRange={[3, 1]} style={{ pointerEvents: 'none' }}>
          <span className="bench-label board" ref={nameRef('board')}>
            {board.name}
          </span>
        </Html>
      )}
      {/* Name labels, and the toolbar of the selected part */}
      {project.parts.map((p) => {
        if (p.type === 'breadboard' && !(edit && edit.selected === p.id)) return null;
        const def = compDef(p.type);
        const [x, z] = toMM(board, p.x, p.y);
        const on = plugged.has(p.id);
        const k = on || p.type === 'breadboard' ? 1 : PART_3D;
        const y = desk + (on ? BB_TOP : 0) + (p.type === 'breadboard' ? 6 : 9 * k);
        const sel = Boolean(edit && edit.selected === p.id && !dragging && !edit.placing);
        if (!sel && !labels) return null;
        const short = def.name.replace(/\s*\(.*\)$/, '');
        return (
          <Html key={`o:${p.id}`} position={[x, y, z - ((def.h / PX_PER_MM) * k) / 2]} center zIndexRange={sel ? [4, 4] : [3, 1]} style={{ pointerEvents: sel ? 'auto' : 'none' }}>
            <div className={`bench-over${sel ? ' sel' : ''}`}>
              {sel && edit && (
                <div className="bench-tools" role="toolbar" aria-label={`${p.id} tools`} onPointerDown={(e) => e.stopPropagation()}>
                  {edit.onDetails && <button onClick={() => edit.onDetails!(p.id)} title="Settings and connections of this part">Details</button>}
                  {edit.onRotate && p.type !== 'breadboard' && <button onClick={() => edit.onRotate!(p.id)} title="Turn it a quarter (R)">Turn</button>}
                  {edit.onAutoWire && edit.canAutoWire?.(p.type) && <button onClick={() => edit.onAutoWire!(p.id)} title="Connect its pins to free board pins">Wire it</button>}
                  {edit.onRemove && <button className="danger" onClick={() => edit.onRemove!(p.id)} title="Remove this part and its wires (Delete)">Remove</button>}
                </div>
              )}
              {labels && p.type !== 'breadboard' && (
                <span className="bench-label" ref={nameRef(p.id)}>
                  <b>{p.id}</b> {short}
                </span>
              )}
            </div>
          </Html>
        );
      })}
      {/* Edit mode: every part leg can start or end a wire */}
      {edit &&
        project.parts.map((p) =>
          p.type === 'breadboard'
            ? null
            : compDef(p.type).terminals.map((t) => {
                const pos = termPoint(board, p, t.id, desk, plugged.has(p.id))!;
                const key = `t:${p.id}.${t.id}`;
                const on = hover?.key === key;
                return (
                  <mesh key={key} position={pos} {...termHandlers(key, `${p.id} ${t.label}`, pos, { part: p.id, term: t.id })}>
                    <sphereGeometry args={[on ? 1.1 : plugged.has(p.id) ? 0.6 : 0.85, 14, 10]} />
                    <meshStandardMaterial color={on ? '#2563eb' : '#fde68a'} emissive={on ? '#2563eb' : '#000000'} emissiveIntensity={on ? 0.5 : 0} transparent opacity={on ? 0.95 : 0.45} depthWrite={false} />
                  </mesh>
                );
              }),
        )}
      {hover?.key.startsWith('h:') && (
        <mesh position={hover.pos} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.7, 1.25, 20]} />
          <meshBasicMaterial color="#2563eb" />
        </mesh>
      )}
      {from && (
        <mesh position={from}>
          <sphereGeometry args={[1.4, 16, 12]} />
          <meshStandardMaterial color="#f97316" emissive="#f97316" emissiveIntensity={0.8} />
        </mesh>
      )}
      {hover && (
        <Html position={[hover.pos.x, hover.pos.y + 3, hover.pos.z]} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
          <div className="hover-tip">{hover.label}</div>
        </Html>
      )}
      {/* placing a part chosen in the parts list: a click on the desk or a breadboard puts it there */}
      {edit?.placing && (
        <mesh
          position={[0, desk + 0.01, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          onPointerOver={() => (document.body.style.cursor = 'crosshair')}
          onPointerOut={() => (document.body.style.cursor = '')}
          onPointerDown={(e) => e.button === 0 && placeFrom(e)}
        >
          <planeGeometry args={[6000, 6000]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {/* while dragging: an invisible floor that follows the mouse */}
      {dragging && (
        <mesh position={[0, desk, 0]} rotation={[-Math.PI / 2, 0, 0]} onPointerMove={moveDrag}>
          <planeGeometry args={[6000, 6000]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
      {project.wires.map((w) => {
        const a = end(w.a);
        const b = end(w.b);
        if (!a || !b) return null;
        const plan = (routes.get(w.id)?.points ?? []).map((p) => toMM(board, p.x, p.y));
        // on a breadboard cables stay in the air, above the parts there
        const high = [w.a, w.b].some((r) => 'part' in r && (plugged.has(r.part) || breadboards.some((q) => q.id === r.part)));
        return <Cable key={w.id} a={a} b={b} plan={plan} board={board} over={over} desk={high ? null : desk} color={w.color} current={Math.abs(result.wires[w.id] ?? 0)} />;
      })}
    </group>
  );
}

/** Do a rectangle on the screen and a four-sided face touch? */
function touches(r: { x0: number; y0: number; x1: number; y1: number }, face: { x: number; y: number }[]): boolean {
  const rect = [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }];
  const axes = [{ x: 1, y: 0 }, { x: 0, y: 1 }, ...face.map((p, i) => ({ x: face[(i + 1) % 4].y - p.y, y: p.x - face[(i + 1) % 4].x }))];
  return axes.every((a) => {
    const [u, v] = [rect, face].map((ps) => ps.map((p) => p.x * a.x + p.y * a.y));
    return Math.max(...u) > Math.min(...v) && Math.max(...v) > Math.min(...u);
  });
}

/** Hides the name labels that lie over a display which is on, seen from where the camera is now. */
function NamesOffScreens({ root, names, faces }: { root: React.RefObject<THREE.Group | null>; names: React.RefObject<Map<string, HTMLElement>>; faces: THREE.Vector3[][] }) {
  const tick = useRef(0);
  useFrame(({ camera, gl }) => {
    if (tick.current++ % 8 || !root.current || !names.current) return;
    const c = gl.domElement.getBoundingClientRect();
    const seen = faces.map((f) =>
      f.map((q) => {
        const v = root.current!.localToWorld(q.clone()).project(camera);
        return { x: c.left + ((v.x + 1) / 2) * c.width, y: c.top + ((1 - v.y) / 2) * c.height };
      }),
    );
    for (const el of names.current.values()) {
      const r = el.getBoundingClientRect();
      el.classList.toggle('away', seen.some((f) => touches({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }, f)));
    }
  });
  return null;
}

type Over = [x0: number, z0: number, x1: number, z1: number, height: number];

/** A flexible jumper cable along its route (`plan`, in board millimetres), with plug sleeves at both ends. */
function Cable({ a, b, plan, board, over, desk, color, current }: { a: THREE.Vector3; b: THREE.Vector3; plan: [number, number][]; board: Board; over: Over[]; desk: number | null; color: string; current: number }) {
  const key = [a.y, b.y, desk ?? 'air', ...plan.flat(), ...over.flat()].map((n) => (typeof n === 'number' ? n.toFixed(2) : n)).join();
  const geo = useMemo(() => {
    const { width, depth, thickness: T } = board.model3d.pcb;
    /** Height a cable needs above the board, its parts and the breadboards here. */
    const tallAt = (x: number, z: number) => {
      let top = x > -2 && x < width + 2 && z > -2 && z < depth + 2 ? T + 2 : -Infinity;
      for (const [x0, z0, x1, z1, h] of over) if (x > x0 && x < x1 && z > z0 && z < z1) top = Math.max(top, h);
      for (const c of board.model3d.components) {
        const [w, d] = [c.w ?? 0, c.d ?? 0];
        if (w && d && x > c.x - 1.5 && x < c.x + w + 1.5 && z > c.y - 1.5 && z < c.y + d + 1.5) top = Math.max(top, T + c.h + 2.5);
      }
      return top;
    };
    const line = cableLine(plan.map(([x, y]) => ({ x, y })), a.y, b.y, desk, tallAt);
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), Math.max(48, line.length * 4), 0.45, 8, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, board]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.55, emissive: color, emissiveIntensity: 0 }), [color]);
  // Cables carrying current glow faintly, so you can see where it flows.
  useEffect(() => {
    mat.emissiveIntensity = current > 0.0005 ? Math.min(0.35, 0.08 + current * 8) : 0;
  }, [mat, current]);
  useEffect(() => () => mat.dispose(), [mat]);
  return (
    <group>
      <mesh geometry={geo} material={mat} castShadow />
      {[a, b].map((p, i) => (
        <mesh key={i} position={[p.x, p.y + 2, p.z]} castShadow>
          <boxGeometry args={[1.3, 4, 1.3]} />
          <meshStandardMaterial color="#1b1b1b" roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

const PCB_BLUE = new THREE.MeshStandardMaterial({ color: '#1e5aa8', roughness: 0.5 });
const BLACK = new THREE.MeshStandardMaterial({ color: '#1d1d1f', roughness: 0.45 });
const METAL = new THREE.MeshStandardMaterial({ color: '#c8ccd0', roughness: 0.3, metalness: 0.8 });
const GOLD = new THREE.MeshStandardMaterial({ color: '#d4a537', roughness: 0.3, metalness: 0.9 });
const WHITE = new THREE.MeshStandardMaterial({ color: '#f1f1ee', roughness: 0.5 });
/** Parts on a small blue board with gold header pins. */
const MODULES = new Set(['oled', 'hcsr04', 'lcd1602', 'joystick', 'touch', 'pir', 'irobstacle', 'sound', 'gas', 'flame', 'l298n', 'encoder', 'mpu6050', 'ds3231', 'tm1637', 'max7219', 'hall', 'acs712', 'levelshift', 'buck']);
const LEAD = new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.35, metalness: 0.85 });

function Part3D({ board, part, desk, bench, plugged, selected, onDown }: { board: Board; part: StudioPart; desk: number; bench: BenchState; plugged: boolean; selected: boolean; onDown?: (e: ThreeEvent<PointerEvent>) => void }) {
  const def = compDef(part.type);
  const [x, z] = toMM(board, part.x, part.y);
  const w = def.w / PX_PER_MM;
  const d = def.h / PX_PER_MM;
  const r = bench.result.parts[part.id] ?? {};
  const interactive = !onDown && (part.type === 'button' || part.type === 'btnmod' || part.type === 'encoder');
  const down = bench.pressed.has(part.id);
  const press = interactive
    ? {
        onPointerDown: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          bench.onPress(part.id, true);
        },
        onPointerUp: () => bench.onPress(part.id, false),
        onPointerOver: () => (document.body.style.cursor = 'pointer'),
        onPointerOut: () => (document.body.style.cursor = ''),
      }
    : {};
  const module = part.type.endsWith('mod') || MODULES.has(part.type);
  const H = 1.6;
  // where the body starts above the desk (or the breadboard), so legs reach it instead of leaving a gap
  const bodyY = module ? 4.2 : plugged ? 3 : 0.2;
  const legTop = part.type === 'led' || part.type === 'rgbled' ? bodyY + 6.2 : 3.2;
  // modules have gold header pins; loose parts have thin tinned (silver) leads
  const legMat = module ? GOLD : LEAD;
  const legW = module ? 0.64 : 0.45;
  // The 2D drawings show these parts from the side, legs below the body. On the desk the body sits right on top of its
  // legs, or lies right behind them.
  const overLegs = STANDING.has(part.type) || LYING.has(part.type);
  const lx = overLegs ? def.terminals.reduce((a, t) => a + t.x, 0) / def.terminals.length / PX_PER_MM : 0;
  const lz = overLegs ? def.terminals.reduce((a, t) => a + t.y, 0) / def.terminals.length / PX_PER_MM - (LYING.has(part.type) ? d * 0.4 + 0.2 : 0) : 0;
  return (
    // On a breadboard: real size, pins pushed into the holes and the body resting just above the board.
    <group
      position={[x, plugged ? desk + BB_TOP - SINK : desk, z]}
      rotation={[0, (-part.rot * Math.PI) / 180, 0]}
      scale={plugged ? 1 : PART_3D}
      onPointerDown={onDown}
      onPointerOver={onDown ? () => (document.body.style.cursor = 'grab') : undefined}
      onPointerOut={onDown ? () => (document.body.style.cursor = '') : undefined}
    >
      {selected && (
        <mesh position={[0, plugged ? SINK + 0.08 : 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w + 3, d + 3]} />
          <meshBasicMaterial color="#3b82f6" transparent opacity={0.3} depthWrite={false} />
        </mesh>
      )}
      {/* the part's pins, standing on the desk */}
      {def.terminals.map((t) => (
        <mesh key={t.id} position={[t.x / PX_PER_MM, legTop / 2, t.y / PX_PER_MM]} material={legMat} castShadow>
          <boxGeometry args={[legW, legTop, legW]} />
        </mesh>
      ))}
      {module && (
        <RoundedBox args={[w, H, d]} radius={0.3} position={[0, 3.4, 0]} material={PCB_BLUE} castShadow receiveShadow />
      )}
      <group position={[lx, bodyY, lz]} {...press}>
        {AdvancedBody({ part, r, w, d, angle: bench.angles[part.id], bytes: bench.bytes?.[part.id], pressed: bench.pressed, onKey: onDown ? undefined : (key, isDown) => bench.onPress(`${part.id}:${key}`, isDown) }) ?? (
          <Body part={part} r={r} w={w} d={d} down={down} burnt={bench.burnt?.has(part.id)} floor={module ? 0 : (plugged ? SINK : 0) - bodyY} angle={bench.angles[part.id]} oled={bench.oleds[part.id]} lcd={bench.lcds?.[part.id]} pixels={bench.pixels?.[part.id]} />
        )}
      </group>
    </group>
  );
}

/** `floor`: the height of the surface under the body, for the light that falls on it. */
function Body({ part, r, w, d, down, burnt, floor, angle, oled, lcd, pixels }: { part: StudioPart; r: SolveResult['parts'][string]; w: number; d: number; down: boolean; burnt?: boolean; floor: number; angle?: number; oled?: OledOp[] | null; lcd?: { rows: string[]; backlight: boolean } | null; pixels?: number[] | null }) {
  const P = part.props;
  switch (part.type) {
    case 'ledmod':
    case 'led': {
      const col = LED_HEX[String(P.color)] ?? '#ff3b30';
      return <LedDome color={col} off={burnt ? '#2e2e2e' : col} level={r.brightness ?? 0} radius={part.type === 'led' ? 2.5 : 1.6} y={part.type === 'led' ? 6 : 0} rim={part.type === 'led'} floor={floor} pool={part.type === 'led' ? 26 : d} />;
    }
    case 'rgbmod':
    case 'rgbled': {
      const { hue, level } = lightOf(...(r.rgb ?? [0, 0, 0]));
      return <LedDome color={hue} off="#f4f4f4" level={level} radius={part.type === 'rgbled' ? 2.7 : 1.8} y={part.type === 'rgbled' ? 6 : 0} rim={part.type === 'rgbled'} floor={floor} pool={part.type === 'rgbled' ? 26 : d} />;
    }
    case 'btnmod':
    case 'button':
      return (
        <group>
          <mesh position={[0, 1.2, 0]} material={BLACK} castShadow>
            <boxGeometry args={[6, 2.4, 6]} />
          </mesh>
          <mesh position={[0, down ? 2.6 : 3.2, 0]} castShadow>
            <cylinderGeometry args={[1.8, 1.8, 1.6, 24]} />
            <meshStandardMaterial color={down ? '#8b1d1d' : '#d32f2f'} roughness={0.4} />
          </mesh>
        </group>
      );
    case 'knobmod':
    case 'pot':
      return (
        <group rotation={[0, -(-135 + Number(P.pos) * 270) * (Math.PI / 180), 0]}>
          <mesh position={[0, 1.5, 0]} material={BLACK} castShadow>
            <cylinderGeometry args={[2.6, 2.8, 3, 24]} />
          </mesh>
          <mesh position={[0, 3.1, -1.4]} material={WHITE}>
            <boxGeometry args={[0.6, 0.3, 2.2]} />
          </mesh>
        </group>
      );
    case 'buzzmod':
    case 'buzzer':
      return (
        <group>
          <mesh position={[0, 2.2, 0]} material={BLACK} castShadow>
            <cylinderGeometry args={[3.5, 3.5, 4.4, 32]} />
          </mesh>
          <mesh position={[0, 4.45, 0]}>
            <cylinderGeometry args={[0.6, 0.6, 0.1, 16]} />
            <meshStandardMaterial color={r.on ? '#f59e0b' : '#444'} emissive={r.on ? '#f59e0b' : '#000'} emissiveIntensity={r.on ? 1 : 0} />
          </mesh>
        </group>
      );
    case 'oled':
      return <OledFace w={w} d={d} ops={oled} />;
    case 'lcd1602':
      return <LcdFace w={w} d={d} lcd={lcd} />;
    case 'neopixel':
      return (
        <group>
          <mesh position={[0, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]} material={BLACK}>
            <ringGeometry args={[w * 0.28, w * 0.46, 40]} />
          </mesh>
          {Array.from({ length: Number(P.count) }, (_, i) => {
            const a = (i / Number(P.count)) * Math.PI * 2 - Math.PI / 2;
            const { hue, level } = pixelLight(pixels?.[i] ?? 0);
            const [px, pz] = [Math.cos(a) * w * 0.37, Math.sin(a) * w * 0.37];
            return (
              <group key={i}>
                <mesh position={[px, 1, pz]}>
                  <boxGeometry args={[1.2, 0.8, 1.2]} />
                  <meshStandardMaterial color="#f2f2f2" />
                </mesh>
                <mesh position={[px, 1, pz]} renderOrder={4}>
                  <boxGeometry args={[1.22, 0.82, 1.22]} />
                  <Shine color={hue} level={level} />
                </mesh>
                <LedLight x={px} z={pz} floor={0.62} color={glowColor(hue)} level={level} pool={7} bulb={{ up: 0.6, halo: 6 }} />
              </group>
            );
          })}
        </group>
      );
    case 'seg7': {
      const segs = r.segs ?? [];
      // segment positions on the face: a, b, c, d, e, f, g (x, z, horizontal?)
      const pos: [number, number, boolean][] = [[0, -0.36, true], [0.2, -0.18, false], [0.2, 0.18, false], [0, 0.36, true], [-0.2, 0.18, false], [-0.2, -0.18, false], [0, 0, true]];
      return (
        <group>
          <mesh position={[0, 2, 0]} material={BLACK} castShadow>
            <boxGeometry args={[w * 0.9, 4, d * 0.75]} />
          </mesh>
          {pos.map(([x, z, hz], i) => {
            const on = glow(segs[i] ?? 0);
            return (
              <mesh key={i} position={[x * w, 4.05, z * d * 0.8]}>
                <boxGeometry args={hz ? [w * 0.32, 0.1, 0.8] : [0.8, 0.1, d * 0.26]} />
                <meshStandardMaterial color={new THREE.Color('#3a1414').lerp(new THREE.Color('#ff3b30'), on)} emissive="#ff3b30" emissiveIntensity={2 * on} />
              </mesh>
            );
          })}
        </group>
      );
    }
    case 'hcsr04':
      return (
        <group>
          {[-w * 0.24, w * 0.24].map((x) => (
            <mesh key={x} position={[x, 3, -0.4]} rotation={[0, 0, 0]} material={METAL} castShadow>
              <cylinderGeometry args={[3.1, 3.1, 6, 28]} />
            </mesh>
          ))}
        </group>
      );
    case 'relaymod':
    case 'relay':
      return (
        <group>
          <RoundedBox args={[w * 0.45, 6, d * 0.65]} radius={0.4} position={[-w * 0.05, 3, 0]} castShadow>
            <meshStandardMaterial color="#1d4ed8" roughness={0.4} />
          </RoundedBox>
          <mesh position={[-w * 0.38, 0.6, d * 0.3]}>
            <sphereGeometry args={[0.7, 12, 12]} />
            <meshStandardMaterial color={r.on ? '#ef4444' : '#4a1010'} emissive={r.on ? '#ef4444' : '#000'} emissiveIntensity={r.on ? 1.5 : 0} />
          </mesh>
        </group>
      );
    case 'servo':
      return (
        <group>
          <RoundedBox args={[w * 0.8, 9, d * 0.6]} radius={0.6} position={[0, 4.5, 0]} castShadow>
            <meshStandardMaterial color="#1d4ed8" roughness={0.45} />
          </RoundedBox>
          <group position={[-w * 0.2, 9.6, 0]} rotation={[0, (((angle ?? 90) - 90) * Math.PI) / 180, 0]}>
            <mesh material={WHITE} castShadow>
              <cylinderGeometry args={[1.6, 1.6, 1.2, 20]} />
            </mesh>
            <mesh position={[0, 0.2, -4]} material={WHITE} castShadow>
              <boxGeometry args={[2, 0.8, 9]} />
            </mesh>
          </group>
        </group>
      );
    case 'motor':
      return <Motor speed={r.speed ?? 0} w={w} />;
    case 'battery':
      return (
        <RoundedBox args={[w * 0.9, 10, d * 0.9]} radius={1} position={[0, 5, 0]} castShadow>
          <meshStandardMaterial color={Number(P.volts) === 9 ? '#1d1d1f' : '#2f6b3a'} roughness={0.5} />
        </RoundedBox>
      );
    case 'resistor':
      return (
        <AxialPart part={part} y={1.6} r={1} length={w * 0.55} color="#d8c08e">
          {/* the rings are where the 2D drawing has them */}
          {resistorBands(Number(P.ohms)).map((c, i) => (
            <Ring key={i} at={(-13 + i * 7 + (i === 3 ? 6 : 0)) / PX_PER_MM} r={1.03} width={0.85} color={c} />
          ))}
        </AxialPart>
      );
    case 'diode':
      return (
        <AxialPart part={part} y={1.2} r={0.9} length={w * 0.5} color="#1d1d1f">
          <Ring at={2.45} r={0.93} width={0.95} color="#d4d4d8" />
        </AxialPart>
      );
    case 'npn':
    case 'pnp':
    case 'nmos':
      return (
        <mesh position={[0, 4, 0]} material={BLACK} castShadow>
          <boxGeometry args={[4.6, 4.6, 1.6]} />
        </mesh>
      );
    case 'dht22':
      return (
        <group>
          <RoundedBox args={[w * 0.8, 3, d * 0.8]} radius={0.4} position={[0, 1.5, 0]} castShadow receiveShadow>
            <meshStandardMaterial color="#e3e5e8" roughness={0.6} />
          </RoundedBox>
          {/* the openings the air goes through */}
          {[-0.24, -0.08, 0.08, 0.24].map((k) => (
            <mesh key={k} position={[0, 3.02, d * k]}>
              <boxGeometry args={[w * 0.56, 0.06, d * 0.07]} />
              <meshStandardMaterial color="#7c828b" roughness={0.8} />
            </mesh>
          ))}
        </group>
      );
    default:
      return (
        <RoundedBox args={[w * 0.8, 3, d * 0.8]} radius={0.4} position={[0, 1.5, 0]} castShadow>
          <meshStandardMaterial color={part.type === 'bme280' ? '#6d28d9' : '#555'} roughness={0.5} />
        </RoundedBox>
      );
  }
}

/** The shape of an LED: a round body, and the flange at the bottom of a 5 mm one, where its legs come out. */
function LedShape({ radius, rim, on, children }: { radius: number; rim: boolean; on?: boolean; children: ReactNode }) {
  const as = on ? { renderOrder: 4, raycast: () => null } : { castShadow: true };
  return (
    <group scale={on ? 1.01 : 1}>
      {rim && (
        <mesh position={[0, 0.25, 0]} {...as}>
          <cylinderGeometry args={[radius * 1.15, radius * 1.15, 0.5, 24]} />
          {children}
        </mesh>
      )}
      <mesh position={[0, radius * 0.6, 0]} {...as}>
        <cylinderGeometry args={[radius, radius, radius * 1.2, 24]} />
        {children}
      </mesh>
      <mesh position={[0, radius * 1.2, 0]} {...as}>
        <sphereGeometry args={[radius, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        {children}
      </mesh>
    </group>
  );
}

/**
 * What an LED looks like when it is on, over what it looks like when it is off (0 = off, 1 = full).
 * It is always there: making a new kind of material takes a moment, and the desk would stop when the first LED turns on.
 */
const Shine = ({ color, level }: { color: string; level: number }) => (
  <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.15 + 0.5 * level} toneMapped={false} transparent opacity={glow(level)} depthWrite={false} roughness={0.25} />
);

/** An LED. When it is on, its light also falls on the surface `floor`, `pool` mm wide. */
function LedDome({ color, off = color, level, radius, y, floor, pool, rim = false }: { color: string; off?: string; level: number; radius: number; y: number; floor: number; pool: number; rim?: boolean }) {
  return (
    <>
      <group position={[0, y, 0]}>
        <LedShape radius={radius} rim={rim}>
          <meshStandardMaterial color={off} transparent opacity={0.85} emissive={off} emissiveIntensity={0.05} roughness={0.25} />
        </LedShape>
        <LedShape radius={radius} rim={rim} on>
          <Shine color={color} level={level} />
        </LedShape>
      </group>
      <LedLight x={0} z={0} floor={floor} color={glowColor(color)} level={level} pool={pool} bulb={{ up: y - floor + radius * 1.1, halo: radius * 7.5 }} />
    </>
  );
}

const Ring = ({ at, r, width, color }: { at: number; r: number; width: number; color: string }) => (
  <mesh position={[0, -at, 0]}>
    <cylinderGeometry args={[r, r, width, 20, 1, true]} />
    <meshStandardMaterial color={color} roughness={0.55} />
  </mesh>
);

/** A part that lies between its two legs, with a wire to each (resistor, diode). `y`: height of its middle. The rings are its children. */
function AxialPart({ part, y, r, length, color, children }: { part: StudioPart; y: number; r: number; length: number; color: string; children: ReactNode }) {
  const [a, b] = compDef(part.type).terminals.map((t) => t.x / PX_PER_MM);
  return (
    <group position={[0, y, 0]}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={LEAD} castShadow>
        <cylinderGeometry args={[0.22, 0.22, b - a, 10]} />
      </mesh>
      {[a, b].map((x) => (
        <mesh key={x} position={[x, -y / 2, 0]} material={LEAD} castShadow>
          <cylinderGeometry args={[0.22, 0.22, y + 0.44, 10]} />
        </mesh>
      ))}
      <group rotation={[0, 0, Math.PI / 2]}>
        <mesh castShadow>
          <capsuleGeometry args={[r, length - 2 * r, 6, 20]} />
          <meshStandardMaterial color={color} roughness={0.6} />
        </mesh>
        {children}
      </group>
    </group>
  );
}

function Motor({ speed, w }: { speed: number; w: number }) {
  const fan = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (fan.current) fan.current.rotation.z += speed * dt * 25;
  });
  return (
    <group position={[0, 5, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} material={METAL} castShadow>
        <cylinderGeometry args={[4.5, 4.5, w * 0.6, 28]} />
      </mesh>
      <group ref={fan} position={[0, 0, -w * 0.3 - 1]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[0, 0, (i * 2 * Math.PI) / 3]} position={[0, 0, 0]}>
            <boxGeometry args={[1.4, 9, 0.4]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.5} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** The OLED's glass, showing what the sketch drew (as a live canvas texture). */
function OledFace({ w, d, ops }: { w: number; d: number; ops?: OledOp[] | null }) {
  const { tex, cv } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return { tex: t, cv: canvas };
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(() => {
    const g = cv.getContext('2d')!;
    g.fillStyle = '#05070a';
    g.fillRect(0, 0, 256, 128);
    g.save();
    g.scale(2, 2);
    const ink = (c: number) => (c === 0 ? '#05070a' : '#7dd3fc');
    for (const o of ops ?? []) {
      g.strokeStyle = g.fillStyle = ink(o.color);
      g.lineWidth = 1;
      if (o.k === 'text') {
        g.font = `${8 * o.size}px monospace`;
        g.textBaseline = 'top';
        // letters as wide as on the real display: 6 dots each
        const wide = g.measureText(o.text).width;
        g.save();
        g.translate(o.x, o.y);
        if (wide) g.scale((6 * o.size * o.text.length) / wide, 1);
        g.fillText(o.text, 0, 0);
        g.restore();
      } else if (o.k === 'pixel') g.fillRect(o.x, o.y, 1, 1);
      else if (o.k === 'line') {
        g.beginPath();
        g.moveTo(o.x0, o.y0);
        g.lineTo(o.x1, o.y1);
        g.stroke();
      } else if (o.k === 'rect') (o.fill ? g.fillRect : g.strokeRect).call(g, o.x, o.y, o.w, o.h);
      else {
        g.beginPath();
        g.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        if (o.fill) g.fill();
        else g.stroke();
      }
    }
    g.restore();
    tex.needsUpdate = true;
  }, [ops, cv, tex]);
  return (
    <group>
      <mesh position={[0, 0.3, d * 0.08]} material={BLACK}>
        <boxGeometry args={[w * 0.92, 0.6, d * 0.72]} />
      </mesh>
      <mesh position={[0, 0.62, d * 0.08]} rotation={[-Math.PI / 2, 0, 0]}>
        {/* 128 × 64 square dots */}
        <planeGeometry args={[w * 0.86, w * 0.43]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

let bbTex: THREE.CanvasTexture | null = null;
/** The breadboard's top face: its real hole layout, drawn once (4 pixels per canvas unit). */
function breadboardTexture() {
  if (bbTex) return bbTex;
  const k = 4;
  const c = document.createElement('canvas');
  c.width = BB_W * k;
  c.height = BB_H * k;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e7e2d6';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#dcd6c4';
  g.fillRect(6 * k, (BB_H / 2 - 3) * k, (BB_W - 12) * k, 6 * k);
  const line = (y: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(((BB_W - 330) / 2) * k, (BB_H / 2 + y) * k - k * 0.8, 330 * k, k * 1.6);
  };
  line(BB_RAILS.tp - 7, '#d32f2f');
  line(BB_RAILS.bp - 7, '#d32f2f');
  line(BB_RAILS.tn + 7, '#1e40af');
  line(BB_RAILS.bn + 7, '#1e40af');
  g.fillStyle = '#34332f';
  for (const h of BB_HOLES) g.fillRect((BB_W / 2 + h.x - 2.4) * k, (BB_H / 2 + h.y - 2.4) * k, 4.8 * k, 4.8 * k);
  bbTex = new THREE.CanvasTexture(c);
  bbTex.colorSpace = THREE.SRGBColorSpace;
  bbTex.anisotropy = 8;
  return bbTex;
}

/** A breadboard part, drawn at its real size under the parts that sit on it. */
function Breadboard({ board, part, desk, selected, onDown, onHover, onLeave }: { board: Board; part: StudioPart; desk: number; selected: boolean; onDown?: (e: ThreeEvent<PointerEvent>) => void; onHover?: (e: ThreeEvent<PointerEvent>) => void; onLeave?: () => void }) {
  const [x, z] = toMM(board, part.x, part.y);
  const w = BB_W / PX_PER_MM;
  const d = BB_H / PX_PER_MM;
  const tex = useMemo(() => breadboardTexture(), []);
  return (
    <group position={[x, desk, z]} rotation={[0, (-part.rot * Math.PI) / 180, 0]} onPointerDown={onDown} onPointerMove={onHover} onPointerOut={onLeave}>
      {selected && (
        <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w + 6, d + 6]} />
          <meshBasicMaterial color="#3b82f6" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      )}
      <RoundedBox args={[w, BB_TOP, d]} radius={0.8} position={[0, BB_TOP / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#e4dfd2" roughness={0.75} />
      </RoundedBox>
      <mesh position={[0, BB_TOP + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow userData={{ bbTop: part.id }}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial map={tex} roughness={0.8} />
      </mesh>
    </group>
  );
}

/** The LCD's glass with its two lines of text (a live canvas texture). */
function LcdFace({ w, d, lcd }: { w: number; d: number; lcd?: { rows: string[]; backlight: boolean } | null }) {
  const { tex, cv } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return { tex: t, cv: canvas };
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  const key = lcd ? `${lcd.backlight}|${lcd.rows.join('|')}` : 'off';
  useEffect(() => {
    const g = cv.getContext('2d')!;
    g.fillStyle = lcd?.backlight ? '#9fd45a' : lcd ? '#5d7a37' : '#4a5a32';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#1d2a10';
    g.font = 'bold 44px monospace';
    g.textBaseline = 'middle';
    (lcd?.rows ?? []).forEach((row, i) => {
      [...row].forEach((ch, j) => g.fillText(ch, 12 + j * 30.5, 34 + i * 62));
    });
    tex.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cv, tex]);
  return (
    <group>
      <mesh position={[w * 0.06, 0.6, 0]} material={BLACK}>
        <boxGeometry args={[w * 0.8, 1.2, d * 0.76]} />
      </mesh>
      <mesh position={[w * 0.06, 1.22, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w * 0.74, d * 0.58]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}
