// The underside of a board: solder mask with pads and pin names, and solder joints under every
// through-hole part. Seen when the board is flipped over.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Board, BoardComponent, Pin } from '../../engine';
import { silkLabel } from '../selection';
import { MAT, PITCH } from './parts';
import { labelDir, slotPos } from '../../circuit/slots';
import { shade } from './textures';

export interface Hole {
  x: number;
  y: number;
  r: number;
  /** Rectangular pad (USB and DC jack tabs) instead of round. */
  rect?: [number, number];
}

/** Where a part's leads go through the board (board mm). Male headers are soldered on top, so they are not listed. */
export function throughHoles(c: BoardComponent): Hole[] {
  if (c.bottom) return [];
  const w = c.w ?? 0;
  const d = c.d ?? 0;
  switch (c.kind) {
    case 'header-female':
    case 'header-up':
      return c.slots!.map((_, j) => { const [x, y] = slotPos(c, j); return { x, y, r: 0.85 }; });
    case 'pins-male':
    case 'jumper': {
      const cols = c.cols ?? 1;
      const rows = c.rows ?? 1;
      return Array.from({ length: cols * rows }, (_, i) => ({ x: c.x + PITCH / 2 + (i % cols) * PITCH, y: c.y + PITCH / 2 + Math.floor(i / cols) * PITCH, r: 0.85 }));
    }
    case 'ic-dip': {
      const n = Math.round(w / PITCH);
      const y1 = c.y + (d - 7.62) / 2;
      return Array.from({ length: n * 2 }, (_, i) => ({ x: c.x + 0.95 + (i % n) * PITCH, y: i < n ? y1 : y1 + 7.62, r: 0.8 }));
    }
    case 'cap': {
      const r = w / 2;
      return [-1.25, 1.25].map((dx) => ({ x: c.x + r + dx, y: c.y + r, r: 0.75 }));
    }
    case 'crystal':
      return c.h > 2 ? [-2.44, 2.44].map((dx) => ({ x: c.x + w / 2 + dx, y: c.y + d / 2, r: 0.75 })) : [];
    case 'button':
      return w >= 5
        ? [
            { x: c.x - 0.2, y: c.y + 0.8, r: 0.8 },
            { x: c.x + w + 0.2, y: c.y + 0.8, r: 0.8 },
            { x: c.x - 0.2, y: c.y + d - 0.8, r: 0.8 },
            { x: c.x + w + 0.2, y: c.y + d - 0.8, r: 0.8 },
          ]
        : [];
    case 'usb-b': {
      const cy = c.y + d / 2;
      const tabX = c.x + w * 0.72;
      return [
        { x: tabX, y: c.y + 0.7, r: 1.1, rect: [2.2, 1.2] },
        { x: tabX, y: c.y + d - 0.7, r: 1.1, rect: [2.2, 1.2] },
        ...[-1.25, 1.25].flatMap((dy) => [{ x: c.x + w - 2.2, y: cy + dy, r: 0.7 }, { x: c.x + w - 4.2, y: cy + dy * 1.4, r: 0.7 }]),
      ];
    }
    case 'dc-jack': {
      const cy = c.y + d / 2;
      return [
        { x: c.x + w - 1.6, y: cy, r: 1.2, rect: [1.4, 3.2] },
        { x: c.x + w - 7.6, y: cy, r: 1.2, rect: [1.4, 3.2] },
        { x: c.x + w - 4.6, y: c.y + d - 0.6, r: 1.2, rect: [3.2, 1.4] },
      ];
    }
    default:
      return [];
  }
}

