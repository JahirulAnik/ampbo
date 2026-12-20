// 3D bodies of the parts for bigger projects (library3). Units are millimetres, like BenchParts.
import { RoundedBox } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { StudioPart } from '../../circuit/project';
import type { SolveResult } from '../../circuit/solver';
import { PX_PER_MM } from '../../circuit/layout';
import { KEYPAD } from '../studio/PartGraphics2';

const mat = (color: string, roughness = 0.5, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const BLACK = mat('#1d1d1f', 0.45);
const STEEL = mat('#c8ccd0', 0.3, 0.8);
const DARK = mat('#151515', 0.6);
const KEY_COLORS = { digit: mat('#e5e7eb', 0.55), letter: mat('#ef4444', 0.5), sym: mat('#3b82f6', 0.5) };
const RED_ON = new THREE.MeshStandardMaterial({ color: '#ff2d2d', emissive: '#ff2d2d', emissiveIntensity: 2.2 });
const RED_OFF = mat('#3b0d0d', 0.4);
const mm = (v: number) => v / PX_PER_MM;

/** Seven segments of a digit, as [x, z, horizontal] on a 1 × 1 face. */
const SEGS: [number, number, boolean][] = [[0, -0.42, true], [0.22, -0.21, false], [0.22, 0.21, false], [0, 0.42, true], [-0.22, 0.21, false], [-0.22, -0.21, false], [0, 0, true]];

export interface AdvancedProps {
  part: StudioPart;
  r: SolveResult['parts'][string];
  w: number;
  d: number;
  angle?: number;
  bytes?: number[] | null;
  pressed: Set<string>;
  /** Press or release a key of a keypad (Use mode only). */
  onKey?: (key: string, down: boolean) => void;
}

/** The part's body, or null when this file does not draw this type. */
export function AdvancedBody({ part, r, w, d, angle, bytes, pressed, onKey }: AdvancedProps) {
  const P = part.props;
  switch (part.type) {
    case 'keypad':
      return (
        <group>
          <mesh position={[0, 0.3, mm(-7)]} material={DARK} castShadow receiveShadow>
            <boxGeometry args={[mm(100), 0.6, mm(114)]} />
          </mesh>
          {KEYPAD.labels.map((label, i) => {
            const row = Math.floor(i / 4);
            const col = i % 4;
            const key = `${row}${col}`;
            const down = pressed.has(`${part.id}:${key}`);
            const m = col === 3 ? KEY_COLORS.letter : row === 3 && col !== 1 ? KEY_COLORS.sym : KEY_COLORS.digit;
            const x = mm(KEYPAD.x0 + col * KEYPAD.dx + KEYPAD.w / 2);
            const z = mm(KEYPAD.y0 + row * KEYPAD.dy + KEYPAD.h / 2);
            return (
              <mesh
                key={label}
                position={[x, down ? 0.75 : 1.05, z]}
                material={m}
                castShadow
                onPointerDown={onKey ? (e: ThreeEvent<PointerEvent>) => (e.stopPropagation(), onKey(key, true)) : undefined}
                onPointerUp={onKey ? () => onKey(key, false) : undefined}
                onPointerOver={onKey ? () => (document.body.style.cursor = 'pointer') : undefined}
                onPointerOut={onKey ? () => (document.body.style.cursor = '') : undefined}
              >
                <boxGeometry args={[mm(KEYPAD.w), 0.9, mm(KEYPAD.h)]} />
              </mesh>
            );
          })}
        </group>
      );
    case 'encoder':
      return (
        <group>
          <mesh position={[0, 1.6, -d * 0.12]} material={STEEL} castShadow>
            <boxGeometry args={[w * 0.55, 3.2, d * 0.5]} />
          </mesh>
          <group position={[0, 3.2, -d * 0.12]} rotation={[0, (-Number(P.pos) * 18 * Math.PI) / 180, 0]}>
            <mesh position={[0, 3, 0]} material={BLACK} castShadow>
              <cylinderGeometry args={[2.6, 2.8, 6, 24]} />
            </mesh>
            <mesh position={[0, 6.05, -1.2]} material={STEEL}>
              <boxGeometry args={[0.6, 0.15, 2]} />
            </mesh>
          </group>
        </group>
      );
    case 'tm1637':
    case 'max7219': {
      const isMatrix = part.type === 'max7219';
      const lvl = bytes ? bytes[isMatrix ? 8 : 4] : 0;
      const faceW = w * 0.92;
      const faceD = isMatrix ? d * 0.82 : d * 0.7;
      const faceZ = isMatrix ? -d * 0.04 : -d * 0.06;
      return (
        <group>
          <mesh position={[0, 2.2, faceZ]} material={DARK} castShadow>
            <boxGeometry args={[faceW, 4.4, faceD]} />
          </mesh>
          {isMatrix
            ? Array.from({ length: 64 }, (_, i) => {
                const row = Math.floor(i / 8);
                const col = i % 8;
                const lit = lvl > 0 && bytes && (bytes[row] >> (7 - col)) & 1;
                const step = faceW / 8;
                return (
                  <mesh key={i} position={[-faceW / 2 + step * (col + 0.5), 4.45, faceZ - faceD / 2 + (faceD / 8) * (row + 0.5)]} material={lit ? RED_ON : RED_OFF}>
                    <cylinderGeometry args={[step * 0.36, step * 0.36, 0.12, 14]} />
                  </mesh>
                );
              })
            : [0, 1, 2, 3].map((k) => {
                const bits = lvl > 0 && bytes ? bytes[k] : 0;
                const cw = faceW / 4.6;
                const cx = -faceW / 2 + cw * (k + 0.6) + (k >= 2 ? cw * 0.3 : 0);
                return SEGS.map(([x, z, hz], s) => (
                  <mesh key={`${k}-${s}`} position={[cx + x * cw, 4.45, faceZ + z * faceD * 0.8]} material={(bits >> s) & 1 ? RED_ON : RED_OFF}>
                    <boxGeometry args={hz ? [cw * 0.42, 0.1, 0.5] : [0.5, 0.1, faceD * 0.3]} />
                  </mesh>
                ));
              })}
        </group>
      );
    }
    case 'stepper': {
      const coils = r.segs ?? [0, 0, 0, 0];
      return (
        <group>
          <group position={[mm(-22), 0, mm(-16)]}>
            <mesh position={[0, 9, 0]} material={STEEL} castShadow>
              <cylinderGeometry args={[mm(24), mm(24), 18, 36]} />
            </mesh>
            <mesh position={[0, 18.1, 0]} castShadow>
              <cylinderGeometry args={[mm(16), mm(16), 0.4, 32]} />
              <meshStandardMaterial color="#2563eb" roughness={0.45} />
            </mesh>
            <group position={[0, 18.5, mm(-10)]} rotation={[0, (-(angle ?? 0) * Math.PI) / 180, 0]}>
              <mesh position={[0, 1.5, 0]} material={STEEL} castShadow>
                <cylinderGeometry args={[1, 1, 3, 16]} />
              </mesh>
              <mesh position={[0, 3.1, -3.5]} castShadow>
                <boxGeometry args={[1.6, 0.8, 8]} />
                <meshStandardMaterial color="#f8fafc" roughness={0.5} />
              </mesh>
            </group>
          </group>
          {[0, 1, 2, 3].map((k) => (
            <mesh key={k} position={[mm(-42 + k * 9), 0.5, mm(18)]}>
              <sphereGeometry args={[0.6, 12, 12]} />
              <meshStandardMaterial color={coils[k] ? '#ef4444' : '#4a1010'} emissive={coils[k] ? '#ef4444' : '#000'} emissiveIntensity={coils[k] ? 1.6 : 0} />
            </mesh>
          ))}
          <mesh position={[mm(11), 0.8, mm(19.5)]} material={BLACK}>
            <boxGeometry args={[mm(26), 1.6, mm(11)]} />
          </mesh>
        </group>
      );
    }
    case 'hc595':
      return (
        <mesh position={[0, 1.8, 0]} material={BLACK} castShadow>
          <boxGeometry args={[w, 3.4, mm(18)]} />
        </mesh>
      );
    case 'mpu6050':
      return (
        <group rotation={[(-Number(P.pitch) * Math.PI) / 360, 0, (Number(P.roll) * Math.PI) / 360]}>
          <mesh position={[0, 0.5, -d * 0.12]} material={BLACK} castShadow>
            <boxGeometry args={[4, 1, 4]} />
          </mesh>
        </group>
      );
    case 'hx711': {
      const g = Number(P.grams);
      return (
        <group>
          <mesh position={[mm(-29), 3, mm(-1)]} material={STEEL} castShadow>
            <boxGeometry args={[mm(70), 6, mm(14)]} />
          </mesh>
          {g > 0 && (
            <mesh position={[mm(-35), 6 + Math.min(8, 2 + g / 700) / 2, mm(-1)]} castShadow>
              <boxGeometry args={[mm(26), Math.min(8, 2 + g / 700), mm(20)]} />
              <meshStandardMaterial color="#6b7280" roughness={0.6} />
            </mesh>
          )}
          <mesh position={[mm(36), 1, mm(0)]} castShadow>
            <boxGeometry args={[mm(50), 0.8, mm(48)]} />
            <meshStandardMaterial color="#15803d" roughness={0.5} />
          </mesh>
          <mesh position={[mm(36), 1.8, mm(-6)]} material={BLACK}>
            <boxGeometry args={[mm(20), 1, mm(12)]} />
          </mesh>
        </group>
      );
    }
    case 'ds18b20':
      return (
        <group>
          <mesh position={[mm(-41), 1.8, 0]} rotation={[0, 0, Math.PI / 2]} material={STEEL} castShadow>
            <cylinderGeometry args={[1.8, 1.8, mm(30), 20]} />
          </mesh>
          <mesh position={[mm(-8), 1.2, 0]} rotation={[0, 0, Math.PI / 2]} material={BLACK} castShadow>
            <cylinderGeometry args={[0.7, 0.7, mm(36), 10]} />
          </mesh>
          <mesh position={[mm(30), 1.6, mm(-7)]} castShadow>
            <boxGeometry args={[mm(36), 2.4, mm(9)]} />
            <meshStandardMaterial color="#16a34a" roughness={0.5} />
          </mesh>
        </group>
      );
    case 'pump':
      return (
        <group>
          <RoundedBox args={[mm(32), 12, mm(40)]} radius={1.2} position={[0, 6, mm(-3)]} castShadow>
            <meshStandardMaterial color="#1f2937" roughness={0.5} />
          </RoundedBox>
          <mesh position={[mm(22), 9, mm(-18)]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[1.2, 1.2, 6, 14]} />
            <meshStandardMaterial color="#4b5563" />
          </mesh>
          {Math.abs(r.speed ?? 0) > 0.3 && (
            <mesh position={[mm(22) + 5, 10, mm(-18)]}>
              <sphereGeometry args={[1.4, 12, 12]} />
              <meshStandardMaterial color="#60a5fa" transparent opacity={0.7} />
            </mesh>
          )}
        </group>
      );
    case 'ams1117':
      return (
        <group>
          <mesh position={[0, 4, 0]} material={BLACK} castShadow>
            <boxGeometry args={[6.5, 7, 1.8]} />
          </mesh>
          <mesh position={[0, 8.6, -0.5]} material={STEEL}>
            <boxGeometry args={[6.5, 2.4, 0.6]} />
          </mesh>
        </group>
      );
    case 'buck':
      return (
        <group>
          <mesh position={[mm(-15), 3.2, mm(-6)]} material={BLACK} castShadow>
            <boxGeometry args={[mm(22), 6.4, mm(22)]} />
          </mesh>
          {[-36, 30].map((x) => (
            <mesh key={x} position={[mm(x), 4, mm(10)]} castShadow>
              <cylinderGeometry args={[mm(6), mm(6), 8, 20]} />
              <meshStandardMaterial color="#111827" roughness={0.4} />
            </mesh>
          ))}
          <mesh position={[mm(10), 2.4, mm(-15)]} castShadow>
            <boxGeometry args={[mm(12), 4.8, mm(10)]} />
            <meshStandardMaterial color="#2563eb" roughness={0.5} />
          </mesh>
        </group>
      );
    default:
      return null;
  }
}
