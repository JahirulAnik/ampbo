// SVG drawings of Studio parts, centred on (0, 0). Terminal dots are drawn by the canvas.
import type { ReactNode } from 'react';
import { LED_HEX, compDef } from '../../circuit/library';
import type { StudioPart } from '../../circuit/project';
import type { PartResult } from '../../circuit/solver';
import type { OledOp } from '../../sim/runtime';

const BAND = ['#111', '#7b3f00', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#9e9e9e', '#fafafa'];

/** Colour bands of a resistor value: two digits, multiplier, gold tolerance. */
export function resistorBands(ohmsValue: number): string[] {
  const exp = Math.floor(Math.log10(ohmsValue)) - 1;
  const digits = Math.round(ohmsValue / 10 ** exp);
  const d1 = Math.floor(digits / 10) % 10;
  const d2 = digits % 10;
  return [BAND[d1], BAND[d2], BAND[Math.max(0, exp)] ?? '#111', '#c9a227'];
}

const leg = (x1: number, y1: number, x2: number, y2: number, color = "#9aa1a8") => <line key={`${x1},${y1},${x2},${y2}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={2.4} strokeLinecap="round" />;

export interface Live {
  result?: PartResult;
  burnt: boolean;
  pressed: boolean;
  angle?: number;
  running: boolean;
  /** OLED drawing while running (null = screen off). */
  oled?: OledOp[] | null;
}

export function PartGraphic({ part, live }: { part: StudioPart; live: Live }): ReactNode {
  const r = live.result ?? {};
  const P = part.props;
  switch (part.type) {
    case 'resistor': {
      const bands = resistorBands(Number(P.ohms));
      return (
        <g>
          {leg(-40, 0, -22, 0)}
          {leg(22, 0, 40, 0)}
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
          {leg(-35, 0, -18, 0)}
          {leg(18, 0, 35, 0)}
          <rect x={-18} y={-6.5} width={36} height={13} rx={2} fill="#1d1d1f" />
          <rect x={9} y={-6.5} width={4.5} height={13} fill="#d4d4d8" />
        </g>
      );
    case 'capacitor':
      return (
        <g>
          {leg(-10, 15, -10, 30)}
          {leg(10, 15, 10, 30)}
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
          {leg(-10, 10, -10, 35)}
          {leg(10, 10, 10, 30)}
          {leg(10, 30, 10, 35)}
          {b > 0.02 && <circle cx={0} cy={-6} r={18 + 14 * b} fill={col} opacity={0.22 + 0.4 * b} filter="url(#glow)" />}
          <path d="M-12 10 V-6 a12 12 0 0 1 24 0 V10 Z" fill={live.burnt ? '#3a3a3a' : col} opacity={live.burnt ? 1 : 0.55 + 0.45 * b} stroke={live.burnt ? '#111' : '#00000040'} />
          <rect x={-14} y={8} width={28} height={4} rx={1} fill={live.burnt ? '#2a2a2a' : col} opacity={0.8} />
          {!live.burnt && <ellipse cx={-5} cy={-10} rx={3} ry={6} fill="#fff" opacity={0.45} />}
          {live.burnt && <text x={6} y={-20} fontSize={16}>💨</text>}
        </g>
      );
    }
    case 'rgbled': {
      const [cr, cg, cb] = r.rgb ?? [0, 0, 0];
      const lit = Math.max(cr, cg, cb);
      const mix = `rgb(${Math.round(255 * Math.min(1, cr * 1.2))}, ${Math.round(255 * Math.min(1, cg * 1.2))}, ${Math.round(255 * Math.min(1, cb * 1.2))})`;
      return (
        <g>
          {[-15, -5, 5, 15].map((x) => leg(x, 10, x, 35))}
          {lit > 0.02 && <circle cx={0} cy={-6} r={20 + 12 * lit} fill={mix} opacity={0.3 + 0.4 * lit} filter="url(#glow)" />}
          <path d="M-16 10 V-6 a16 16 0 0 1 32 0 V10 Z" fill={lit > 0.02 ? mix : '#f1f1f1'} stroke="#00000033" />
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
          <rect x={-18} y={-18} width={36} height={36} rx={4} fill="#2b2d31" />
          {[-13, 13].flatMap((x) => [-13, 13].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r={2} fill="#6b7280" />))}
          <circle cx={0} cy={0} r={down ? 10 : 11} fill={down ? '#8b1d1d' : '#d32f2f'} stroke="#00000055" strokeWidth={down ? 3 : 1} />
        </g>
      );
    }
    case 'switch': {
      const a = P.pos === 'a';
      return (
        <g>
          {leg(-20, 11, -20, 25)}
          {leg(0, 11, 0, 25)}
          {leg(20, 11, 20, 25)}
          <rect x={-26} y={-14} width={52} height={26} rx={3} fill="#1f2937" />
          <rect x={-18} y={-7} width={36} height={12} rx={2} fill="#111" />
          <rect x={a ? -17 : 1} y={-9} width={16} height={16} rx={2} fill="#e5e7eb" />
          <text x={-18} y={-17} fontSize={7} fill="#555">A</text>
          <text x={14} y={-17} fontSize={7} fill="#555">B</text>
        </g>
      );
    }
    case 'pot': {
      const ang = -135 + Number(P.pos) * 270;
      return (
        <g>
          {[-20, 0, 20].map((x) => leg(x, 12, x, 35))}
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
          {leg(-8, 10, -8, 30)}
          {leg(8, 10, 8, 30)}
          <circle cx={0} cy={-4} r={14} fill="#f4f0e6" stroke="#c8b98a" />
          <path d="M-8 -12 h16 M-8 -8 h16 M-8 -4 h16 M-8 0 h16 M-8 4 h16" stroke="#c2410c" strokeWidth={2} />
          <text x={16} y={-14} fontSize={12} opacity={0.3 + 0.7 * light}>☀</text>
        </g>
      );
    }
    case 'npn':
    case 'pnp':
      return (
        <g>
          {[-15, 0, 15].map((x) => leg(x, 8, x, 35))}
          <path d="M-18 8 V-12 a18 14 0 0 1 36 0 V8 Z" fill="#1d1d1f" />
          <text x={0} y={-2} fontSize={7} textAnchor="middle" fill="#9ca3af">{part.type === 'npn' ? '2N2222' : '2N2907'}</text>
          {['E', 'B', 'C'].map((l, i) => (
            <text key={l} x={-15 + i * 15} y={22} fontSize={7} textAnchor="middle" fill="#666" dx={6}>{l}</text>
          ))}
          {r.region && r.region !== 'off' && <circle cx={13} cy={-12} r={2.5} fill={r.region === 'saturated' ? '#22c55e' : '#f59e0b'} />}
        </g>
      );
    case 'nmos':
      return (
        <g>
          {[-15, 0, 15].map((x) => leg(x, 14, x, 40))}
          <rect x={-22} y={-36} width={44} height={20} rx={2} fill="#c0c5cc" />
          <circle cx={0} cy={-27} r={5} fill="#eef0f2" stroke="#8a9199" />
          <rect x={-22} y={-17} width={44} height={31} rx={2} fill="#1d1d1f" />
          <text x={0} y={-2} fontSize={6.5} textAnchor="middle" fill="#9ca3af">IRLZ44N</text>
          {['G', 'D', 'S'].map((l, i) => (
            <text key={l} x={-15 + i * 15} y={28} fontSize={7} textAnchor="middle" fill="#666" dx={6}>{l}</text>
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
          {leg(-10, 12, -10, 30)}
          {leg(10, 12, 10, 30)}
          <circle r={18} fill="#1d1d1f" />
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
          <text x={22} y={-24} fontSize={6} fill="#555">NO</text>
          <text x={22} y={30} fontSize={6} fill="#555">NC</text>
        </g>
      );
    case 'battery': {
      const v = Number(P.volts);
      const block = v === 9;
      return (
        <g>
          {leg(-10, -45, -10, -35, '#e53935')}
          {leg(10, -45, 10, -35, '#212121')}
          <rect x={-20} y={-35} width={40} height={70} rx={4} fill={block ? '#1d1d1f' : '#2f6b3a'} />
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
          {[-15, 0, 15].map((x) => leg(x, 20, x, 35))}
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
          {[-22, -8, 8, 22].map((x) => leg(x, 18, x, 30))}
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
          {b > 0.02 && <circle cx={0} cy={-6} r={14 + 12 * b} fill={col} opacity={0.25 + 0.4 * b} filter="url(#glow)" />}
          <circle cx={0} cy={-6} r={8} fill={col} opacity={0.5 + 0.5 * b} stroke="#00000033" />
          <ellipse cx={-3} cy={-9} rx={2} ry={3} fill="#fff" opacity={0.5} />
        </g>
      );
    }
    case 'rgbmod': {
      const [cr, cg, cb] = r.rgb ?? [0, 0, 0];
      const lit = Math.max(cr, cg, cb);
      const mix = `rgb(${Math.round(255 * Math.min(1, cr * 1.2))}, ${Math.round(255 * Math.min(1, cg * 1.2))}, ${Math.round(255 * Math.min(1, cb * 1.2))})`;
      return (
        <g>
          <ModuleBoard type={part.type} w={54} h={34} />
          {lit > 0.02 && <circle cx={0} cy={-6} r={14 + 12 * lit} fill={mix} opacity={0.3 + 0.4 * lit} filter="url(#glow)" />}
          <circle cx={0} cy={-6} r={9} fill={lit > 0.02 ? mix : '#f1f1f1'} stroke="#00000033" />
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
            <text key={l} x={-21 + i * 14} y={-28} fontSize={5} textAnchor="middle" fill="#dbeafe">{l}</text>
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
          <text x={0} y={-24} fontSize={6} textAnchor="middle" fill="#555">{Number(P.cm)} cm</text>
        </g>
      );
    default:
      return <rect x={-20} y={-20} width={40} height={40} fill="#ccc" />;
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

/** Draws what a sketch put on a 128 × 64 OLED, scaled into the 72 × 46 screen area. */
function OledScreen({ ops }: { ops: OledOp[] }) {
  const k = 72 / 128;
  const ink = (c: number) => (c === 0 ? '#05070a' : '#7dd3fc');
  return (
    <g transform={`translate(-36 -22) scale(${k} ${46 / 64})`}>
      {ops.map((o, i) => {
        switch (o.k) {
          case 'text':
            return (
              <text key={i} x={o.x} y={o.y + 7 * o.size} fontSize={8 * o.size} fontFamily="monospace" fill={ink(o.color)} style={{ whiteSpace: 'pre' }}>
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
    </g>
  );
}
