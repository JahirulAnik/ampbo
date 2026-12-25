// Detailed shapes for board parts that have no vendor 3D model. Units: mm.
// Board x -> world x, board y (toward the viewer) -> world z, height -> world y.
import { useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import type { BoardComponent } from '../../engine';
import { antennaTexture, capSleeveTexture, capTopTexture, chipTexture, glowTexture, headerTopTexture, lidTexture, shade, shieldTexture, smdSize } from './textures';

import { PITCH } from '../../circuit/slots';

export { PITCH, slotPos, labelDir } from '../../circuit/slots';

// Shared materials: created once, reused by every part.
export const MAT = {
  plastic: new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.55, metalness: 0 }),
  plasticSoft: new THREE.MeshStandardMaterial({ color: '#1f2022', roughness: 0.8 }),
  chip: new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.62 }),
  metal: new THREE.MeshStandardMaterial({ color: '#d5d9dd', roughness: 0.22, metalness: 1 }),
  metalDark: new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.35, metalness: 1 }),
  gold: new THREE.MeshStandardMaterial({ color: '#e0b552', roughness: 0.25, metalness: 1 }),
  tin: new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.3, metalness: 0.9 }),
  ceramic: new THREE.MeshStandardMaterial({ color: '#b8996b', roughness: 0.7 }),
  resistor: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.6 }),
  white: new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.5 }),
  hole: new THREE.MeshStandardMaterial({ color: '#050505', roughness: 1 }),
  inductor: new THREE.MeshStandardMaterial({ color: '#3b3d40', roughness: 0.85 }),
  modulePcb: new THREE.MeshStandardMaterial({ color: '#16212b', roughness: 0.55 }),
};

const texMat = (map: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ map, roughness: 0.6, ...extra });

/** A box placed by its min corner (board coordinates). */
function Block({ x, y, z, w, h, d, mat, r = 0 }: { x: number; y: number; z: number; w: number; h: number; d: number; mat: THREE.Material; r?: number }) {
  const pos: [number, number, number] = [x + w / 2, y + h / 2, z + d / 2];
  if (r > 0) {
    return <RoundedBox args={[w, h, d]} radius={Math.min(r, w / 2, h / 2, d / 2) * 0.99} smoothness={3} position={pos} material={mat} castShadow receiveShadow />;
  }
  return (
    <mesh position={pos} material={mat} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

/** A flat decal (texture) lying on a surface. */
function Decal({ x, y, z, w, d, map, opacity = 1, rough = 0.6 }: { x: number; y: number; z: number; w: number; d: number; map: THREE.Texture; opacity?: number; rough?: number }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map, transparent: opacity < 1, opacity, roughness: rough }), [map, opacity, rough]);
  return (
    <mesh position={[x + w / 2, y + 0.005, z + d / 2]} rotation={[-Math.PI / 2, 0, 0]} material={mat} receiveShadow>
      <planeGeometry args={[w, d]} />
    </mesh>
  );
}