/** Colour texture of the underside, with transparency outside the board and in mounting holes. */
function bottomTexture(board: Board, pins: Map<string, Pin>): THREE.CanvasTexture {
  const { pcb, components } = board.model3d;
  const W = pcb.width;
  const D = pcb.depth;
  const S = 20;
  const cv = document.createElement('canvas');
  cv.width = Math.round(W * S);
  cv.height = Math.round(D * S);
  const g = cv.getContext('2d')!;
  g.scale(S, S);
  // Seen from below after flipping, board y runs the other way: canvas y = D - board y.
  const Y = (y: number) => D - y;
  const r = pcb.radius ?? 0.8;
  g.beginPath();
  g.roundRect(0, 0, W, D, r);
  g.fillStyle = shade(pcb.color, -0.04);
  g.fill();

  // A few long traces, as on a real two-layer board
  g.strokeStyle = shade(pcb.color, 0.05);
  g.lineWidth = 0.35;
  g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const y = 3 + ((i * 7.7) % (D - 6));
    const x = 3 + ((i * 13.3) % (W * 0.5));
    g.beginPath();
    g.moveTo(x, Y(y));
    g.lineTo(x + W * 0.3, Y(y));
    g.lineTo(x + W * 0.3 + 3, Y(y + 3 > D - 2 ? y - 3 : y + 3));
    g.stroke();
  }

  // Pads under through-hole parts
  for (const c of components) {
    for (const h of throughHoles(c)) {
      g.fillStyle = '#d8d3c2';
      if (h.rect) g.fillRect(h.x - h.rect[0] / 2 - 0.3, Y(h.y) - h.rect[1] / 2 - 0.3, h.rect[0] + 0.6, h.rect[1] + 0.6);
      else {
        g.beginPath();
        g.arc(h.x, Y(h.y), h.r, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (c.kind === 'header-castellated') {
      const edge = c.y < D / 2 ? -1 : 1;
      c.slots!.forEach((_, j) => {
        g.fillStyle = '#e0b552';
        g.fillRect(c.x + j * PITCH - 0.8, Y(c.y - 1.2 + edge * 0.4) - 2.4, 1.6, 2.4);
      });
    }
  }

  // Pin names next to every header hole, readable from below
  g.fillStyle = pcb.silk;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const c of components) {
    if (!c.slots) continue;
    const inward = labelDir(c, W, D);
    c.slots.forEach((slot, j) => {
      const text = silkLabel(slot, pins.get(slot));
      let size = 1.05;
      g.font = `700 ${size}px Arial, sans-serif`;
      const wdt = g.measureText(text).width;
      if (wdt > 2.3) size *= 2.3 / wdt;
      g.font = `700 ${size}px Arial, sans-serif`;
      const [sx, sy] = slotPos(c, j);
      if (c.vertical) g.fillText(text, sx + inward * (PITCH / 2 + 1.3), Y(sy));
      else g.fillText(text, sx, Y(sy + inward * (PITCH / 2 + 1.25)));
    });
  }
  g.font = `800 ${Math.min(3, D / 7)}px Arial, sans-serif`;
  g.fillText(board.name.toUpperCase(), W / 2, D / 2);
  g.font = `600 ${Math.min(1.4, D / 14)}px Arial, sans-serif`;
  g.fillText('BOTTOM SIDE', W / 2, D / 2 + Math.min(3, D / 7));

  // Cut out mounting holes
  g.globalCompositeOperation = 'destination-out';
  for (const h of pcb.holes ?? []) {
    g.beginPath();
    g.arc(h.x, Y(h.y), h.r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const JOINT = new THREE.ConeGeometry(0.85, 0.55, 16, 1, false);
const LEAD = new THREE.CylinderGeometry(0.28, 0.28, 1.4, 8);

/** Underside plane plus solder joints. Lives in board coordinates (inside the board group). */
/** joints: draw the finished solder joints (off in the assembly game, where you solder them yourself). */
export function Underside({ board, pins, joints: showJoints = true }: { board: Board; pins: Map<string, Pin>; joints?: boolean }) {
  const { pcb, components } = board.model3d;
  const tex = useMemo(() => bottomTexture(board, pins), [board, pins]);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.5, roughness: 0.45 }), [tex]);
  useEffect(
    () => () => {
      tex.dispose();
      mat.dispose();
    },
    [tex, mat],
  );
  const holes = useMemo(() => components.flatMap(throughHoles).filter((h) => !h.rect), [components]);
  const joints = useRef<THREE.InstancedMesh>(null);
  const leads = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const flip = new THREE.Matrix4().makeRotationX(Math.PI);
    holes.forEach((h, i) => {
      m.makeTranslation(h.x, -0.27, h.y).multiply(flip);
      joints.current?.setMatrixAt(i, m);
      m.makeTranslation(h.x, -0.9, h.y);
      leads.current?.setMatrixAt(i, m);
    });
    if (joints.current) joints.current.instanceMatrix.needsUpdate = true;
    if (leads.current) leads.current.instanceMatrix.needsUpdate = true;
  }, [holes]);
  return (
    <group>
      <mesh position={[pcb.width / 2, -0.015, pcb.depth / 2]} rotation={[Math.PI / 2, 0, 0]} material={mat} receiveShadow>
        <planeGeometry args={[pcb.width, pcb.depth]} />
      </mesh>
      {showJoints && holes.length > 0 && (
        <>
          <instancedMesh ref={joints} args={[JOINT, MAT.tin, holes.length]} castShadow />
          <instancedMesh ref={leads} args={[LEAD, MAT.tin, holes.length]} castShadow />
        </>
      )}
    </group>
  );
}
