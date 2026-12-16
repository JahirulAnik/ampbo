// The Workbench in 3D: every part of a project on the desk around the board, with jumper cables
// from board pins to part pins. Positions come from the 2D canvas (PX_PER_MM pixels per millimetre),
// so the 3D bench always matches the 2D one. Coordinates here are board millimetres (like Scene).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { Board } from '../../engine';
import { LED_HEX, compDef } from '../../circuit/library';
import { PX_PER_MM, bodyBox } from '../../circuit/layout';
import type { StudioPart, StudioProject, TermRef } from '../../circuit/project';
import type { SolveResult } from '../../circuit/solver';
import type { OledOp } from '../../sim/runtime';
import { slotPos } from './slots';

export interface BenchState {
  project: StudioProject;
  result: SolveResult;
  pressed: Set<string>;
  angles: Record<string, number | undefined>;
  oleds: Record<string, OledOp[] | null | undefined>;
  lcds?: Record<string, { rows: string[]; backlight: boolean } | null | undefined>;
  pixels?: Record<string, number[] | null | undefined>;
  onPress: (id: string, down: boolean) => void;
}

/** Parts are drawn bigger in 3D than their 2D footprint, so modules are easy to see (cables follow). */
export const PART_3D = 1.9;

/** Height above the board top where a cable leaves a header pin. */
const PIN_LIFT = 1.2;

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
  for (const p of project.parts) {
    const [x, z] = toMM(board, p.x, p.y);
    const def = compDef(p.type);
    const r = (Math.max(def.w, def.h) / PX_PER_MM / 2) * PART_3D + 4;
    x0 = Math.min(x0, x - r);
    z0 = Math.min(z0, z - r);
    x1 = Math.max(x1, x + r);
    z1 = Math.max(z1, z + r);
  }
  return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, size: Math.max(x1 - x0, z1 - z0) };
}

/** 3D tops of all board pins (where a jumper plugs in). */
function pinAnchors(board: Board): Map<string, THREE.Vector3> {
  const T = board.model3d.pcb.thickness;
  const out = new Map<string, THREE.Vector3>();
  for (const c of board.model3d.components) {
    if (!c.slots) continue;
    const top = c.kind === 'header-female' || c.kind === 'header-up' ? T + c.h : c.kind === 'header-male' ? T + 2.6 : T + 0.2;
    c.slots.forEach((slot, j) => {
      if (slot.startsWith('~') || out.has(slot)) return;
      const [x, z] = slotPos(c, j);
      out.set(slot, new THREE.Vector3(x, top, z));
    });
  }
  return out;
}

/** World (board-mm) position of a part terminal: the tip of its pin, just above the desk. */
function termPoint(board: Board, part: StudioPart, term: string, desk: number): THREE.Vector3 {
  const t = compDef(part.type).terminals.find((x) => x.id === term)!;
  const a = (part.rot * Math.PI) / 180;
  const ox = (t.x * Math.cos(a) - t.y * Math.sin(a)) / PX_PER_MM;
  const oz = (t.x * Math.sin(a) + t.y * Math.cos(a)) / PX_PER_MM;
  const [mx, mz] = toMM(board, part.x, part.y);
  return new THREE.Vector3(mx + ox * PART_3D, desk + 3.2 * PART_3D, mz + oz * PART_3D);
}

export function BenchParts({ board, bench, desk }: { board: Board; bench: BenchState; desk: number }) {
  const anchors = useMemo(() => pinAnchors(board), [board]);
  const { project, result } = bench;
  const end = (r: TermRef): THREE.Vector3 | null => {
    if ('pin' in r) {
      const a = anchors.get(r.pin);
      return a ? a.clone().setY(a.y + PIN_LIFT) : null;
    }
    const part = project.parts.find((p) => p.id === r.part);
    return part ? termPoint(board, part, r.term, desk) : null;
  };
  const bb = useMemo(() => breadboardArea(board, project), [board, project]);
  return (
    <group>
      {bb && <Breadboard {...bb} desk={desk} />}
      {project.parts.map((p) => (
        <Part3D key={p.id} board={board} part={p} desk={desk} bench={bench} />
      ))}
      {project.wires.map((w) => {
        const a = end(w.a);
        const b = end(w.b);
        if (!a || !b) return null;
        return <Cable key={w.id} a={a} b={b} color={w.color} current={Math.abs(result.wires[w.id] ?? 0)} />;
      })}
    </group>
  );
}