/** level: brightness for LEDs while a sketch runs (undefined = normal display). */
export function PartShape({ c, T, level }: { c: BoardComponent; T: number; level?: number }): ReactNode {
  const w = c.w ?? 0;
  const d = c.d ?? 0;
  const x = c.x;
  const z = c.y;
  const y = T;
  switch (c.kind) {
    case 'header-female':
      return <FemaleHeader c={c} T={T} />;
    case 'header-male':
      return <MaleHeader c={c} T={T} />;
    case 'header-castellated':
      return <Castellated c={c} T={T} />;
    case 'ic':
      return (
        <group>
          {c.legs ? <SoicLeads x={x} z={z} w={w} d={d} y={y} /> : <QfnPads x={x} z={z} w={w} d={d} y={y} />}
          <Block x={x} y={y + (c.legs ? 0.1 : 0)} z={z} w={w} h={c.h} d={d} mat={MAT.chip} r={0.12} />
          <Decal x={x + 0.1} y={y + c.h + (c.legs ? 0.1 : 0)} z={z + 0.1} w={w - 0.2} d={d - 0.2} map={chipTexture(c.label ?? '', w, d)} />
        </group>
      );
    case 'ic-dip':
      return <Dip c={c} T={T} />;
    case 'module':
      return <Module c={c} T={T} />;
    case 'usb-b':
      return <UsbB c={c} T={T} />;
    case 'usb-micro':
      return <UsbMicro c={c} T={T} />;
    case 'dc-jack':
      return <DcJack c={c} T={T} />;
    case 'button':
      return <Button c={c} T={T} />;
    case 'led':
      return <Led c={c} T={T} level={level} />;
    case 'crystal':
      return (
        <group>
          <Block x={x} y={y} z={z} w={w} h={c.h} d={d} mat={MAT.metal} r={Math.min(c.h, d) / 2} />
          <Block x={x + 0.4} y={y} z={z + 0.4} w={w - 0.8} h={0.35} d={d - 0.8} mat={MAT.plastic} />
        </group>
      );
    case 'regulator':
      return (
        <group>
          <Block x={x + w * 0.1} y={y} z={z} w={w * 0.8} h={0.25} d={d * 0.32} mat={MAT.tin} />
          {[0.2, 0.5, 0.8].map((f) => (
            <Block key={f} x={x + w * f - 0.35} y={y} z={z + d * 0.88} w={0.7} h={0.25} d={d * 0.18} mat={MAT.tin} />
          ))}
          <Block x={x} y={y + 0.05} z={z + d * 0.25} w={w} h={c.h} d={d * 0.62} mat={MAT.chip} r={0.1} />
          <Decal x={x + 0.2} y={y + 0.05 + c.h} z={z + d * 0.27} w={w - 0.4} d={d * 0.58} map={chipTexture('1117', w, d * 0.6)} />
        </group>
      );
    case 'cap':
      return <Electrolytic c={c} T={T} />;
    case 'cap-smd':
      return <Block x={x} y={y} z={z} w={w} h={c.h} d={d} mat={MAT.ceramic} r={0.1} />;
    case 'inductor':
      return (
        <group>
          <Block x={x} y={y} z={z} w={w} h={c.h} d={d} mat={MAT.inductor} r={0.35} />
          <Decal x={x + 0.4} y={y + c.h} z={z + 0.4} w={w - 0.8} d={d - 0.8} map={chipTexture('2R2', w, d)} opacity={0.9} />
        </group>
      );
    case 'pins-male':
      return <PinBlock c={c} T={T} />;
    case 'header-up':
      return <HeaderUp c={c} T={T} />;
    case 'jumper':
      return <Jumper c={c} T={T} />;
    case 'soc':
      return (
        <group>
          <Block x={x} y={y} z={z} w={w} h={0.7} d={d} mat={MAT.modulePcb} r={0.1} />
          <Block x={x + 1.2} y={y + 0.7} z={z + 1.2} w={w - 2.4} h={c.h - 0.7} d={d - 2.4} mat={MAT.metal} r={0.4} />
          <Decal x={x + 1.4} y={y + c.h} z={z + 1.4} w={w - 2.8} d={d - 2.8} map={lidTexture(c.label ?? '')} rough={0.35} />
        </group>
      );
    case 'usb-a-stack':
      return <UsbAStack c={c} T={T} />;
    case 'rj45':
      return <Rj45 c={c} T={T} />;
    case 'usb-c':
    case 'hdmi-micro':
      return <FrontPort c={c} T={T} />;
    case 'audio-jack':
      return (
        <group>
          <Block x={x} y={y} z={z} w={w} h={c.h} d={d - 1.2} mat={MAT.plastic} r={0.4} />
          <mesh position={[x + w / 2, y + c.h / 2, z + d - 0.8]} rotation={[Math.PI / 2, 0, 0]} material={MAT.plastic} castShadow>
            <cylinderGeometry args={[c.h * 0.38, c.h * 0.38, 1.6, 28]} />
          </mesh>
          <mesh position={[x + w / 2, y + c.h / 2, z + d + 0.02]} rotation={[Math.PI / 2, 0, 0]} material={MAT.hole}>
            <cylinderGeometry args={[1.75, 1.75, 0.05, 24]} />
          </mesh>
        </group>
      );
    case 'ffc':
      return (
        <group>
          <Block x={x} y={y} z={z} w={w} h={c.h * 0.75} d={d} mat={MAT.white} r={0.2} />
          <Block x={x + 0.6} y={y + c.h * 0.75} z={z + d * 0.15} w={w - 1.2} h={c.h * 0.25} d={d * 0.7} mat={MAT.plastic} r={0.15} />
          <Block x={x + 1} y={y + c.h * 0.4} z={z + d * 0.32} w={w - 2} h={0.06 + c.h * 0.35} d={d * 0.12} mat={MAT.hole} />
        </group>
      );
    case 'pads': {
      const cols = c.cols ?? 1;
      const rows = c.rows ?? 3;
      return (
        <group>
          {Array.from({ length: cols * rows }, (_, i) => {
            const px = cols === 1 ? x + w / 2 : x + 0.8 + (i % cols) * ((w - 1.6) / (cols - 1));
            const pz = rows === 1 ? z + d / 2 : z + 0.8 + Math.floor(i / cols) * ((d - 1.6) / (rows - 1));
            return (
              <mesh key={i} position={[px, y + 0.03, pz]} material={MAT.gold} receiveShadow>
                <cylinderGeometry args={[0.55, 0.55, 0.06, 20]} />
              </mesh>
            );
          })}
        </group>
      );
    }
    default:
      return null;
  }
}

