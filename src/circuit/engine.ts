// Runs a Studio project: the sketch on the virtual board and the circuit around it, frame by frame.
import type { Board } from '../engine';
import { Simulation, SimError } from '../sim';
import { memoryStore, type EepromStore } from '../sim/eeprom';
import type { PinIO } from '../sim/runtime';
import { localNow, MatrixObj, TmObj, type I2CRegs, type Motion } from '../sim/devices';
import { compDef, looks } from './library';
import { withBreadboards } from './breadboard';
import type { StudioProject, TermRef } from './project';
import { solveSettled, type BoardDrive, type PinDrive, type SolveResult } from './solver';

/** Sketch time a click stays down at least, so a loop that checks a button now and then still sees it. */
const MIN_HOLD_MS = 60;
/** How often pinMode() can make the circuit be worked out again within one step. */
const MODE_SOLVES = 20;

export class StudioEngine {
  sim: Simulation | null = null;
  result: SolveResult;
  /** The EEPROM of the board. It keeps its values between two runs of the sketch. */
  eepromStore: EepromStore = memoryStore();
  pressed = new Set<string>();
  /** Sketch time when each button or key went down, and the ones let go too soon to have been seen yet. */
  private pressedAt = new Map<string, number>();
  private letGo = new Set<string>();
  /** Something went down since the last step. */
  private newPress = false;
  /** LEDs (and BME280s) destroyed by too much current or voltage; cleared by resetDamage(). */
  burnt = new Set<string>();
  private relaysOn = new Set<string>();
  /** Rotary encoders: quarter clicks turned so far (they follow the "Turned" slider one quarter per step). */
  private phases = new Map<string, number>();
  /** 74HC595 chips: the shift register and the outputs (latch). */
  private chips = new Map<string, { shift: number; latch: number }>();
  /** Stepper motors: half-steps turned, the coil phase, and the step being made now (to spot a stall). */
  private steppers = new Map<string, { half: number; phase: number; groupT: number; groupD: number; stalled: boolean }>();
  /** MPU6050 registers, for sketches that read it with Wire. */
  private mpuRegs = new Map<string, Uint8Array>();
  /** DS3231: wall-clock seconds when the sketch started, and how far rtc.adjust() moved the clock. */
  private rtcStart = localNow();
  private rtcOffset = 0;
  /** Which board pins clock which chips and drive which steppers (rebuilt after every solve). */
  private watchers: Map<string, { chips: { id: string; role: 'shcp' | 'stcp' }[]; steppers: string[] }> | null = null;
  /** The pin modes the last solve knew (rt.modeChanges), and how often new ones made it solve again in this step. */
  private solvedModes = 0;
  private modeSolves = 0;

  constructor(
    public project: StudioProject,
    public board: Board,
  ) {
    this.result = this.solve();
  }

  /** Compiles and starts the sketch (the board is then powered). Returns an error or null. */
  start(code: string): { line: number; message: string } | null {
    this.chips.clear();
    this.mpuRegs.clear();
    this.rtcStart = localNow();
    try {
      this.sim = new Simulation(code, this.board, [], []);
    } catch (e) {
      this.sim = null;
      this.result = this.solve();
      return e instanceof SimError ? { line: e.line, message: e.message } : { line: 0, message: e instanceof Error ? e.message : String(e) };
    }
    this.sim.rt.io = this.io;
    this.sim.rt.eepromStore = this.eepromStore;
    this.result = this.solve();
    return null;
  }

  stop() {
    this.sim = null;
    this.chips.clear();
    this.result = this.solve();
  }

  get running() {
    return Boolean(this.sim && this.sim.status === 'running');
  }

  resetDamage() {
    this.burnt.clear();
    this.result = this.solve();
  }

  /** A button, knob or keypad key ("KEY1:12") goes down. */
  press(id: string) {
    this.pressed.add(id);
    this.letGo.delete(id);
    this.pressedAt.set(id, this.sim?.rt.now ?? 0);
    this.newPress = true;
  }

