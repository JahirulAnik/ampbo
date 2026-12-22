// attachInterrupt(): runs a function of the sketch when a pin changes.
import type { Runtime } from './runtime';

/** Values of LOW, CHANGE, FALLING and RISING in a sketch. */
export const EDGES = { LOW: 0, CHANGE: 1, FALLING: 2, RISING: 3 } as const;

/** Edges the sketch itself can make on an output before its function runs. */
const MOST_DUE = 1000;

/** Pins that can interrupt, in the order of their interrupt numbers. On the other boards every pin can, and its number is the pin. */
const PINS: Record<string, number[]> = {
  'arduino-uno-r3': [2, 3],
  'arduino-nano': [2, 3],
  'arduino-mega-2560': [2, 3, 21, 20, 19, 18],
  'arduino-leonardo': [3, 2, 0, 1, 7],
};

export interface Irq {
  pin: number;
  id: string;
  mode: number;
  /** Name of the function, for messages. */
  name: string;
  run: () => Generator<number, unknown, unknown>;
  /** Level of the pin the last time it was looked at; null before the first time. */
  last: number | null;
  /** How often it must still run. */
  due: number;
  line: number;
}

export class Interrupts {
  /** By Arduino pin number. */
  private list = new Map<number, Irq>();
  /** noInterrupts() */
  off = false;
  /** The function that runs now. */
  running: Irq | null = null;

  constructor(private rt: Runtime) {}

  get used(): boolean {
    return this.list.size > 0;
  }

  /** Pins of this board that can interrupt, or null when all can. */
  private pins(): number[] | null {
    const { id } = this.rt.profile.board;
    return PINS[id] ?? (/^RA4M1/i.test(this.rt.profile.board.mcu) ? [2, 3] : null);
  }

  private usable(): string {
    const list = [...(this.pins() ?? [])].sort((a, b) => a - b).map(String);
    return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list.join('');
  }

  /** digitalPinToInterrupt(pin): the interrupt number, or -1 */
  number(pin: number): number {
    const id = this.rt.pin(pin);
    const { board, avr } = this.rt.profile;
    const pins = this.pins();
    const able = pins ? pins.includes(pin) : !(/ESP8266/.test(board.mcu) && pin >= 16);
    if (!able) {
      this.rt.note(`irqpin:${pin}`, `${id} cannot make an interrupt on the ${board.name}, so this function never runs. ${pins ? `Use pin ${this.usable()}.` : 'Every other digital pin can.'}`);
      return -1;
    }
    return avr && pins ? pins.indexOf(pin) : pin;
  }

  attach(number: number, run: Irq['run'], mode: number, name: string, bare: boolean) {
    if (number < 0) return;
    const { board, avr } = this.rt.profile;
    const pins = this.pins();
    const pin = avr && pins ? pins[number] : number;
    if (pin === undefined || (pins && !pins.includes(pin))) {
      this.rt.note(`irqnum:${number}`, pins?.includes(number) && bare
        ? `attachInterrupt(${number}, ...) means interrupt number ${number}, which the ${board.name} does not have. For pin ${number}, write attachInterrupt(digitalPinToInterrupt(${number}), ...).`
        : `The ${board.name} has no interrupt number ${number}. Write attachInterrupt(digitalPinToInterrupt(pin), ...) with pin ${this.usable()}.`);
      return;
    }
    if (!pins) this.number(pin);
    if (![0, 1, 2, 3].includes(mode)) this.rt.fail('The last value of attachInterrupt() must be RISING, FALLING, CHANGE or LOW.');
    const id = this.rt.pin(pin);
    this.list.set(pin, { pin, id, mode, name, run, last: this.driven(id), due: 0, line: this.rt.line });
  }

  detach(number: number) {
    const pins = this.pins();
    this.list.delete(this.rt.profile.avr && pins ? (pins[number] ?? -1) : number);
  }

  /** A pin got a new mode: its level may change by that alone, which is no edge. */
  forget(id: string) {
    for (const q of this.list.values()) if (q.id === id) q.last = this.driven(id);
  }

  /** The level the board itself gives an output, or null for an input: that is known after the next look. */
  private driven(id: string): number | null {
    const s = this.rt.state(id);
    return s.mode === 'OUTPUT' ? s.value : null;
  }

  /** The level of a pin, as seen now. */
  level(id: string, level: number) {
    for (const q of this.list.values()) {
      if (q.id !== id) continue;
      const before = q.last;
      q.last = level;
      if (before === null || before === level) continue;
      if (q.mode !== EDGES.CHANGE && q.mode !== (level ? EDGES.RISING : EDGES.FALLING)) continue;
      // while interrupts are off the chip only remembers that there was one
      q.due = this.off || this.running ? 1 : Math.min(q.due + 1, MOST_DUE);
    }
  }

  /** Looks at the pins the circuit drives. Called after the circuit was worked out. */
  look() {
    const { line } = this.rt;
    for (const q of [...this.list.values()]) {
      if (this.rt.state(q.id).mode === 'OUTPUT') continue;
      this.rt.line = q.line;
      this.level(q.id, this.rt.digitalRead(q.pin));
      this.rt.line = line;
    }
  }

  /** The functions that must run now. */
  take(): Irq[] {
    if (this.off || this.running) return [];
    const now: Irq[] = [];
    for (const q of this.list.values()) {
      for (let n = q.mode === EDGES.LOW && q.last === 0 ? 1 : q.due; n > 0; n--) now.push(q);
      q.due = 0;
    }
    return now;
  }
}
