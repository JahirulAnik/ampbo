// Simulated Arduino libraries for the bigger parts: Keypad, Stepper, TM1637Display, LedControl,
// RTClib (DS3231), HX711, OneWire + DallasTemperature, Adafruit_MPU6050 and MPU6050_light.
// Each object keeps the state the real library keeps; readings come from the circuit through PinIO.
import type { Runtime } from './runtime';

/** Register access to an I2C chip, for sketches that use Wire directly. */
export interface I2CRegs {
  read(reg: number, n: number): number[];
  write(reg: number, data: number[]): void;
}

/** What an MPU6050 measures: acceleration in g, turning speed in °/s, temperature in °C. */
export interface Motion {
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  temp: number;
}

/** A DS3231's clock: seconds since 1970, read as wall-clock time (no time zones). */
export interface RtcClock {
  get(): number;
  set(t: number): void;
  temp: number;
}

abstract class Dev {
  readonly dev = true;
  abstract readonly cls: string;
}

export class KeypadObj extends Dev {
  readonly cls = 'Keypad';
  held = 0;
  changed = false;
  constructor(
    public keys: number[],
    public rows: string[],
    public cols: string[],
    public nrows: number,
    public ncols: number,
  ) {
    super();
  }
}

export class StepperObj extends Dev {
  readonly cls = 'Stepper';
  rpm = 0;
  stepNumber = 0;
  constructor(
    public steps: number,
    public pins: number[],
  ) {
    super();
  }
}

export class TmObj extends Dev {
  readonly cls = 'TM1637Display';
  /** Brightness 0–7 and on/off, as setBrightness() sends it. The display starts dark. */
  brightness = 0;
  on = false;
  segs = [0, 0, 0, 0];
  constructor(
    public clk: string | null,
    public dio: string | null,
  ) {
    super();
  }
}

export class MatrixObj extends Dev {
  readonly cls = 'LedControl';
  /** Per chip in the chain: off (the MAX7219 starts switched off), brightness 0–15 and 8 row bytes. */
  chips: { shutdown: boolean; intensity: number; rows: number[] }[];
  constructor(
    public din: string | null,
    public clk: string | null,
    public cs: string | null,
    count: number,
  ) {
    super();
    this.chips = Array.from({ length: Math.max(1, Math.min(8, count)) }, () => ({ shutdown: true, intensity: 0, rows: new Array(8).fill(0) }));
  }
}

export class RtcObj extends Dev {
  readonly cls = 'RTC_DS3231';
}

export class DateTimeObj extends Dev {
  readonly cls = 'DateTime';
  constructor(public t: number) {
    super();
  }
}

export class Hx711Obj extends Dev {
  readonly cls = 'HX711';
  dout: string | null = null;
  sck: string | null = null;
  offset = 0;
  scale = 1;
  gain = 128;
}

export class OneWireObj extends Dev {
  readonly cls = 'OneWire';
  constructor(public pin: string | null) {
    super();
  }
}

export class DallasObj extends Dev {
  readonly cls = 'DallasTemperature';
  /** A DS18B20 reads 85 °C until the first conversion. */
  last = 85;
  wait = true;
  constructor(public pin: string | null) {
    super();
  }
}

export class VecObj extends Dev {
  readonly cls = 'sensors_vec_t';
  x = 0;
  y = 0;
  z = 0;
}

export class EventObj extends Dev {
  readonly cls = 'sensors_event_t';
  acceleration = new VecObj();
  gyro = new VecObj();
  temperature = 0;
}

export class MpuObj extends Dev {
  readonly cls = 'Adafruit_MPU6050';
  address = 0x68;
  accRange = 0;
  gyroRange = 0;
  band = 0;
}