  /** It is let go. While the code runs, a quick click stays down until the code has run 60 ms with it, so it is never missed. */
  release(id: string) {
    if (this.running && (this.sim?.rt.now ?? 0) - (this.pressedAt.get(id) ?? 0) < MIN_HOLD_MS) this.letGo.add(id);
    else this.pressed.delete(id);
  }

  releaseAll() {
    for (const id of [...this.pressed]) this.release(id);
  }

  /** Advances the sketch by `ms` and re-solves the circuit. */
  step(ms: number) {
    this.modeSolves = 0;
    if (this.newPress) {
      // on a slow computer, or at a high speed, one step can be longer than a quick click: the code must see it in this step
      this.newPress = false;
      if (this.running) this.sim?.rt.irq.look(); // attachInterrupt() needs the level before the click too
      this.result = this.solve();
    }
    if (this.sim?.status === 'running') this.sim.advance(ms);
    for (const id of [...this.letGo]) {
      if (!this.running || (this.sim?.rt.now ?? 0) - (this.pressedAt.get(id) ?? 0) >= MIN_HOLD_MS) {
        this.pressed.delete(id);
        this.letGo.delete(id);
      }
    }
    // rotary encoders turn one quarter click per step towards their slider, so a sketch sees every edge
    for (const p of this.project.parts) {
      if (p.type !== 'encoder') continue;
      const target = Math.round(Number(p.props.pos)) * 4;
      const cur = this.phases.get(p.id) ?? target;
      this.phases.set(p.id, cur === target ? cur : cur + Math.sign(target - cur));
    }
    this.result = this.solve();
  }

  /** 74HC595 outputs for the solver: -1 while OE (pulled HIGH) switches them off. */
  private latches(): Map<string, number> {
    const out = new Map<string, number>();
    for (const p of this.project.parts) {
      if (p.type !== 'hc595') continue;
      const c = this.chips.get(p.id) ?? { shift: 0, latch: 0 };
      const oe = this.result ? this.result.termV({ part: p.id, term: 'oe' }) - this.result.termV({ part: p.id, term: 'gnd' }) : 0;
      const vcc = this.result ? this.result.termV({ part: p.id, term: 'vcc' }) - this.result.termV({ part: p.id, term: 'gnd' }) : 0;
      out.set(p.id, vcc > 1 && oe > vcc / 2 ? -1 : c.latch | (((c.shift >> 7) & 1) << 8));
    }
    return out;
  }

  /** Solves the circuit with the current pin states, part settings and buttons. */
  solve(): SolveResult {
    const pins = new Map<string, PinDrive>();
    const rt = this.sim?.rt;
    this.solvedModes = rt?.modeChanges ?? 0;
    if (rt) {
      for (const [id, s] of rt.pins) {
        if (id.startsWith('@')) continue;
        // tone() is a square wave: the pin is HIGH half the time.
        pins.set(id, { mode: s.mode, level: s.mode === 'OUTPUT' ? (s.tone ? 0.5 : s.pwm !== null ? s.pwm / 255 : s.value) : 0 });
      }
    }
    const drive: BoardDrive = { powered: Boolean(this.sim), pins };
    const res = solveSettled({
      project: this.project,
      board: this.board,
      drive,
      pressed: this.pressed,
      burnt: this.burnt,
      relaysOn: this.relaysOn,
      guess: this.result?.voltages,
      phases: this.phases,
      latches: this.latches(),
    });
    this.relaysOn = res.relaysOn;
    this.watchers = null;
    // Too much current destroys LEDs; too much voltage destroys a BME280.
    let changed = false;
    for (const p of this.project.parts) {
      if (res.parts[p.id]?.overcurrent && !this.burnt.has(p.id)) {
        this.burnt.add(p.id);
        changed = true;
      }
    }
    return changed ? this.solveAgain(drive) : res;
  }

  private solveAgain(drive: BoardDrive): SolveResult {
    const res = solveSettled({ project: this.project, board: this.board, drive, pressed: this.pressed, burnt: this.burnt, relaysOn: this.relaysOn, phases: this.phases, latches: this.latches() });
    this.relaysOn = res.relaysOn;
    this.watchers = null;
    return res;
  }