/** A flexible jumper cable that arcs from one end to the other, with plug sleeves at both ends. */
function Cable({ a, b, color, current }: { a: THREE.Vector3; b: THREE.Vector3; color: string; current: number }) {
  const geo = useMemo(() => {
    const d = a.distanceTo(b);
    const lift = Math.min(28, 6 + d * 0.28);
    const top = Math.max(a.y, b.y) + lift;
    const mid = a.clone().lerp(b, 0.5).setY(top);
    const pts = [a, a.clone().setY(a.y + 4), a.clone().lerp(mid, 0.55).setY(top - 2), mid, b.clone().lerp(mid, 0.55).setY(top - 2), b.clone().setY(b.y + 4), b];
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 64, 0.45, 8, false);
  }, [a, b]);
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

function Part3D({ board, part, desk, bench }: { board: Board; part: StudioPart; desk: number; bench: BenchState }) {
  const def = compDef(part.type);
  const [x, z] = toMM(board, part.x, part.y);
  const w = def.w / PX_PER_MM;
  const d = def.h / PX_PER_MM;
  const r = bench.result.parts[part.id] ?? {};
  const interactive = part.type === 'button' || part.type === 'btnmod';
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
  const module = part.type.endsWith('mod') || ['oled', 'hcsr04', 'lcd1602', 'joystick', 'touch', 'pir', 'irobstacle', 'sound', 'gas', 'flame', 'l298n'].includes(part.type);
  const H = 1.6;
  return (
    <group position={[x, desk, z]} rotation={[0, (-part.rot * Math.PI) / 180, 0]} scale={PART_3D}>
      {/* the part's pins, standing on the desk */}
      {def.terminals.map((t) => (
        <mesh key={t.id} position={[t.x / PX_PER_MM, 1.6, t.y / PX_PER_MM]} material={GOLD}>
          <boxGeometry args={[0.64, 3.2, 0.64]} />
        </mesh>
      ))}
      {module && (
        <RoundedBox args={[w, H, d]} radius={0.3} position={[0, 3.4, 0]} material={PCB_BLUE} castShadow receiveShadow />
      )}
      <group position={[0, module ? 4.2 : 0.2, 0]} {...press}>
        <Body part={part} r={r} w={w} d={d} down={down} angle={bench.angles[part.id]} oled={bench.oleds[part.id]} lcd={bench.lcds?.[part.id]} pixels={bench.pixels?.[part.id]} />
      </group>
    </group>
  );
}

