// SVG drawings of Studio parts, centred on (0, 0). Terminal dots are drawn by the canvas.
import { memo, type ReactNode } from 'react';
import { BB_COLS, BB_H, BB_HOLES, BB_ROWS, BB_ROW_Y, BB_RAILS, BB_W, colX } from '../../circuit/breadboardLayout';
import { LED_HEX, compDef } from '../../circuit/library';
import type { StudioPart } from '../../circuit/project';
import type { PartResult } from '../../circuit/solver';
import type { OledOp } from '../../sim/runtime';
import { glow, lightOf, pixelLight } from '../light';
import { AdvancedGraphic } from './PartGraphics2';

const BAND = ['#111', '#7b3f00', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#9e9e9e', '#fafafa'];

/** Colour bands of a resistor value: two digits, multiplier, gold tolerance. */
export function resistorBands(ohmsValue: number): string[] {
  const exp = Math.floor(Math.log10(ohmsValue)) - 1;
  const digits = Math.round(ohmsValue / 10 ** exp);
  const d1 = Math.floor(digits / 10) % 10;
  const d2 = digits % 10;
  return [BAND[d1], BAND[d2], BAND[Math.max(0, exp)] ?? '#111', '#c9a227'];
}

const leg = (x1: number, y1: number, x2: number, y2: number, color = "#9aa1a8") => <line key={`${x1},${y1},${x2},${y2}`} x1={x1} y1={y1} x2={x2} y2={y2} className={color === '#212121' || color === '#111827' ? 'pg-lead' : undefined} stroke={color} strokeWidth={2.4} strokeLinecap="round" />;

/** The breadboard never changes while you work, so it is drawn once. */
const BreadboardArt = memo(function BreadboardArt() {
  return (
    <g>
      <rect x={-BB_W / 2} y={-BB_H / 2} width={BB_W} height={BB_H} rx={8} fill="#efebdf" stroke="#b9b09a" strokeWidth={1.5} />
      {/* the gap in the middle, and the red and blue lines along the rails */}
      <rect x={-BB_W / 2 + 6} y={-3} width={BB_W - 12} height={6} rx={2} fill="#dcd6c4" />
      {[BB_RAILS.tp, BB_RAILS.bp].map((y) => (
        <line key={`r${y}`} x1={-165} y1={y - 7} x2={165} y2={y - 7} stroke="#d32f2f" strokeWidth={1.6} />
      ))}
      {[BB_RAILS.tn, BB_RAILS.bn].map((y) => (
        <line key={`b${y}`} x1={-165} y1={y + 7} x2={165} y2={y + 7} stroke="#1e40af" strokeWidth={1.6} />
      ))}
      {BB_HOLES.map((h) => (
        <rect key={h.id} x={h.x - 2.6} y={h.y - 2.6} width={5.2} height={5.2} rx={1} fill="#3b3a36" />
      ))}
      {/* column numbers every 5th column, row letters at the left */}
      {Array.from({ length: BB_COLS / 5 + 1 }, (_, i) => Math.max(1, i * 5)).map((c) => (
        <g key={c} fontSize={7} fill="#8a8370" textAnchor="middle" pointerEvents="none">
          <text x={colX(c)} y={BB_ROW_Y.a - 6}>{c}</text>
          <text x={colX(c)} y={BB_ROW_Y.j + 11}>{c}</text>
        </g>
      ))}
      {BB_ROWS.map((r) => (
        <text key={r} x={-BB_W / 2 + 7} y={BB_ROW_Y[r] + 2.5} fontSize={7} fill="#8a8370" textAnchor="middle" pointerEvents="none">
          {r}
        </text>
      ))}
      <text x={-BB_W / 2 + 7} y={BB_RAILS.tp + 2.5} fontSize={8} fill="#d32f2f" textAnchor="middle" fontWeight={700} pointerEvents="none">+</text>
      <text x={-BB_W / 2 + 7} y={BB_RAILS.tn + 2.5} fontSize={8} fill="#1e40af" textAnchor="middle" fontWeight={700} pointerEvents="none">−</text>
      <text x={-BB_W / 2 + 7} y={BB_RAILS.bp + 2.5} fontSize={8} fill="#d32f2f" textAnchor="middle" fontWeight={700} pointerEvents="none">+</text>
      <text x={-BB_W / 2 + 7} y={BB_RAILS.bn + 2.5} fontSize={8} fill="#1e40af" textAnchor="middle" fontWeight={700} pointerEvents="none">−</text>
    </g>
  );
});

export interface Live {
  result?: PartResult;
  burnt: boolean;
  pressed: boolean;
  angle?: number;
  running: boolean;
  /** OLED drawing while running (null = screen off). */
  oled?: OledOp[] | null;
  /** LCD text while running (null = no power). */
  lcd?: { rows: string[]; backlight: boolean } | null;
  /** NeoPixel colours, 0xRRGGBB. */
  pixels?: number[] | null;
  /** TM1637 digits or MAX7219 rows, then the brightness (0 = dark). */
  bytes?: number[] | null;
  /** Keypad: the key held down, as "row column" ("12"). */
  held?: string | null;
}

export function PartGraphic({ part, live }: { part: StudioPart; live: Live }): ReactNode {
  const r = live.result ?? {};
  const P = part.props;
  switch (part.type) {
    case 'breadboard':
      return <BreadboardArt />;
    case 'resistor': {
      const bands = resistorBands(Number(P.ohms));
      return (
        <g>
          {leg(-36, 0, -22, 0)}
          {leg(22, 0, 36, 0)}
          <rect x={-23} y={-7.5} width={46} height={15} rx={7} fill="#d8c08e" stroke="#a88f5d" />
          {bands.map((c, i) => (
            <rect key={i} x={-15 + i * 7 + (i === 3 ? 6 : 0)} y={-7.5} width={4} height={15} fill={c} />
          ))}
        </g>
      );
    }
    case 'diode':
      return (
        <g>
          {leg(-36, 0, -18, 0)}
          {leg(18, 0, 36, 0)}
          <rect className="pg-black" x={-18} y={-6.5} width={36} height={13} rx={2} fill="#1d1d1f" />
          <rect x={9} y={-6.5} width={4.5} height={13} fill="#d4d4d8" />
        </g>
      );
    case 'capacitor':
      return (
        <g>
          {leg(-6, 15, -6, 30)}
          {leg(6, 15, 6, 30)}
          <rect x={-15} y={-26} width={30} height={42} rx={5} fill="#1e3a8a" />
          <rect x={6} y={-26} width={7} height={42} fill="#93a4c8" />
          <text x={9.5} y={-8} fontSize={9} textAnchor="middle" fill="#1e3a8a" fontWeight={700}>−</text>
          <text x={-4} y={-6} fontSize={7} textAnchor="middle" fill="#dbe4f5">{P.uf}µ</text>
        </g>
      );
    case 'led': {
      const col = LED_HEX[String(P.color)] ?? '#ff3b30';
      const b = live.burnt ? 0 : (r.brightness ?? 0);
      return (
        <g>
          {leg(-6, 10, -6, 35)}
          {leg(6, 10, 6, 30)}
          {leg(6, 30, 6, 35)}
          {b > 0.02 && <circle cx={0} cy={-6} r={18 + 14 * b} fill={col} opacity={(0.22 + 0.4 * b) * glow(b)} filter="url(#glow)" />}
          <path className={live.burnt ? 'pg-black' : undefined} d="M-12 10 V-6 a12 12 0 0 1 24 0 V10 Z" fill={live.burnt ? '#3a3a3a' : col} opacity={live.burnt ? 1 : 0.55 + 0.45 * b} stroke={live.burnt ? '#111' : '#00000040'} />
          <rect x={-14} y={8} width={28} height={4} rx={1} fill={live.burnt ? '#2a2a2a' : col} opacity={0.8} />
          {!live.burnt && <ellipse cx={-5} cy={-10} rx={3} ry={6} fill="#fff" opacity={0.45} />}
          {live.burnt && <text x={6} y={-20} fontSize={16}>💨</text>}
        </g>
      );
    }
    case 'rgbled': {
      const { hue, level } = lightOf(...(r.rgb ?? [0, 0, 0]));
      const dome = 'M-16 10 V-6 a16 16 0 0 1 32 0 V10 Z';
      return (
        <g>
          {[-18, -6, 6, 18].map((x) => leg(x, 10, x, 35))}
          {level > 0.02 && <circle cx={0} cy={-6} r={20 + 12 * level} fill={hue} opacity={(0.3 + 0.4 * level) * glow(level)} filter="url(#glow)" />}
          <path d={dome} fill="#f1f1f1" />
          <path d={dome} fill={hue} fillOpacity={glow(level)} stroke="#00000033" />
          <text x={0} y={2} fontSize={7} textAnchor="middle" fill="#555">RGB</text>
        </g>
      );
    }
    case 'button': {
      const down = live.pressed;
      return (
        <g>
          {leg(-30, 0, -18, 0)}
          {leg(18, 0, 30, 0)}
          <rect className="pg-black" x={-18} y={-18} width={36} height={36} rx={4} fill="#2b2d31" />
          {[-13, 13].flatMap((x) => [-13, 13].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r={2} fill="#6b7280" />))}
          <circle cx={0} cy={0} r={down ? 10 : 11} fill={down ? '#8b1d1d' : '#d32f2f'} stroke="#00000055" strokeWidth={down ? 3 : 1} />
        </g>
      );
    }
    case 'switch': {
      const a = P.pos === 'a';
      return (
        <g>
          {leg(-24, 11, -24, 25)}
          {leg(0, 11, 0, 25)}
          {leg(24, 11, 24, 25)}
          <rect className="pg-black" x={-26} y={-14} width={52} height={26} rx={3} fill="#1f2937" />
          <rect x={-18} y={-7} width={36} height={12} rx={2} fill="#111" />
          <rect x={a ? -17 : 1} y={-9} width={16} height={16} rx={2} fill="#e5e7eb" />
          <text x={-18} y={-17} fontSize={7} className="pg-note" fill="#555">A</text>
          <text x={14} y={-17} fontSize={7} className="pg-note" fill="#555">B</text>
        </g>
      );
    }
    case 'pot': {
      const ang = -135 + Number(P.pos) * 270;
      return (
        <g>
          {[-24, 0, 24].map((x) => leg(x, 12, x, 35))}
          <rect x={-24} y={-22} width={48} height={36} rx={4} fill="#1e5aa8" />
          <circle cx={0} cy={-4} r={14} fill="#cbd5e1" stroke="#64748b" />
          <line x1={0} y1={-4} x2={0} y2={-16} stroke="#1f2937" strokeWidth={3} strokeLinecap="round" transform={`rotate(${ang} 0 -4)`} />
        </g>
      );
    }
    case 'ldr': {
      const light = Number(P.light);
      return (
        <g>
          {leg(-6, 10, -6, 30)}
          {leg(6, 10, 6, 30)}
          <circle cx={0} cy={-4} r={14} fill="#f4f0e6" stroke="#c8b98a" />
          <path d="M-8 -12 h16 M-8 -8 h16 M-8 -4 h16 M-8 0 h16 M-8 4 h16" stroke="#c2410c" strokeWidth={2} />
          <text x={16} y={-14} fontSize={12} className="pg-note" opacity={0.3 + 0.7 * light}>☀</text>
        </g>
      );
    }
    case 'npn':
    case 'pnp':
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 8, x, 35))}
          <path className="pg-black" d="M-18 8 V-12 a18 14 0 0 1 36 0 V8 Z" fill="#1d1d1f" />
          <text x={0} y={-2} fontSize={7} textAnchor="middle" fill="#9ca3af">{part.type === 'npn' ? '2N2222' : '2N2907'}</text>
          {['E', 'B', 'C'].map((l, i) => (
            <text key={l} x={-12 + i * 12} y={22} fontSize={7} textAnchor="middle" className="pg-note" fill="#666" dx={6}>{l}</text>
          ))}
          {r.region && r.region !== 'off' && <circle cx={13} cy={-12} r={2.5} fill={r.region === 'saturated' ? '#22c55e' : '#f59e0b'} />}
        </g>
      );
    case 'nmos':
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 14, x, 40))}
          <rect x={-22} y={-36} width={44} height={20} rx={2} fill="#c0c5cc" />
          <circle cx={0} cy={-27} r={5} fill="#eef0f2" stroke="#8a9199" />
          <rect className="pg-black" x={-22} y={-17} width={44} height={31} rx={2} fill="#1d1d1f" />
          <text x={0} y={-2} fontSize={6.5} textAnchor="middle" fill="#9ca3af">IRLZ44N</text>
          {['G', 'D', 'S'].map((l, i) => (
            <text key={l} x={-12 + i * 12} y={28} fontSize={7} textAnchor="middle" className="pg-note" fill="#666" dx={6}>{l}</text>
          ))}
        </g>
      );
    case 'motor': {
      const s = r.speed ?? 0;
      const dur = Math.abs(s) > 0.03 ? Math.max(0.06, 0.6 / Math.abs(s)) : 0;
      return (
        <g>
          {leg(-15, 18, -15, 35, '#e53935')}
          {leg(15, 18, 15, 35, '#212121')}
          <rect x={-28} y={-20} width={56} height={40} rx={10} fill="#cfd4d8" stroke="#8a9199" />
          <rect x={-28} y={-6} width={56} height={12} fill="#b5bcc3" />
          <g style={dur ? { animationName: 'spin', animationDuration: `${dur}s`, animationTimingFunction: 'linear', animationIterationCount: 'infinite', animationDirection: s < 0 ? 'reverse' : 'normal', transformOrigin: '0px 0px' } : undefined}>
            <path d="M0 0 L-4 -16 L4 -16 Z M0 0 L14 8 L10 14 Z M0 0 L-14 8 L-10 14 Z" fill="#f59e0b" stroke="#b45309" strokeWidth={0.8} />
            <circle r={3.5} fill="#4b5563" />
          </g>
        </g>
      );
    }
    case 'buzzer':
      return (
        <g>
          {leg(-12, 12, -12, 30)}
          {leg(12, 12, 12, 30)}
          <circle className="pg-black" r={18} fill="#1d1d1f" />
          <circle r={3} fill="#4b5563" />
          <text x={-12} y={-6} fontSize={8} fill="#9ca3af">+</text>
          {r.on && (
            <g stroke="#f59e0b" strokeWidth={2.2} fill="none" strokeLinecap="round" className="waves">
              <path d="M22 -10 q6 10 0 20" />
              <path d="M28 -16 q10 16 0 32" />
            </g>
          )}
        </g>
      );
    case 'servo': {
      const a = live.angle;
      return (
        <g>
          {leg(-15, 15, -15, 30, '#6d4c41')}
          {leg(0, 15, 0, 30, '#e53935')}
          {leg(15, 15, 15, 30, '#fb8c00')}
          <rect x={-30} y={-16} width={60} height={31} rx={3} fill="#1d4ed8" />
          <circle cx={-12} cy={0} r={8} fill="#f8fafc" stroke="#94a3b8" />
          <g transform={`rotate(${(a ?? 90) - 90} -12 0)`}>
            <rect x={-15} y={-26} width={6} height={28} rx={3} fill="#f8fafc" stroke="#94a3b8" />
          </g>
          <text x={12} y={4} fontSize={8} textAnchor="middle" fill="#dbeafe">{a === undefined ? 'SG90' : `${a}°`}</text>
        </g>
      );
    }
    case 'relay':
      return (
        <g>
          <rect x={-26} y={-28} width={52} height={56} rx={3} fill="#1d4ed8" />
          <text x={0} y={-14} fontSize={7} textAnchor="middle" fill="#dbeafe">RELAY 5V</text>
          {leg(-30, -20, -26, -20)}
          {leg(-30, 20, -26, 20)}
          {leg(26, 0, 30, 0)}
          {leg(26, -20, 30, -20)}
          {leg(26, 20, 30, 20)}
          <path d="M-14 -4 c4 -6 8 6 12 0 s8 6 12 0" stroke="#dbeafe" fill="none" />
          <line x1={14} y1={4} x2={22} y2={r.on ? -14 : 14} stroke="#facc15" strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={-16} cy={16} r={3} fill={r.on ? '#ef4444' : '#3b0f0f'} />
          <text x={22} y={-24} fontSize={6} className="pg-note" fill="#555">NO</text>
          <text x={22} y={30} fontSize={6} className="pg-note" fill="#555">NC</text>
        </g>
      );
    case 'battery': {
      const v = Number(P.volts);
      const block = v === 9;
      return (
        <g>
          {leg(-10, -45, -10, -35, '#e53935')}
          {leg(10, -45, 10, -35, '#212121')}
          <rect className={block ? 'pg-black' : undefined} x={-20} y={-35} width={40} height={70} rx={4} fill={block ? '#1d1d1f' : '#2f6b3a'} />
          {block && <rect x={-20} y={-10} width={40} height={20} fill="#c9a227" />}
          <text x={0} y={4} fontSize={11} textAnchor="middle" fill={block ? '#1d1d1f' : '#e7f5e9'} fontWeight={700}>{v} V</text>
          <text x={-10} y={-27} fontSize={9} textAnchor="middle" fill="#ffb4b4">+</text>
          <text x={10} y={-27} fontSize={9} textAnchor="middle" fill="#ccc">−</text>
        </g>
      );
    }
    case 'dht22':
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 20, x, 35))}
          <rect x={-18} y={-25} width={36} height={45} rx={3} fill="#f4f4f5" stroke="#a1a1aa" />
          {Array.from({ length: 4 }, (_, i) => (
            <rect key={i} x={-12} y={-19 + i * 9} width={24} height={5} rx={1} fill="#d4d4d8" />
          ))}
          <text x={0} y={30} fontSize={6} textAnchor="middle" fill="#666" dy={-12}>{Number(P.temp).toFixed(1)}°</text>
        </g>
      );
    case 'bme280':
      return (
        <g>
          {[-18, -6, 6, 18].map((x) => leg(x, 18, x, 30))}
          <rect x={-27} y={-20} width={54} height={38} rx={3} fill="#6d28d9" />
          <rect x={-5} y={-12} width={10} height={10} fill="#d4d4d8" />
          <text x={0} y={12} fontSize={7} textAnchor="middle" fill="#ede9fe">BME280</text>
          {live.burnt && <text x={12} y={-8} fontSize={14}>💨</text>}
        </g>
      );
    case 'ledmod': {
      const col = LED_HEX[String(P.color)] ?? '#ff3b30';
      const b = r.brightness ?? 0;
      return (
        <g>
          <ModuleBoard type={part.type} w={44} h={34} />
          {b > 0.02 && <circle cx={0} cy={-6} r={14 + 12 * b} fill={col} opacity={(0.25 + 0.4 * b) * glow(b)} filter="url(#glow)" />}
          <circle cx={0} cy={-6} r={8} fill={col} opacity={0.5 + 0.5 * b} stroke="#00000033" />
          <ellipse cx={-3} cy={-9} rx={2} ry={3} fill="#fff" opacity={0.5} />
        </g>
      );
    }
    case 'rgbmod': {
      const { hue, level } = lightOf(...(r.rgb ?? [0, 0, 0]));
      return (
        <g>
          <ModuleBoard type={part.type} w={54} h={34} />
          {level > 0.02 && <circle cx={0} cy={-6} r={14 + 12 * level} fill={hue} opacity={(0.3 + 0.4 * level) * glow(level)} filter="url(#glow)" />}
          <circle cx={0} cy={-6} r={9} fill="#f1f1f1" />
          <circle cx={0} cy={-6} r={9} fill={hue} fillOpacity={glow(level)} stroke="#00000033" />
        </g>
      );
    }
    case 'btnmod':
      return (
        <g>
          <ModuleBoard type={part.type} w={44} h={34} />
          <rect x={-10} y={-16} width={20} height={20} rx={2} fill="#2b2d31" />
          <circle cx={0} cy={-6} r={live.pressed ? 6 : 7} fill={live.pressed ? '#8b1d1d' : '#d32f2f'} />
        </g>
      );
    case 'knobmod': {
      const ang = -135 + Number(P.pos) * 270;
      return (
        <g>
          <ModuleBoard type={part.type} w={44} h={38} />
          <circle cx={0} cy={-6} r={12} fill="#cbd5e1" stroke="#64748b" />
          <line x1={0} y1={-6} x2={0} y2={-16} stroke="#1f2937" strokeWidth={3} strokeLinecap="round" transform={`rotate(${ang} 0 -6)`} />
        </g>
      );
    }
    case 'buzzmod':
      return (
        <g>
          <ModuleBoard type={part.type} w={44} h={34} />
          <circle cx={0} cy={-6} r={10} fill="#1d1d1f" />
          <circle cx={0} cy={-6} r={2} fill="#4b5563" />
          {r.on && (
            <g stroke="#f59e0b" strokeWidth={2} fill="none" strokeLinecap="round" className="waves">
              <path d="M14 -14 q5 8 0 16" />
              <path d="M19 -18 q8 12 0 24" />
            </g>
          )}
        </g>
      );
    case 'relaymod':
      return (
        <g>
          <rect x={-32} y={-25} width={64} height={50} rx={3} fill="#1e5aa8" stroke="#00000033" />
          <rect x={-14} y={-20} width={30} height={26} rx={2} fill="#1d4ed8" stroke="#93c5fd" />
          <text x={1} y={-4} fontSize={6} textAnchor="middle" fill="#dbeafe">RELAY</text>
          <rect x={20} y={-22} width={10} height={44} rx={1} fill="#1f8f3a" />
          <circle cx={-22} cy={16} r={3} fill={r.on ? '#ef4444' : '#3b0f0f'} />
          {['VCC', 'IN', 'GND'].map((l, i) => (
            <text key={l} x={-29} y={-12 + i * 14} fontSize={5.5} fill="#dbeafe">{l}</text>
          ))}
          <text x={1} y={18} fontSize={6} textAnchor="middle" fill="#dbeafe">{r.on ? 'ON' : 'OFF'}</text>
        </g>
      );
    case 'oled':
      return (
        <g>
          <rect x={-40} y={-36} width={80} height={68} rx={4} fill="#1e3a8a" stroke="#00000033" />
          {['GND', 'VCC', 'SCL', 'SDA'].map((l, i) => (
            <text key={l} x={-18 + i * 12} y={-28} fontSize={5} textAnchor="middle" fill="#dbeafe">{l}</text>
          ))}
          <rect x={-36} y={-22} width={72} height={46} fill="#05070a" />
          {live.oled && <OledScreen ops={live.oled} />}
        </g>
      );
    case 'hcsr04':
      return (
        <g>
          <ModuleBoard type={part.type} w={84} h={34} />
          {[-20, 20].map((cx) => (
            <g key={cx}>
              <circle cx={cx} cy={-6} r={14} fill="#c0c5cc" stroke="#8a9199" />
              <circle cx={cx} cy={-6} r={10} fill="#3f444a" />
              <circle cx={cx} cy={-6} r={6} fill="#2a2e33" />
            </g>
          ))}
          <text x={0} y={-24} fontSize={6} textAnchor="middle" className="pg-note" fill="#555">{Number(P.cm)} cm</text>
        </g>
      );
    case 'neopixel': {
      const n = Number(P.count);
      const lights = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        return { x: Math.cos(a) * 26, y: Math.sin(a) * 26, ...pixelLight(live.pixels?.[i] ?? 0) };
      });
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 30, x, 46))}
          <circle className="pg-black" r={32} fill="#1d1d1f" />
          <circle r={20} fill="#f4f0e6" />
          {/* one blur for all of them is faster than one for each */}
          {lights.some((l) => l.level > 0.02) && (
            <g filter="url(#glow)">
              {lights.map((l, i) => (
                <circle key={i} cx={l.x} cy={l.y} r={8} fill={l.hue} opacity={0.6 * l.level} />
              ))}
            </g>
          )}
          {lights.map((l, i) => (
            <g key={i} transform={`translate(${l.x} ${l.y})`}>
              <rect x={-3.5} y={-3.5} width={7} height={7} rx={1} fill="#f5f5f5" />
              <rect x={-3.5} y={-3.5} width={7} height={7} rx={1} fill={l.hue} fillOpacity={glow(l.level)} stroke="#999" strokeWidth={0.5} />
            </g>
          ))}
        </g>
      );
    }
    case 'seg7': {
      /** The light of segment i, to put over the dark segment. */
      const light = (i: number) => ({ fill: '#ff3b30', fillOpacity: glow(r.segs?.[i] ?? 0) });
      const bar = (i: number, x: number, y: number, width: number, height: number) => (
        <g key={i}>
          <rect x={x} y={y} width={width} height={height} rx={2} fill="#3a1414" />
          <rect x={x} y={y} width={width} height={height} rx={2} {...light(i)} />
        </g>
      );
      const H = (i: number, y: number) => bar(i, -11, y - 2.2, 22, 4.4);
      const V = (i: number, x: number, y: number) => bar(i, x - 2.2, y, 4.4, 19);
      return (
        <g>
          {compDef('seg7').terminals.map((t) => leg(t.x, 30, t.x, 46))}
          <rect className="pg-black" x={-25} y={-34} width={50} height={64} rx={3} fill="#1d1d1f" />
          <g transform="translate(-2 -2) skewX(-6)">
            {H(0, -24)}
            {V(1, 12, -22)}
            {V(2, 12, 2)}
            {H(3, 24)}
            {V(4, -12, 2)}
            {V(5, -12, -22)}
            {H(6, 0)}
          </g>
          <circle cx={18} cy={24} r={2.6} fill="#3a1414" />
          <circle cx={18} cy={24} r={2.6} {...light(7)} />
        </g>
      );
    }
    case 'lcd1602': {
      const lcd = live.lcd;
      const lit = Boolean(lcd?.backlight);
      return (
        <g>
          <rect x={-60} y={-25} width={120} height={50} rx={3} fill="#1e5aa8" />
          {['GND', 'VCC', 'SDA', 'SCL'].map((l, i) => (
            <g key={l}>
              {leg(-66, -18 + i * 12, -58, -18 + i * 12)}
              <text x={-56} y={-16 + i * 12} fontSize={5} fill="#dbeafe">{l}</text>
            </g>
          ))}
          <rect x={-42} y={-18} width={98} height={36} rx={2} fill="#2b2b2b" />
          <rect x={-39} y={-15} width={92} height={30} fill={lit ? '#9fd45a' : lcd ? '#5d7a37' : '#4a5a32'} />
          {(lcd?.rows ?? []).map((row, i) => (
            <text key={i} x={-37} y={-3 + i * 12} fontSize={9.6} fontFamily="monospace" fill="#1d2a10" style={{ whiteSpace: 'pre' }} textLength={88} lengthAdjust="spacingAndGlyphs">
              {row}
            </text>
          ))}
        </g>
      );
    }
    case 'joystick': {
      const x = (Number(P.x) - 0.5) * 20;
      const y = (Number(P.y) - 0.5) * 20;
      return (
        <g>
          <ModuleBoard type="joystick" w={60} h={56} />
          <circle cx={0} cy={-6} r={18} fill="#2b2d31" />
          <circle cx={x} cy={-6 + y} r={live.pressed ? 9 : 10} fill="#4b5563" stroke="#111" />
        </g>
      );
    }
    case 'touch':
      return (
        <g>
          <ModuleBoard type="touch" w={40} h={34} />
          <circle cx={0} cy={-6} r={10} fill={live.pressed ? '#f59e0b' : '#d4a537'} stroke="#8a6d1e" />
          <circle cx={10} cy={-16} r={1.8} fill={live.pressed ? '#ef4444' : '#3b0f0f'} />
        </g>
      );
    case 'tilt': {
      const up = P.tilted === 'upright';
      return (
        <g>
          {leg(-6, 18, -6, 32)}
          {leg(6, 18, 6, 32)}
          <g transform={up ? undefined : 'rotate(35 0 4)'}>
            <rect x={-8} y={-16} width={16} height={34} rx={7} fill="#c0c5cc" stroke="#8a9199" />
            <circle cx={0} cy={up ? 10 : -8} r={4.5} fill="#6b7280" />
          </g>
        </g>
      );
    }
    case 'pir':
      return (
        <g>
          <ModuleBoard type="pir" w={50} h={44} />
          <path d="M-18 -6 a18 18 0 0 1 36 0 Z" fill="#f5f5f5" stroke="#bbb" />
          <path d="M-18 -6 a18 18 0 0 1 36 0" fill="none" stroke="#e5e5e5" strokeDasharray="3 3" />
          {r.on && <text x={0} y={-30} fontSize={11} textAnchor="middle">🚶</text>}
        </g>
      );
    case 'irobstacle':
      return (
        <g>
          <ModuleBoard type="irobstacle" w={60} h={26} />
          <circle cx={-18} cy={-6} r={5} fill="#e5e7eb" stroke="#999" />
          <circle cx={-6} cy={-6} r={5} fill="#1d1d1f" />
          <circle cx={14} cy={-8} r={2} fill={P.near === 'yes' ? '#22c55e' : '#14361f'} />
          {P.near === 'yes' && <rect x={-30} y={-24} width={22} height={6} rx={1} fill="#94a3b8" />}
        </g>
      );
    case 'soil':
      return (
        <g>
          {compDef('soil').terminals.map((t) => leg(t.x, -46, t.x, -38))}
          <path d="M-16 -38 H16 V20 L8 36 V20 H4 V36 L-4 20 H-8 V36 L-16 20 Z" fill="#1e5aa8" />
          <rect x={-14} y={6} width={28} height={26} fill="#7c5a3a" opacity={0.25 + 0.6 * Number(P.level)} />
        </g>
      );
    case 'sound':
      return (
        <g>
          <ModuleBoard type="sound" w={50} h={26} />
          <circle cx={-10} cy={-6} r={8} fill="#c0c5cc" stroke="#777" />
          <circle cx={-10} cy={-6} r={4} fill="#333" />
          <rect x={6} y={-12} width={10} height={10} rx={1} fill="#1d4ed8" />
          <rect x={20} y={-12} width={3} height={10} fill="#ddd" />
          <rect x={20} y={-2 - 10 * Number(P.level)} width={3} height={10 * Number(P.level)} fill="#22c55e" />
        </g>
      );
    case 'gas':
      return (
        <g>
          <ModuleBoard type="gas" w={50} h={44} />
          <circle cx={0} cy={-6} r={16} fill="#c0c5cc" stroke="#8a9199" />
          <circle cx={0} cy={-6} r={11} fill="#9aa1a8" />
          {Number(P.level) > 0.15 && <text x={18} y={-22} fontSize={12}>💨</text>}
        </g>
      );
    case 'flame':
      return (
        <g>
          <ModuleBoard type="flame" w={50} h={26} />
          <circle cx={-12} cy={-6} r={5} fill="#1d1d1f" />
          {Number(P.level) > 0.05 && <text x={-14} y={-16} fontSize={8 + 10 * Number(P.level)}>🔥</text>}
        </g>
      );
    case 'tmp36':
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 8, x, 35))}
          <path className="pg-black" d="M-18 8 V-12 a18 14 0 0 1 36 0 V8 Z" fill="#1d1d1f" />
          <text x={0} y={-2} fontSize={7} textAnchor="middle" fill="#9ca3af">TMP36</text>
          <text x={0} y={-28.5} fontSize={7} textAnchor="middle" className="pg-note" fill="#555">{Number(P.temp)} °C</text>
        </g>
      );
    case 'ntc':
      return (
        <g>
          {leg(-6, 6, -6, 30)}
          {leg(6, 6, 6, 30)}
          <ellipse cx={0} cy={-4} rx={10} ry={12} fill="#1e3a8a" />
          <text x={0} y={-22} fontSize={7} textAnchor="middle" className="pg-note" fill="#555">{Number(P.temp)} °C</text>
        </g>
      );
    case 'l298n':
      return (
        <g>
          <rect x={-45} y={-45} width={90} height={92} rx={3} fill="#b91c1c" stroke="#00000033" />
          <rect x={-16} y={-44} width={32} height={30} rx={2} fill="#1d1d1f" />
          {Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x={-15 + i * 5.4} y={-52} width={3} height={10} fill="#a3a8ad" />
          ))}
          <text x={0} y={-24} fontSize={7} textAnchor="middle" fill="#ddd">L298N</text>
          <rect x={-52} y={-26} width={10} height={24} rx={1} fill="#1d4ed8" />
          <rect x={42} y={-26} width={10} height={24} rx={1} fill="#1d4ed8" />
          {compDef('l298n').terminals.filter((t) => t.y > 40).map((t) => (
            <g key={t.id}>
              {leg(t.x, 44, t.x, 55)}
              <text x={t.x} y={40} fontSize={4.5} textAnchor="middle" fill="#fee2e2" transform={`rotate(-90 ${t.x} 40)`}>{t.id.toUpperCase()}</text>
            </g>
          ))}
          {['A', 'B'].map((ch, i) => (
            <text key={ch} x={i ? 30 : -30} y={18} fontSize={8} textAnchor="middle" fill="#fee2e2">{ch}</text>
          ))}
          <circle cx={-34} cy={34} r={2.5} fill={r.powered ? '#ef4444' : '#3b0f0f'} />
        </g>
      );
    case 'reg7805':
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 18, x, 38))}
          <rect x={-18} y={-30} width={36} height={16} rx={2} fill="#c0c5cc" />
          <circle cx={0} cy={-22} r={4.5} fill="#eef0f2" stroke="#8a9199" />
          <rect className="pg-black" x={-18} y={-14} width={36} height={32} rx={2} fill="#1d1d1f" />
          <text x={0} y={4} fontSize={7} textAnchor="middle" fill="#9ca3af">7805</text>
        </g>
      );
    default:
      return AdvancedGraphic({ part, live }) ?? <rect x={-20} y={-20} width={40} height={40} fill="#ccc" />;
  }
}