export class MpuLightObj extends Dev {
  readonly cls = 'MPU6050';
  address = 0x68;
  accOff = [0, 0, 0];
  gyroOff = [0, 0, 0];
  angle = [0, 0, 0];
  accAngle = [0, 0];
  acc = [0, 0, 1];
  gyro = [0, 0, 0];
  temp = 0;
  last = -1;
}

export const isDevice = (o: unknown): o is Dev => o instanceof Dev;

/** Digit patterns 0–F of a 7-segment display (bit 0 = segment a ... bit 6 = g). */
export const DIGITS = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71];
const MINUS = 0x40;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** HX711 counts for an empty 5 kg load cell, and counts per gram. */
export const HX_ZERO = 84000;
export const HX_PER_GRAM = 420;
const G = 9.80665;

/** Wall-clock seconds now, as a DS3231 would count them if it had been set to this computer's time. */
export const localNow = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 1000);

function dateFrom(args: unknown[]): number {
  if (!args.length) return Date.UTC(2000, 0, 1) / 1000;
  if (args.length === 1) return Number(args[0]) >>> 0;
  if (typeof args[0] === 'string') {
    // DateTime(F(__DATE__), F(__TIME__)): "Dec 20 2026", "14:05:09"
    const [mon, day, year] = String(args[0]).trim().split(/\s+/);
    const [h, mi, s] = String(args[1] ?? '0:0:0').split(':').map(Number);
    return Date.UTC(Number(year), Math.max(0, MONTHS.indexOf(mon)), Number(day), h || 0, mi || 0, s || 0) / 1000;
  }
  const n = (i: number) => Number(args[i] ?? 0);
  const y = n(0) < 100 ? 2000 + n(0) : n(0);
  return Date.UTC(y, n(1) - 1, n(2), n(3), n(4), n(5)) / 1000;
}

/** A new library object, or undefined when the class is not one of these. */
export function makeDevice(rt: Runtime, cls: string, args: unknown[]): Dev | undefined {
  const pinOrNull = (v: unknown) => (v === undefined ? null : rt.pin(Number(v)));
  switch (cls) {
    case 'Keypad': {
      const [map, rowPins, colPins, nr, nc] = args as [unknown[], number[], number[], number, number];
      if (!Array.isArray(map) || !Array.isArray(rowPins) || !Array.isArray(colPins)) rt.fail('Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS) needs the keys and two lists of pins.');
      const keys = (map as unknown[]).flat() as number[];
      const rows = rowPins.slice(0, nr).map((n) => rt.pin(Number(n)));
      const cols = colPins.slice(0, nc).map((n) => rt.pin(Number(n)));
      // the library pulls the row pins up and drives one column at a time while it scans
      rows.forEach((id) => (rt.state(id).mode = 'INPUT_PULLUP'));
      const o = new KeypadObj(keys, rows, cols, Number(nr), Number(nc));
      rt.devs.push(o);
      return o;
    }
    case 'Stepper': {
      const pins = args.slice(1).map(Number);
      if (pins.length !== 2 && pins.length !== 4) rt.fail('Stepper(steps, pin1, pin2, pin3, pin4) needs the steps per turn and 2 or 4 pins.');
      for (const n of pins) rt.pinMode(n, 1);
      const o = new StepperObj(Number(args[0]) || 2048, pins);
      rt.devs.push(o);
      return o;
    }
    case 'TM1637Display': {
      const o = new TmObj(pinOrNull(args[0]), pinOrNull(args[1]));
      rt.devs.push(o);
      return o;
    }
    case 'LedControl': {
      const o = new MatrixObj(pinOrNull(args[0]), pinOrNull(args[1]), pinOrNull(args[2]), Math.max(1, Math.min(8, Math.trunc(Number(args[3] ?? 1)) || 1)));
      for (const id of [o.din, o.clk, o.cs]) if (id) rt.state(id).mode = 'OUTPUT';
      rt.devs.push(o);
      return o;
    }
    case 'RTC_DS3231':
      return new RtcObj();
    case 'DateTime':
      return new DateTimeObj(dateFrom(args));
    case 'HX711':
      return new Hx711Obj();
    case 'OneWire':
      return new OneWireObj(pinOrNull(args[0]));
    case 'DallasTemperature': {
      if (!(args[0] instanceof OneWireObj)) rt.fail('DallasTemperature needs the OneWire bus: DallasTemperature sensors(&oneWire);');
      return new DallasObj((args[0] as OneWireObj).pin);
    }
    case 'sensors_event_t':
      return new EventObj();
    case 'sensors_vec_t':
      return new VecObj();
    case 'Adafruit_MPU6050':
      return new MpuObj();
    case 'MPU6050':
      return new MpuLightObj();
  }
  return undefined;
}

