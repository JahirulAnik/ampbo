// Moves a Studio project to another board: parts move beside the new board, every wire to a board pin
// is reconnected to a pin of the new board that can do the same job, and the code is updated to match.
import type { Board, Pin } from '../engine';
import type { StudioProject, TermRef } from './project';
import { bodyBox } from './layout';
import { seatOnBreadboards } from './breadboard';

/** Parts that need 5 V and stay on the 5V pin on 3.3 V boards. */
const NEEDS_5V = new Set(['hcsr04', 'pir', 'gas', 'servo', 'relaymod', 'relay', 'motor', 'buzzer', 'neopixel', 'l298n', 'reg7805', 'battery', 'max7219', 'stepper', 'acs712', 'pump', 'ams1117', 'buck', 'levelshift']);

export interface SwitchReport {
  project: StudioProject;
  /** "D9 → GPIO16" notes for wires that moved to a pin with another name. */
  moved: string[];
  /** Pins with no match on the new board (their wires were removed). */
  dropped: string[];
}

type Kind = 'gnd' | 'power-5v' | 'power-3v3' | 'power' | 'signal';
type Need = 'adc' | 'pwm' | 'digital';

const kindOf = (p: Pin): Kind =>
  p.functions.includes('gnd') ? 'gnd' : p.functions.includes('power-5v') ? 'power-5v' : p.functions.includes('power-3v3') ? 'power-3v3' : p.functions.includes('power') ? 'power' : 'signal';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Names a pin is known by in the code: its code (e.g. 9, A0, PC13) and constants set to it. */
function namesInCode(code: string, pinCode: string): string[] {
  const names = [pinCode];
  const re = new RegExp(`(?:const\\s+)?(?:int|byte|uint8_t|#define)\\s+(\\w+)\\s*=?\\s*${esc(pinCode)}\\b`, 'g');
  for (const m of code.matchAll(re)) names.push(m[1]);
  return names;
}

/** What the project uses a pin for, from the code and the parts wired to it. */
function needsOf(project: StudioProject, pin: Pin): Need {
  const code = project.code;
  const names = pin.code ? namesInCode(code, pin.code) : [];
  const used = (fn: string) => names.some((n) => new RegExp(`${fn}\\s*\\(\\s*${esc(n)}\\b`).test(code));
  if (used('analogRead')) return 'adc';
  if (used('analogWrite') || used('\\.attach')) return 'pwm';
  // No code yet: a knob wiper or light sensor means analog.
  const touches = project.wires.flatMap((w) => [w.a, w.b]);
  const partsOnPin = project.wires
    .filter((w) => ('pin' in w.a && w.a.pin === pin.id) || ('pin' in w.b && w.b.pin === pin.id))
    .map((w) => ('pin' in w.a ? w.b : w.a))
    .filter((r): r is { part: string; term: string } => 'part' in r);
  if (partsOnPin.some((r) => project.parts.find((p) => p.id === r.part)?.type === 'ldr' || (r.term === 'w' && project.parts.find((p) => p.id === r.part)?.type === 'pot'))) return 'adc';
  void touches;
  return 'digital';
}

function fit(oldPin: Pin, need: Need, cand: Pin): number {
  const k = kindOf(oldPin);
  const ck = kindOf(cand);
  if (ck !== k) return k === 'power' && ck.startsWith('power') ? 1 : -1;
  if (k !== 'signal') return 10;
  if (need === 'adc' && !cand.functions.includes('adc')) return -1;
  if (need === 'pwm' && !(cand.functions.includes('pwm') && cand.functions.includes('digital'))) return -1;
  if (need === 'digital' && !cand.functions.includes('digital')) return -1;
  let score = 10;
  if (cand.boot) score -= 5;
  if (cand.functions.some((f) => /^(uart|spi)/.test(f))) score -= 2;
  if (cand.adc2 && need === 'adc') score -= 3;
  // keep I2C wires on I2C pins
  const i2c = (p: Pin) => (p.functions.some((f) => /^i2c\d?-sda$/.test(f)) ? 'sda' : p.functions.some((f) => /^i2c\d?-scl$/.test(f)) ? 'scl' : '');
  if (i2c(oldPin) && i2c(oldPin) === i2c(cand)) score += 6;
  else if (i2c(cand)) score -= 1;
  return score;
}

