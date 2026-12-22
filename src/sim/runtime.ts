// The virtual board a compiled sketch runs on: pins, time, Serial, Servo, sensors and I2C.
// Parts and wires come from the Build page, so a button wired to D2 and pressed in the UI pulls D2 LOW.
import type { Connection, PlacedPart } from '../engine';
import type { SimProfile } from './profile';
import { callDevice, deviceField, isDevice, makeDevice, waitDevice, type I2CRegs, type Motion, type RtcClock } from './devices';
import { Eeprom, memoryStore, type EepromStore } from './eeprom';
import { Interrupts } from './interrupts';
import { decode, encode, Memory } from './memory';
import { CText } from './text';

export class SimRuntimeError extends Error {
  constructor(
    message: string,
    public line: number,
  ) {
    super(message);
  }
}

export interface PinState {
  mode: 'INPUT' | 'OUTPUT' | 'INPUT_PULLUP' | 'INPUT_PULLDOWN';
  /** Digital output level (0/1). */
  value: number;
  /** analogWrite duty 0..255, or null when the pin is plain digital. */
  pwm: number | null;
  /** tone() frequency in Hz, 0 when silent. */
  tone: number;
  toneEnd: number;
}

/** In the Project Studio the circuit simulator answers what the pins read. */
export interface PinIO {
  /** Voltage at a board pin from the last circuit solve, and whether nothing drives it. */
  read(pinId: string): { v: number; floating: boolean };
  /** Temperature and humidity of a DHT22 on that pin's net, 'unpowered', or null if none. */
  dht(pinId: string): { temp: number; hum: number } | 'unpowered' | null;
  /** A powered BME280 answering at this I2C address. */
  i2c(address: number): { temp: number; hum: number; pressure: number } | null;
  /** Any powered I2C device (sensor or display) answering at this address. */
  i2cPresent(address: number): boolean;
  /** Distance in cm seen by an HC-SR04 whose ECHO is on this pin, or null if none / unpowered. */
  echo(pinId: string): number | null;
  /** The sketch changed an output pin (shift registers and stepper drivers follow every change). */
  written?(pinId: string, value: number, prev: number): void;
  /** Row and column (in the code's pin lists) of a key held down on a keypad wired to these pins. */
  keypad?(rows: string[], cols: string[]): [number, number] | null;
  /** Registers of a powered I2C chip at this address (MPU6050, DS3231), for Wire reads and writes. */
  i2cRegs?(address: number): I2CRegs | null;
  /** Readings of a powered MPU6050 at this address. */
  motion?(address: number): Motion | null;
  /** The clock of a powered DS3231 on the I2C bus. */
  rtc?(): RtcClock | null;
  /** Temperature of a powered DS18B20 whose data line is on this pin. */
  ds18b20?(pinId: string): number | null;
  /** Grams on a powered HX711 scale wired to these pins. */
  hx711?(dt: string, sck: string): number | null;
}

export interface Note {
  line: number;
  message: string;
}

/** Arduino mode numbers. */
export const MODES = ['INPUT', 'OUTPUT', 'INPUT_PULLUP', 'INPUT_PULLDOWN'] as const;

/** Type of a printed value: whole number, unsigned, decimal, char, bool, text; l is a list of bytes. */
type TypeTag = 'i' | 'u' | 'f' | 'c' | 'b' | 's' | 'l';

class ServoObj {
  cls = 'Servo' as const;
  pin: string | null = null;
  angle = 90;
}
class DhtObj {
  cls = 'DHT' as const;
  started = false;
  constructor(
    public pin: string | null,
    public kind: number,
  ) {}
}
class BmeObj {
  cls = 'BME280' as const;
  address = 0x77;
  found = false;
}

/** One drawing operation on an OLED display. */
export type OledOp =
  | { k: 'text'; x: number; y: number; size: number; color: number; text: string }
  | { k: 'pixel'; x: number; y: number; color: number }
  | { k: 'line'; x0: number; y0: number; x1: number; y1: number; color: number }
  | { k: 'rect'; x: number; y: number; w: number; h: number; color: number; fill: boolean }
  | { k: 'circle'; x: number; y: number; r: number; color: number; fill: boolean };

export class OledObj {
  cls = 'SSD1306' as const;
  address = 0x3c;
  started = false;
  /** Drawing since the last display() call. */
  pending: OledOp[] = [];
  /** What the screen shows (after display()). */
  shown: OledOp[] = [];
  cx = 0;
  cy = 0;
  size = 1;
  color = 1;
  constructor(
    public w: number,
    public h: number,
  ) {}
}

/** A 16×2 character LCD (LiquidCrystal_I2C). */
export class LcdObj {
  cls = 'LCD' as const;
  started = false;
  backlight = true;
  col = 0;
  row = 0;
  rows: string[];
  constructor(
    public address: number,
    public cols: number,
    public nrows: number,
  ) {
    this.rows = Array.from({ length: nrows }, () => ' '.repeat(cols));
  }
}

/** A strip or ring of WS2812 LEDs (Adafruit_NeoPixel). */
export class PixelObj {
  cls = 'NeoPixel' as const;
  pin: string | null = null;
  brightness = 255;
  pending: number[];
  shown: number[];
  constructor(public count: number) {
    this.pending = new Array(count).fill(0);
    this.shown = new Array(count).fill(0);
  }
}

const SERIAL_LIMIT = 30000;
/** Longest text a sketch can build. */
const TEXT_LIMIT = 100_000;
/** Drawing kept for an OLED that is never cleared. */
const OLED_LIMIT = 5000;