  /** Board pins on the same net as a part terminal. */
  private sameNet(a: TermRef, b: TermRef): boolean {
    const na = this.result.netOf(a);
    return na >= 0 && na === this.result.netOf(b);
  }

  /** What the running sketch sees when it reads pins and sensors. */
  io: PinIO = {
    read: (pinId) => {
      // pinMode(2, INPUT_PULLUP) pulls the pin up at once, and the sketch may read it right after that
      if (this.sim && this.sim.rt.modeChanges !== this.solvedModes && this.modeSolves++ < MODE_SOLVES) this.result = this.solve();
      return this.result.pins[pinId] ?? { v: 0, floating: true };
    },
    dht: (pinId) => {
      const part = this.project.parts.find((p) => p.type === 'dht22' && this.sameNet({ part: p.id, term: 'data' }, { pin: pinId }));
      if (!part) return null;
      if (!this.result.parts[part.id]?.powered) return 'unpowered';
      return { temp: Number(part.props.temp), hum: Number(part.props.hum) };
    },
    i2cPresent: (address) => {
      if (this.io.i2c(address)) return true;
      return Boolean(this.oledPart(address) || this.i2cPart('lcd1602', address) || this.i2cPart('mpu6050', address) || this.i2cPart('ds3231', address));
    },
    written: (pin, value, prev) => this.written(pin, value, prev),
    keypad: (rows, cols) => {
      const netOfPin = (id: string) => this.result.netOf({ pin: id });
      for (const p of this.project.parts) {
        if (p.type !== 'keypad') continue;
        for (const k of this.pressed) {
          const m = k.startsWith(`${p.id}:`) ? /^(\d)(\d)$/.exec(k.slice(p.id.length + 1)) : null;
          if (!m) continue;
          const rn = this.result.netOf({ part: p.id, term: `r${Number(m[1]) + 1}` });
          const cn = this.result.netOf({ part: p.id, term: `c${Number(m[2]) + 1}` });
          const i = rows.findIndex((r) => netOfPin(r) === rn);
          const j = cols.findIndex((c) => netOfPin(c) === cn);
          if (i >= 0 && j >= 0) return [i, j];
          // rows and columns swapped in the wiring: the code still sees one key
          const i2 = rows.findIndex((r) => netOfPin(r) === cn);
          const j2 = cols.findIndex((c) => netOfPin(c) === rn);
          if (i2 >= 0 && j2 >= 0) return [i2, j2];
        }
      }
      return null;
    },
    motion: (address) => {
      const p = this.i2cPart('mpu6050', address);
      return p ? this.motionOf(p) : null;
    },
    rtc: () => {
      const p = this.i2cPart('ds3231', 0x68);
      if (!p) return null;
      const secs = () => Math.floor((this.sim?.rt.now ?? 0) / 1000);
      return { get: () => this.rtcStart + secs() + this.rtcOffset, set: (t: number) => (this.rtcOffset = t - this.rtcStart - secs()), temp: Number(p.props.temp) };
    },
    i2cRegs: (address) => this.i2cRegs(address),
    ds18b20: (pinId) => {
      const p = this.project.parts.find((x) => x.type === 'ds18b20' && this.sameNet({ part: x.id, term: 'dq' }, { pin: pinId }));
      return p && this.result.parts[p.id]?.powered ? Number(p.props.temp) : null;
    },
    hx711: (dt, sck) => {
      const p = this.project.parts.find((x) => x.type === 'hx711' && this.sameNet({ part: x.id, term: 'dt' }, { pin: dt }) && this.sameNet({ part: x.id, term: 'sck' }, { pin: sck }));
      return p && this.result.parts[p.id]?.powered ? Number(p.props.grams) : null;
    },
    echo: (pinId) => {
      const part = this.project.parts.find((p) => p.type === 'hcsr04' && this.sameNet({ part: p.id, term: 'echo' }, { pin: pinId }));
      if (!part || !this.result.parts[part.id]?.powered) return null;
      const trigged = this.board.pins.some((pin) => this.sameNet({ part: part.id, term: 'trig' }, { pin: pin.id }));
      return trigged ? Number(part.props.cm) : null;
    },
    i2c: (address) => {
      const sdaPins = this.board.pins.filter((p) => p.functions.some((f) => /^i2c\d?-sda$/.test(f)));
      for (const part of this.project.parts) {
        if (part.type !== 'bme280' || Number(part.props.address) !== address || this.burnt.has(part.id)) continue;
        const onBus = sdaPins.some((pin) => this.sameNet({ part: part.id, term: 'sda' }, { pin: pin.id }));
        if (onBus && this.result.parts[part.id]?.powered) return { temp: Number(part.props.temp), hum: Number(part.props.hum), pressure: Number(part.props.pressure) * 100 };
      }
      return null;
    },
  };