export function switchBoard(project: StudioProject, from: Board, to: Board): SwitchReport {
  const oldPins = new Map(from.pins.map((p) => [p.id, p]));
  const map = new Map<string, string | null>();
  const used = new Set<string>();
  const moved: string[] = [];
  const dropped: string[] = [];
  const pinRefs = [...new Set(project.wires.flatMap((w) => [w.a, w.b]).filter((r): r is { pin: string } => 'pin' in r).map((r) => r.pin))];
  const need = new Map(pinRefs.map((id) => [id, oldPins.get(id) ? needsOf(project, oldPins.get(id)!) : 'digital'] as const));

  // Same name first (GND1, 5V, D9 between Arduino boards), if that pin can do the job.
  for (const id of pinRefs) {
    const o = oldPins.get(id);
    const n = to.pins.find((p) => p.id === id);
    // ...but not onto a serial or start-up pin unless the old pin was one too.
    if (o && n && fit(o, need.get(id)!, n) >= 0 && (!n.boot || o.boot)) {
      map.set(id, id);
      if (kindOf(n) === 'signal') used.add(id);
    }
  }
  for (const id of pinRefs) {
    if (map.has(id)) continue;
    const o = oldPins.get(id);
    if (!o) {
      map.set(id, null);
      dropped.push(id);
      continue;
    }
    let best: Pin | null = null;
    let bestScore = -1;
    for (const c of to.pins) {
      if (kindOf(c) === 'signal' && used.has(c.id)) continue;
      const s = fit(o, need.get(id)!, c);
      if (s > bestScore) {
        best = c;
        bestScore = s;
      }
    }
    if (best) {
      map.set(id, best.id);
      if (kindOf(best) === 'signal') used.add(best.id);
      moved.push(`${id} → ${best.id}`);
    } else {
      map.set(id, null);
      dropped.push(id);
    }
  }

  const remap = (r: TermRef): TermRef | null => ('pin' in r ? (map.get(r.pin) ? { pin: map.get(r.pin)! } : null) : r);
  // On a 3.3 V board, parts that also work at 3.3 V move from 5V to 3V3: their outputs and pull-ups
  // would otherwise put 5 V on the board's pins. Parts that need 5 V stay on 5V.
  const v33 = to.logicVoltage < 4 ? to.pins.find((x) => x.functions.includes('power-3v3')) : undefined;
  const isFive = (r: TermRef) => 'pin' in r && Boolean(to.pins.find((x) => x.id === r.pin)?.functions.includes('power-5v'));
  const typeOf = (r: TermRef) => ('part' in r ? project.parts.find((x) => x.id === r.part)?.type : undefined);
  let movedTo33 = false;
  const wires = project.wires.flatMap((w) => {
    let a = remap(w.a);
    let b = remap(w.b);
    if (!a || !b) return [];
    const t = typeOf(a) ?? typeOf(b);
    if (v33 && t && !NEEDS_5V.has(t)) {
      if (isFive(a)) {
        a = { pin: v33.id };
        movedTo33 = true;
      }
      if (isFive(b)) {
        b = { pin: v33.id };
        movedTo33 = true;
      }
    }
    return [{ ...w, a, b }];
  });
  if (movedTo33 && v33) moved.push(`5V → ${v33.id} for parts that run on 3.3 V`);

  // Update pin numbers in the code: constants (const int LED_PIN = 9;) and direct calls (pinMode(9, ...)).
  let code = project.code;
  const swaps: [string, string][] = [];
  for (const [oldId, newId] of map) {
    if (!newId) continue;
    const oc = oldPins.get(oldId)?.code;
    const nc = to.pins.find((p) => p.id === newId)?.code;
    if (oc && nc && oc !== nc) swaps.push([oc, nc]);
  }
  if (swaps.length) {
    const table = new Map(swaps);
    const alt = swaps.map(([o]) => esc(o)).sort((a, b) => b.length - a.length).join('|');
    code = code
      .replace(new RegExp(`((?:const\\s+)?(?:int|byte|uint8_t)\\s+\\w+\\s*=\\s*)(${alt})(\\s*;)`, 'g'), (_m, a, o, b) => `${a}${table.get(o)}${b}`)
      .replace(new RegExp(`(#define\\s+\\w+\\s+)(${alt})\\b`, 'g'), (_m, a, o) => `${a}${table.get(o)}`)
      .replace(new RegExp(`((?:pinMode|digitalWrite|digitalRead|analogRead|analogWrite|tone|noTone|attach|pulseIn)\\s*\\(\\s*)(${alt})(\\s*[,)])`, 'g'), (_m, a, o, b) => `${a}${table.get(o)}${b}`)
      .replace(new RegExp(`(Adafruit_NeoPixel\\s+\\w+\\s*\\(\\s*\\d+\\s*,\\s*)(${alt})(\\s*[,)])`, 'g'), (_m, a, o, b) => `${a}${table.get(o)}${b}`)
      // pin lists such as: const int SEG_PINS[7] = {2, 3, 4, 5, 6, 7, 8};
      .replace(/((?:const\s+)?(?:int|byte|uint8_t)\s+\w*(?:PIN|SEG)\w*\s*\[\s*\d*\s*\]\s*=\s*\{)([^}]*)(\})/gi, (_m, a: string, list: string, b: string) => `${a}${list.replace(/\b[A-Z]*\d+\b/g, (x) => table.get(x) ?? x)}${b}`)
      .replace(new RegExp(`(DHT\\s+\\w+\\s*\\(\\s*)(${alt})(\\s*,)`, 'g'), (_m, a, o, b) => `${a}${table.get(o)}${b}`);
  }

  // Keep the same gap between the board's right edge and the parts.
  const fb = bodyBox(from);
  const tb = bodyBox(to);
  const dx = tb.x + tb.width - (fb.x + fb.width);
  const dy = tb.y - fb.y;
  // every part moves by the same amount, so parts plugged into a breadboard stay on their holes
  const sx = Math.round(dx / 10) * 10;
  const sy = Math.round(dy / 10) * 10;
  const parts = seatOnBreadboards({ ...project, parts: project.parts.map((p) => ({ ...p, x: p.x + sx, y: p.y + sy })) }).parts;

  return { project: { ...project, boardId: to.id, parts, wires, code }, moved, dropped };
}