export class Runtime {
  /** Virtual time in milliseconds since the sketch started. */
  now = 0;
  /** Statements since the last pause, for the scheduler. */
  ops = 0;
  /** Source line being run, for error messages. */
  line = 0;
  pins = new Map<string, PinState>();
  serialOut = '';
  serialBegun = false;
  baud = 0;
  serialIn: number[] = [];
  /** Gets everything written to the USB serial port (Serial), for the PC link (see pcLink.ts). */
  usbTap: ((text: string) => void) | null = null;
  notes: Note[] = [];
  servos: ServoObj[] = [];
  oleds: OledObj[] = [];
  lcds: LcdObj[] = [];
  pixels: PixelObj[] = [];
  /** Keypads, steppers, digit displays and LED matrices the sketch made (see devices.ts). */
  devs: object[] = [];
  private warned = new Set<string>();
  /** Inputs set from the UI. */
  pressed = new Set<string>();
  knob = new Map<string, number>();
  env = new Map<string, { temp: number; hum: number; pressure: number }>();
  /** Set by the Project Studio: pins read from the circuit simulator instead of the simple wiring. */
  io: PinIO | null = null;
  /** Pointers and copies. */
  m = new Memory(this);
  /** Text functions and String methods. */
  s = new CText(this);
  /** attachInterrupt() */
  irq = new Interrupts(this);
  /** How often a pin got a new mode. */
  modeChanges = 0;
  /** Where the EEPROM keeps its values between two runs. */
  eepromStore: EepromStore = memoryStore();
  private eeprom: Eeprom | null = null;

  constructor(
    public profile: SimProfile,
    public parts: PlacedPart[],
    public wiring: Connection[],
  ) {}

  // ---------- helpers used by compiled code ----------

  fail(message: string): never {
    throw new SimRuntimeError(message, this.line);
  }