function QfnPads({ x, z, w, d, y }: { x: number; z: number; w: number; d: number; y: number }) {
  const n = Math.max(3, Math.floor(w / 0.65) - 1);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const px = x + ((i + 1) * w) / (n + 1) - 0.12;
        const pz = z + ((i + 1) * d) / (n + 1) - 0.12;
        return (
          <group key={i}>
            <Block x={px} y={y} z={z - 0.18} w={0.24} h={0.05} d={0.3} mat={MAT.tin} />
            <Block x={px} y={y} z={z + d - 0.12} w={0.24} h={0.05} d={0.3} mat={MAT.tin} />
            <Block x={x - 0.18} y={y} z={pz} w={0.3} h={0.05} d={0.24} mat={MAT.tin} />
            <Block x={x + w - 0.12} y={y} z={pz} w={0.3} h={0.05} d={0.24} mat={MAT.tin} />
          </group>
        );
      })}
    </group>
  );
}

function SoicLeads({ x, z, w, d, y }: { x: number; z: number; w: number; d: number; y: number }) {
  const n = Math.max(2, Math.floor(w / 1.27));
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const px = x + 0.35 + i * ((w - 0.7 - 0.4) / Math.max(1, n - 1));
        return (
          <group key={i}>
            <Block x={px} y={y} z={z - 0.7} w={0.4} h={0.12} d={0.5} mat={MAT.tin} />
            <Block x={px} y={y + 0.1} z={z - 0.3} w={0.4} h={0.3} d={0.3} mat={MAT.tin} />
            <Block x={px} y={y} z={z + d + 0.2} w={0.4} h={0.12} d={0.5} mat={MAT.tin} />
            <Block x={px} y={y + 0.1} z={z + d} w={0.4} h={0.3} d={0.3} mat={MAT.tin} />
          </group>
        );
      })}
    </group>
  );
}

function FemaleHeader({ c, T }: { c: BoardComponent; T: number }) {
  const n = c.slots!.length;
  const x0 = c.x - PITCH / 2;
  const z0 = c.y - PITCH / 2;
  return (
    <group>
      <Block x={x0} y={T} z={z0} w={n * PITCH} h={c.h} d={PITCH} mat={MAT.plastic} r={0.18} />
      <Decal x={x0 + 0.05} y={T + c.h} z={z0 + 0.05} w={n * PITCH - 0.1} d={PITCH - 0.1} map={headerTopTexture(n)} rough={0.5} />
    </group>
  );
}