/** A struct field, like a.acceleration.x. */
export function deviceField(o: unknown, prop: string): unknown {
  return (o as Record<string, unknown>)[prop];
}

function showNumber(o: TmObj, num: number, base: number, dots: number, leadingZero: boolean, length: number, pos: number) {
  // the same digits TM1637Display::showNumberBaseEx() makes; the display has 4
  length = Math.max(0, Math.min(4, Math.trunc(length) || 0));
  if (!length) return;
  let negative = num < 0;
  let n = Math.abs(Math.trunc(num));
  const digits = new Array(length).fill(0);
  if (n === 0 && !leadingZero) digits[length - 1] = DIGITS[0];
  else {
    for (let i = length - 1; i >= 0; i--) {
      const d = n % base;
      digits[i] = d === 0 && n === 0 && !leadingZero ? 0 : DIGITS[d];
      if (d === 0 && n === 0 && negative) {
        digits[i] = MINUS;
        negative = false;
      }
      n = Math.floor(n / base);
    }
  }
  for (let i = 0; i < length; i++) {
    digits[i] |= dots & 0x80;
    dots = (dots << 1) & 0xff;
  }
  digits.forEach((d, i) => {
    if (pos + i < 4) o.segs[pos + i] = d & 0xff;
  });
}

function stepMotor(rt: Runtime, o: StepperObj, step: number) {
  const four = [
    [1, 0, 1, 0],
    [0, 1, 1, 0],
    [0, 1, 0, 1],
    [1, 0, 0, 1],
  ];
  const two = [
    [0, 1],
    [1, 1],
    [1, 0],
    [0, 0],
  ];
  const pattern = o.pins.length === 4 ? four[step % 4] : two[step % 4];
  o.pins.forEach((p, i) => rt.digitalWrite(p, pattern[i]));
}

/** Readings an MPU6050 at this address gives, or null when none answers. */
function motionOf(rt: Runtime, address: number, what: string): Motion | null {
  if (!rt.io) return { ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0, temp: 24 };
  const m = rt.io.motion?.(address) ?? null;
  if (!m) rt.note(`mpu:${address}`, `${what} found no MPU6050 at 0x${address.toString(16)}. Check VCC, GND, SDA and SCL (and AD0: GND = 0x68, VCC = 0x69).`);
  return m;
}

function clockOf(rt: Runtime): RtcClock | null {
  if (!rt.io) {
    const base = localNow() - Math.floor(rt.now / 1000);
    return { get: () => base + Math.floor(rt.now / 1000), set: () => undefined, temp: 23 };
  }
  return rt.io.rtc?.() ?? null;
}

function hxRaw(rt: Runtime, o: Hx711Obj): number | null {
  if (!o.dout || !o.sck) {
    rt.note('hxbegin', 'Call scale.begin(DT_PIN, SCK_PIN) before reading the HX711.');
    return null;
  }
  const grams = rt.io ? (rt.io.hx711?.(o.dout, o.sck) ?? null) : 0;
  if (grams === null) {
    rt.note(`hx:${o.dout}`, `No HX711 answers on ${o.dout} and ${o.sck}: check DT, SCK, VCC and GND. A real board would wait here forever.`);
    return null;
  }
  return Math.round(HX_ZERO + grams * HX_PER_GRAM * (o.gain === 64 ? 0.5 : o.gain === 32 ? 0.25 : 1));
}

