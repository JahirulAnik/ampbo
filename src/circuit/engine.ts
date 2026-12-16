// Runs a Studio project: the sketch on the virtual board and the circuit around it, frame by frame.
import type { Board } from '../engine';
import { Simulation, SimError } from '../sim';
import type { PinIO } from '../sim/runtime';
import { compDef } from './library';
import { withBreadboards } from './breadboard';
import type { StudioProject, TermRef } from './project';
import { solveSettled, type BoardDrive, type PinDrive, type SolveResult } from './solver';

export class StudioEngine {
  sim: Simulation | null = null;
  result: SolveResult;
  pressed = new Set<string>();
  /** LEDs (and BME280s) destroyed by too much current or voltage; cleared by resetDamage(). */
  burnt = new Set<string>();
  private relaysOn = new Set<string>();

  constructor(
    public project: StudioProject,
    public board: Board,
  ) {
    this.result = this.solve();
  }

  /** Compiles and starts the sketch (the board is then powered). Returns an error or null. */
  start(code: string): { line: number; message: string } | null {
    try {
      this.sim = new Simulation(code, this.board, [], []);
    } catch (e) {
      this.sim = null;
      this.result = this.solve();
      return e instanceof SimError ? { line: e.line, message: e.message } : { line: 0, message: e instanceof Error ? e.message : String(e) };
    }
    this.sim.rt.io = this.io;
    this.result = this.solve();
    return null;
  }

  stop() {
    this.sim = null;
    this.result = this.solve();
  }

  get running() {
    return Boolean(this.sim && this.sim.status === 'running');
  }

  resetDamage() {
    this.burnt.clear();
    this.result = this.solve();
  }

  /** Advances the sketch by `ms` and re-solves the circuit. */
  step(ms: number) {
    if (this.sim?.status === 'running') this.sim.advance(ms);
    this.result = this.solve();
  }

  /** Solves the circuit with the current pin states, part settings and buttons. */
  solve(): SolveResult {
    const pins = new Map<string, PinDrive>();
    const rt = this.sim?.rt;
    if (rt) {
      for (const [id, s] of rt.pins) {
        if (id.startsWith('@')) continue;
        // tone() is a square wave: on average the pin is HIGH half the time.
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
    });
    this.relaysOn = res.relaysOn;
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
    const res = solveSettled({ project: this.project, board: this.board, drive, pressed: this.pressed, burnt: this.burnt, relaysOn: this.relaysOn });
    this.relaysOn = res.relaysOn;
    return res;
  }

  /** Board pins on the same net as a part terminal. */
  private sameNet(a: TermRef, b: TermRef): boolean {
    const na = this.result.netOf(a);
    return na >= 0 && na === this.result.netOf(b);
  }

  /** What the running sketch sees when it reads pins and sensors. */
  io: PinIO = {
    read: (pinId) => this.result.pins[pinId] ?? { v: 0, floating: true },
    dht: (pinId) => {
      const part = this.project.parts.find((p) => p.type === 'dht22' && this.sameNet({ part: p.id, term: 'data' }, { pin: pinId }));
      if (!part) return null;
      if (!this.result.parts[part.id]?.powered) return 'unpowered';
      return { temp: Number(part.props.temp), hum: Number(part.props.hum) };
    },
    i2cPresent: (address) => {
      if (this.io.i2c(address)) return true;
      return Boolean(this.oledPart(address) || this.i2cPart('lcd1602', address));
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
      (p) => p.type === type && Number(p.props.address) === address && this.result.parts[p.id]?.powered && sdaPins.some((pin) => this.sameNet({ part: p.id, term: 'sda' }, { pin: pin.id })),
    );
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

  /** Brightness 0..1 of the board's own LED (LED_BUILTIN), or null when the board has none. */
  builtinLevel(): number | null {
    const rt = this.sim?.rt;
    const b = rt?.profile.builtin;
    if (!rt || !b) return rt ? null : 0;
    const id = rt.profile.pinByNum.get(b.num) ?? '@LED';
    const s = rt.pins.get(id);
    if (!s || s.mode !== 'OUTPUT') return 0;
    const lvl = s.pwm !== null ? s.pwm / 255 : s.value;
    return b.activeLow ? 1 - lvl : lvl;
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