function MaleHeader({ c, T }: { c: BoardComponent; T: number }) {
  const n = c.slots!.length;
  const strip = c.h;
  return (
    <group>
      <Block x={c.x - PITCH / 2 + 0.05} y={-strip} z={c.y - PITCH / 2 + 0.1} w={n * PITCH - 0.1} h={strip} d={PITCH - 0.2} mat={MAT.plastic} r={0.2} />
      {c.slots!.map((_, j) => {
        const px = c.x + j * PITCH;
        return (
          <group key={j}>
            {/* solder fillet and pin tip on top */}
            <mesh position={[px, T + 0.28, c.y]} material={MAT.tin} castShadow receiveShadow>
              <cylinderGeometry args={[0.38, 0.92, 0.56, 20]} />
            </mesh>
            <Block x={px - 0.32} y={T + 0.5} z={c.y - 0.32} w={0.64} h={0.6} d={0.64} mat={MAT.gold} />
            <mesh position={[px, T + 1.25, c.y]} material={MAT.gold} castShadow>
              <coneGeometry args={[0.45, 0.3, 4]} />
            </mesh>
            {/* long pin under the board */}
            <Block x={px - 0.32} y={-strip - 6} z={c.y - 0.32} w={0.64} h={6} d={0.64} mat={MAT.gold} />
            <mesh position={[px, -strip - 6.15, c.y]} rotation={[Math.PI, 0, 0]} material={MAT.gold}>
              <coneGeometry args={[0.45, 0.3, 4]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function Castellated({ c, T }: { c: BoardComponent; T: number }) {
  const edge = c.y < 5 ? -1 : 1;
  return (
    <group>
      {c.slots!.map((_, j) => {
        const px = c.x + j * PITCH;
        return (
          <group key={j}>
            <Block x={px - 0.8} y={T - 0.01} z={c.y - 1.2 + edge * 0.4} w={1.6} h={0.04} d={2.4} mat={MAT.gold} />
            <Block x={px - 0.8} y={-0.03} z={c.y - 1.2 + edge * 0.4} w={1.6} h={0.04} d={2.4} mat={MAT.gold} />
            <mesh position={[px, T / 2, c.y + edge * 1.61]} material={MAT.gold}>
              <cylinderGeometry args={[0.55, 0.55, T + 0.06, 20, 1, true]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function Dip({ c, T }: { c: BoardComponent; T: number }) {
  const w = c.w!;
  const d = c.d!;
  const n = Math.round(w / PITCH);
  const sock = 1.3;
  const bodyH = c.h - sock;
  return (
    <group>
      {/* socket */}
      <Block x={c.x - 0.6} y={T} z={c.y - 0.3} w={w + 1.2} h={sock} d={d + 0.6} mat={MAT.plasticSoft} r={0.15} />
      {/* chip body */}
      <Block x={c.x} y={T + sock + 0.5} z={c.y + 1.2} w={w} h={bodyH - 0.5} d={d - 2.4} mat={MAT.chip} r={0.25} />
      {/* bent legs */}
      {Array.from({ length: n }, (_, i) => {
        const px = c.x + 0.95 + i * PITCH;
        return (
          <group key={i}>
            <Block x={px - 0.25} y={T + sock + 0.9} z={c.y + 0.75} w={0.5} h={0.25} d={0.5} mat={MAT.tin} />
            <Block x={px - 0.25} y={T + sock - 0.1} z={c.y + 0.6} w={0.5} h={1.2} d={0.25} mat={MAT.tin} />
            <Block x={px - 0.25} y={T + sock + 0.9} z={c.y + d - 1.25} w={0.5} h={0.25} d={0.5} mat={MAT.tin} />
            <Block x={px - 0.25} y={T + sock - 0.1} z={c.y + d - 0.85} w={0.5} h={1.2} d={0.25} mat={MAT.tin} />
          </group>
        );
      })}
      {/* notch and pin-1 dimple */}
      <mesh position={[c.x + 0.01, T + c.h - 0.01, c.y + d / 2]} rotation={[0, 0, 0]} material={MAT.hole}>
        <cylinderGeometry args={[0.8, 0.8, 0.06, 24, 1, false, 0, Math.PI]} />
      </mesh>
      <mesh position={[c.x + 2.2, T + c.h + 0.004, c.y + 2.2]} rotation={[-Math.PI / 2, 0, 0]} material={MAT.hole}>
        <circleGeometry args={[0.5, 20]} />
      </mesh>
      <Decal x={c.x + 4} y={T + c.h} z={c.y + 1.4} w={w - 8} d={d - 2.8} map={chipTexture(c.label ?? '', w - 8, d - 2.8)} />
    </group>
  );
}

function Module({ c, T }: { c: BoardComponent; T: number }) {
  const w = c.w!;
  const d = c.d!;
  const ant = c.antenna ?? 6;
  const shieldMat = useMemo(() => texMat(shieldTexture(c.label ?? ''), { metalness: 0.85, roughness: 0.32 }), [c.label]);
  const sides = useMemo(() => [MAT.metal, MAT.metal, shieldMat, MAT.metal, MAT.metal, MAT.metal], [shieldMat]);
  const sx = c.x + ant + 0.5;
  const sw = w - ant - 1.1;
  const sh = c.h - 0.8;
  return (
    <group>
      <Block x={c.x} y={T} z={c.y} w={w} h={0.8} d={d} mat={MAT.modulePcb} r={0.1} />
      <Decal x={c.x + 0.3} y={T + 0.8} z={c.y + 0.6} w={ant - 0.6} d={d - 1.2} map={antennaTexture()} rough={0.4} />
      {/* castellated module pads along both long sides */}
      {Array.from({ length: Math.floor((w - ant - 1) / 1.27) }, (_, i) => (
        <group key={i}>
          <Block x={c.x + ant + 0.8 + i * 1.27} y={T + 0.78} z={c.y - 0.02} w={0.9} h={0.04} d={0.8} mat={MAT.gold} />
          <Block x={c.x + ant + 0.8 + i * 1.27} y={T + 0.78} z={c.y + d - 0.78} w={0.9} h={0.04} d={0.8} mat={MAT.gold} />
        </group>
      ))}
      <mesh position={[sx + sw / 2, T + 0.8 + sh / 2, c.y + d / 2]} material={sides} castShadow receiveShadow>
        <boxGeometry args={[sw, sh, d - 1.8]} />
      </mesh>
    </group>
  );
}

function UsbB({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const face = c.facing === 'left' ? x : x + w;
  const dir = c.facing === 'left' ? 1 : -1;
  return (
    <group>
      <Block x={x} y={T} z={z} w={w} h={h} d={d} mat={MAT.metal} r={0.6} />
      {/* opening */}
      <Block x={face - (dir > 0 ? 0.02 : 4.98)} y={T + h * 0.2} z={z + d * 0.2} w={5} h={h * 0.62} d={d * 0.6} mat={MAT.hole} />
      {/* white tongue with contacts */}
      <Block x={face - (dir > 0 ? -0.2 : 3.8)} y={T + h * 0.38} z={z + d * 0.32} w={3.6} h={h * 0.24} d={d * 0.36} mat={MAT.white} r={0.1} />
      {[0, 1, 2, 3].map((i) => (
        <Block key={i} x={face - (dir > 0 ? -0.25 : 3.85)} y={T + h * 0.62 - 0.02} z={z + d * 0.34 + i * (d * 0.32) / 4} w={3.4} h={0.05} d={0.45} mat={MAT.gold} />
      ))}
      {/* rolled seam on top */}
      <Block x={x + 1} y={T + h - 0.01} z={z + d / 2 - 0.15} w={w - 2} h={0.04} d={0.3} mat={MAT.metalDark} />
    </group>
  );
}

function UsbMicro({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const face = c.facing === 'left' ? x : x + w;
  const dir = c.facing === 'left' ? 1 : -1;
  return (
    <group>
      {/* solder tabs */}
      <Block x={x + w * 0.25} y={T} z={z - 0.7} w={w * 0.5} h={0.4} d={0.9} mat={MAT.tin} r={0.1} />
      <Block x={x + w * 0.25} y={T} z={z + d - 0.2} w={w * 0.5} h={0.4} d={0.9} mat={MAT.tin} r={0.1} />
      <Block x={x} y={T} z={z} w={w} h={h} d={d} mat={MAT.metal} r={0.45} />
      <Block x={face - (dir > 0 ? 0.02 : 2.98)} y={T + h * 0.22} z={z + d * 0.12} w={3} h={h * 0.56} d={d * 0.76} mat={MAT.hole} />
      <Block x={face - (dir > 0 ? -0.3 : 2.3)} y={T + h * 0.45} z={z + d * 0.25} w={2} h={h * 0.14} d={d * 0.5} mat={MAT.plastic} />
    </group>
  );
}

function DcJack({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const fx = c.facing === 'left' ? x : x + w;
  const out = c.facing === 'left' ? -1 : 1;
  return (
    <group>
      <Block x={x} y={T} z={z} w={w} h={h} d={d} mat={MAT.plastic} r={0.5} />
      <mesh position={[fx + out * 0.4, T + h * 0.55, z + d / 2]} rotation={[0, 0, Math.PI / 2]} material={MAT.plastic} castShadow>
        <cylinderGeometry args={[4, 4, 0.8, 36]} />
      </mesh>
      <mesh position={[fx + out * 0.82, T + h * 0.55, z + d / 2]} rotation={[0, 0, Math.PI / 2]} material={MAT.hole}>
        <cylinderGeometry args={[3.1, 3.1, 0.05, 36]} />
      </mesh>
      <mesh position={[fx + out * 0.3, T + h * 0.55, z + d / 2]} rotation={[0, 0, Math.PI / 2]} material={MAT.metal}>
        <cylinderGeometry args={[1, 1, 1.4, 20]} />
      </mesh>
    </group>
  );
}

function Button({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const big = w >= 5;
  const r = Math.min(w, d) * (big ? 0.28 : 0.3);
  return (
    <group>
      {[[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => (
        <Block key={`${i}${j}`} x={x + (i ? w - 0.2 : -0.5)} y={T} z={z + (j ? d - 1.2 : 0.4)} w={0.7} h={0.2} d={0.8} mat={MAT.tin} />
      ))}
      <Block x={x} y={T} z={z} w={w} h={h * 0.25} d={d} mat={MAT.plastic} r={0.2} />
      <Block x={x} y={T + h * 0.25} z={z} w={w} h={h * 0.2} d={d} mat={MAT.metal} r={0.15} />
      {big && [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => (
        <mesh key={`d${i}${j}`} position={[x + (i ? w - 0.9 : 0.9), T + h * 0.45 + 0.01, z + (j ? d - 0.9 : 0.9)]} material={MAT.metalDark}>
          <cylinderGeometry args={[0.35, 0.35, 0.04, 12]} />
        </mesh>
      ))}
      <mesh position={[x + w / 2, T + h * 0.45 + (h * 0.55) / 2, z + d / 2]} castShadow>
        <cylinderGeometry args={[r, r * 1.05, h * 0.55, 32]} />
        <meshStandardMaterial color={c.color ?? '#222'} roughness={0.45} />
      </mesh>
    </group>
  );
}

const eye = new THREE.Vector3();
/** The halo of a light always faces you. `near`: it comes this much (mm) towards you, so the surface under it does not cut it. */
function Halo({ y, size, color, opacity, soft, near }: { y: number; size: number; color: string; opacity: number; soft: boolean; near: number }) {
  const ref = useRef<THREE.Sprite>(null);
  useFrame(({ camera }) => {
    const s = ref.current;
    if (!near || !s?.parent) return;
    s.position.set(0, y, 0);
    s.position.add(s.parent.worldToLocal(eye.copy(camera.position)).sub(s.position).setLength(near));
  });
  return (
    <sprite ref={ref} position={[0, y, 0]} scale={[size, size, 1]} raycast={() => null} renderOrder={3}>
      <spriteMaterial map={glowTexture(soft)} color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/**
 * The light of an LED that is on while a sketch runs: light spilling onto the surface around it and a bright core.
 * Board LEDs are only about 1.6 mm, so without it a blinking LED is almost impossible to see in the 3D view.
 * x, z: the LED's centre; floor: the surface under it; pool: how wide the light on that surface is (mm).
 * bulb: the bigger LED of a part, with the height of its light above the surface and the width of its halo in its colour.
 */
export function LedLight({ x, z, floor, color, level, pool = 15, bulb }: { x: number; z: number; floor: number; color: string; level: number; pool?: number; bulb?: { up: number; halo: number } }) {
  if (level <= 0.02 && !bulb) return null;
  const k = level > 0.02 ? Math.min(1, level) : 0;
  return (
    <group position={[x, floor, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} raycast={() => null} renderOrder={2}>
        <planeGeometry args={[pool, pool]} />
        <meshBasicMaterial map={glowTexture(Boolean(bulb))} color={color} transparent opacity={0.9 * k * (bulb ? Math.min(1, 6 / bulb.up) : 1)} depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      <Halo y={bulb?.up ?? 2.4} size={bulb?.halo ?? 6.5} color={bulb ? color : shade(color, 0.45)} opacity={k} soft={Boolean(bulb)} near={bulb ? bulb.halo / 2 : 0} />
    </group>
  );
}

function Led({ c, T, level }: { c: BoardComponent; T: number; level?: number }) {
  const rows = c.rows ?? 1;
  const color = c.color ?? '#ffeb3b';
  const lit = level === undefined ? /power|on/i.test(c.name) : level > 0.02;
  const glow = level === undefined ? (lit ? 2.4 : 0.35) : 0.35 + 3 * (Math.round(level * 20) / 20);
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#f4f1e8', emissive: color, emissiveIntensity: glow, roughness: 0.3, transparent: true, opacity: 0.95 }),
    [color, glow],
  );
  return (
    <group>
      {Array.from({ length: rows }, (_, i) => {
        const z = c.y + i * 2;
        return (
          <group key={i}>
            <Block x={c.x - 0.15} y={T} z={z} w={0.35} h={c.h * 0.8} d={c.d!} mat={MAT.tin} />
            <Block x={c.x + c.w! - 0.2} y={T} z={z} w={0.35} h={c.h * 0.8} d={c.d!} mat={MAT.tin} />
            <Block x={c.x + 0.15} y={T} z={z} w={c.w! - 0.3} h={c.h} d={c.d!} mat={mat} />
            {lit && level === undefined && (
              <mesh position={[c.x + c.w! / 2, T + c.h + 0.2, z + c.d! / 2]}>
                <sphereGeometry args={[1.4, 16, 16]} />
                <meshBasicMaterial color={color} transparent opacity={0.16} depthWrite={false} />
              </mesh>
            )}
            {level !== undefined && <LedLight x={c.x + c.w! / 2} z={z + c.d! / 2} floor={T} color={color} level={level} />}
          </group>
        );
      })}
    </group>
  );
}

function Electrolytic({ c, T }: { c: BoardComponent; T: number }) {
  const r = c.w! / 2;
  const cx = c.x + r;
  const cz = c.y + r;
  const sleeve = useMemo(() => new THREE.MeshStandardMaterial({ map: capSleeveTexture(), roughness: 0.45 }), []);
  const top = useMemo(() => new THREE.MeshStandardMaterial({ map: capTopTexture(), metalness: 0.8, roughness: 0.3 }), []);
  return (
    <group>
      <mesh position={[cx, T + 0.4, cz]} material={MAT.plasticSoft} castShadow receiveShadow>
        <cylinderGeometry args={[r * 0.95, r * 0.95, 0.8, 32]} />
      </mesh>
      <mesh position={[cx, T + 0.8 + (c.h - 1.2) / 2, cz]} material={sleeve} castShadow receiveShadow>
        <cylinderGeometry args={[r, r, c.h - 1.2, 40]} />
      </mesh>
      <mesh position={[cx, T + c.h - 0.4, cz]} material={MAT.metal} castShadow>
        <cylinderGeometry args={[r * 0.97, r, 0.25, 40]} />
      </mesh>
      <mesh position={[cx, T + c.h - 0.2, cz]} material={MAT.metal}>
        <torusGeometry args={[r * 0.9, 0.18, 10, 40]} />
      </mesh>
      <mesh position={[cx, T + c.h - 0.25, cz]} rotation={[-Math.PI / 2, 0, 0]} material={top}>
        <circleGeometry args={[r * 0.9, 40]} />
      </mesh>
    </group>
  );
}

function PinBlock({ c, T }: { c: BoardComponent; T: number }) {
  const cols = c.cols ?? 1;
  const rows = c.rows ?? 1;
  return (
    <group>
      <Block x={c.x} y={T} z={c.y} w={c.w!} h={2.5} d={c.d!} mat={MAT.plastic} r={0.2} />
      {Array.from({ length: cols * rows }, (_, i) => {
        const px = c.x + PITCH / 2 + (i % cols) * PITCH;
        const pz = c.y + PITCH / 2 + Math.floor(i / cols) * PITCH;
        return (
          <group key={i}>
            <Block x={px - 0.32} y={T + 2.5} z={pz - 0.32} w={0.64} h={c.h - 2.8} d={0.64} mat={MAT.gold} />
            <mesh position={[px, T + c.h - 0.15, pz]} material={MAT.gold}>
              <coneGeometry args={[0.45, 0.3, 4]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Male header soldered on top with the pins pointing up (Raspberry Pi GPIO). Slots run along x. */
function HeaderUp({ c, T }: { c: BoardComponent; T: number }) {
  const n = c.slots!.length;
  const base = 2.5;
  return (
    <group>
      <Block x={c.x - PITCH / 2 + 0.05} y={T} z={c.y - PITCH / 2 + 0.1} w={n * PITCH - 0.1} h={base} d={PITCH - 0.2} mat={MAT.plastic} r={0.2} />
      {c.slots!.map((_, j) => {
        const px = c.x + j * PITCH;
        return (
          <group key={j}>
            <Block x={px - 0.32} y={T + base} z={c.y - 0.32} w={0.64} h={c.h - base - 0.3} d={0.64} mat={MAT.gold} />
            <mesh position={[px, T + c.h - 0.15, c.y]} material={MAT.gold}>
              <coneGeometry args={[0.45, 0.3, 4]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Pins with a jumper cap over the first two (BOOT jumpers on the Blue Pill). */
function Jumper({ c, T }: { c: BoardComponent; T: number }) {
  const cols = c.cols ?? 3;
  const rows = c.rows ?? 1;
  const capMat = useMemo(() => new THREE.MeshStandardMaterial({ color: c.color ?? '#1d1d1f', roughness: 0.5 }), [c.color]);
  const horizontal = cols >= rows;
  return (
    <group>
      <PinBlock c={c} T={T} />
      <Block
        x={c.x + 0.2}
        y={T + 2.4}
        z={c.y + 0.2}
        w={horizontal ? 2 * PITCH - 0.4 : PITCH - 0.4}
        h={c.h - 2.2}
        d={horizontal ? PITCH - 0.4 : 2 * PITCH - 0.4}
        mat={capMat}
        r={0.3}
      />
    </group>
  );
}

/** Two USB-A ports stacked in one metal housing, opening to the left or right. */
function UsbAStack({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const right = c.facing !== 'left';
  const face = right ? x + w : x;
  const tongue = useMemo(() => new THREE.MeshStandardMaterial({ color: c.color ?? '#1d1d1f', roughness: 0.5 }), [c.color]);
  return (
    <group>
      <Block x={x} y={T} z={z} w={w} h={h} d={d} mat={MAT.metal} r={0.4} />
      {[0.27, 0.73].map((f) => (
        <group key={f}>
          <Block x={face - (right ? 4.98 : 0.02)} y={T + h * f - 2.9} z={z + (d - 13.2) / 2} w={5} h={5.8} d={13.2} mat={MAT.hole} />
          <Block x={face - (right ? 4.6 : -0.2)} y={T + h * f - 0.4} z={z + (d - 11) / 2} w={4.4} h={1.6} d={11} mat={tongue} />
        </group>
      ))}
    </group>
  );
}

const RJ_GREEN = new THREE.MeshStandardMaterial({ color: '#6ee07a', emissive: '#2fa83a', emissiveIntensity: 0.8 });
const RJ_AMBER = new THREE.MeshStandardMaterial({ color: '#ffc04d', emissive: '#e09a00', emissiveIntensity: 0.6 });

/** Ethernet socket: metal shield, square opening, two status LEDs. */
function Rj45({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const right = c.facing !== 'left';
  const face = right ? x + w : x;
  return (
    <group>
      <Block x={x} y={T} z={z} w={w} h={h} d={d} mat={MAT.metal} r={0.4} />
      <Block x={face - (right ? 7.98 : 0.02)} y={T + h * 0.2} z={z + d * 0.18} w={8} h={h * 0.6} d={d * 0.64} mat={MAT.hole} />
      <Block x={face - (right ? 0.1 : -0.05)} y={T + h * 0.84} z={z + 0.8} w={0.15} h={1.3} d={2} mat={RJ_GREEN} />
      <Block x={face - (right ? 0.1 : -0.05)} y={T + h * 0.84} z={z + d - 2.8} w={0.15} h={1.3} d={2} mat={RJ_AMBER} />
    </group>
  );
}

/** USB-C or micro-HDMI socket opening toward the front edge (+y on the board). */
function FrontPort({ c, T }: { c: BoardComponent; T: number }) {
  const { x, w, h } = { x: c.x, w: c.w!, h: c.h };
  const d = c.d!;
  const z = c.y;
  const usbc = c.kind === 'usb-c';
  return (
    <group>
      <Block x={x} y={T} z={z} w={w} h={h} d={d} mat={MAT.metal} r={usbc ? Math.min(h / 2, 1.5) : 0.4} />
      <Block x={x + w * 0.12} y={T + h * 0.22} z={z + d - 2.98} w={w * 0.76} h={h * 0.56} d={3} mat={MAT.hole} r={usbc ? 0.8 : 0.1} />
      <Block x={x + w * 0.25} y={T + h * 0.44} z={z + d - 2.4} w={w * 0.5} h={h * 0.12} d={2.2} mat={MAT.plastic} />
    </group>
  );
}

/** Small resistors (black) and ceramic capacitors (tan) with tinned ends. */
export function SmdParts({ list, T }: { list: { x: number; y: number; type: 'r' | 'c' | 'c-big'; rot?: boolean }[]; T: number }) {
  return (
    <group>
      {list.map((p, i) => {
        const [w, d] = smdSize(p.type, p.rot);
        const h = p.type === 'c-big' ? 0.85 : p.type === 'c' ? 0.75 : 0.45;
        const along = w > d;
        const cap = along ? w * 0.18 : d * 0.18;
        const body = p.type === 'r' ? MAT.resistor : MAT.ceramic;
        return (
          <group key={i}>
            <Block x={p.x} y={T} z={p.y} w={w} h={h} d={d} mat={body} r={0.05} />
            {along ? (
              <>
                <Block x={p.x - 0.01} y={T} z={p.y - 0.01} w={cap} h={h + 0.02} d={d + 0.02} mat={MAT.tin} />
                <Block x={p.x + w - cap + 0.01} y={T} z={p.y - 0.01} w={cap} h={h + 0.02} d={d + 0.02} mat={MAT.tin} />
              </>
            ) : (
              <>
                <Block x={p.x - 0.01} y={T} z={p.y - 0.01} w={w + 0.02} h={h + 0.02} d={cap} mat={MAT.tin} />
                <Block x={p.x - 0.01} y={T} z={p.y + d - cap + 0.01} w={w + 0.02} h={h + 0.02} d={cap} mat={MAT.tin} />
              </>
            )}
          </group>
        );
      })}
    </group>
  );
}
