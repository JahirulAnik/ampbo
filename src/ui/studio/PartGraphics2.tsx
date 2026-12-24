// SVG drawings of the parts for bigger projects (library3), centred on (0, 0) like PartGraphics.
import type { ReactNode } from 'react';
import { compDef } from '../../circuit/library';
import type { StudioPart } from '../../circuit/project';
import type { Live } from './PartGraphics';

const leg = (x1: number, y1: number, x2: number, y2: number, color = '#9aa1a8') => <line key={`${x1},${y1},${x2},${y2}`} x1={x1} y1={y1} x2={x2} y2={y2} className={color === '#212121' || color === '#111827' ? 'pg-lead' : undefined} stroke={color} strokeWidth={2.4} strokeLinecap="round" />;
const pin = (x1: number, y1: number, x2: number, y2: number) => leg(x1, y1, x2, y2, '#c9a227');

/** Labels of a row of header pins, printed on the board just above them. */
function pinLabels(type: string, y: number, names?: Record<string, string>, fill = '#dbeafe') {
  return compDef(type).terminals.map((t) => (
    <text key={`l${t.id}`} x={t.x} y={y} fontSize={4.6} textAnchor="middle" fill={fill} pointerEvents="none">
      {names?.[t.id] ?? t.id.toUpperCase()}
    </text>
  ));
}

