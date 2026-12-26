// Procedural textures drawn on canvases: no image files to download.
import * as THREE from 'three';
import type { Board, Pin } from '../../engine';
import { silkLabel } from '../selection';
import { labelDir, slotPos } from '../../circuit/slots';

const PITCH = 2.54;

function canvasTexture(cv: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Deterministic random numbers, so a board looks the same on every visit. */
function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function shade(hex: string, amt: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return `#${c.getHexString()}`;
}

export interface PcbTextures {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

/**
 * Solder mask, copper traces under the mask, vias, pads for small parts, silkscreen outlines,
 * pin labels and reference designators. Returns a colour map and a matching bump map.
 * Canvas (0,0) is the top-left corner of the PCB; 1 mm = S pixels.
 */
export function pcbTextures(board: Board, pins: Map<string, Pin>): PcbTextures {
  const { pcb, components, smd = [] } = board.model3d;
  const W = pcb.width;
  const D = pcb.depth;
  const S = 20;
  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(W * S);
    cv.height = Math.round(D * S);
    const g = cv.getContext('2d')!;
    g.scale(S, S);
    return { cv, g };
  };
  const col = make();
  const bmp = make();
  const g = col.g;
  const b = bmp.g;
  const rand = rng(board.id.length * 97 + Math.round(W * 13));

  // Solder mask with a subtle gradient
  const grad = g.createLinearGradient(0, 0, W, D);
  grad.addColorStop(0, shade(pcb.color, 0.03));
  grad.addColorStop(1, shade(pcb.color, -0.03));
  g.fillStyle = grad;
  g.fillRect(0, 0, W, D);
  b.fillStyle = '#000';
  b.fillRect(0, 0, W, D);

  // Copper traces under the mask: from header pins toward the chips, with 45-degree bends.
  const chips = components.filter((c) => !c.bottom && (c.kind === 'ic' || c.kind === 'ic-dip' || c.kind === 'module' || c.kind === 'soc'));
  const traceCol = shade(pcb.color, 0.07);
  const traces: [number, number][][] = [];
  for (const c of components) {
    if (!c.slots || c.vertical) continue;
    c.slots.forEach((slot, j) => {
      if (slot.startsWith('~') || rand() < 0.15) return;
      const [px, py] = slotPos(c, j);
      let best = chips[0];
      let bd = Infinity;
      for (const ch of chips) {
        const dx = ch.x + (ch.w ?? 0) / 2 - px;
        const dy = ch.y + (ch.d ?? 0) / 2 - py;
        const dd = dx * dx + dy * dy;
        if (dd < bd) { bd = dd; best = ch; }
      }
      if (!best) return;
      const tx = Math.min(Math.max(px + (rand() - 0.5) * 6, best.x + 0.6), best.x + (best.w ?? 0) - 0.6);
      const ty = py < D / 2 ? best.y : best.y + (best.d ?? 0);
      const dir = py < D / 2 ? 1 : -1;
      const y1 = py + dir * (2.2 + rand() * 1.5);
      const diag = Math.abs(tx - px);
      const y2 = y1 + dir * diag;
      if ((dir > 0 && y2 > ty) || (dir < 0 && y2 < ty)) return;
      traces.push([[px, py], [px, y1], [tx, y2], [tx, ty]]);
    });
  }
  for (let i = 0; i < 10; i++) {
    const x = 3 + rand() * (W - 6);
    const y = 3 + rand() * (D - 6);
    traces.push([[x, y], [x + 4 + rand() * 8, y], [x + 6 + rand() * 8, y + (rand() - 0.5) * 6]]);
  }
  const stroke = (ctx: CanvasRenderingContext2D, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const t of traces) {
      ctx.beginPath();
      t.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  };
  stroke(g, traceCol);
  stroke(b, '#777');

  // Vias: small tinned rings along some traces
  for (const t of traces) {
    if (rand() < 0.5) continue;
    const [x, y] = t[t.length - 1];
    const vx = (t[1][0] + x) / 2;
    const vy = (t[1][1] + y) / 2;
    g.fillStyle = '#c9c2a6';
    g.beginPath();
    g.arc(vx, vy, 0.32, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#2a2a2a';
    g.beginPath();
    g.arc(vx, vy, 0.13, 0, Math.PI * 2);
    g.fill();
    b.fillStyle = '#fff';
    b.beginPath();
    b.arc(vx, vy, 0.32, 0, Math.PI * 2);
    b.fill();
  }

  // Tinned pads under the small parts
  for (const p of smd) {
    const [w, d] = smdSize(p.type, p.rot);
    g.fillStyle = '#cfc9b6';
    const pad = (x: number, y: number, pw: number, pd: number) => g.fillRect(x, y, pw, pd);
    if (w > d) {
      pad(p.x - 0.15, p.y - 0.1, w * 0.32, d + 0.2);
      pad(p.x + w * 0.83, p.y - 0.1, w * 0.32, d + 0.2);
    } else {
      pad(p.x - 0.1, p.y - 0.15, w + 0.2, d * 0.32);
      pad(p.x - 0.1, p.y + d * 0.83, w + 0.2, d * 0.32);
    }
  }

  // Silkscreen
  g.fillStyle = pcb.silk;
  g.strokeStyle = pcb.silk;
  g.lineWidth = 0.16;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const c of components) {
    if (c.slots) {
      const n = c.slots.length;
      const inward = labelDir(c, W, D);
      if (c.kind === 'header-female' || c.kind === 'header-male' || c.kind === 'header-up') {
        if (c.vertical) g.strokeRect(c.x - PITCH / 2 - 0.25, c.y - PITCH / 2 - 0.25, PITCH + 0.5, n * PITCH + 0.5);
        else g.strokeRect(c.x - PITCH / 2 - 0.25, c.y - PITCH / 2 - 0.25, n * PITCH + 0.5, PITCH + 0.5);
      }
      c.slots.forEach((slot, j) => {
        const text = silkLabel(slot, pins.get(slot));
        let size = 1.1;
        g.font = `700 ${size}px Arial, sans-serif`;
        const wdt = g.measureText(text).width;
        if (wdt > 2.3) size *= 2.3 / wdt;
        g.font = `700 ${size}px Arial, sans-serif`;
        const [sx, sy] = slotPos(c, j);
        if (c.vertical) g.fillText(text, sx + inward * (PITCH / 2 + 1.3), sy);
        else g.fillText(text, sx, sy + inward * (PITCH / 2 + 1.05));
      });
    } else if (!c.bottom && (c.kind === 'ic' || c.kind === 'regulator' || c.kind === 'crystal' || c.kind === 'button')) {
      if (!c.w || !c.d || c.w < 2) continue;
      g.strokeRect(c.x - 0.45, c.y - 0.45, c.w + 0.9, c.d + 0.9);
      if (c.kind === 'ic') {
        g.beginPath();
        g.arc(c.x - 0.9, c.y - 0.9, 0.25, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.font = `700 0.75px Arial, sans-serif`;
  for (const p of smd) {
    if (!p.ref || rand() < 0.4) continue;
    const [w, d] = smdSize(p.type, p.rot);
    g.fillText(p.ref, p.x + w / 2, p.y + d + 0.7);
  }
  if (pcb.title) {
    g.font = `800 ${pcb.title.size}px Arial, sans-serif`;
    g.fillText(pcb.title.text, pcb.title.x, pcb.title.y);
  }

  const map = canvasTexture(col.cv);
  const bump = canvasTexture(bmp.cv, false);
  return { map, bump };
}

export function smdSize(type: 'r' | 'c' | 'c-big', rot?: boolean): [number, number] {
  const s: [number, number] = type === 'c-big' ? [2.0, 1.25] : [1.6, 0.8];
  return rot ? [s[1], s[0]] : s;
}

const cache = new Map<string, THREE.CanvasTexture>();

/** Laser-etched markings on a chip: text lines and a pin-1 dot. */
export function chipTexture(text: string, w: number, d: number): THREE.CanvasTexture {
  const key = `chip:${text}:${w}:${d}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 48;
  const cv = document.createElement('canvas');
  cv.width = Math.max(64, Math.round(w * S));
  cv.height = Math.max(64, Math.round(d * S));
  const g = cv.getContext('2d')!;
  g.fillStyle = '#1b1b1d';
  g.fillRect(0, 0, cv.width, cv.height);
  // fine matte grain
  const r = rng(text.length * 31 + Math.round(w * 7));
  for (let i = 0; i < cv.width * cv.height * 0.02; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
    g.fillRect(r() * cv.width, r() * cv.height, 1.5, 1.5);
  }
  g.fillStyle = '#9a9a9e';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = text ? [text, 'e3  2147', 'AU ▲ 21'] : [];
  const size = Math.min(cv.height / (lines.length + 1.6), (cv.width * 0.9) / Math.max(4, text.length * 0.62));
  lines.forEach((l, i) => {
    g.font = `${i === 0 ? 700 : 500} ${i === 0 ? size : size * 0.72}px Arial, sans-serif`;
    g.fillText(l, cv.width / 2, cv.height / 2 + (i - (lines.length - 1) / 2) * size * 1.05);
  });
  g.fillStyle = '#0c0c0d';
  g.beginPath();
  g.arc(cv.width * 0.1 + 6, cv.height * 0.14 + 6, Math.min(cv.width, cv.height) * 0.05, 0, Math.PI * 2);
  g.fill();
  const t = canvasTexture(cv);
  cache.set(key, t);
  return t;
}

/** Top of a female header: black plastic with square openings. */
export function headerTopTexture(n: number): THREE.CanvasTexture {
  const key = `hdr:${n}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 40;
  const cv = document.createElement('canvas');
  cv.width = Math.round(n * PITCH * S);
  cv.height = Math.round(PITCH * S);
  const g = cv.getContext('2d')!;
  g.fillStyle = '#1c1c1e';
  g.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < n; i++) {
    const cx = (i + 0.5) * PITCH * S;
    const cy = cv.height / 2;
    const h = 0.55 * S;
    const grd = g.createLinearGradient(cx - h, cy - h, cx + h, cy + h);
    grd.addColorStop(0, '#2c2c2e');
    grd.addColorStop(1, '#0a0a0a');
    g.fillStyle = grd;
    g.fillRect(cx - h * 1.25, cy - h * 1.25, h * 2.5, h * 2.5);
    g.fillStyle = '#030303';
    g.fillRect(cx - h * 0.75, cy - h * 0.75, h * 1.5, h * 1.5);
    g.fillStyle = 'rgba(200,170,90,0.35)';
    g.fillRect(cx - h * 0.6, cy - h * 0.75, h * 0.25, h * 1.5);
  }
  const t = canvasTexture(cv);
  cache.set(key, t);
  return t;
}

/** Brushed-metal shield with etched module markings. */
export function shieldTexture(label: string): THREE.CanvasTexture {
  const key = `shield:${label}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = 720;
  cv.height = 640;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#c8ccd0';
  g.fillRect(0, 0, cv.width, cv.height);
  const r = rng(42);
  for (let i = 0; i < 1400; i++) {
    g.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(80,90,100,0.10)';
    g.lineWidth = 1;
    const y = r() * cv.height;
    g.beginPath();
    g.moveTo(r() * cv.width, y);
    g.lineTo(r() * cv.width, y + (r() - 0.5) * 2);
    g.stroke();
  }
  g.fillStyle = '#5d646b';
  g.textAlign = 'left';
  g.font = '700 64px Arial, sans-serif';
  g.fillText(label, 60, 200);
  g.font = '500 40px Arial, sans-serif';
  g.fillText('Wi-Fi + Bluetooth module', 60, 280);
  g.fillText('2.4 GHz', 60, 340);
  g.strokeStyle = '#7a8188';
  g.lineWidth = 4;
  g.strokeRect(60, 420, 150, 150);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) if (r() < 0.5) { g.fillStyle = '#7a8188'; g.fillRect(70 + i * 11, 430 + j * 11, 10, 10); }
  g.font = '500 34px Arial, sans-serif';
  g.fillStyle = '#5d646b';
  g.fillText('4MB FLASH', 260, 470);
  g.fillText('LOT 2147-A', 260, 520);
  const t = canvasTexture(cv);
  cache.set(key, t);
  return t;
}

/** The meandering copper antenna at the end of the WiFi module. */
export function antennaTexture(): THREE.CanvasTexture {
  const hit = cache.get('antenna');
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = 300;
  cv.height = 800;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#16212b';
  g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = '#c9a44f';
  g.lineWidth = 16;
  g.lineJoin = 'miter';
  g.beginPath();
  g.moveTo(40, 780);
  g.lineTo(40, 690);
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const y = 690 - i * 80;
    g.lineTo(i % 2 ? 40 : 260, y);
    g.lineTo(i % 2 ? 40 : 260, y - 80);
  }
  g.stroke();
  const t = canvasTexture(cv);
  cache.set('antenna', t);
  return t;
}

/** A round light: white in the middle, fading to nothing at the edge (tinted by the material's colour). `soft`: it fades more slowly out, without an edge. */
export function glowTexture(soft = false): THREE.CanvasTexture {
  const key = soft ? 'glow-soft' : 'glow';
  const hit = cache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (soft) for (let i = 0; i <= 16; i++) grd.addColorStop(i / 16, `rgba(255,255,255,${((Math.cos((Math.PI * i) / 16) + 1) / 2) ** 1.7})`);
  else {
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.22, 'rgba(255,255,255,0.85)');
    grd.addColorStop(0.5, 'rgba(255,255,255,0.32)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
  }
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = canvasTexture(cv);
  cache.set(key, t);
  return t;
}

/** Top of an aluminium electrolytic capacitor: the scored safety vent. */
export function capTopTexture(): THREE.CanvasTexture {
  const hit = cache.get('captop');
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d')!;
  const grd = g.createRadialGradient(110, 100, 10, 128, 128, 128);
  grd.addColorStop(0, '#eef1f3');
  grd.addColorStop(1, '#9ea6ad');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#7b848c';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(128, 40);
  g.lineTo(128, 216);
  g.moveTo(40, 128);
  g.lineTo(216, 128);
  g.stroke();
  const t = canvasTexture(cv);
  cache.set('captop', t);
  return t;
}

/** Sleeve of an electrolytic capacitor: dark plastic with a negative-lead stripe. */
export function capSleeveTexture(): THREE.CanvasTexture {
  const hit = cache.get('capsleeve');
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#20232a';
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#8d96a0';
  g.fillRect(380, 0, 70, 128);
  g.fillStyle = '#20232a';
  g.font = '700 40px Arial, sans-serif';
  g.fillText('—', 395, 75);
  g.fillStyle = '#c9ced4';
  g.font = '600 26px Arial, sans-serif';
  g.fillText('47µF 25V', 120, 72);
  const t = canvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  cache.set('capsleeve', t);
  return t;
}

/** Paper and lines of the mat on the desk: cream, or a dark green-grey in dark mode. */
const MAT_COLORS = { light: { paper: '#f3f6f4', major: '#d3dcd8', minor: '#e4eae7' }, dark: { paper: '#262e2b', major: '#2f3935', minor: '#29322e' } };

/** The mat with a centimetre grid for the desk. */
export function matTexture(theme: 'light' | 'dark' = 'light'): THREE.CanvasTexture {
  const hit = cache.get(`mat:${theme}`);
  if (hit) return hit;
  const c = MAT_COLORS[theme];
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const g = cv.getContext('2d')!;
  // plain, with a fine square grid (a stronger line every 4 squares), like squared paper
  g.fillStyle = c.paper;
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i <= 1024; i += 32) {
    const major = i % 128 === 0;
    g.fillStyle = major ? c.major : c.minor;
    const w = major ? 4 : 3;
    g.fillRect(i - w / 2, 0, w, 1024);
    g.fillRect(0, i - w / 2, 1024, w);
  }
  const t = canvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(`mat:${theme}`, t);
  return t;
}

/** Laser marking on a metal chip lid (Raspberry Pi SoC), dark text on brushed metal. */
export function lidTexture(text: string): THREE.CanvasTexture {
  const key = `lid:${text}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#c9ccd0';
  g.fillRect(0, 0, 512, 512);
  const r = rng(77);
  for (let i = 0; i < 900; i++) {
    g.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.2)' : 'rgba(70,80,90,0.1)';
    const y = r() * 512;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y + (r() - 0.5) * 3);
    g.stroke();
  }
  g.fillStyle = '#4b5056';
  g.textAlign = 'center';
  g.font = '700 58px Arial, sans-serif';
  g.fillText(text, 256, 230);
  g.font = '500 34px Arial, sans-serif';
  g.fillText('2147 KR3', 256, 300);
  g.fillText('▲ 01', 256, 350);
  const t = canvasTexture(cv);
  cache.set(key, t);
  return t;
}