  /** A powered part of this type on the board's I2C bus at this address. */
  i2cPart(type: string, address: number) {
    const sdaPins = this.board.pins.filter((p) => p.functions.some((f) => /^i2c\d?-sda$/.test(f)));
    return this.project.parts.find(
      (p) => p.type === type && this.addressOf(p) === address && this.result.parts[p.id]?.powered && sdaPins.some((pin) => this.sameNet({ part: p.id, term: 'sda' }, { pin: pin.id })),
    );
  }

  /** I2C address of a part: its setting, or for an MPU6050 its AD0 pin (VCC = 0x69). */
  private addressOf(p: StudioProject['parts'][number]): number {
    if (p.type === 'mpu6050') return this.result.termV({ part: p.id, term: 'ad0' }) - this.result.termV({ part: p.id, term: 'gnd' }) > 1.5 ? 0x69 : 0x68;
    if (p.type === 'ds3231') return 0x68;
    return Number(p.props.address);
  }

  /** What an MPU6050 measures, from its tilt and turning sliders. */
  private motionOf(p: StudioProject['parts'][number]): Motion {
    // gravity as seen by the sensor, chosen so that the usual angle formulas give back the two tilts
    let ay = Math.sin((Number(p.props.roll) * Math.PI) / 180);
    let ax = -Math.sin((Number(p.props.pitch) * Math.PI) / 180);
    const side = ax * ax + ay * ay;
    if (side > 1) {
      ax /= Math.sqrt(side);
      ay /= Math.sqrt(side);
    }
    return { ax, ay, az: Math.sqrt(Math.max(0, 1 - ax * ax - ay * ay)), gx: 0, gy: 0, gz: Number(p.props.spin), temp: Number(p.props.temp) };
  }

  /** Registers of an MPU6050 or DS3231, as Wire reads and writes them. */
  private i2cRegs(address: number): I2CRegs | null {
    const mpu = this.i2cPart('mpu6050', address);
    if (mpu) {
      let regs = this.mpuRegs.get(mpu.id);
      if (!regs) {
        regs = new Uint8Array(128);
        regs[0x6b] = 0x40; // starts asleep
        regs[0x75] = 0x68; // WHO_AM_I
        this.mpuRegs.set(mpu.id, regs);
      }
      const r = regs;
      return {
        read: (reg, n) => {
          const m = this.motionOf(mpu);
          const asleep = (r[0x6b] & 0x40) !== 0;
          const accLsb = 16384 / 2 ** ((r[0x1c] >> 3) & 3);
          const gyroLsb = 131 / 2 ** ((r[0x1b] >> 3) & 3);
          const word = (v: number) => {
            const x = Math.max(-32768, Math.min(32767, Math.round(v)));
            return [(x >> 8) & 255, x & 255];
          };
          const data = asleep ? new Array(14).fill(0) : [...word(m.ax * accLsb), ...word(m.ay * accLsb), ...word(m.az * accLsb), ...word((m.temp - 36.53) * 340), ...word(m.gx * gyroLsb), ...word(m.gy * gyroLsb), ...word(m.gz * gyroLsb)];
          return Array.from({ length: n }, (_, k) => {
            const a = (reg + k) & 127;
            return a >= 0x3b && a <= 0x48 ? data[a - 0x3b] : r[a];
          });
        },
        write: (reg, data) => data.forEach((b, k) => {
          const a = (reg + k) & 127;
          if (a !== 0x75) r[a] = b;
        }),
      };
    }
    const rtc = address === 0x68 ? this.io.rtc?.() : null;
    if (rtc) {
      const bcd = (v: number) => ((Math.floor(v / 10) << 4) | v % 10) & 255;
      const unbcd = (b: number) => (b >> 4) * 10 + (b & 15);
      return {
        read: (reg, n) => {
          const d = new Date(rtc.get() * 1000);
          const t = Math.round(rtc.temp * 4) / 4;
          const regs = [bcd(d.getUTCSeconds()), bcd(d.getUTCMinutes()), bcd(d.getUTCHours()), d.getUTCDay() + 1, bcd(d.getUTCDate()), bcd(d.getUTCMonth() + 1), bcd(d.getUTCFullYear() % 100)];
          return Array.from({ length: n }, (_, k) => {
            const a = reg + k;
            if (a <= 6) return regs[a];
            if (a === 0x11) return Math.floor(t) & 255;
            if (a === 0x12) return ((t - Math.floor(t)) * 4) << 6;
            return 0;
          });
        },
        write: (reg, data) => {
          if (reg > 6) return;
          const d = new Date(rtc.get() * 1000);
          const f = [d.getUTCSeconds(), d.getUTCMinutes(), d.getUTCHours(), d.getUTCDay() + 1, d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear() % 100];
          data.forEach((b, k) => {
            if (reg + k <= 6) f[reg + k] = reg + k === 3 ? b & 7 : unbcd(b & 0x7f);
          });
          rtc.set(Date.UTC(2000 + f[6], f[5] - 1, f[4], f[2], f[1], f[0]) / 1000);
        },
      };
    }
    return null;
  }