/** Keypad layout: 4 × 4 keys of 20 × 22 starting at (-46, -60), 24 and 27 apart. */
export const KEYPAD = { x0: -46, y0: -60, dx: 24, dy: 27, w: 20, h: 22, labels: ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'] };

/** The key under a point in the part's own coordinates ("12" = row 1, column 2), or null. */
export function keypadKeyAt(x: number, y: number): string | null {
  const c = Math.floor((x - KEYPAD.x0) / KEYPAD.dx);
  const r = Math.floor((y - KEYPAD.y0) / KEYPAD.dy);
  if (c < 0 || c > 3 || r < 0 || r > 3) return null;
  return `${r}${c}`;
}

/** One 7-segment digit of height 24 at (x, y) = its top-left corner. bits: a = 1 ... g = 64, dp = 128. */
function Digit({ x, y, bits, on, k }: { x: number; y: number; bits: number; on: string; k: number }) {
  const off = '#3a1414';
  const W = 12;
  const H = 11;
  const t = 2.6;
  const seg = (b: number) => ((bits >> b) & 1 ? on : off);
  return (
    <g transform={`translate(${x} ${y}) skewX(-6)`} opacity={(bits ? 0.35 + 0.65 * k : 1)}>
      <rect x={t} y={0} width={W - 2 * t} height={t} rx={1} fill={seg(0)} />
      <rect x={W - t} y={t * 0.6} width={t} height={H - t * 0.6} rx={1} fill={seg(1)} />
      <rect x={W - t} y={H + t * 0.4} width={t} height={H - t * 0.4} rx={1} fill={seg(2)} />
      <rect x={t} y={2 * H} width={W - 2 * t} height={t} rx={1} fill={seg(3)} />
      <rect x={0} y={H + t * 0.4} width={t} height={H - t * 0.4} rx={1} fill={seg(4)} />
      <rect x={0} y={t * 0.6} width={t} height={H - t * 0.6} rx={1} fill={seg(5)} />
      <rect x={t} y={H - t / 2 + 0.6} width={W - 2 * t} height={t} rx={1} fill={seg(6)} />
    </g>
  );
}

export function AdvancedGraphic({ part, live }: { part: StudioPart; live: Live }): ReactNode | null {
  const r = live.result ?? {};
  const P = part.props;
  const bytes = live.bytes ?? null;
  switch (part.type) {
    case 'keypad': {
      const held = live.held ?? null;
      return (
        <g>
          {compDef('keypad').terminals.map((t) => leg(t.x, 62, t.x, 74, '#c0c5cc'))}
          <path d="M-44 48 H44 L42 62 H-42 Z" fill="#b8bcc2" />
          {compDef('keypad').terminals.map((t) => (
            <line key={`r${t.id}`} x1={t.x} y1={50} x2={t.x} y2={62} stroke="#7b8088" strokeWidth={1} />
          ))}
          <rect x={-50} y={-64} width={100} height={114} rx={5} className="pg-black" fill="#24272d" />
          {KEYPAD.labels.map((label, i) => {
            const rr = Math.floor(i / 4);
            const cc = i % 4;
            const down = held === `${rr}${cc}`;
            const color = cc === 3 ? '#ef4444' : rr === 3 && cc !== 1 ? '#3b82f6' : '#e5e7eb';
            return (
              <g key={label} transform={`translate(${KEYPAD.x0 + cc * KEYPAD.dx} ${KEYPAD.y0 + rr * KEYPAD.dy})`}>
                <rect width={KEYPAD.w} height={KEYPAD.h} rx={4} fill={color} opacity={down ? 0.55 : 1} stroke={down ? '#facc15' : '#00000044'} strokeWidth={down ? 2 : 1} />
                <text x={KEYPAD.w / 2} y={KEYPAD.h / 2 + 4} fontSize={11} fontWeight={700} textAnchor="middle" fill={color === '#e5e7eb' ? '#111827' : '#fff'} pointerEvents="none">
                  {label}
                </text>
              </g>
            );
          })}
          <g fontSize={4.5} fill="#e5e7eb" textAnchor="middle" pointerEvents="none">
            {['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'].map((l, i) => (
              <text key={l} x={-42 + i * 12} y={58}>{l}</text>
            ))}
          </g>
        </g>
      );
    }
    case 'encoder': {
      const a = (Number(P.pos) * 18 * Math.PI) / 180;
      return (
        <g>
          <rect x={-28} y={-26} width={56} height={44} rx={3} fill="#1e5aa8" stroke="#00000033" />
          {compDef('encoder').terminals.map((t) => pin(t.x, 18, t.x, t.y))}
          {pinLabels('encoder', 15, { vcc: '+' })}
          <rect x={-16} y={-20} width={32} height={26} rx={2} fill="#9aa1a8" />
          <circle cx={0} cy={-7} r={13} fill={live.pressed ? '#27272a' : '#3f3f46'} stroke="#18181b" />
          <circle cx={0} cy={-7} r={7} fill="#d4d4d8" />
          <line x1={0} y1={-7} x2={Math.sin(a) * 6} y2={-7 - Math.cos(a) * 6} stroke="#52525b" strokeWidth={2.4} strokeLinecap="round" />
          <text x={0} y={-30} fontSize={6} textAnchor="middle" className="pg-note" fill="#555">{Number(P.pos) > 0 ? '+' : ''}{Number(P.pos)} clicks</text>
        </g>
      );
    }
    case 'mpu6050':
      return (
        <g>
          <rect x={-50} y={-36} width={100} height={60} rx={3} fill="#1e5aa8" stroke="#00000033" />
          {compDef('mpu6050').terminals.map((t) => pin(t.x, 24, t.x, t.y))}
          {pinLabels('mpu6050', 21)}
          <rect x={-9} y={-20} width={18} height={18} rx={1.5} fill="#18181b" />
          <text x={0} y={-8} fontSize={4.2} textAnchor="middle" fill="#a1a1aa">MPU-6050</text>
          <g stroke="#dbeafe" strokeWidth={1.2} fill="#dbeafe" fontSize={6}>
            <line x1={-38} y1={0} x2={-24} y2={0} />
            <path d="M-24 -2.5 L-20 0 L-24 2.5 Z" />
            <text x={-18} y={2} stroke="none">X</text>
            <line x1={-38} y1={0} x2={-38} y2={-14} />
            <path d="M-40.5 -14 L-38 -18 L-35.5 -14 Z" />
            <text x={-40.5} y={-20} stroke="none">Y</text>
          </g>
          <text x={0} y={-40} fontSize={6} textAnchor="middle" className="pg-note" fill="#555">X {Number(P.roll)}° · Y {Number(P.pitch)}°{Number(P.spin) ? ` · ${Number(P.spin)}°/s` : ''}</text>
        </g>
      );
    case 'hx711': {
      const g = Number(P.grams);
      return (
        <g>
          <rect x={-64} y={-8} width={70} height={14} rx={1} fill="#cfd4d9" stroke="#9aa1a8" />
          <circle cx={-56} cy={-1} r={2.4} fill="#6b7280" />
          <circle cx={-2} cy={-1} r={2.4} fill="#6b7280" />
          <rect x={-38} y={-6} width={16} height={10} rx={1} fill="#f5f5f4" />
          {g > 0 && <rect x={-50} y={-8 - Math.min(18, 4 + g / 350)} width={30} height={Math.min(18, 4 + g / 350)} rx={2} fill="#6b7280" />}
          {['#dc2626', '#111827', '#f5f5f4', '#16a34a'].map((c, i) => (
            <path key={c} d={`M6 ${-4 + i * 2.2} C12 ${-4 + i * 2.2} 10 ${-10 + i * 5} 16 ${-10 + i * 5}`} className={c === '#111827' ? 'pg-lead' : undefined} stroke={c} strokeWidth={1.2} fill="none" />
          ))}
          <rect x={12} y={-24} width={50} height={48} rx={2} fill="#15803d" stroke="#00000033" />
          <rect x={26} y={-12} width={20} height={12} rx={1} fill="#18181b" />
          <text x={36} y={-4} fontSize={4.4} textAnchor="middle" fill="#a1a1aa">HX711</text>
          {compDef('hx711').terminals.map((t) => pin(t.x, 24, t.x, t.y))}
          {pinLabels('hx711', 21)}
          <text x={-29} y={-30} fontSize={7} textAnchor="middle" className="pg-note" fill="#555">{g} g</text>
        </g>
      );
    }
    case 'ds18b20':
      return (
        <g>
          <rect x={-56} y={-5} width={30} height={10} rx={5} fill="#d1d5db" stroke="#9ca3af" />
          <path d="M-26 0 C-12 0 -10 -2 10 -2" className="pg-lead" stroke="#111827" strokeWidth={3.2} fill="none" />
          <rect x={8} y={-16} width={44} height={32} rx={2} fill="#1e5aa8" stroke="#00000033" />
          <rect x={12} y={-12} width={36} height={9} rx={1} fill="#16a34a" />
          {compDef('ds18b20').terminals.map((t) => pin(t.x, 16, t.x, t.y))}
          {pinLabels('ds18b20', 13)}
          <text x={-41} y={-10} fontSize={7} textAnchor="middle" className="pg-note" fill="#555">{Number(P.temp)} °C</text>
        </g>
      );
    case 'hall':
      return (
        <g>
          <rect x={-22} y={-19} width={44} height={26} rx={3} fill="#1e5aa8" stroke="#00000033" />
          {compDef('hall').terminals.map((t) => pin(t.x, 7, t.x, t.y))}
          {pinLabels('hall', 4)}
          <rect x={-14} y={-15} width={9} height={7} rx={1} fill="#18181b" />
          <circle cx={12} cy={-11} r={2.4} fill={r.on ? '#ef4444' : '#4a1010'} />
          {r.on && <circle cx={12} cy={-11} r={6} fill="#ef4444" opacity={0.35} />}
          {P.magnet === 'yes' && <text x={-10} y={-24} fontSize={12} textAnchor="middle">🧲</text>}
        </g>
      );
    case 'water': {
      const lv = Number(P.level);
      return (
        <g>
          {compDef('water').terminals.map((t) => pin(t.x, -52, t.x, -44))}
          <rect x={-18} y={-44} width={36} height={88} rx={2} fill="#b91c1c" />
          {pinLabels('water', -38, { ao: 'S', vcc: '+', gnd: '−' }, '#fee2e2')}
          {[-12, -6, 0, 6, 12].map((x) => (
            <line key={x} x1={x} y1={-30} x2={x} y2={40} stroke="#e5c07b" strokeWidth={2} />
          ))}
          {lv > 0 && <rect x={-22} y={42 - 72 * lv} width={44} height={72 * lv + 4} fill="#60a5fa" opacity={0.45} />}
        </g>
      );
    }
    case 'acs712':
      return (
        <g>
          {leg(-38, -6, -30, -6, '#c0c5cc')}
          {leg(-38, 6, -30, 6, '#c0c5cc')}
          <rect x={-32} y={-22} width={64} height={44} rx={2} fill="#b91c1c" stroke="#00000033" />
          <rect x={-31} y={-12} width={12} height={24} rx={1} fill="#2563eb" />
          <rect x={-6} y={-6} width={12} height={12} rx={1} fill="#18181b" />
          {compDef('acs712').terminals.filter((t) => t.x > 0).map((t) => pin(30, t.y, t.x, t.y))}
          <g fontSize={4.4} fill="#fee2e2" pointerEvents="none">
            <text x={-17} y={-14}>IP+</text>
            <text x={-17} y={17}>IP−</text>
            <text x={27} y={-11} textAnchor="end">VCC</text>
            <text x={27} y={1.5} textAnchor="end">OUT</text>
            <text x={27} y={13.5} textAnchor="end">GND</text>
          </g>
          <text x={0} y={-26} fontSize={6.5} textAnchor="middle" className="pg-note" fill="#555">{Math.abs(r.i ?? 0) >= 0.005 ? `${(r.i ?? 0).toFixed(2)} A` : '0 A'}</text>
        </g>
      );
    case 'tm1637': {
      const segs = bytes ? bytes.slice(0, 4) : [0, 0, 0, 0];
      const lvl = bytes ? bytes[4] : 0;
      const k = lvl ? lvl / 8 : 0;
      const show = lvl ? segs : [0, 0, 0, 0];
      return (
        <g>
          <rect x={-52} y={-23} width={104} height={45} rx={2} fill="#1e5aa8" stroke="#00000033" />
          {compDef('tm1637').terminals.map((t) => pin(t.x, 22, t.x, t.y))}
          {pinLabels('tm1637', 19)}
          <rect x={-48} y={-20} width={96} height={32} rx={1.5} fill="#111" />
          {show.map((b, i) => (
            <Digit key={i} x={-41 + i * 22 + (i >= 2 ? 4 : 0)} y={-16} bits={b} on="#ff3b30" k={k} />
          ))}
          {[-9, -1].map((y) => (
            <circle key={y} cx={2} cy={y} r={1.6} fill={show[1] & 0x80 ? '#ff3b30' : '#3a1414'} />
          ))}
        </g>
      );
    }
    case 'max7219': {
      const rows = bytes ? bytes.slice(0, 8) : new Array(8).fill(0);
      const lvl = bytes ? bytes[8] : 0;
      return (
        <g>
          <rect x={-50} y={-56} width={100} height={108} rx={2} fill="#1e5aa8" stroke="#00000033" />
          {compDef('max7219').terminals.map((t) => pin(t.x, 52, t.x, t.y))}
          {pinLabels('max7219', 49)}
          <rect x={-46} y={-52} width={92} height={92} rx={1.5} fill="#151515" />
          {rows.map((row, rr) =>
            Array.from({ length: 8 }, (_, cc) => {
              const lit = lvl > 0 && (row >> (7 - cc)) & 1;
              return <circle key={`${rr}-${cc}`} cx={-40.25 + cc * 11.5} cy={-46.25 + rr * 11.5} r={4.3} fill={lit ? '#ff2d2d' : '#3b0d0d'} opacity={lit ? 0.45 + (0.55 * lvl) / 16 : 1} />;
            }),
          )}
        </g>
      );
    }
    case 'hc595':
      return (
        <g>
          {compDef('hc595').terminals.map((t) => leg(t.x, t.y > 0 ? 8 : -8, t.x, t.y, '#c0c5cc'))}
          <rect x={-50} y={-9} width={100} height={18} rx={1.5} className="pg-black" fill="#1f1f22" />
          <path d="M-50 -3.5 A3.5 3.5 0 0 1 -50 3.5 Z" fill="#3f3f46" />
          <text x={0} y={3} fontSize={7} textAnchor="middle" fill="#d4d4d8" fontWeight={600}>74HC595</text>
        </g>
      );
    case 'levelshift':
      return (
        <g>
          {compDef('levelshift').terminals.map((t) => pin(t.x, t.y > 0 ? 24 : -24, t.x, t.y))}
          <rect x={-40} y={-26} width={80} height={52} rx={2} fill="#c62828" stroke="#00000033" />
          <g fontSize={4.2} fill="#fee2e2" textAnchor="middle" pointerEvents="none">
            {['HV1', 'HV2', 'HV', 'GND', 'HV3', 'HV4'].map((l, i) => (
              <text key={l + i} x={-30 + i * 12} y={-19}>{l}</text>
            ))}
            {['LV1', 'LV2', 'LV', 'GND', 'LV3', 'LV4'].map((l, i) => (
              <text key={l + i} x={-30 + i * 12} y={23}>{l}</text>
            ))}
          </g>
          {[-24, -8, 8, 24].map((x) => (
            <rect key={x} x={x - 4} y={-5} width={8} height={7} rx={1} fill="#18181b" />
          ))}
          <text x={0} y={12} fontSize={5} textAnchor="middle" fill="#fee2e2">3.3 V ⇄ 5 V</text>
        </g>
      );
    case 'ds3231':
      return (
        <g>
          <rect x={-42} y={-30} width={84} height={50} rx={3} fill="#1e5aa8" stroke="#00000033" />
          {compDef('ds3231').terminals.map((t) => pin(t.x, 20, t.x, t.y))}
          {pinLabels('ds3231', 17, { k32: '32K' })}
          <rect x={-34} y={-22} width={22} height={16} rx={1} fill="#18181b" />
          <text x={-23} y={-12} fontSize={4.4} textAnchor="middle" fill="#a1a1aa">DS3231</text>
          <circle cx={18} cy={-8} r={14} fill="#d4d4d8" stroke="#9ca3af" />
          <text x={18} y={-6} fontSize={5} textAnchor="middle" fill="#52525b">CR2032</text>
        </g>
      );
    case 'stepper': {
      const a = ((live.angle ?? 0) * Math.PI) / 180;
      const coils = r.segs ?? [0, 0, 0, 0];
      const sx = -22;
      const sy = -26;
      return (
        <g>
          <ellipse cx={-22} cy={-16} rx={34} ry={7} fill="#b8bec6" />
          <circle cx={-22} cy={-16} r={24} fill="#c0c5cc" stroke="#8a9199" />
          <circle cx={-22} cy={-16} r={16} fill="#2563eb" />
          <circle cx={sx} cy={sy} r={4.5} fill="#e5e7eb" stroke="#6b7280" />
          <g transform={`translate(${sx} ${sy}) rotate(${(a * 180) / Math.PI})`}>
            <rect x={-2} y={-20} width={4} height={22} rx={2} fill="#f8fafc" stroke="#475569" strokeWidth={0.8} />
          </g>
          {['#2563eb', '#ec4899', '#eab308', '#f97316', '#dc2626'].map((c, i) => (
            <path key={c} d={`M${-4 + i * 1.6} -2 C8 0 ${10 + i * 2} 4 ${16 + i * 2.4} 10`} stroke={c} strokeWidth={1.3} fill="none" />
          ))}
          <rect x={-50} y={10} width={92} height={30} rx={2} fill="#1e5aa8" stroke="#00000033" />
          <rect x={-2} y={14} width={26} height={11} rx={1} fill="#18181b" />
          <text x={11} y={21.5} fontSize={4.4} textAnchor="middle" fill="#a1a1aa">ULN2003</text>
          {['A', 'B', 'C', 'D'].map((l, k) => (
            <g key={l}>
              <circle cx={-42 + k * 9} cy={18} r={2.6} fill={coils[k] ? '#ef4444' : '#4a1010'} />
              {coils[k] ? <circle cx={-42 + k * 9} cy={18} r={5.5} fill="#ef4444" opacity={0.3} /> : null}
              <text x={-42 + k * 9} y={26} fontSize={4.2} textAnchor="middle" fill="#dbeafe">{l}</text>
            </g>
          ))}
          {compDef('stepper').terminals.map((t) => pin(t.x, 40, t.x, t.y))}
          {pinLabels('stepper', 37, { gnd: '−', vcc: '+' })}
        </g>
      );
    }
    case 'pump': {
      const on = Math.abs(r.speed ?? 0) > 0.3;
      return (
        <g>
          {leg(-6, 20, -6, 42, '#dc2626')}
          {leg(6, 20, 6, 42, '#111827')}
          <rect x={-16} y={-26} width={32} height={46} rx={7} className="pg-black" fill="#1f2937" />
          <rect x={-12} y={8} width={24} height={8} rx={2} fill="#374151" />
          <rect x={14} y={-22} width={12} height={7} rx={2} fill="#4b5563" />
          {on && <text x={30} y={-24} fontSize={10}>💧</text>}
          {on && <path d="M27 -19 q10 -12 18 4" stroke="#60a5fa" strokeWidth={2} fill="none" />}
        </g>
      );
    }
    case 'ams1117':
      return (
        <g>
          {[-12, 0, 12].map((x) => leg(x, 16, x, 38))}
          <rect x={-18} y={-26} width={36} height={12} rx={1} fill="#c0c5cc" />
          <rect className="pg-black" x={-18} y={-14} width={36} height={30} rx={2} fill="#1d1d1f" />
          <text x={0} y={0} fontSize={6} textAnchor="middle" fill="#9ca3af">AMS1117</text>
          <text x={0} y={9} fontSize={6} textAnchor="middle" fill="#9ca3af">3.3</text>
        </g>
      );
    case 'buck':
      return (
        <g>
          {compDef('buck').terminals.map((t) => pin(t.x > 0 ? 46 : -46, t.y, t.x, t.y))}
          <rect x={-46} y={-25} width={92} height={50} rx={2} fill="#1e5aa8" stroke="#00000033" />
          <rect x={-26} y={-17} width={22} height={22} rx={2} fill="#27272a" />
          <text x={-15} y={-3} fontSize={5} textAnchor="middle" fill="#a1a1aa">330</text>
          <circle cx={-36} cy={10} r={6} fill="#111827" stroke="#6b7280" />
          <circle cx={30} cy={10} r={6} fill="#111827" stroke="#6b7280" />
          <rect x={4} y={-20} width={12} height={10} rx={1} fill="#2563eb" />
          <circle cx={10} cy={-15} r={2.2} fill="#facc15" />
          <rect x={2} y={2} width={14} height={10} rx={1} fill="#18181b" />
          <g fontSize={4.4} fill="#dbeafe" pointerEvents="none">
            <text x={-43} y={-14}>IN+</text>
            <text x={-43} y={21}>IN−</text>
            <text x={43} y={-14} textAnchor="end">OUT+</text>
            <text x={43} y={21} textAnchor="end">OUT−</text>
          </g>
          <text x={0} y={-30} fontSize={7} textAnchor="middle" className="pg-note" fill="#555">{Number(P.vout)} V out</text>
        </g>
      );
    default:
      return null;
  }
}