function Body({ part, r, w, d, down, angle, oled, lcd, pixels }: { part: StudioPart; r: SolveResult['parts'][string]; w: number; d: number; down: boolean; angle?: number; oled?: OledOp[] | null; lcd?: { rows: string[]; backlight: boolean } | null; pixels?: number[] | null }) {
  const P = part.props;
  switch (part.type) {
    case 'ledmod':
    case 'led': {
      const col = LED_HEX[String(P.color)] ?? '#ff3b30';
      return <LedDome color={col} level={r.brightness ?? 0} radius={part.type === 'led' ? 2.5 : 1.6} y={part.type === 'led' ? 6 : 0} />;
    }
    case 'rgbmod':
    case 'rgbled': {
      const [cr, cg, cb] = r.rgb ?? [0, 0, 0];
      const col = `rgb(${Math.round(255 * Math.min(1, cr * 1.2))}, ${Math.round(255 * Math.min(1, cg * 1.2))}, ${Math.round(255 * Math.min(1, cb * 1.2))})`;
      return <LedDome color={Math.max(cr, cg, cb) > 0.02 ? col : '#f4f4f4'} level={Math.max(cr, cg, cb)} radius={part.type === 'rgbled' ? 2.7 : 1.8} y={part.type === 'rgbled' ? 6 : 0} />;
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
            const a = (i / Number(P.count)) * Math.PI * 2;
            const c = pixels?.[i] ?? 0;
            const hex = `#${c.toString(16).padStart(6, '0')}`;
            const lit = c > 0x050505;
            return (
              <mesh key={i} position={[Math.cos(a) * w * 0.37, 1, Math.sin(a) * w * 0.37]}>
                <boxGeometry args={[1.2, 0.8, 1.2]} />
                <meshStandardMaterial color={lit ? hex : '#f2f2f2'} emissive={lit ? hex : '#000'} emissiveIntensity={lit ? 2.5 : 0} />
              </mesh>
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
            const on = (segs[i] ?? 0) > 0.05;
            return (
              <mesh key={i} position={[x * w, 4.05, z * d * 0.8]}>
                <boxGeometry args={hz ? [w * 0.32, 0.1, 0.8] : [0.8, 0.1, d * 0.26]} />
                <meshStandardMaterial color={on ? '#ff3b30' : '#3a1414'} emissive={on ? '#ff3b30' : '#000'} emissiveIntensity={on ? 2 : 0} />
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
        <mesh position={[0, 1.6, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[1, 1, w * 0.55, 16]} />
          <meshStandardMaterial color="#d8c08e" roughness={0.6} />
        </mesh>
      );
    case 'diode':
      return (
        <mesh position={[0, 1.2, 0]} rotation={[0, 0, Math.PI / 2]} material={BLACK} castShadow>
          <cylinderGeometry args={[0.9, 0.9, w * 0.5, 16]} />
        </mesh>
      );
    case 'npn':
    case 'pnp':
    case 'nmos':
      return (
        <mesh position={[0, 4, 0]} material={BLACK} castShadow>
          <boxGeometry args={[4.6, 4.6, 1.6]} />
        </mesh>
      );
    default:
      return (
        <RoundedBox args={[w * 0.8, 3, d * 0.8]} radius={0.4} position={[0, 1.5, 0]} castShadow>
          <meshStandardMaterial color={part.type === 'bme280' ? '#6d28d9' : part.type === 'dht22' ? '#f4f4f5' : '#555'} roughness={0.5} />
        </RoundedBox>
      );
  }
}

function LedDome({ color, level, radius, y }: { color: string; level: number; radius: number; y: number }) {
  const lit = level > 0.02;
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, radius * 0.6, 0]} castShadow>
        <cylinderGeometry args={[radius, radius, radius * 1.2, 24]} />
        <meshStandardMaterial color={color} transparent opacity={0.85} emissive={color} emissiveIntensity={lit ? 0.6 + 2.6 * level : 0.05} roughness={0.25} />
      </mesh>
      <mesh position={[0, radius * 1.2, 0]} castShadow>
        <sphereGeometry args={[radius, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={color} transparent opacity={0.85} emissive={color} emissiveIntensity={lit ? 0.6 + 2.6 * level : 0.05} roughness={0.25} />
      </mesh>
      {lit && <pointLight position={[0, radius * 2, 0]} color={color} intensity={30 * level} distance={30} decay={2} />}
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
        g.fillText(o.text, o.x, o.y);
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
        <planeGeometry args={[w * 0.86, d * 0.6]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** The area under the parts (not under the board), for a breadboard. */
function breadboardArea(board: Board, project: StudioProject) {
  if (!project.parts.length) return null;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of project.parts) {
    const [x, z] = toMM(board, p.x, p.y);
    const def = compDef(p.type);
    const hw = (def.w / PX_PER_MM / 2) * PART_3D + 5;
    const hd = (def.h / PX_PER_MM / 2) * PART_3D + 5;
    x0 = Math.min(x0, x - hw);
    x1 = Math.max(x1, x + hw);
    z0 = Math.min(z0, z - hd);
    z1 = Math.max(z1, z + hd);
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.max(40, x1 - x0), d: Math.max(30, z1 - z0) };
}

let holeTex: THREE.CanvasTexture | null = null;
/** A repeating 2.54 mm grid of breadboard holes. */
function breadboardTexture() {
  if (holeTex) return holeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f2ea';
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#3a3a3a';
  g.fillRect(12, 12, 8, 8);
  holeTex = new THREE.CanvasTexture(c);
  holeTex.wrapS = holeTex.wrapT = THREE.RepeatWrapping;
  holeTex.colorSpace = THREE.SRGBColorSpace;
  holeTex.anisotropy = 8;
  return holeTex;
}

function Breadboard({ x, z, w, d, desk }: { x: number; z: number; w: number; d: number; desk: number }) {
  const mat = useMemo(() => {
    const t = breadboardTexture().clone();
    t.repeat.set(w / 2.54, d / 2.54);
    t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
  }, [w, d]);
  useEffect(() => () => mat.dispose(), [mat]);
  const h = 3.2 * PART_3D - 0.6;
  return (
    <group position={[x, desk, z]}>
      <RoundedBox args={[w, h, d]} radius={0.8} position={[0, h / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#f4f2ea" roughness={0.8} />
      </RoundedBox>
      <mesh position={[0, h + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
        <planeGeometry args={[w - 2, d - 2]} />
      </mesh>
      {/* red and blue power rails along the long edges */}
      {[-1, 1].map((sgn) => (
        <mesh key={sgn} position={[0, h + 0.04, sgn * (d / 2 - 2)]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w - 4, 0.5]} />
          <meshBasicMaterial color={sgn < 0 ? '#d32f2f' : '#1e40af'} />
        </mesh>
      ))}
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