/** Calls that take time on a real board: a stepper moving, a sensor measuring. */
export function* waitDevice(rt: Runtime, o: Dev, m: string, args: unknown[]): Generator<number, unknown, unknown> {
  const n = (i: number, d = 0) => (args[i] === undefined ? d : Number(args[i]));
  if (o instanceof StepperObj && m === 'step') {
    const count = Math.trunc(n(0));
    // a 28BYJ-48 cannot follow more than about 1000 steps a second; the library still waits its delay
    const delay = o.rpm > 0 ? 60000 / o.steps / o.rpm : 1;
    for (let k = 0; k < Math.abs(count); k++) {
      if (count > 0) {
        o.stepNumber++;
        if (o.stepNumber >= o.steps) o.stepNumber = 0;
      } else {
        if (o.stepNumber === 0) o.stepNumber = o.steps;
        o.stepNumber--;
      }
      stepMotor(rt, o, o.stepNumber);
      yield delay;
    }
    return undefined;
  }
  if (o instanceof KeypadObj && m === 'waitForKey') {
    for (;;) {
      const k = callDevice(rt, o, 'getKey', []) as number;
      if (k) return k;
      yield 10;
    }
  }
  if (o instanceof DallasObj) {
    // requestTemperatures(): a 12-bit conversion takes 750 ms
    if (o.wait) yield 750;
    const t = o.pin && rt.io ? (rt.io.ds18b20?.(o.pin) ?? null) : o.pin ? 20 : null;
    o.last = t === null ? -127 : Math.round(t * 16) / 16;
    return undefined;
  }
  if (o instanceof Hx711Obj) {
    const times = Math.max(1, Math.trunc(n(0, m === 'tare' ? 10 : 1)));
    // the HX711 makes 10 readings a second
    yield (m === 'read' || m === 'wait_ready' ? 1 : times) * 100;
    const raw = hxRaw(rt, o);
    switch (m) {
      case 'read':
      case 'read_average':
        return raw ?? 0;
      case 'get_value':
        return raw === null ? 0 : raw - o.offset;
      case 'get_units':
        return raw === null ? 0 : (raw - o.offset) / (o.scale || 1);
      case 'tare':
        if (raw !== null) o.offset = raw;
        return undefined;
      case 'wait_ready':
        return undefined;
    }
  }
  if (o instanceof MpuLightObj) {
    // calcOffsets() averages readings for about a second while the sensor lies still
    yield 1000;
    callDevice(rt, o, 'update', []);
    const raw = motionOf(rt, o.address, 'mpu.calcOffsets()');
    if (raw) {
      if (m !== 'calcAccOffsets') o.gyroOff = [raw.gx, raw.gy, raw.gz];
      if (m !== 'calcGyroOffsets') o.accOff = [raw.ax, raw.ay, raw.az - 1];
      o.angle = [0, 0, 0];
    }
    return undefined;
  }
  return callDevice(rt, o, m, args);
}