  /** Board pins that clock a 74HC595 or drive a stepper driver, found from the last solve. */
  private watch() {
    if (this.watchers) return this.watchers;
    const w = new Map<string, { chips: { id: string; role: 'shcp' | 'stcp' }[]; steppers: string[] }>();
    const at = (pin: string) => {
      let e = w.get(pin);
      if (!e) w.set(pin, (e = { chips: [], steppers: [] }));
      return e;
    };
    for (const p of this.project.parts) {
      if (p.type === 'hc595') for (const role of ['shcp', 'stcp'] as const) for (const pin of this.pinsOn(p.id, role)) at(pin).chips.push({ id: p.id, role });
      if (p.type === 'stepper') for (const k of [1, 2, 3, 4]) for (const pin of this.pinsOn(p.id, `in${k}`)) if (!at(pin).steppers.includes(p.id)) at(pin).steppers.push(p.id);
    }
    this.watchers = w;
    return w;
  }

  /** Board pins on the same net as a part terminal. */
  private pinsOn(part: string, term: string): string[] {
    const n = this.result.netOf({ part, term });
    return n < 0 ? [] : this.board.pins.filter((p) => this.result.netOf({ pin: p.id }) === n).map((p) => p.id);
  }

  /** Level of the board output driving a net (1, 0), or null when no output drives it. */
  private driven(part: string, term: string): number | null {
    const rt = this.sim?.rt;
    if (!rt) return null;
    for (const pin of this.pinsOn(part, term)) {
      const s = rt.pins.get(pin);
      if (s?.mode === 'OUTPUT') return s.pwm !== null ? (s.pwm > 127 ? 1 : 0) : s.value;
    }
    return null;
  }

  /** The sketch changed an output: clock shift registers and move stepper motors. */
  private written(pin: string, value: number, prev: number) {
    if (value === prev) return;
    const w = this.watch().get(pin);
    if (!w) return;
    if (value === 1 && prev === 0) {
      // the latch (ST_CP) copies the shift register before a shared clock shifts it
      for (const c of w.chips.filter((x) => x.role === 'stcp')) {
        const st = this.chip(c.id);
        st.latch = st.shift;
      }
      const clocked = w.chips.filter((x) => x.role === 'shcp');
      const inputs = clocked.map((c) => this.serialIn(c.id));
      clocked.forEach((c, i) => {
        const st = this.chip(c.id);
        const mrLow = this.result.termV({ part: c.id, term: 'mr' }) - this.result.termV({ part: c.id, term: 'gnd' }) < 1;
        st.shift = mrLow ? 0 : ((st.shift << 1) | inputs[i]) & 255;
      });
    }
    for (const id of w.steppers) this.stepperMoved(id);
  }