  /** Warns once per message, with the line it happened on. */
  note(key: string, message: string) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.notes.push({ line: this.line, message });
  }

  get eep(): Eeprom {
    return (this.eeprom ??= new Eeprom(this, this.eepromStore));
  }

  /** Called when the sketch pauses, so the page can show the next picture. */
  pause() {
    this.eeprom?.pause();
  }

  /** Convert to an integer of the given size, wrapping around like the real chip. */
  w(v: number, bits: number, signed: boolean): number {
    if (!Number.isFinite(v)) return 0;
    let x = Math.trunc(v);
    if (bits >= 64) return x;
    const m = 2 ** bits;
    x = ((x % m) + m) % m;
    if (signed && x >= m / 2) x -= m;
    return x;
  }

  idiv(a: number, b: number): number {
    if (b === 0) this.fail('Division by zero.');
    return Math.trunc(a / b);
  }

  imod(a: number, b: number): number {
    if (b === 0) this.fail('Division by zero (% 0).');
    return a % b;
  }

  /** Array element access with a bounds check (C would silently corrupt memory). */
  idx(arr: unknown[], i: number): number {
    if (!Array.isArray(arr)) this.fail('This is not an array.');
    if (!Number.isInteger(i) || i < 0 || i >= arr.length) this.fail(`Array index ${i} is out of range: the array has ${arr.length} elements (0 to ${arr.length - 1}).`);
    return i;
  }

  /** Reads an array element. */
  at(arr: unknown[], i: number): unknown {
    return arr[this.idx(arr, i)];
  }

  isinf(v: number): number {
    return Number.isFinite(v) || Number.isNaN(v) ? 0 : 1;
  }

  arr(len: number, init: unknown[], fill: unknown): unknown[] {
    if (!Number.isInteger(len) || len < 0) this.fail('Array size must be a whole number.');
    if (init.length > len) this.fail(`Too many values for an array of ${len}.`);
    const a = new Array(len).fill(fill);
    init.forEach((v, i) => (a[i] = v));
    return a;
  }

  str(v: unknown, tag: TypeTag, digits?: number): string {
    if (tag === 's') return String(v);
    if (tag === 'c') return String.fromCharCode(Number(v) & 255);
    if (tag === 'f') {
      const n = Number(v);
      if (Number.isNaN(n)) return 'nan';
      if (!Number.isFinite(n)) return n > 0 ? 'inf' : '-inf';
      return n.toFixed(digits ?? 2);
    }
    if (tag === 'b') return v ? '1' : '0';
    if (digits !== undefined && digits !== 10) {
      const n = Number(v);
      const base = digits;
      if (![2, 8, 16].includes(base)) return String(n);
      return (n < 0 ? n >>> 0 : n).toString(base).toUpperCase();
    }
    return String(v);
  }

  cat(a: unknown, at: TypeTag, b: unknown, bt: TypeTag): string {
    return this.long(this.str(a, at) + this.str(b, bt));
  }

  /** Checks that a text did not get too long. */
  long(text: string): string {
    if (text.length > TEXT_LIMIT) this.fail(`This text got too long (over ${TEXT_LIMIT} characters): a real board would have run out of memory long before.`);
    return text;
  }

  /** bitSet(), bitClear(), bitToggle() and bitWrite(): the number with bit n changed. */
  bit(kind: 'Set' | 'Clear' | 'Toggle' | 'Write', x: number, n: number, v = 0): number {
    if (!(n >= 0 && n < 32)) {
      this.note(`bit:${this.line}`, `There is no bit ${n}: the bits of a number are counted from 0 (the smallest) to 31.`);
      return x;
    }
    const one = 2 ** Math.trunc(n);
    const on = Math.floor(x / one) % 2 !== 0;
    const want = kind === 'Set' || (kind === 'Toggle' && !on) || (kind === 'Write' && Boolean(v));
    return on === want ? x : want ? x + one : x - one;
  }

  /** The function a function pointer points to. */
  fn<F>(f: F | null | undefined): F {
    return f ?? this.fail('This variable holds no function yet (nullptr), so it cannot be called.');
  }

  /** The end of a function that should have given back a value. */
  noReturn(name: string, line: number, value: unknown): unknown {
    if (value === undefined) this.fail(`${name}() came to its end without return, so it gives nothing back.`);
    const { line: now } = this;
    this.line = line;
    this.note(`noreturn:${name}`, `${name}() came to its end without return. On a real board it then gives back a random value, or the board restarts. Add a return at the end.`);
    this.line = now;
    return value;
  }

  // ---------- pins ----------

  pinName(n: number): string {
    return this.profile.pinByNum.get(n) ?? String(n);
  }

  /** Board pin id for an Arduino pin number. The Pico's on-board LED is a virtual pin. */
  pin(n: number): string {
    const id = this.profile.pinByNum.get(n);
    if (id) return id;
    if (this.profile.builtin && n === this.profile.builtin.num) return '@LED';
    this.fail(`Pin ${n} does not exist on the ${this.profile.board.name}.`);
  }

  state(id: string): PinState {
    let s = this.pins.get(id);
    if (!s) {
      s = { mode: 'INPUT', value: 0, pwm: null, tone: 0, toneEnd: 0 };
      this.pins.set(id, s);
    }
    return s;
  }

  private onPin(id: string) {
    return this.wiring.filter((w) => w.pin === id).map((w) => ({ w, part: this.parts.find((p) => p.uid === w.part)! })).filter((x) => x.part);
  }

  pinMode(n: number, mode: number) {
    const id = this.pin(n);
    const m = MODES[mode];
    if (!m) this.fail(`Unknown pin mode ${mode}. Use INPUT, OUTPUT or INPUT_PULLUP.`);
    const pinDef = this.profile.board.pins.find((p) => p.id === id);
    if (m === 'OUTPUT' && pinDef && !pinDef.functions.includes('digital')) this.fail(`${id} can only be an input: it cannot be set to OUTPUT.`);
    if (m === 'INPUT_PULLUP' && pinDef?.noPullup) this.note(`nopull:${id}`, `${id} has no internal pull-up resistor: INPUT_PULLUP does nothing there. Add an external resistor.`);
    const s = this.state(id);
    this.setMode(id, s, m);
  }

  private setMode(id: string, s: PinState, mode: PinState['mode']) {
    if (s.mode === mode) return;
    s.mode = mode;
    this.modeChanges++;
    // the level may change by the new mode alone, which is no edge for attachInterrupt()
    this.irq.forget(id);
  }

  digitalWrite(n: number, v: number) {
    const id = this.pin(n);
    const s = this.state(id);
    const prev = s.pwm !== null ? (s.pwm > 0 ? 1 : 0) : s.value;
    s.pwm = null;
    s.value = v ? 1 : 0;
    if (s.mode === 'OUTPUT') {
      this.io?.written?.(id, s.value, prev);
      this.irq.level(id, s.value);
    }
    if (s.mode !== 'OUTPUT' && id !== '@LED') {
      if (this.profile.avr && s.value) this.setMode(id, s, 'INPUT_PULLUP');
      this.note(`nomode:${id}`, `digitalWrite on ${id} without pinMode(${id === '@LED' ? 'LED_BUILTIN' : n}, OUTPUT). The pin is still an input, so an LED on it stays dark or very dim.`);
    }
  }

  /** What a digital input reads, from the wiring and the UI. */
  digitalRead(n: number): number {
    const id = this.pin(n);
    const s = this.state(id);
    if (s.mode === 'OUTPUT') return s.value;
    if (this.io) {
      const r = this.io.read(id);
      if (r.floating) {
        this.note(`float:${id}`, `${id} is an INPUT that nothing drives: it "floats" and reads random values. Use INPUT_PULLUP or add a pull-up/pull-down resistor.`);
        return Math.random() < 0.5 ? 0 : 1;
      }
      const logic = this.profile.board.logicVoltage;
      return r.v > logic * 0.5 ? 1 : 0;
    }
    for (const { w, part } of this.onPin(id)) {
      if (part.def.id === 'button' && w.partPin === 'signal') {
        if (this.pressed.has(part.uid)) return 0;
      }
      if (part.def.id === 'potentiometer' && w.partPin === 'wiper') return (this.knob.get(part.uid) ?? 0.5) > 0.5 ? 1 : 0;
      if (part.def.id === 'dht22' || part.def.id === 'bme280') return 1;
    }
    if (s.mode === 'INPUT_PULLUP' && !this.profile.board.pins.find((p) => p.id === id)?.noPullup) return 1;
    if (s.mode === 'INPUT_PULLDOWN') return 0;
    const wired = this.onPin(id).length > 0;
    this.note(`float:${id}`, wired
      ? `${id} is an INPUT without a pull-up: when the button is not pressed, the pin "floats" and reads random values. Use INPUT_PULLUP.`
      : `Nothing is connected to ${id}, so it reads random values ("floating").`);
    return Math.random() < 0.5 ? 0 : 1;
  }

  analogRead(n: number): number {
    let id = this.pin(n);
    const p = this.profile;
    if (!p.adcPins.has(id)) {
      // On AVR boards analogRead(0) means A0.
      const alt = p.avr ? p.pinByNum.get((p.constants.A0 ?? 0) + n) : undefined;
      if (alt && p.adcPins.has(alt)) id = alt;
      else this.fail(`${id} cannot read analog values. Use an analog pin such as ${[...p.adcPins][0] ?? '(none on this board)'}.`);
    }
    if (this.io) {
      const r = this.io.read(id);
      if (r.floating) {
        this.note(`afloat:${id}`, `Nothing drives ${id}, so analogRead() returns random numbers.`);
        return Math.round(p.adcMax * (0.3 + Math.random() * 0.4));
      }
      const ref = this.profile.board.logicVoltage;
      return Math.max(0, Math.min(p.adcMax, Math.round((r.v / ref) * p.adcMax)));
    }
    for (const { w, part } of this.onPin(id)) {
      if (part.def.id === 'potentiometer' && w.partPin === 'wiper') return Math.round((this.knob.get(part.uid) ?? 0.5) * p.adcMax);
      if (part.def.id === 'button' && w.partPin === 'signal') {
        if (this.pressed.has(part.uid)) return 0;
        return this.state(id).mode === 'INPUT_PULLUP' ? p.adcMax : Math.round(Math.random() * p.adcMax);
      }
    }
    const s = this.state(id);
    if (s.mode === 'OUTPUT') return s.value ? p.adcMax : 0;
    this.note(`afloat:${id}`, `Nothing is connected to ${id}, so analogRead() returns random numbers.`);
    return Math.round(p.adcMax * (0.3 + Math.random() * 0.4));
  }

  analogWrite(n: number, v: number) {
    const id = this.pin(n);
    const s = this.state(id);
    const duty = Math.max(0, Math.min(255, Math.round(v)));
    const pinDef = this.profile.board.pins.find((p) => p.id === id);
    if (id !== '@LED' && pinDef && !pinDef.functions.includes('pwm')) {
      this.note(`nopwm:${id}`, `${id} cannot make PWM: analogWrite() only switches it fully on (128 or more) or off. Use a PWM pin.`);
      s.pwm = null;
      s.value = duty >= 128 ? 1 : 0;
    } else {
      s.pwm = duty;
      s.value = duty > 0 ? 1 : 0;
    }
    // analogWrite() makes the pin an output by itself, as on a real board.
    s.mode = 'OUTPUT';
  }

  /** 0..1 drive level of a pin, for LEDs. */
  level(id: string): number {
    const s = this.pins.get(id);
    if (!s) return 0;
    if (s.mode === 'OUTPUT') return s.pwm !== null ? s.pwm / 255 : s.value;
    if (s.mode === 'INPUT_PULLUP' && s.value) return 0.06; // pull-up makes an LED glow faintly
    return 0;
  }

  tone(n: number, freq: number, dur?: number) {
    const s = this.state(this.pin(n));
    s.tone = Math.max(0, freq);
    s.toneEnd = dur ? this.now + dur : 0;
    s.mode = 'OUTPUT';
  }

  noTone(n: number) {
    const s = this.state(this.pin(n));
    s.tone = 0;
  }

  /** shiftOut(): eight bits on the data pin, each with a pulse on the clock pin (74HC595). */
  shiftOut(data: number, clock: number, order: number, value: number) {
    for (const [n, name] of [[data, 'data'], [clock, 'clock']] as const) {
      if (this.state(this.pin(n)).mode !== 'OUTPUT') this.note(`shiftmode:${n}`, `shiftOut(): set the ${name} pin to OUTPUT first with pinMode(${this.pinName(n)}, OUTPUT).`);
    }
    for (let i = 0; i < 8; i++) {
      const bit = order === 0 ? (value >> i) & 1 : (value >> (7 - i)) & 1;
      this.digitalWrite(data, bit);
      this.digitalWrite(clock, 1);
      this.digitalWrite(clock, 0);
    }
  }

  /** Called by the scheduler as time passes. */
  update() {
    for (const s of this.pins.values()) if (s.tone && s.toneEnd && this.now >= s.toneEnd) s.tone = 0;
    this.eeprom?.check();
  }

  // ---------- time ----------

  millis(): number {
    return this.w(Math.floor(this.now), 32, false);
  }

  micros(): number {
    return this.w(Math.floor(this.now * 1000), 32, false);
  }

  *delay(ms: number): Generator<number, void, unknown> {
    const { running, off } = this.irq;
    if (running) {
      this.note(`irqdelay:${running.name}`, `delay() does not work in ${running.name}(), because it is an interrupt function: on a real board it ${this.profile.avr ? 'stops everything' : 'can make the board restart'}. Only set a variable there, and do the rest in loop().`);
      return;
    }
    if (off && this.profile.avr && ms > 0) this.note('irqoff', 'delay() after noInterrupts() never ends on a real board, because its clock stands still. Call interrupts() first.');
    if (ms > 0) yield ms;
    this.update();
  }

  *delayUs(us: number): Generator<number, void, unknown> {
    if (us > 0) yield us / 1000;
  }

  // ---------- maths ----------

  map(x: number, a: number, b: number, c: number, d: number): number {
    if (b === a) this.fail('map(): the "from" range is empty (fromLow equals fromHigh).');
    return Math.trunc(((x - a) * (d - c)) / (b - a) + c);
  }

  /** round(): 2.5 becomes 3 and -2.5 becomes -3. */
  round(x: number): number {
    return x < 0 ? -Math.round(-x) : Math.round(x);
  }

  constrain(x: number, lo: number, hi: number): number {
    return x < lo ? lo : x > hi ? hi : x;
  }

  random(a: number, b?: number): number {
    const [lo, hi] = b === undefined ? [0, a] : [a, b];
    if (hi <= lo) return lo;
    return lo + Math.floor(Math.random() * (hi - lo));
  }

  // ---------- Serial ----------

  private write(port: string, text: string) {
    if (port === 'Serial' && !this.serialBegun) {
      this.note('nobegin', 'Serial.print() before Serial.begin(): on a real board nothing would be sent. Add Serial.begin(9600); in setup().');
      return;
    }
    if (port === 'Serial') this.usbTap?.(text);
    this.serialOut += port === 'Serial' ? text : `[${port}] ${text}`;
    if (this.serialOut.length > SERIAL_LIMIT) this.serialOut = this.serialOut.slice(-SERIAL_LIMIT * 0.8);
  }

  serial(port: string, method: string, args: unknown[], tags: TypeTag[]): unknown {
    switch (method) {
      case 'begin':
        if (port === 'Serial') {
          this.serialBegun = true;
          this.baud = Number(args[0]) || 9600;
        }
        return undefined;
      case 'end':
        if (port === 'Serial') this.serialBegun = false;
        return undefined;
      case 'print':
      case 'println':
      case 'write': {
        let text = '';
        if (tags[0] === 'l') text = decode((args[0] as number[]).slice(0, Math.max(0, Number(args[1]))).map((b) => b & 255));
        else if (args.length) text = method === 'write' && tags[0] !== 's' ? String.fromCharCode(Number(args[0]) & 255) : this.str(args[0], tags[0], args[1] as number | undefined);
        if (method === 'println') text += '\n';
        this.write(port, text);
        return text.length;
      }
      case 'availableForWrite':
        return 63;
      case 'available':
        return port === 'Serial' ? this.serialIn.length : 0;
      case 'read':
        return port === 'Serial' && this.serialIn.length ? this.serialIn.shift()! : -1;
      case 'peek':
        return port === 'Serial' && this.serialIn.length ? this.serialIn[0] : -1;
      case 'parseInt':
      case 'parseFloat': {
        if (port !== 'Serial') return 0;
        while (this.serialIn.length && !/[-\d.]/.test(String.fromCharCode(this.serialIn[0]))) this.serialIn.shift();
        let s = '';
        while (this.serialIn.length && /[-\d.]/.test(String.fromCharCode(this.serialIn[0]))) s += String.fromCharCode(this.serialIn.shift()!);
        const v = method === 'parseInt' ? parseInt(s, 10) : parseFloat(s);
        return Number.isNaN(v) ? 0 : v;
      }
      case 'readString':
      case 'readStringUntil': {
        if (port !== 'Serial') return '';
        const stop = method === 'readStringUntil' ? Number(args[0]) : -1;
        let s = '';
        while (this.serialIn.length) {
          const c = this.serialIn.shift()!;
          if (c === stop) break;
          s += String.fromCharCode(c);
        }
        return s;
      }
      case 'flush':
      case 'setTimeout':
        return undefined;
      default:
        this.fail(`${port}.${method}() is not available in the simulator.`);
    }
  }

  /** Serial.readBytes() and readBytesUntil(): moves what has arrived into an array. */
  readBytes(port: string, list: unknown, n: number, stop: number, isChar: boolean): number {
    let count = 0;
    while (count < n && port === 'Serial' && this.serialIn.length) {
      const c = this.serialIn.shift()!;
      if (stop >= 0 && c === (stop & 255)) break;
      this.m.cell(list, count++).v = isChar ? this.m.char(c & 255) : c & 255;
    }
    return count;
  }

  /** Adds to an OLED's drawing. A sketch that never clears the screen must not fill the memory: the oldest parts go first. */
  private draw(o: OledObj, op: OledOp) {
    if (o.pending.length >= OLED_LIMIT) o.pending = o.pending.slice(-OLED_LIMIT / 2);
    o.pending.push(op);
  }

  // ---------- objects ----------

  make(cls: string, args: unknown[]): unknown {
    if (cls === 'Servo') {
      const s = new ServoObj();
      this.servos.push(s);
      return s;
    }
    if (cls === 'DHT') return new DhtObj(args[0] === undefined ? null : this.pin(Number(args[0])), Number(args[1] ?? 22));
    if (cls === 'Adafruit_BME280') return new BmeObj();
    if (cls === 'LiquidCrystal_I2C') {
      const size = (v: unknown, usual: number, max: number) => Math.max(1, Math.min(max, Math.trunc(Number(v ?? usual)) || usual));
      const o = new LcdObj(Number(args[0] ?? 0x27), size(args[1], 16, 40), size(args[2], 2, 4));
      this.lcds.push(o);
      return o;
    }
    if (cls === 'Adafruit_NeoPixel') {
      const o = new PixelObj(Math.max(0, Math.min(300, Number(args[0] ?? 8))));
      if (args[1] !== undefined) o.pin = this.pin(Number(args[1]));
      if (o.pin) this.state(o.pin).mode = 'OUTPUT';
      this.pixels.push(o);
      return o;
    }
    if (cls === 'Adafruit_SSD1306') {
      const o = new OledObj(Number(args[0] ?? 128), Number(args[1] ?? 64));
      this.oleds.push(o);
      return o;
    }
    const dev = makeDevice(this, cls, args);
    if (dev) return dev;
    this.fail(`${cls} objects are not available in the simulator.`);
  }

  /** Method call on a Servo, DHT or BME280 object. */
  obj(o: unknown, method: string, args: unknown[], tags: TypeTag[] = []): unknown {
    if (isDevice(o)) return callDevice(this, o, method, args);
    if (o instanceof OledObj) return this.oled(o, method, args, tags);
    if (o instanceof LcdObj) return this.lcd(o, method, args, tags);
    if (o instanceof PixelObj) return this.neo(o, method, args);
    if (o instanceof ServoObj) {
      switch (method) {
        case 'attach': {
          const id = this.pin(Number(args[0]));
          const pinDef = this.profile.board.pins.find((p) => p.id === id);
          if (pinDef && !pinDef.functions.includes('pwm')) this.note(`servo:${id}`, `${id} is not a PWM pin. The Servo library may still work on some boards, but a PWM pin is safer.`);
          o.pin = id;
          this.state(id).mode = 'OUTPUT';
          return 1;
        }
        case 'detach':
          o.pin = null;
          return undefined;
        case 'write': {
          const v = Number(args[0]);
          o.angle = v > 200 ? Math.round(((v - 544) / (2400 - 544)) * 180) : v;
          o.angle = Math.max(0, Math.min(180, Math.round(o.angle)));
          return undefined;
        }
        case 'writeMicroseconds':
          o.angle = Math.max(0, Math.min(180, Math.round(((Number(args[0]) - 544) / (2400 - 544)) * 180)));
          return undefined;
        case 'read':
          return o.angle;
        case 'attached':
          return o.pin ? 1 : 0;
      }
    }
    if (o instanceof DhtObj) {
      let env: { temp: number; hum: number } | null;
      if (this.io) {
        const r = o.pin ? this.io.dht(o.pin) : null;
        if (r === 'unpowered') this.note(`dhtpow:${o.pin}`, 'The DHT22 has no power: connect its VCC to 5V or 3V3 and its GND to GND.');
        env = r === 'unpowered' ? null : r;
      } else {
        const part = o.pin ? this.onPin(o.pin).find((x) => x.part.def.id === 'dht22') : undefined;
        env = part ? this.env.get(part.part.uid) ?? { temp: 22.5, hum: 45, pressure: 101325 } : null;
      }
      switch (method) {
        case 'begin':
          o.started = true;
          return undefined;
        case 'readTemperature':
          if (!env) {
            this.note(`dht:${o.pin}`, `No DHT22 is wired to ${o.pin ?? 'that pin'}: readings are NaN ("not a number").`);
            return NaN;
          }
          return args[0] ? env.temp * 1.8 + 32 : env.temp;
        case 'readHumidity':
          return env ? env.hum : NaN;
        case 'computeHeatIndex':
          return Number(args[0]);
      }
    }
    if (o instanceof BmeObj) {
      switch (method) {
        case 'begin': {
          o.address = args.length ? Number(args[0]) : 0x77;
          const dev = this.i2cEnv(o.address);
          o.found = Boolean(dev);
          if (!dev) this.note(`bme:${o.address}`, `bme.begin(0x${o.address.toString(16)}) found no BME280 at that address. Check the wiring and the address (0x76 or 0x77).`);
          return o.found ? 1 : 0;
        }
        case 'readTemperature':
        case 'readHumidity':
        case 'readPressure':
        case 'readAltitude': {
          const env = this.i2cEnv(o.address);
          if (!env) return NaN;
          if (method === 'readTemperature') return env.temp;
          if (method === 'readHumidity') return env.hum;
          if (method === 'readPressure') return env.pressure;
          const sea = Number(args[0] ?? 1013.25);
          return 44330 * (1 - Math.pow(env.pressure / 100 / sea, 0.1903));
        }
      }
    }
    this.fail(`.${method}() is not available here in the simulator.`);
  }

  /** A library call that takes time (a stepper turning, a sensor measuring). */
  *objWait(o: unknown, method: string, args: unknown[]): Generator<number, unknown, unknown> {
    if (!isDevice(o)) return this.obj(o, method, args);
    return yield* waitDevice(this, o, method, args);
  }

  /** A field of a library struct, like a.acceleration.x. */
  field(o: unknown, prop: string): unknown {
    return deviceField(o, prop);
  }

  /** Environment of the I2C device at this address, from the circuit (Studio) or the wiring. */
  i2cEnv(address: number): { temp: number; hum: number; pressure: number } | null {
    if (this.io) return this.io.i2c(address);
    const dev = this.i2cDevice(address);
    return dev ? this.env.get(dev.uid) ?? { temp: 21.8, hum: 48, pressure: 101325 } : null;
  }

  /** Any device answering at an I2C address. */
  i2cAny(address: number): boolean {
    if (this.io) return this.io.i2cPresent(address);
    return Boolean(this.i2cDevice(address));
  }

  private oled(o: OledObj, method: string, args: unknown[], tags: TypeTag[]): unknown {
    const n = (i: number, d = 0) => (args[i] === undefined ? d : Number(args[i]));
    switch (method) {
      case 'begin': {
        o.address = n(1, 0x3c);
        o.started = this.i2cAny(o.address);
        if (!o.started) this.note(`oled:${o.address}`, `display.begin() found no OLED at 0x${o.address.toString(16)}. Check VCC, GND, SDA and SCL (and the address: 0x3C or 0x3D).`);
        return o.started ? 1 : 0;
      }
      case 'clearDisplay':
        o.pending = [];
        return undefined;
      case 'display':
        o.shown = [...o.pending];
        return undefined;
      case 'setTextSize':
        o.size = Math.max(1, Math.round(n(0, 1)));
        return undefined;
      case 'setTextColor':
        o.color = n(0, 1);
        return undefined;
      case 'setCursor':
        o.cx = n(0);
        o.cy = n(1);
        return undefined;
      case 'print':
      case 'println': {
        let text = args.length ? this.str(args[0], tags[0] ?? 'i', args[1] as number | undefined) : '';
        if (method === 'println') text += '\n';
        const lines = text.split('\n');
        lines.forEach((line, i) => {
          if (line) {
            this.draw(o, { k: 'text', x: o.cx, y: o.cy, size: o.size, color: o.color, text: line });
            o.cx += line.length * 6 * o.size;
          }
          if (i < lines.length - 1) {
            o.cx = 0;
            o.cy += 8 * o.size;
          }
        });
        if (o.pending.length > 400) o.pending = o.pending.slice(-400);
        return text.length;
      }
      case 'drawPixel':
        this.draw(o, { k: 'pixel', x: n(0), y: n(1), color: n(2, 1) });
        return undefined;
      case 'drawLine':
        this.draw(o, { k: 'line', x0: n(0), y0: n(1), x1: n(2), y1: n(3), color: n(4, 1) });
        return undefined;
      case 'drawFastHLine':
        this.draw(o, { k: 'line', x0: n(0), y0: n(1), x1: n(0) + n(2), y1: n(1), color: n(3, 1) });
        return undefined;
      case 'drawFastVLine':
        this.draw(o, { k: 'line', x0: n(0), y0: n(1), x1: n(0), y1: n(1) + n(2), color: n(3, 1) });
        return undefined;
      case 'drawRect':
      case 'fillRect':
        this.draw(o, { k: 'rect', x: n(0), y: n(1), w: n(2), h: n(3), color: n(4, 1), fill: method === 'fillRect' });
        return undefined;
      case 'drawCircle':
      case 'fillCircle':
        this.draw(o, { k: 'circle', x: n(0), y: n(1), r: n(2), color: n(3, 1), fill: method === 'fillCircle' });
        return undefined;
      case 'width':
        return o.w;
      case 'height':
        return o.h;
      case 'invertDisplay':
      case 'dim':
      case 'cp437':
      case 'setTextWrap':
      case 'setRotation':
        return undefined;
      default:
        this.fail(`display.${method}() is not available in the simulator.`);
    }
  }

  private lcd(o: LcdObj, method: string, args: unknown[], tags: TypeTag[]): unknown {
    const n = (i: number, d = 0) => (args[i] === undefined ? d : Number(args[i]));
    switch (method) {
      case 'init':
      case 'begin':
        o.started = this.i2cAny(o.address);
        if (!o.started) this.note(`lcd:${o.address}`, `lcd.init() found no LCD at 0x${o.address.toString(16)}. Check VCC (5 V), GND, SDA and SCL, and try address 0x27 or 0x3F.`);
        o.rows = o.rows.map(() => ' '.repeat(o.cols));
        o.col = o.row = 0;
        return undefined;
      case 'backlight':
        o.backlight = true;
        return undefined;
      case 'noBacklight':
        o.backlight = false;
        return undefined;
      case 'clear':
        o.rows = o.rows.map(() => ' '.repeat(o.cols));
        o.col = o.row = 0;
        return undefined;
      case 'home':
        o.col = o.row = 0;
        return undefined;
      case 'setCursor':
        o.col = Math.max(0, Math.min(o.cols - 1, n(0)));
        o.row = Math.max(0, Math.min(o.nrows - 1, n(1)));
        return undefined;
      case 'print':
      case 'write': {
        const text = method === 'write' && tags[0] !== 's' ? String.fromCharCode(n(0)) : args.length ? this.str(args[0], tags[0] ?? 'i', args[1] as number | undefined) : '';
        for (const ch of text) {
          if (o.col >= o.cols) break; // the HD44780 keeps writing off-screen; nothing more shows
          const r = o.rows[o.row];
          o.rows[o.row] = r.slice(0, o.col) + ch + r.slice(o.col + 1);
          o.col++;
        }
        return text.length;
      }
      case 'println':
        this.note('lcdprintln', 'lcd.println() prints two odd characters on a real LCD: use lcd.print() and lcd.setCursor() instead.');
        return this.lcd(o, 'print', args, tags);
      case 'display':
      case 'noDisplay':
      case 'cursor':
      case 'noCursor':
      case 'blink':
      case 'noBlink':
        return undefined;
      default:
        this.fail(`lcd.${method}() is not available in the simulator.`);
    }
  }

  private neo(o: PixelObj, method: string, args: unknown[]): unknown {
    const n = (i: number, d = 0) => (args[i] === undefined ? d : Number(args[i]));
    const pack = (r: number, g: number, b: number) => ((Math.max(0, Math.min(255, r)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, b))) >>> 0;
    switch (method) {
      case 'begin':
        return undefined;
      case 'setPin':
        o.pin = this.pin(n(0));
        return undefined;
      case 'Color':
        return pack(n(0), n(1), n(2));
      case 'ColorHSV': {
        const h = (n(0) % 65536) / 65536;
        const sat = n(1, 255) / 255;
        const val = n(2, 255) / 255;
        const f = (k: number) => {
          const x = (k + h * 6) % 6;
          return val - val * sat * Math.max(0, Math.min(1, Math.min(x, 4 - x)));
        };
        return pack(Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255));
      }
      case 'setPixelColor': {
        const i = n(0);
        if (i < 0 || i >= o.count) return undefined;
        o.pending[i] = args.length >= 4 ? pack(n(1), n(2), n(3)) : n(1) >>> 0;
        return undefined;
      }
      case 'getPixelColor':
        return o.pending[n(0)] ?? 0;
      case 'fill': {
        const c = n(0) >>> 0;
        const first = n(1);
        const count = args.length > 2 ? n(2) : o.count - first;
        for (let i = first; i < Math.min(o.count, first + count); i++) o.pending[i] = c;
        return undefined;
      }
      case 'clear':
        o.pending.fill(0);
        return undefined;
      case 'setBrightness':
        o.brightness = Math.max(0, Math.min(255, n(0)));
        return undefined;
      case 'show':
        o.shown = [...o.pending];
        return undefined;
      case 'numPixels':
        return o.count;
      default:
        this.fail(`strip.${method}() is not available in the simulator.`);
    }
  }

  /** pulseIn(): waits for the pulse and returns its length in µs (HC-SR04 echo), or 0 on timeout. */
  *pulseIn(n: number, _level: number, timeoutUs = 1000000): Generator<number, number, unknown> {
    const id = this.pin(n);
    const cm = this.io ? this.io.echo(id) : null;
    if (cm === null) {
      this.note(`pulse:${id}`, `pulseIn() on ${id} got no pulse: is an HC-SR04 ECHO wired there, and powered from 5V?`);
      yield timeoutUs / 1000;
      return 0;
    }
    const us = Math.round(cm * 58.3);
    yield us / 1000;
    return us;
  }

  i2cDevice(address: number): PlacedPart | undefined {
    return this.parts.find((p) => p.def.i2c && (p.props.i2cAddress ?? p.def.i2c.addresses[0]) === address && this.wiring.some((w) => w.part === p.uid && w.partPin === 'sda'));
  }

  private wireTarget = 0;
  private wireTx: number[] = [];
  private wireRx: number[] = [];
  /** Register pointer of each I2C chip, as set by the first byte written to it. */
  private regPtr = new Map<number, number>();

  wire(port: string, method: string, args: unknown[]): unknown {
    switch (method) {
      case 'begin':
      case 'setSDA':
      case 'setSCL':
      case 'setClock':
      case 'setPins':
        return undefined;
      case 'beginTransmission':
        this.wireTarget = Number(args[0]);
        this.wireTx = [];
        return undefined;
      case 'write': {
        const v = args[0];
        const bytes = typeof v === 'string' ? encode(v) : Array.isArray(v) ? v.slice(0, Math.max(0, Number(args[1]))) : [Number(v)];
        // the Wire library sends at most 32 bytes at once
        const fit = bytes.slice(0, Math.max(0, 32 - this.wireTx.length));
        for (const b of fit) this.wireTx.push(b & 255);
        return fit.length;
      }
      case 'endTransmission': {
        if (!this.i2cAny(this.wireTarget)) return 2;
        const regs = this.io?.i2cRegs?.(this.wireTarget);
        if (regs && this.wireTx.length) {
          const reg = this.wireTx[0];
          if (this.wireTx.length > 1) regs.write(reg, this.wireTx.slice(1));
          this.regPtr.set(this.wireTarget, (reg + this.wireTx.length - 1) & 255);
        }
        this.wireTx = [];
        return 0;
      }
      case 'requestFrom': {
        const address = Number(args[0]);
        const count = Math.max(0, Math.min(32, Number(args[1] ?? 0)));
        if (!this.i2cAny(address)) {
          this.wireRx = [];
          return 0;
        }
        const regs = this.io?.i2cRegs?.(address);
        const ptr = this.regPtr.get(address) ?? 0;
        this.wireRx = regs ? regs.read(ptr, count) : new Array(count).fill(255);
        this.regPtr.set(address, (ptr + count) & 255);
        return count;
      }
      case 'available':
        return this.wireRx.length;
      case 'read':
        return this.wireRx.length ? this.wireRx.shift()! : -1;
      default:
        this.fail(`${port}.${method}() is not available in the simulator.`);
    }
  }

  /** What each part shows right now, for the UI. */
  partState(part: PlacedPart): { level?: number; angle?: number; on?: boolean; tone?: number } {
    const pinOf = (pp: string) => this.wiring.find((w) => w.part === part.uid && w.partPin === pp)?.pin;
    switch (part.def.id) {
      case 'led': {
        const a = pinOf('anode');
        const c = pinOf('cathode');
        if (!a || !c) return { level: 0 };
        return { level: this.level(a) };
      }
      case 'buzzer': {
        const p = pinOf('signal');
        const s = p ? this.pins.get(p) : undefined;
        if (!s || s.mode !== 'OUTPUT') return { on: false, tone: 0 };
        return { on: Boolean(s.tone || s.value), tone: s.tone || (s.value ? 2300 : 0) };
      }
      case 'servo': {
        const p = pinOf('signal');
        const s = this.servos.find((x) => x.pin && x.pin === p);
        return { angle: s ? s.angle : undefined };
      }
      case 'relay': {
        const p = pinOf('in');
        const s = p ? this.pins.get(p) : undefined;
        return { on: Boolean(s && s.mode === 'OUTPUT' && s.value === 0) };
      }
      default:
        return {};
    }
  }
}