/** A method call on one of these library objects. */
export function callDevice(rt: Runtime, o: Dev, m: string, args: unknown[]): unknown {
  const n = (i: number, d = 0) => (args[i] === undefined ? d : Number(args[i]));
  const nope = (what: string): never => rt.fail(`${what}.${m}() is not available in the simulator.`);

  if (o instanceof KeypadObj) {
    const pos = rt.io?.keypad?.(o.rows, o.cols) ?? null;
    const key = pos ? (o.keys[pos[0] * o.ncols + pos[1]] ?? 0) : 0;
    switch (m) {
      case 'getKey': {
        // a key counts once, when it goes down
        if (key === o.held) return 0;
        o.held = key;
        o.changed = true;
        return key;
      }
      case 'isPressed':
        return key && key === n(0) ? 1 : 0;
      case 'getState':
        return key ? 1 : 0;
      case 'keyStateChanged': {
        const c = o.changed || key !== o.held;
        o.changed = false;
        o.held = key;
        return c ? 1 : 0;
      }
      case 'numKeys':
        return o.keys.length;
      case 'setDebounceTime':
      case 'setHoldTime':
      case 'begin':
        return undefined;
      default:
        return nope('keypad');
    }
  }

  if (o instanceof StepperObj) {
    if (m === 'setSpeed') {
      o.rpm = Math.max(0, n(0));
      return undefined;
    }
    if (m === 'version') return 5;
    return nope('stepper');
  }

  if (o instanceof TmObj) {
    switch (m) {
      case 'setBrightness':
        o.brightness = n(0) & 7;
        o.on = args[1] === undefined ? true : Boolean(args[1]);
        return undefined;
      case 'setSegments': {
        const data = Array.isArray(args[0]) ? (args[0] as number[]) : [];
        const len = n(1, 4);
        const pos = n(2, 0);
        for (let i = 0; i < len && pos + i < 4; i++) o.segs[pos + i] = Number(data[i] ?? 0) & 0xff;
        return undefined;
      }
      case 'clear':
        o.segs = [0, 0, 0, 0];
        return undefined;
      case 'showNumberDec':
        showNumber(o, n(0), 10, 0, Boolean(args[1]), n(2, 4), n(3, 0));
        return undefined;
      case 'showNumberDecEx':
        showNumber(o, n(0), 10, n(1), Boolean(args[2]), n(3, 4), n(4, 0));
        return undefined;
      case 'showNumberHexEx':
        showNumber(o, n(0) & 0xffff, 16, n(1), Boolean(args[2]), n(3, 4), n(4, 0));
        return undefined;
      case 'encodeDigit':
        return DIGITS[n(0) & 15];
      default:
        return nope('display');
    }
  }

  if (o instanceof MatrixObj) {
    const chip = o.chips[n(0)];
    if (m === 'getDeviceCount') return o.chips.length;
    if (!chip) return undefined; // like the library, an address past the chain is ignored
    switch (m) {
      case 'shutdown':
        chip.shutdown = Boolean(args[1]);
        return undefined;
      case 'setIntensity':
        chip.intensity = Math.max(0, Math.min(15, n(1)));
        return undefined;
      case 'clearDisplay':
        chip.rows.fill(0);
        return undefined;
      case 'setLed': {
        const r = n(1);
        const c = n(2);
        if (r < 0 || r > 7 || c < 0 || c > 7) return undefined;
        const mask = 0x80 >> c;
        chip.rows[r] = args[3] ? chip.rows[r] | mask : chip.rows[r] & ~mask;
        return undefined;
      }
      case 'setRow':
        if (n(1) >= 0 && n(1) < 8) chip.rows[n(1)] = n(2) & 0xff;
        return undefined;
      case 'setColumn': {
        const c = n(1);
        if (c < 0 || c > 7) return undefined;
        const mask = 0x80 >> c;
        for (let r = 0; r < 8; r++) chip.rows[r] = (n(2) >> (7 - r)) & 1 ? chip.rows[r] | mask : chip.rows[r] & ~mask;
        return undefined;
      }
      case 'setScanLimit':
        return undefined;
      case 'setDigit':
      case 'setChar':
        return rt.fail('lc.setDigit() and setChar() are for 7-segment displays; this module is an 8×8 matrix: use setLed(), setRow() or setColumn().');
      default:
        return nope('lc');
    }
  }

  if (o instanceof RtcObj) {
    const clock = clockOf(rt);
    switch (m) {
      case 'begin':
        if (!clock) rt.note('rtc', 'rtc.begin() found no DS3231 at 0x68. Check VCC, GND, SDA and SCL.');
        return clock ? 1 : 0;
      case 'now':
        return new DateTimeObj(clock ? clock.get() : Date.UTC(2000, 0, 1) / 1000);
      case 'adjust':
        if (args[0] instanceof DateTimeObj) clock?.set(args[0].t);
        return undefined;
      case 'lostPower':
        return 0;
      case 'getTemperature':
        return clock ? Math.round(clock.temp * 4) / 4 : 0;
      case 'disable32K':
      case 'enable32K':
      case 'writeSqwPinMode':
        return undefined;
      default:
        return nope('rtc');
    }
  }

  if (o instanceof DateTimeObj) {
    const d = new Date(o.t * 1000);
    switch (m) {
      case 'year':
        return d.getUTCFullYear();
      case 'month':
        return d.getUTCMonth() + 1;
      case 'day':
        return d.getUTCDate();
      case 'hour':
        return d.getUTCHours();
      case 'minute':
        return d.getUTCMinutes();
      case 'second':
        return d.getUTCSeconds();
      case 'dayOfTheWeek':
        return d.getUTCDay();
      case 'unixtime':
        return o.t >>> 0;
      case 'secondstime':
        return (o.t - 946684800) >>> 0;
      case 'twelveHour':
        return d.getUTCHours() % 12 || 12;
      case 'isPM':
        return d.getUTCHours() >= 12 ? 1 : 0;
      default:
        return nope('DateTime');
    }
  }

  if (o instanceof Hx711Obj) {
    switch (m) {
      case 'begin':
        o.dout = rt.pin(n(0));
        o.sck = rt.pin(n(1));
        rt.state(o.sck).mode = 'OUTPUT';
        o.gain = n(2, 128);
        return undefined;
      case 'is_ready':
        return o.dout && o.sck && (!rt.io || rt.io.hx711?.(o.dout, o.sck) !== null) ? 1 : 0;
      case 'set_scale':
        o.scale = args.length ? Number(args[0]) : 1;
        return undefined;
      case 'get_scale':
        return o.scale;
      case 'set_offset':
        o.offset = n(0);
        return undefined;
      case 'get_offset':
        return o.offset;
      case 'set_gain':
        o.gain = n(0, 128);
        return undefined;
      case 'get_gain':
        return o.gain;
      case 'power_down':
      case 'power_up':
        return undefined;
      default:
        return nope('scale');
    }
  }

  if (o instanceof OneWireObj) return nope('oneWire');

  if (o instanceof DallasObj) {
    const present = () => (o.pin ? (rt.io ? (rt.io.ds18b20?.(o.pin) ?? null) !== null : true) : false);
    switch (m) {
      case 'begin':
      case 'setResolution':
        return undefined;
      case 'getDeviceCount':
        return present() ? 1 : 0;
      case 'setWaitForConversion':
        o.wait = Boolean(args[0]);
        return undefined;
      case 'isConversionComplete':
        return 1;
      case 'getResolution':
        return 12;
      case 'getTempCByIndex':
      case 'getTempFByIndex': {
        const ok = n(0) === 0 && present();
        if (!ok) rt.note(`ds18:${o.pin}`, `No DS18B20 answers on ${o.pin ?? 'that pin'}: the reading is -127 (DEVICE_DISCONNECTED_C). Check DQ, VCC and GND.`);
        const c = ok ? o.last : -127;
        if (m === 'getTempCByIndex') return c;
        return c === -127 ? -196.6 : c * 1.8 + 32;
      }
      default:
        return nope('sensors');
    }
  }

  if (o instanceof MpuObj) {
    switch (m) {
      case 'begin': {
        o.address = n(0, 0x68);
        return motionOf(rt, o.address, 'mpu.begin()') ? 1 : 0;
      }
      case 'setAccelerometerRange':
        o.accRange = n(0) & 3;
        return undefined;
      case 'setGyroRange':
        o.gyroRange = n(0) & 3;
        return undefined;
      case 'setFilterBandwidth':
        o.band = n(0);
        return undefined;
      case 'getAccelerometerRange':
        return o.accRange;
      case 'getGyroRange':
        return o.gyroRange;
      case 'getEvent': {
        const [a, g, t] = args as EventObj[];
        if (!(a instanceof EventObj) || !(g instanceof EventObj) || !(t instanceof EventObj)) rt.fail('mpu.getEvent(&a, &g, &temp) needs three sensors_event_t variables.');
        const mo = motionOf(rt, o.address, 'mpu.getEvent()');
        const accMax = 2 * 2 ** o.accRange;
        const gyroMax = 250 * 2 ** o.gyroRange;
        const clip = (v: number, max: number) => Math.max(-max, Math.min(max, v));
        a.acceleration.x = mo ? clip(mo.ax, accMax) * G : 0;
        a.acceleration.y = mo ? clip(mo.ay, accMax) * G : 0;
        a.acceleration.z = mo ? clip(mo.az, accMax) * G : 0;
        g.gyro.x = mo ? (clip(mo.gx, gyroMax) * Math.PI) / 180 : 0;
        g.gyro.y = mo ? (clip(mo.gy, gyroMax) * Math.PI) / 180 : 0;
        g.gyro.z = mo ? (clip(mo.gz, gyroMax) * Math.PI) / 180 : 0;
        t.temperature = mo ? mo.temp : 0;
        return mo ? 1 : 0;
      }
      default:
        return nope('mpu');
    }
  }

  if (o instanceof MpuLightObj) {
    switch (m) {
      case 'setAddress':
        o.address = n(0, 0x68);
        return undefined;
      case 'begin':
        // MPU6050_light returns 0 when the sensor answered
        return motionOf(rt, o.address, 'mpu.begin()') ? 0 : 2;
      case 'update': {
        const mo = motionOf(rt, o.address, 'mpu.update()');
        if (!mo) return undefined;
        const dt = o.last < 0 ? 0 : (rt.now - o.last) / 1000;
        o.last = rt.now;
        o.acc = [mo.ax - o.accOff[0], mo.ay - o.accOff[1], mo.az - o.accOff[2]];
        o.gyro = [mo.gx - o.gyroOff[0], mo.gy - o.gyroOff[1], mo.gz - o.gyroOff[2]];
        o.temp = mo.temp;
        const [ax, ay, az] = o.acc;
        const deg = 180 / Math.PI;
        const sgZ = az < 0 ? -1 : 1;
        o.accAngle = [Math.atan2(ay, sgZ * Math.hypot(az, ax)) * deg, -Math.atan2(ax, Math.hypot(az, ay)) * deg];
        // X and Y follow gravity; Z adds up the turning speed, as the library's filter does
        o.angle = [o.accAngle[0], o.accAngle[1], o.angle[2] + o.gyro[2] * dt];
        return undefined;
      }
      case 'getAngleX':
        return o.angle[0];
      case 'getAngleY':
        return o.angle[1];
      case 'getAngleZ':
        return o.angle[2];
      case 'getAccX':
        return o.acc[0];
      case 'getAccY':
        return o.acc[1];
      case 'getAccZ':
        return o.acc[2];
      case 'getGyroX':
        return o.gyro[0];
      case 'getGyroY':
        return o.gyro[1];
      case 'getGyroZ':
        return o.gyro[2];
      case 'getAccAngleX':
        return o.accAngle[0];
      case 'getAccAngleY':
        return o.accAngle[1];
      case 'getTemp':
        return o.temp;
      case 'setFilterGyroCoef':
      case 'setFilterAccCoef':
      case 'setGyroOffsets':
      case 'setAccOffsets':
        return undefined;
      default:
        return nope('mpu');
    }
  }

  return rt.fail(`.${m}() is not available here in the simulator.`);
}