  private chip(id: string) {
    let c = this.chips.get(id);
    if (!c) this.chips.set(id, (c = { shift: 0, latch: 0 }));
    return c;
  }

  /** The bit a 74HC595 takes in on a clock edge: its DS pin, from a board pin or the Q7' of the chip before it. */
  private serialIn(id: string): number {
    const level = this.driven(id, 'ds');
    if (level !== null) return level;
    const n = this.result.netOf({ part: id, term: 'ds' });
    const prev = this.project.parts.find((p) => p.type === 'hc595' && p.id !== id && this.result.netOf({ part: p.id, term: 'q7s' }) === n);
    return prev ? (this.chip(prev.id).shift >> 7) & 1 : 0;
  }

  /** A stepper's coils changed: turn the shaft by the half-steps between the old and new coil pattern. */
  private stepperMoved(id: string) {
    if (!this.result.parts[id]?.powered) return;
    const coils = [1, 2, 3, 4].map((k) => this.driven(id, `in${k}`) ?? 0);
    const mask = coils.reduce((a, c, k) => a | (c << k), 0);
    // half-step order of the 28BYJ-48: A, AB, B, BC, C, CD, D, DA
    const phase = ({ 1: 0, 3: 1, 2: 2, 6: 3, 4: 4, 12: 5, 8: 6, 9: 7 } as Record<number, number>)[mask];
    if (phase === undefined) return;
    const now = this.sim?.rt.now ?? 0;
    let st = this.steppers.get(id);
    if (!st) this.steppers.set(id, (st = { half: 0, phase, groupT: now, groupD: 0, stalled: false }));
    if (now !== st.groupT) {
      // a new step begins: was the last one faster than the motor can follow (about 16 rpm)?
      const rate = Math.abs(st.groupD) / (now - st.groupT);
      if (rate > 1.25) {
        st.half -= st.groupD;
        if (!st.stalled) this.sim?.rt.note(`stall:${id}`, `${id} is driven too fast and only hums: a 28BYJ-48 turns at most about 15 rpm. Use stepper.setSpeed(10), or wait at least 2 ms between steps.`);
        st.stalled = true;
      } else if (st.groupD) st.stalled = false;
      st.groupT = now;
      st.groupD = 0;
    }
    const d = ((phase - st.phase + 12) % 8) - 4;
    st.phase = phase;
    if (d === -4) return;
    st.half += d;
    st.groupD += d;
  }

  /** Shaft angle of a stepper motor in degrees (4096 half-steps make one turn). */
  stepperAngle(partId: string): number {
    return ((this.steppers.get(partId)?.half ?? 0) / 4096) * 360;
  }

  /** What a TM1637 or MAX7219 part shows: its digit or row bytes, then its brightness (0 = dark). */
  displayBytes(partId: string): number[] | null {
    const part = this.project.parts.find((p) => p.id === partId);
    const rt = this.sim?.rt;
    if (!part || !this.result.parts[partId]?.powered) return null;
    const on = (term: string, pin: string | null) => Boolean(pin && this.sameNet({ part: partId, term }, { pin }));
    if (part.type === 'tm1637') {
      const d = rt?.devs.find((o): o is TmObj => o instanceof TmObj && on('clk', o.clk) && on('dio', o.dio));
      return d ? [...d.segs, d.on ? d.brightness + 1 : 0] : [0, 0, 0, 0, 0];
    }
    if (part.type === 'max7219') {
      const d = rt?.devs.find((o): o is MatrixObj => o instanceof MatrixObj && on('din', o.din) && on('clk', o.clk) && on('cs', o.cs));
      const c = d?.chips[0];
      return c ? [...c.rows, c.shutdown ? 0 : c.intensity + 1] : [0, 0, 0, 0, 0, 0, 0, 0, 0];
    }
    return null;
  }