/** A small module board; its pins are drawn at the part's real terminals. */
function ModuleBoard({ type, w, h }: { type: string; w: number; h: number }) {
  return (
    <g>
      <rect x={-w / 2} y={-h / 2 - 6} width={w} height={h} rx={3} fill="#1e5aa8" stroke="#00000033" />
      {compDef(type).terminals.map((t) => (
        <g key={t.id}>
          <line x1={t.x} y1={h / 2 - 6} x2={t.x} y2={t.y} stroke="#c9a227" strokeWidth={2.4} />
          <text x={t.x} y={h / 2 - 9} fontSize={5} textAnchor="middle" fill="#dbeafe">{t.id.toUpperCase()}</text>
        </g>
      ))}
    </g>
  );
}

/** Draws what a sketch put on a 128 × 64 OLED, in the 72 × 46 screen area. Its dots are square, and nothing shows outside the glass. */
function OledScreen({ ops }: { ops: OledOp[] }) {
  const ink = (c: number) => (c === 0 ? '#05070a' : '#7dd3fc');
  return (
    <svg x={-36} y={-17} width={72} height={36} viewBox="0 0 128 64" overflow="hidden">
      {ops.map((o, i) => {
        switch (o.k) {
          case 'text':
            return (
              <text key={i} x={o.x} y={o.y + 7 * o.size} fontSize={8 * o.size} fontFamily="monospace" textLength={6 * o.size * o.text.length} lengthAdjust="spacingAndGlyphs" fill={ink(o.color)} style={{ whiteSpace: 'pre' }}>
                {o.text}
              </text>
            );
          case 'pixel':
            return <rect key={i} x={o.x} y={o.y} width={1} height={1} fill={ink(o.color)} />;
          case 'line':
            return <line key={i} x1={o.x0} y1={o.y0} x2={o.x1} y2={o.y1} stroke={ink(o.color)} strokeWidth={1} />;
          case 'rect':
            return <rect key={i} x={o.x} y={o.y} width={o.w} height={o.h} fill={o.fill ? ink(o.color) : 'none'} stroke={ink(o.color)} strokeWidth={1} />;
          case 'circle':
            return <circle key={i} cx={o.x} cy={o.y} r={o.r} fill={o.fill ? ink(o.color) : 'none'} stroke={ink(o.color)} strokeWidth={1} />;
        }
      })}
    </svg>
  );
}