  /** The two lines an LCD part shows, or null when it is off. */
  lcdScreen(partId: string): { rows: string[]; backlight: boolean } | null {
    const part = this.project.parts.find((p) => p.id === partId);
    const rt = this.sim?.rt;
    if (!part || !this.result.parts[partId]?.powered) return null;
    if (!rt) return { rows: [], backlight: false };
    const o = rt.lcds.find((x) => x.started && x.address === Number(part.props.address));
    if (!o || this.i2cPart('lcd1602', o.address)?.id !== partId) return { rows: [], backlight: true };
    return { rows: o.rows, backlight: o.backlight };
  }

  /** Colours (0xRRGGBB, brightness applied) of a NeoPixel part's LEDs. */
  pixelColors(partId: string): number[] | null {
    const part = this.project.parts.find((p) => p.id === partId);
    const rt = this.sim?.rt;
    if (!part || !rt || !this.result.parts[partId]?.powered) return null;
    const strip = rt.pixels.find((s) => s.pin && this.sameNet({ part: partId, term: 'din' }, { pin: s.pin }));
    if (!strip) return null;
    const k = strip.brightness / 255;
    return Array.from({ length: Number(part.props.count) }, (_, i) => {
      const c = strip.shown[i] ?? 0;
      return (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);
    });
  }

  /** A powered OLED on the board's I2C bus at this address. */
  oledPart(address: number) {
    const sdaPins = this.board.pins.filter((p) => p.functions.some((f) => /^i2c\d?-sda$/.test(f)));
    return this.project.parts.find(
      (p) => p.type === 'oled' && Number(p.props.address) === address && this.result.parts[p.id]?.powered && sdaPins.some((pin) => this.sameNet({ part: p.id, term: 'sda' }, { pin: pin.id })),
    );
  }

  /** What an OLED part shows: the drawing of the sketch's display object at its address. */
  oledScreen(partId: string) {
    const part = this.project.parts.find((p) => p.id === partId);
    const rt = this.sim?.rt;
    if (!part || !rt || !this.result.parts[partId]?.powered) return null;
    if (this.oledPart(Number(part.props.address))?.id !== partId) return null;
    return rt.oleds.find((o) => o.started && o.address === Number(part.props.address))?.shown ?? [];
  }

  /** How bright the board's own LED (LED_BUILTIN) looks, 0..1, or null when the board has none. */
  builtinLevel(): number | null {
    const rt = this.sim?.rt;
    const b = rt?.profile.builtin;
    if (!rt || !b) return rt ? null : 0;
    const id = rt.profile.pinByNum.get(b.num) ?? '@LED';
    const s = rt.pins.get(id);
    if (!s || s.mode !== 'OUTPUT') return 0;
    const lvl = s.pwm !== null ? s.pwm / 255 : s.value;
    return looks(b.activeLow ? 1 - lvl : lvl);
  }

  /** Servo angle for a servo part (from the sketch's Servo object on the same net), or undefined. */
  servoAngle(partId: string): number | undefined {
    const rt = this.sim?.rt;
    if (!rt) return undefined;
    for (const s of rt.servos) if (s.pin && this.sameNet({ part: partId, term: 'sig' }, { pin: s.pin })) return s.angle;
    return undefined;
  }

  /** tone() frequency reaching a buzzer, or 0. */
  buzzerTone(partId: string): number {
    const rt = this.sim?.rt;
    if (!rt) return 0;
    const term = this.project.parts.find((p) => p.id === partId)?.type === 'buzzmod' ? 'sig' : 'p';
    for (const [pin, s] of rt.pins) if (s.tone && this.sameNet({ part: partId, term }, { pin })) return s.tone;
    return 0;
  }

  /** Terminals of all parts that no wire touches. */
  unconnected(): { part: string; term: string; label: string }[] {
    const used = new Set(withBreadboards(this.project).wires.flatMap((w) => [w.a, w.b]).map((r) => ('pin' in r ? `pin:${r.pin}` : `${r.part}.${r.term}`)));
    const out: { part: string; term: string; label: string }[] = [];
    for (const p of this.project.parts) if (p.type !== 'breadboard') for (const t of compDef(p.type).terminals) if (!used.has(`${p.id}.${t.id}`)) out.push({ part: p.id, term: t.id, label: t.label });
    return out;
  }
}
