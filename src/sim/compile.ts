// Compiles a parsed sketch into JavaScript generator functions that run on a Runtime.
// Generated code can only reach the runtime object: user names get a prefix and only
// known functions and methods are allowed, so a sketch cannot touch the page.
import { lex, SimError } from './lexer';
import { parse, type Expr, type Func, type Stmt, type TypeSpec } from './parser';
import type { SimProfile } from './profile';

type CT =
  | { k: 'int'; bits: number; signed: boolean }
  | { k: 'float' }
  | { k: 'bool' }
  | { k: 'char' }
  | { k: 'str' }
  | { k: 'void' }
  | { k: 'obj'; cls: string }
  | { k: 'arr'; of: CT; len: number };

interface Sym {
  js: string;
  t: CT;
  isConst: boolean;
  /** Value of a const number known while compiling (const byte ROWS = 4;), for array sizes. */
  cv?: number;
}

interface FuncSym {
  js: string;
  ret: CT;
  params: { t: CT; isArray: boolean }[];
  name: string;
}

interface Out {
  c: string;
  t: CT;
}

const INT = (bits: number, signed = true): CT => ({ k: 'int', bits, signed });
const FLOAT: CT = { k: 'float' };
const BOOL: CT = { k: 'bool' };
const STR: CT = { k: 'str' };
const VOID: CT = { k: 'void' };

const SUPPORTED_INCLUDES = [
  'Arduino.h', 'Servo.h', 'ESP32Servo.h', 'Wire.h', 'DHT.h', 'DHT_U.h', 'Adafruit_Sensor.h', 'Adafruit_BME280.h', 'Adafruit_SSD1306.h', 'Adafruit_GFX.h', 'LiquidCrystal_I2C.h', 'Adafruit_NeoPixel.h', 'SPI.h', 'math.h', 'stdint.h', 'stdlib.h',
  'Keypad.h', 'Stepper.h', 'TM1637Display.h', 'LedControl.h', 'RTClib.h', 'HX711.h', 'OneWire.h', 'DallasTemperature.h', 'Adafruit_MPU6050.h', 'MPU6050_light.h',
];
export const LIBRARY_NAMES = 'Servo, Wire (I2C), DHT, Adafruit BME280, Adafruit SSD1306, LiquidCrystal_I2C, Adafruit NeoPixel, Keypad, Stepper, TM1637Display, LedControl, RTClib (DS3231), HX711, OneWire + DallasTemperature, Adafruit MPU6050 and MPU6050_light';
const OBJ_CLASSES = new Set([
  'Servo', 'DHT', 'Adafruit_BME280', 'Adafruit_SSD1306', 'LiquidCrystal_I2C', 'Adafruit_NeoPixel',
  'Keypad', 'Stepper', 'TM1637Display', 'LedControl', 'RTC_DS3231', 'DateTime', 'HX711', 'OneWire', 'DallasTemperature', 'Adafruit_MPU6050', 'sensors_event_t', 'sensors_vec_t', 'MPU6050',
]);
/** Library calls that take time on a real board (a stepper moving, a sensor measuring): they let the clock run. */
const BLOCKING: Record<string, string[]> = {
  Stepper: ['step'],
  Keypad: ['waitForKey'],
  DallasTemperature: ['requestTemperatures', 'requestTemperaturesByIndex'],
  HX711: ['read', 'read_average', 'get_value', 'get_units', 'tare', 'wait_ready'],
  MPU6050: ['calcOffsets', 'calcGyroOffsets', 'calcAccOffsets'],
};
/** Fields of library structs (sensors_event_t from Adafruit_MPU6050). */
const FIELDS: Record<string, Record<string, CT>> = {
  sensors_event_t: { acceleration: { k: 'obj', cls: 'sensors_vec_t' }, gyro: { k: 'obj', cls: 'sensors_vec_t' }, temperature: { k: 'float' } },
  sensors_vec_t: { x: { k: 'float' }, y: { k: 'float' }, z: { k: 'float' } },
};
const SERIALS = new Set(['Serial', 'Serial1', 'Serial2', 'Serial3']);
const WIRES = new Set(['Wire', 'Wire1']);
const BUDGET = 3000;
const MAX_NODES = 200_000;
/** Whether the table itself has the name (not something every JavaScript object has, like "constructor"). */
const own = (table: object, name: string) => Object.prototype.hasOwnProperty.call(table, name);

const isNum = (t: CT) => t.k === 'int' || t.k === 'float' || t.k === 'bool' || t.k === 'char';
const tag = (t: CT): string => (t.k === 'float' ? 'f' : t.k === 'char' ? 'c' : t.k === 'bool' ? 'b' : t.k === 'str' ? 's' : t.k === 'int' && !t.signed ? 'u' : 'i');
const typeName = (t: CT): string => (t.k === 'int' ? `${t.signed ? '' : 'unsigned '}${t.bits}-bit integer` : t.k === 'arr' ? 'array' : t.k === 'obj' ? t.cls : t.k === 'str' ? 'text (String)' : t.k);

export interface Compiled {
  /** Generator function that runs the whole sketch: globals, setup(), then loop() forever. */
  main: (rt: unknown) => Generator<number, void, unknown>;
  /** The generated JavaScript, for debugging. */
  js: string;
}

/** Compiles sketch source for a board. Throws SimError with a line number on problems. */
export function compileSketch(src: string, profile: SimProfile): Compiled {
  const { tokens, includes } = lex(src);
  for (const inc of includes) {
    if (!SUPPORTED_INCLUDES.includes(inc.name)) {
      throw new SimError(`The library <${inc.name}> is not available in the simulator. It can run: ${LIBRARY_NAMES}.`, inc.line);
    }
  }
  const prog = parse(tokens);
  const c = new Compiler(profile);
  const js = c.program(prog.globals, prog.funcs);
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const factory = new Function('rt', js) as (rt: unknown) => () => Generator<number, void, unknown>;
  return { main: (rt) => factory(rt)(), js };
}

class Compiler {
  private scopes: Map<string, Sym>[] = [new Map()];
  private funcs = new Map<string, FuncSym>();
  private statics: string[] = [];
  private temps = 0;
  private maxTemps = 0;
  private fn: FuncSym | null = null;
  private loopDepth = 0;
  private switchDepth = 0;
  private uid = 0;
  private nodes = 0;
  /** RAM taken by global arrays, in bytes. */
  private ram = 0;

  constructor(private p: SimProfile) {}

  // ---------- types ----------

  type(ts: TypeSpec, line: number): CT {
    if (ts.pointer) return STR;
    const ib = this.p.intBits;
    switch (ts.name) {
      case 'void':
        return VOID;
      case 'bool':
      case 'boolean':
        return BOOL;
      case 'char':
        return ts.unsigned ? INT(8, false) : { k: 'char' };
      case 'byte':
      case 'uint8_t':
        return INT(8, false);
      case 'int8_t':
        return INT(8);
      case 'short':
      case 'int16_t':
        return INT(16, !ts.unsigned);
      case 'word':
      case 'uint16_t':
        return INT(16, false);
      case 'int':
        return INT(ib, !ts.unsigned);
      case 'long':
      case 'int32_t':
        return INT(32, !ts.unsigned);
      case 'uint32_t':
      case 'size_t':
        return INT(32, false);
      case 'int64_t':
        return INT(64);
      case 'uint64_t':
        return INT(64, false);
      case 'float':
      case 'double':
        return FLOAT;
      case 'String':
        return STR;
      case 'auto':
        return VOID; // filled from the initializer
      default:
        if (OBJ_CLASSES.has(ts.name)) return { k: 'obj', cls: ts.name };
        throw new SimError(`Unknown type "${ts.name}".`, line);
    }
  }

  coerce(o: Out, to: CT, line: number, what = 'value'): string {
    const from = o.t;
    if (to.k === 'void') return o.c;
    if (to.k === 'int') {
      if (from.k === 'str') throw new SimError(`Cannot store text in a number. Use .toInt() to convert a String.`, line);
      if (!isNum(from)) throw new SimError(`Cannot use a ${typeName(from)} as a number.`, line);
      if (from.k === 'int' && from.bits === to.bits && from.signed === to.signed) return o.c;
      if (from.k === 'bool') return o.c;
      return `rt.w(${o.c}, ${to.bits}, ${to.signed})`;
    }
    if (to.k === 'char') {
      if (from.k === 'str') throw new SimError(`Cannot store text in a char. Use 'x' (single quotes) for one character.`, line);
      if (from.k === 'char') return o.c;
      return `rt.w(${o.c}, 8, true)`;
    }
    if (to.k === 'bool') {
      if (from.k === 'bool') return o.c;
      if (from.k === 'str') return `(${o.c}.length ? 1 : 0)`;
      return `((${o.c}) ? 1 : 0)`;
    }
    if (to.k === 'float') {
      if (from.k === 'str') throw new SimError(`Cannot store text in a number. Use .toFloat() to convert a String.`, line);
      if (!isNum(from)) throw new SimError(`Cannot use a ${typeName(from)} as a number.`, line);
      return o.c;
    }
    if (to.k === 'str') {
      if (from.k === 'str') return o.c;
      if (!isNum(from)) throw new SimError(`Cannot turn a ${typeName(from)} into text.`, line);
      return `rt.str(${o.c}, '${tag(from)}')`;
    }
    if (to.k === 'obj') {
      if (from.k !== 'obj' || from.cls !== to.cls) throw new SimError(`Expected a ${to.cls} ${what}.`, line);
      return o.c;
    }
    if (to.k === 'arr') {
      if (from.k !== 'arr') throw new SimError(`Expected an array ${what}.`, line);
      return o.c;
    }
    return o.c;
  }

  /** Result type of arithmetic on a and b. */
  arith(a: CT, b: CT): CT {
    if (a.k === 'float' || b.k === 'float') return FLOAT;
    const bits = (t: CT) => (t.k === 'int' ? t.bits : this.p.intBits);
    const ab = Math.max(bits(a), bits(b), this.p.intBits);
    const unsigned = (t: CT) => t.k === 'int' && !t.signed && t.bits >= ab;
    return INT(ab, !(unsigned(a) || unsigned(b)));
  }

  // ---------- scopes ----------

  push() {
    this.scopes.push(new Map());
  }
  pop() {
    this.scopes.pop();
  }

  declare(name: string, t: CT, isConst: boolean, line: number, isStaticGlobal = false): Sym {
    const scope = this.scopes[this.scopes.length - 1];
    if (scope.has(name)) throw new SimError(`"${name}" is already declared here.`, line);
    if (own(this.p.constants, name) || ['HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP'].includes(name)) {
      throw new SimError(`"${name}" is a built-in name on this board: pick another variable name.`, line);
    }
    const js = isStaticGlobal || this.scopes.length === 1 ? `g_${name}_${this.uid++}` : `v_${name}_${this.uid++}`;
    const sym = { js, t, isConst };
    scope.set(name, sym);
    return sym;
  }

  lookup(name: string): Sym | undefined {
    for (let i = this.scopes.length - 1; i >= 0; i--) {
      const s = this.scopes[i].get(name);
      if (s) return s;
    }
    return undefined;
  }

  private suggest(name: string): string {
    const all = [...this.scopes.flatMap((s) => [...s.keys()]), ...this.funcs.keys(), ...Object.keys(this.p.constants), ...BUILTIN_NAMES];
    const lower = name.toLowerCase();
    const hit = all.find((n) => n.toLowerCase() === lower) ?? all.find((n) => lev(n.toLowerCase(), lower) <= 2);
    return hit ? ` Did you mean "${hit}"?` : '';
  }

  temp(): string {
    const n = this.temps++;
    this.maxTemps = Math.max(this.maxTemps, this.temps);
    return `t${n}`;
  }

  // ---------- program ----------

  program(globals: (Stmt & { k: 'decl' })[], funcs: Func[]): string {
    // Declare every function first, so they can call each other in any order.
    for (const f of funcs) {
      if (BUILTIN_NAMES.has(f.name) || SERIALS.has(f.name)) throw new SimError(`"${f.name}" is a built-in function: give your function another name.`, f.line);
      this.funcs.set(f.name, {
        js: `f_${f.name}`,
        name: f.name,
        ret: this.type(f.ret, f.line),
        params: f.params.map((p) => {
          const t = this.type(p.type, f.line);
          return { t: p.isArray ? { k: 'arr', of: t, len: -1 } : t, isArray: p.isArray };
        }),
      });
    }
    if (!this.funcs.has('setup')) throw new SimError('Every sketch needs a void setup() { } function.', 1);
    if (!this.funcs.has('loop')) throw new SimError('Every sketch needs a void loop() { } function.', 1);

    const out: string[] = ['"use strict";', ''];
    const init: string[] = [];
    for (const g of globals) {
      const { decls, inits } = this.declStmt(g, true);
      out.push(...decls);
      init.push(...inits);
    }
    out[1] = `let ${Array.from({ length: Math.max(1, this.maxTemps) }, (_, i) => `t${i}`).join(', ')};`;
    const bodies: string[] = [];
    for (const f of funcs) bodies.push(this.func(f));
    out.push(...this.statics.map((s) => `let ${s};`));
    out.push(...bodies);
    out.push(`return function* main() {`, ...init, `  yield* f_setup();`, `  for (;;) {`, `    yield* f_loop();`, `    if (++rt.ops > ${BUDGET}) yield 0;`, `  }`, `};`);
    return out.join('\n');
  }

  func(f: Func): string {
    const fs = this.funcs.get(f.name)!;
    this.fn = fs;
    this.temps = 0;
    this.maxTemps = 0;
    this.push();
    const params = f.params.map((p, i) => this.declare(p.name, fs.params[i].t, false, f.line).js);
    const body = f.body.body.map((s) => this.stmt(s)).join('\n');
    this.pop();
    this.fn = null;
    const temps = this.maxTemps ? `let ${Array.from({ length: this.maxTemps }, (_, i) => `t${i}`).join(', ')};` : '';
    return `function* ${fs.js}(${params.join(', ')}) {\n${temps}\n${body}\n}`;
  }

  /** Returns JS declarations (let ...) and the code that gives them their initial values. */
  declStmt(d: Stmt & { k: 'decl' }, global: boolean): { decls: string[]; inits: string[] } {
    const decls: string[] = [];
    const inits: string[] = [];
    const base = this.type(d.type, d.line);
    for (const it of d.items) {
      if (base.k === 'void' && d.type.name !== 'auto') throw new SimError(`A variable cannot be void.`, it.line);
      let t: CT = base;
      let value: string;
      if (it.size !== undefined && it.size2 !== undefined) {
        // two-dimensional array: char keys[4][4] = {{...}, ...}, or a list of texts: char days[7][12] = {"Sunday", ...}
        const rows = it.size ? this.constValue(it.size) : null;
        const cols = this.constValue(it.size2);
        if (cols === null || (it.size && rows === null)) throw new SimError('The sizes of an array must be constant numbers.', it.line);
        const list = it.init ? (it.init.k === 'list' ? it.init.items : null) : [];
        if (!list) throw new SimError('A two-dimensional array is filled with lists in braces, like {{1, 2}, {3, 4}}.', it.line);
        const n = rows ?? list.length;
        this.reserve(n * cols * this.bytesOf(base), d.isConst, global || d.isStatic, it.line);
        if (list.length > n) throw new SimError(`Too many rows: the array has room for ${n}.`, it.line);
        if ((base.k === 'char' || base.k === 'str') && list.length && list.every((x) => x.k === 'str')) {
          t = { k: 'arr', of: STR, len: n };
          value = `rt.arr(${n}, [${list.map((x) => JSON.stringify((x as { value: string }).value)).join(', ')}], "")`;
        } else {
          const fill = base.k === 'str' ? '""' : '0';
          const rowCode = list.map((r) => {
            if (r.k !== 'list') throw new SimError('Each row of a two-dimensional array is a list in braces, like {1, 2, 3}.', it.line);
            if (r.items.length > cols) throw new SimError(`Too many values in a row: each row has room for ${cols}.`, it.line);
            return `rt.arr(${cols}, [${r.items.map((x) => this.coerce(this.ex(x), base, it.line, 'array value')).join(', ')}], ${fill})`;
          });
          while (rowCode.length < n) rowCode.push(`rt.arr(${cols}, [], ${fill})`);
          t = { k: 'arr', of: { k: 'arr', of: base, len: cols }, len: n };
          value = `[${rowCode.join(', ')}]`;
        }
      } else if (it.size !== undefined) {
        // array
        let len: number | null = null;
        if (it.size) {
          const sz = this.constValue(it.size);
          if (sz === null) throw new SimError('The size of an array must be a constant number.', it.line);
          len = sz;
        }
        let items: string[] = [];
        if (it.init) {
          if (it.init.k === 'list') items = it.init.items.map((e) => this.coerce(this.ex(e), base, it.line, 'array value'));
          else if (it.init.k === 'str' && (base.k === 'char' || base.k === 'str')) {
            t = STR;
            value = JSON.stringify(it.init.value);
            const sym = this.declare(it.name, t, d.isConst, it.line, global);
            decls.push(`let ${sym.js};`);
            inits.push(`rt.line = ${it.line}; ${sym.js} = ${value};`);
            continue;
          } else throw new SimError('An array is filled with a list in braces, like {1, 2, 3}.', it.line);
        }
        if (len === null) len = items.length;
        if (items.length > len) throw new SimError(`Too many values: the array has room for ${len}.`, it.line);
        t = { k: 'arr', of: base, len };
        if (base.k === 'obj' && len > 64) throw new SimError(`An array can hold at most 64 ${base.cls} objects in the simulator.`, it.line);
        this.reserve(this.bytesOf(t), d.isConst, global || d.isStatic, it.line);
        const fill = base.k === 'str' ? '""' : base.k === 'obj' ? 'null' : '0';
        value = base.k === 'obj' ? `Array.from({ length: ${len} }, () => rt.make(${JSON.stringify(base.cls)}, []))` : `rt.arr(${len}, [${items.join(', ')}], ${fill})`;
      } else if (base.k === 'obj') {
        // LedControl lc = LedControl(12, 11, 10, 1);  DateTime now = rtc.now();
        if (it.init) value = this.coerce(this.ex(it.init), base, it.line);
        else value = `rt.make(${JSON.stringify(base.cls)}, [${(it.ctorArgs ?? []).map((a) => this.ctorArg(a)).join(', ')}])`;
      } else if (it.init) {
        if (it.init.k === 'list') throw new SimError('Braces { } are only for arrays.', it.line);
        const o = this.ex(it.init);
        if (d.type.name === 'auto') t = o.t.k === 'bool' ? BOOL : o.t;
        value = this.coerce(o, t, it.line);
      } else if (it.ctorArgs) {
        if (it.ctorArgs.length !== 1) throw new SimError('Give one starting value in brackets.', it.line);
        value = this.coerce(this.ex(it.ctorArgs[0]), t, it.line);
      } else {
        if (d.type.name === 'auto') throw new SimError('"auto" needs a starting value.', it.line);
        value = t.k === 'str' ? '""' : '0';
      }
      if (d.isStatic && !global) {
        const sym = this.declare(it.name, t, d.isConst, it.line, true);
        this.statics.push(`${sym.js} = ${value}`);
        continue;
      }
      const sym = this.declare(it.name, t, d.isConst, it.line, global);
      if (d.isConst && it.init && it.size === undefined && (t.k === 'int' || t.k === 'char')) {
        const cv = this.constValue(it.init);
        if (cv !== null) sym.cv = cv;
      }
      if (global) {
        decls.push(`let ${sym.js};`);
        inits.push(`rt.line = ${it.line}; ${sym.js} = ${value};`);
      } else {
        decls.push(`rt.line = ${it.line}; let ${sym.js} = ${value};`);
      }
    }
    return { decls, inits };
  }

  /** Value of a constant expression (array sizes), or null. */
  constValue(e: Expr): number | null {
    if (e.k === 'num') return e.value;
    if (e.k === 'char') return e.value;
    if (e.k === 'id') {
      const sym = this.lookup(e.name);
      if (sym) return sym.cv ?? null;
      if (this.p.constants[e.name] !== undefined) return this.p.constants[e.name];
      return null;
    }
    if (e.k === 'bin') {
      const a = this.constValue(e.l);
      const b = this.constValue(e.r);
      if (a === null || b === null) return null;
      switch (e.op) {
        case '+':
          return a + b;
        case '-':
          return a - b;
        case '*':
          return a * b;
        case '/':
          return b ? Math.trunc(a / b) : null;
      }
    }
    return null;
  }

  // ---------- statements ----------

  stmt(s: Stmt): string {
    const L = `rt.line = ${s.line}; `;
    switch (s.k) {
      case 'block': {
        this.push();
        const body = s.body.map((x) => this.stmt(x)).join('\n');
        this.pop();
        return `{\n${body}\n}`;
      }
      case 'decl':
        return this.declStmt(s, false).decls.join('\n');
      case 'empty':
        return '';
      case 'expr':
        return `${L}${this.ex(s.expr).c};`;
      case 'if':
        return `${L}if (${this.cond(s.test)}) ${this.wrap(s.then)}${s.else ? ` else ${this.wrap(s.else)}` : ''}`;
      case 'while': {
        this.loopDepth++;
        const body = this.wrap(s.body);
        this.loopDepth--;
        return `${L}while (${this.cond(s.test)}) { if (++rt.ops > ${BUDGET}) yield 0; ${body} }`;
      }
      case 'do': {
        this.loopDepth++;
        const body = this.wrap(s.body);
        this.loopDepth--;
        return `${L}do { if (++rt.ops > ${BUDGET}) yield 0; ${body} } while (${this.cond(s.test)});`;
      }
      case 'for': {
        this.push();
        let init = '';
        if (s.init?.k === 'decl') init = this.declStmt(s.init, false).decls.join(' ').replace(/^rt\.line = \d+; /, '').replace(/;$/, '');
        else if (s.init?.k === 'expr') init = this.ex(s.init.expr).c;
        if (s.init?.k === 'decl' && s.init.items.length > 1) throw new SimError('Declare one variable in a for loop.', s.line);
        const test = s.test ? this.cond(s.test) : '';
        const update = s.update ? this.ex(s.update).c : '';
        this.loopDepth++;
        const body = this.wrap(s.body);
        this.loopDepth--;
        this.pop();
        return `${L}for (${init}; ${test}; ${update}) { if (++rt.ops > ${BUDGET}) yield 0; ${body} }`;
      }
      case 'return': {
        const fn = this.fn!;
        if (!s.value) {
          if (fn.ret.k !== 'void') throw new SimError(`${fn.name}() must return a value.`, s.line);
          return `${L}return;`;
        }
        if (fn.ret.k === 'void') throw new SimError(`${fn.name}() is void: it cannot return a value.`, s.line);
        return `${L}return ${this.coerce(this.ex(s.value), fn.ret, s.line, 'return value')};`;
      }
      case 'break':
        if (!this.loopDepth && !this.switchDepth) throw new SimError('"break" can only be used inside a loop or switch.', s.line);
        return `${L}break;`;
      case 'continue':
        if (!this.loopDepth) throw new SimError('"continue" can only be used inside a loop.', s.line);
        return `${L}continue;`;
      case 'switch': {
        const disc = this.ex(s.disc);
        this.switchDepth++;
        this.push();
        const cases = s.cases
          .map((cs) => {
            const head = cs.test ? `case ${this.ex(cs.test).c}:` : 'default:';
            return `${head}\n${cs.body.map((b) => this.stmt(b)).join('\n')}`;
          })
          .join('\n');
        this.pop();
        this.switchDepth--;
        return `${L}switch (${disc.c}) {\n${cases}\n}`;
      }
    }
  }

  wrap(s: Stmt): string {
    const body = this.stmt(s);
    return s.k === 'block' ? body : `{ ${body} }`;
  }

  cond(e: Expr): string {
    if (e.k === 'assign' && e.op === '=') {
      // if (x = 5) is almost always a typo for ==
      throw new SimError('This compares with "=", which stores a value. Use "==" to compare.', e.line);
    }
    const o = this.ex(e);
    if (o.t.k === 'str') return `(${o.c}).length`;
    if (!isNum(o.t)) throw new SimError(`A ${typeName(o.t)} cannot be used as a condition.`, e.line);
    return o.c;
  }

  // ---------- memory ----------

  bytesOf(t: CT): number {
    switch (t.k) {
      case 'int':
        return t.bits / 8;
      case 'float':
        return 4;
      case 'bool':
      case 'char':
        return 1;
      case 'str':
        return 6;
      case 'arr':
        return t.len * this.bytesOf(t.of);
      default:
        return 2;
    }
  }

  /** An array must fit into the board's memory, as on the real board. Only AVR boards also copy constants into RAM. */
  reserve(bytes: number, isConst: boolean, global: boolean, line: number) {
    const { ramKB, flashKB } = this.p.board.specs;
    const inFlash = isConst && !this.p.avr;
    const room = (inFlash ? flashKB : ramKB) * 1024;
    const used = inFlash || !global ? bytes : (this.ram += bytes);
    if (used <= Math.min(room, 4_000_000)) return;
    const size = (b: number) => (b < 1024 ? `${b} bytes` : b < 1024 ** 2 ? `${+(b / 1024).toFixed(1)} KB` : `${+(b / 1024 ** 2).toFixed(1)} MB`);
    throw new SimError(`Not enough memory: ${used > bytes ? 'your arrays need' : 'this array needs'} ${size(used)}, but the ${this.p.board.name} has ${size(room)} of ${inFlash ? 'program memory' : 'RAM'}. Make it smaller.`, line);
  }

  // ---------- expressions ----------

  /** Compiles an expression. The limit stops sketches that would take forever to compile. */
  ex(e: Expr): Out {
    if (++this.nodes > MAX_NODES) throw new SimError('This sketch is too big for the simulator.', e.line);
    return this.expr(e);
  }

  private expr(e: Expr): Out {
    switch (e.k) {
      case 'num':
        return { c: String(e.value), t: e.float ? FLOAT : Math.abs(e.value) > (this.p.intBits === 16 ? 32767 : 2147483647) ? INT(32) : INT(this.p.intBits) };
      case 'str':
        return { c: JSON.stringify(e.value), t: STR };
      case 'char':
        return { c: String(e.value), t: { k: 'char' } };
      case 'id':
        return this.ident(e.name, e.line);
      case 'list':
        throw new SimError('A list in braces { } can only start an array.', e.line);
      case 'cast': {
        const t = this.type(e.type, e.line);
        return { c: this.coerce(this.ex(e.arg), t, e.line), t };
      }
      case 'sizeof':
        return { c: String(this.sizeOf(e)), t: INT(this.p.intBits, false) };
      case 'unary': {
        const a = this.ex(e.arg);
        if (e.op === '&') {
          if (a.t.k === 'obj') return a;
          throw new SimError('Pointers ("&") are not supported in the simulator; only library objects can be passed like this.', e.line);
        }
        if (!isNum(a.t)) throw new SimError(`"${e.op}" needs a number.`, e.line);
        if (e.op === '!') return { c: `((${a.c}) ? 0 : 1)`, t: BOOL };
        if (e.op === '~') return { c: `(~(${a.c}))`, t: this.arith(a.t, a.t) };
        if (e.op === '-') return { c: `(-(${a.c}))`, t: a.t.k === 'float' ? FLOAT : this.arith(a.t, a.t) };
        return { c: `(+(${a.c}))`, t: a.t };
      }
      case 'cond': {
        const a = this.ex(e.a);
        const b = this.ex(e.b);
        const t = a.t.k === 'str' || b.t.k === 'str' ? STR : isNum(a.t) && isNum(b.t) ? this.arith(a.t, b.t) : a.t;
        return { c: `(${this.cond(e.test)} ? ${this.coerce(a, t, e.line)} : ${this.coerce(b, t, e.line)})`, t };
      }
      case 'bin':
        return this.binary(e.op, this.ex(e.l), this.ex(e.r), e.line);
      case 'assign':
        return this.assign(e);
      case 'update':
        return this.update(e);
      case 'index': {
        const arr = this.ex(e.obj);
        if (arr.t.k === 'str') {
          const i = this.ex(e.index);
          return { c: `rt.strm(${arr.c}, 'charAt', [${i.c}])`, t: { k: 'char' } };
        }
        if (arr.t.k !== 'arr') throw new SimError('Only arrays can be indexed with [ ].', e.line);
        const i = this.ex(e.index);
        if (!isNum(i.t)) throw new SimError('An array index must be a number.', e.line);
        return { c: `rt.at(${arr.c}, ${i.c})`, t: arr.t.of };
      }
      case 'member': {
        const o = this.ex(e.obj);
        const ft = o.t.k === 'obj' ? FIELDS[o.t.cls]?.[e.prop] : undefined;
        if (ft) return { c: `rt.field(${o.c}, '${e.prop}')`, t: ft };
        throw new SimError(`".${e.prop}" needs brackets: write .${e.prop}( ).`, e.line);
      }
      case 'call':
        return this.call(e);
    }
  }

  ident(name: string, line: number): Out {
    const s = this.lookup(name);
    if (s) return { c: s.js, t: s.t };
    if (own(CONSTS, name)) return { c: String(CONSTS[name][0]), t: CONSTS[name][1] };
    if (name === '__DATE__' || name === '__TIME__') {
      // the moment the sketch was compiled, as the C compiler writes it: "Dec 20 2026" and "14:05:09"
      const d = new Date();
      const two = (n: number) => String(n).padStart(2, '0');
      const text = name === '__DATE__' ? `${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getDate()).padStart(2, ' ')} ${d.getFullYear()}` : `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
      return { c: JSON.stringify(text), t: STR };
    }
    if (own(this.p.constants, name)) return { c: String(this.p.constants[name]), t: INT(this.p.intBits) };
    if (/^A\d+$/.test(name) || /^D\d+$/.test(name) || /^P[A-C]\d+$/.test(name) || /^GP\d+$/.test(name)) {
      throw new SimError(`Pin ${name} does not exist on the ${this.p.board.name}.`, line);
    }
    if (SERIALS.has(name) || WIRES.has(name)) throw new SimError(`${name} needs a method, like ${name}.begin().`, line);
    if (this.funcs.has(name) || BUILTIN_NAMES.has(name)) throw new SimError(`${name} is a function: call it with brackets, like ${name}( ).`, line);
    throw new SimError(`"${name}" is not declared.${this.suggest(name)}`, line);
  }

  sizeOf(e: Expr & { k: 'sizeof' }): number {
    if (e.type) return this.bytesOf(this.type(e.type, e.line));
    return this.bytesOf(this.ex(e.arg!).t);
  }

  binary(op: string, a: Out, b: Out, line: number): Out {
    if (op === ',') return { c: `(${a.c}, ${b.c})`, t: b.t };
    if (op === '&&' || op === '||') {
      const ca = a.t.k === 'str' ? `(${a.c}).length` : a.c;
      const cb = b.t.k === 'str' ? `(${b.c}).length` : b.c;
      return { c: `((${ca}) ${op} (${cb}) ? 1 : 0)`, t: BOOL };
    }
    if (a.t.k === 'str' || b.t.k === 'str') {
      if (op === '+') {
        if (a.t.k !== 'str' && b.t.k !== 'str') throw new SimError('Cannot add these.', line);
        return { c: `rt.cat(${a.c}, '${tag(a.t)}', ${b.c}, '${tag(b.t)}')`, t: STR };
      }
      if (op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=') {
        if (a.t.k !== 'str' || b.t.k !== 'str') throw new SimError('Compare text with text: both sides need to be Strings or "text".', line);
        return { c: `(${a.c} ${op === '==' ? '===' : op === '!=' ? '!==' : op} ${b.c} ? 1 : 0)`, t: BOOL };
      }
      throw new SimError(`"${op}" does not work on text.`, line);
    }
    if (!isNum(a.t) || !isNum(b.t)) throw new SimError(`"${op}" needs numbers, not a ${typeName(isNum(a.t) ? b.t : a.t)}.`, line);
    const t = this.arith(a.t, b.t);
    switch (op) {
      case '+':
      case '-':
      case '*':
        return { c: `(${a.c} ${op} ${b.c})`, t };
      case '/':
        if (t.k === 'float') return { c: `(${a.c} / ${b.c})`, t };
        return { c: `rt.idiv(${a.c}, ${b.c})`, t };
      case '%':
        if (t.k === 'float') throw new SimError('"%" works on whole numbers only. Use fmod() for decimals.', line);
        return { c: `rt.imod(${a.c}, ${b.c})`, t };
      case '==':
      case '!=':
        return { c: `(${a.c} ${op}= ${b.c} ? 1 : 0)`, t: BOOL };
      case '<':
      case '>':
      case '<=':
      case '>=':
        return { c: `(${a.c} ${op} ${b.c} ? 1 : 0)`, t: BOOL };
      case '&':
      case '|':
      case '^':
      case '<<':
        if (t.k === 'float') throw new SimError(`"${op}" works on whole numbers only.`, line);
        return { c: `(${a.c} ${op} ${b.c})`, t };
      case '>>':
        if (t.k === 'float') throw new SimError(`"${op}" works on whole numbers only.`, line);
        return { c: t.k === 'int' && !t.signed ? `(${a.c} >>> ${b.c})` : `(${a.c} >> ${b.c})`, t };
    }
    throw new SimError(`Unknown operator "${op}".`, line);
  }

  lvalue(e: Expr): { get: string; set: (v: string) => string; t: CT; pre: string } {
    if (e.k === 'id') {
      const s = this.lookup(e.name);
      if (!s) {
        if (own(this.p.constants, e.name) || own(CONSTS, e.name)) throw new SimError(`${e.name} is a built-in constant: it cannot be changed.`, e.line);
        throw new SimError(`"${e.name}" is not declared.${this.suggest(e.name)}`, e.line);
      }
      if (s.isConst) throw new SimError(`"${e.name}" is const: it cannot be changed.`, e.line);
      if (s.t.k === 'arr') throw new SimError('A whole array cannot be assigned; set one element, like a[0] = 5.', e.line);
      return { get: s.js, set: (v) => `${s.js} = ${v}`, t: s.t, pre: '' };
    }
    if (e.k === 'index') {
      const arr = this.ex(e.obj);
      if (arr.t.k !== 'arr') throw new SimError('Only array elements can be assigned with [ ].', e.line);
      const i = this.ex(e.index);
      // a row like keys[i++] is worked out once, not every time it is used
      const row = e.obj.k === 'id' ? arr.c : this.temp();
      const ti = this.temp();
      return { get: `${row}[${ti}]`, set: (v) => `${row}[${ti}] = ${v}`, t: arr.t.of, pre: `${row === arr.c ? '' : `${row} = ${arr.c}, `}${ti} = rt.idx(${row}, ${i.c}), ` };
    }
    throw new SimError('You can only change a variable or an array element.', e.line);
  }

  assign(e: Expr & { k: 'assign' }): Out {
    const lv = this.lvalue(e.target);
    const v = this.ex(e.value);
    let value: string;
    if (e.op === '=') value = this.coerce(v, lv.t, e.line);
    else {
      const r = this.binary(e.op.slice(0, -1), { c: lv.get, t: lv.t }, v, e.line);
      value = this.coerce(r, lv.t, e.line);
    }
    return { c: `(${lv.pre}${lv.set(value)})`, t: lv.t };
  }

  update(e: Expr & { k: 'update' }): Out {
    const lv = this.lvalue(e.arg);
    if (!isNum(lv.t)) throw new SimError(`"${e.op}" needs a number.`, e.line);
    const delta = e.op === '++' ? '+ 1' : '- 1';
    const next = this.coerce({ c: `(${lv.get} ${delta})`, t: lv.t.k === 'float' ? FLOAT : INT(64) }, lv.t, e.line);
    if (e.prefix) return { c: `(${lv.pre}${lv.set(next)})`, t: lv.t };
    const t = this.temp();
    return { c: `(${lv.pre}${t} = ${lv.get}, ${lv.set(next)}, ${t})`, t: lv.t };
  }

  args(e: Expr & { k: 'call' }, min: number, max: number, name: string): Out[] {
    if (e.args.length < min || e.args.length > max) {
      const want = min === max ? `${min}` : `${min} to ${max}`;
      throw new SimError(`${name}() takes ${want} value${max === 1 ? '' : 's'}, but got ${e.args.length}.`, e.line);
    }
    return e.args.map((a) => this.ex(a));
  }

  /** A constructor argument. Wire stands for the I2C bus (MPU6050 mpu(Wire);). */
  ctorArg(a: Expr): string {
    if (a.k === 'id' && WIRES.has(a.name) && !this.lookup(a.name)) return '0';
    return this.ex(a).c;
  }

  /** What a library method returns, where it differs from the shared table. */
  classRet(cls: string, m: string): CT | undefined {
    const U8 = INT(8, false);
    const table: Record<string, Record<string, CT>> = {
      Keypad: { getKey: { k: 'char' }, waitForKey: { k: 'char' }, isPressed: BOOL, getState: INT(16), keyStateChanged: BOOL, numKeys: U8 },
      Stepper: { version: INT(16) },
      TM1637Display: { encodeDigit: U8 },
      LedControl: { getDeviceCount: INT(16) },
      RTC_DS3231: { begin: BOOL, now: { k: 'obj', cls: 'DateTime' }, lostPower: BOOL, getTemperature: FLOAT },
      DateTime: { year: INT(16, false), month: U8, day: U8, hour: U8, minute: U8, second: U8, dayOfTheWeek: U8, unixtime: INT(32, false), secondstime: INT(32, false), twelveHour: U8, isPM: U8 },
      HX711: { read: INT(32), read_average: INT(32), get_value: FLOAT, get_units: FLOAT, is_ready: BOOL, get_scale: FLOAT, get_offset: INT(32), get_gain: U8 },
      DallasTemperature: { getTempCByIndex: FLOAT, getTempFByIndex: FLOAT, getDeviceCount: U8, isConversionComplete: BOOL, getResolution: U8 },
      Adafruit_MPU6050: { begin: BOOL, getEvent: BOOL, getAccelerometerRange: U8, getGyroRange: U8 },
      MPU6050: { begin: U8, getAngleX: FLOAT, getAngleY: FLOAT, getAngleZ: FLOAT, getAccX: FLOAT, getAccY: FLOAT, getAccZ: FLOAT, getGyroX: FLOAT, getGyroY: FLOAT, getGyroZ: FLOAT, getTemp: FLOAT, getAccAngleX: FLOAT, getAccAngleY: FLOAT },
    };
    return table[cls]?.[m];
  }

  num(o: Out, line: number, name: string): string {
    if (!isNum(o.t)) throw new SimError(`${name}() needs a number here, not ${typeName(o.t)}.`, line);
    return o.c;
  }

  call(e: Expr & { k: 'call' }): Out {
    if (e.callee.k === 'member') return this.method(e, e.callee.obj, e.callee.prop);
    if (e.callee.k !== 'id') throw new SimError('Only functions can be called.', e.line);
    const name = e.callee.name;
    const line = e.line;

    const user = this.funcs.get(name);
    if (user) {
      if (e.args.length !== user.params.length) throw new SimError(`${name}() takes ${user.params.length} value(s), but got ${e.args.length}.`, line);
      const args = e.args.map((a, i) => this.coerce(this.ex(a), user.params[i].t, line, 'argument'));
      return { c: `(yield* ${user.js}(${args.join(', ')}))`, t: user.ret };
    }
    if (this.lookup(name)) throw new SimError(`"${name}" is a variable, not a function.`, line);

    const N = (o: Out) => this.num(o, line, name);
    // Keypad(...), LedControl(...), DateTime(...): a new library object
    if (OBJ_CLASSES.has(name)) return { c: `rt.make(${JSON.stringify(name)}, [${e.args.map((a) => this.ctorArg(a)).join(', ')}])`, t: { k: 'obj', cls: name } };
    // function-style casts
    const castTo: Record<string, CT> = { int: INT(this.p.intBits), long: INT(32), byte: INT(8, false), word: INT(16, false), char: { k: 'char' }, float: FLOAT, double: FLOAT, bool: BOOL, boolean: BOOL };
    if (own(castTo, name)) {
      const [a] = this.args(e, 1, 1, name);
      return { c: this.coerce(a, castTo[name], line), t: castTo[name] };
    }
    switch (name) {
      case 'String': {
        const a = this.args(e, 0, 2, name);
        if (!a.length) return { c: '""', t: STR };
        if (a[0].t.k === 'str') return a[0];
        return { c: `rt.str(${N(a[0])}, '${tag(a[0].t)}'${a[1] ? `, ${N(a[1])}` : ''})`, t: STR };
      }
      case 'F':
        return this.args(e, 1, 1, name)[0];
      case 'makeKeymap': {
        const [a] = this.args(e, 1, 1, name);
        if (a.t.k !== 'arr') throw new SimError('makeKeymap() takes the array of keys.', line);
        return a;
      }
      case 'shiftOut': {
        const a = this.args(e, 4, 4, name);
        return { c: `rt.shiftOut(${a.map(N).join(', ')})`, t: VOID };
      }
      case 'pinMode': {
        const [p, m] = this.args(e, 2, 2, name);
        return { c: `rt.pinMode(${N(p)}, ${N(m)})`, t: VOID };
      }
      case 'digitalWrite': {
        const [p, v] = this.args(e, 2, 2, name);
        return { c: `rt.digitalWrite(${N(p)}, ${N(v)})`, t: VOID };
      }
      case 'digitalRead':
        return { c: `rt.digitalRead(${N(this.args(e, 1, 1, name)[0])})`, t: INT(this.p.intBits) };
      case 'analogRead':
        return { c: `rt.analogRead(${N(this.args(e, 1, 1, name)[0])})`, t: INT(this.p.intBits) };
      case 'analogWrite': {
        const [p, v] = this.args(e, 2, 2, name);
        return { c: `rt.analogWrite(${N(p)}, ${N(v)})`, t: VOID };
      }
      case 'analogReadResolution':
      case 'analogWriteResolution':
      case 'analogReference':
      case 'randomSeed':
      case 'interrupts':
      case 'noInterrupts':
      case 'yield':
        e.args.forEach((a) => this.ex(a));
        return { c: 'undefined', t: VOID };
      case 'delay':
        return { c: `(yield* rt.delay(${N(this.args(e, 1, 1, name)[0])}))`, t: VOID };
      case 'delayMicroseconds':
        return { c: `(yield* rt.delayUs(${N(this.args(e, 1, 1, name)[0])}))`, t: VOID };
      case 'millis':
        this.args(e, 0, 0, name);
        return { c: 'rt.millis()', t: INT(32, false) };
      case 'micros':
        this.args(e, 0, 0, name);
        return { c: 'rt.micros()', t: INT(32, false) };
      case 'map': {
        const a = this.args(e, 5, 5, name);
        return { c: `rt.map(${a.map(N).join(', ')})`, t: INT(32) };
      }
      case 'constrain': {
        const a = this.args(e, 3, 3, name);
        return { c: `rt.constrain(${a.map(N).join(', ')})`, t: this.arith(a[0].t, this.arith(a[1].t, a[2].t)) };
      }
      case 'min':
      case 'max': {
        const [a, b] = this.args(e, 2, 2, name);
        return { c: `Math.${name}(${N(a)}, ${N(b)})`, t: this.arith(a.t, b.t) };
      }
      case 'abs': {
        const [a] = this.args(e, 1, 1, name);
        return { c: `Math.abs(${N(a)})`, t: a.t.k === 'float' ? FLOAT : this.arith(a.t, a.t) };
      }
      case 'sq': {
        const [a] = this.args(e, 1, 1, name);
        return { c: `((${N(a)}) ** 2)`, t: a.t.k === 'float' ? FLOAT : this.arith(a.t, a.t) };
      }
      case 'sqrt':
      case 'sin':
      case 'cos':
      case 'tan':
      case 'asin':
      case 'acos':
      case 'atan':
      case 'exp':
      case 'log':
      case 'log10':
      case 'floor':
      case 'ceil':
      case 'fabs': {
        const [a] = this.args(e, 1, 1, name);
        return { c: `Math.${name === 'fabs' ? 'abs' : name}(${N(a)})`, t: FLOAT };
      }
      case 'pow':
      case 'atan2':
      case 'fmod': {
        const [a, b] = this.args(e, 2, 2, name);
        return { c: name === 'fmod' ? `((${N(a)}) % (${N(b)}))` : `Math.${name}(${N(a)}, ${N(b)})`, t: FLOAT };
      }
      case 'round': {
        const [a] = this.args(e, 1, 1, name);
        return { c: `Math.round(${N(a)})`, t: INT(32) };
      }
      case 'random': {
        const a = this.args(e, 1, 2, name);
        return { c: `rt.random(${a.map(N).join(', ')})`, t: INT(32) };
      }
      case 'tone': {
        const a = this.args(e, 2, 3, name);
        return { c: `rt.tone(${a.map(N).join(', ')})`, t: VOID };
      }
      case 'noTone':
        return { c: `rt.noTone(${N(this.args(e, 1, 1, name)[0])})`, t: VOID };
      case 'isnan':
      case 'isinf': {
        const [a] = this.args(e, 1, 1, name);
        return { c: name === 'isnan' ? `(Number.isNaN(${N(a)}) ? 1 : 0)` : `rt.isinf(${N(a)})`, t: BOOL };
      }
      case 'bitRead': {
        const [a, b] = this.args(e, 2, 2, name);
        return { c: `((${N(a)} >> ${N(b)}) & 1)`, t: INT(this.p.intBits) };
      }
      case 'bit':
        return { c: `(1 << ${N(this.args(e, 1, 1, name)[0])})`, t: INT(32) };
      case 'lowByte':
        return { c: `((${N(this.args(e, 1, 1, name)[0])}) & 255)`, t: INT(8, false) };
      case 'highByte':
        return { c: `((${N(this.args(e, 1, 1, name)[0])} >> 8) & 255)`, t: INT(8, false) };
      case 'pulseIn': {
        const a = this.args(e, 2, 3, name);
        return { c: `(yield* rt.pulseIn(${a.map(N).join(', ')}))`, t: INT(32, false) };
      }
      case 'attachInterrupt':
      case 'detachInterrupt':
      case 'shiftIn':
        throw new SimError(`${name}() is not supported in the simulator yet.`, line);
      case 'setup':
      case 'loop':
        throw new SimError(`${name}() runs by itself: do not call it.`, line);
    }
    throw new SimError(`"${name}()" is not declared.${this.suggest(name)}`, line);
  }

  method(e: Expr & { k: 'call' }, objE: Expr, m: string): Out {
    const line = e.line;
    if (objE.k === 'id' && SERIALS.has(objE.name) && !this.lookup(objE.name)) {
      const args = e.args.map((a) => this.ex(a));
      const tags = args.map((a) => `'${tag(a.t)}'`);
      args.forEach((a) => {
        if (!isNum(a.t) && a.t.k !== 'str') throw new SimError(`${objE.name}.${m}() cannot print a ${typeName(a.t)}.`, line);
      });
      const ret: Record<string, CT> = { available: INT(this.p.intBits), read: INT(this.p.intBits), peek: INT(this.p.intBits), parseInt: INT(32), parseFloat: FLOAT, readString: STR, readStringUntil: STR, print: INT(this.p.intBits), println: INT(this.p.intBits), write: INT(this.p.intBits) };
      const known = ['begin', 'end', 'print', 'println', 'write', 'available', 'read', 'peek', 'parseInt', 'parseFloat', 'readString', 'readStringUntil', 'flush', 'setTimeout'];
      if (!known.includes(m)) throw new SimError(`${objE.name}.${m}() is not available in the simulator.`, line);
      return { c: `rt.serial('${objE.name}', '${m}', [${args.map((a) => a.c).join(', ')}], [${tags.join(', ')}])`, t: ret[m] ?? VOID };
    }
    if (objE.k === 'id' && WIRES.has(objE.name) && !this.lookup(objE.name)) {
      const args = e.args.map((a) => this.ex(a).c);
      const ret: Record<string, CT> = { endTransmission: INT(8, false), requestFrom: INT(8, false), available: INT(this.p.intBits), read: INT(this.p.intBits), write: INT(8, false) };
      return { c: `rt.wire('${objE.name}', '${m}', [${args.join(', ')}])`, t: ret[m] ?? VOID };
    }
    const obj = this.ex(objE);
    // compiled once: compiling them twice doubled the work with every print(print(...)) inside another
    const outs = e.args.map((a) => this.ex(a));
    const args = outs.map((o) => o.c);
    if (obj.t.k === 'str') {
      const ret: Record<string, CT> = { length: INT(this.p.intBits, false), toInt: INT(32), toFloat: FLOAT, indexOf: INT(this.p.intBits), charAt: { k: 'char' }, equals: BOOL, equalsIgnoreCase: BOOL, startsWith: BOOL, endsWith: BOOL };
      return { c: `rt.strm(${obj.c}, '${m}', [${args.join(', ')}])`, t: ret[m] ?? STR };
    }
    if (obj.t.k === 'obj') {
      const ret: Record<string, CT> = { read: INT(this.p.intBits), attached: BOOL, attach: INT(8, false), begin: BOOL, readTemperature: FLOAT, readHumidity: FLOAT, readPressure: FLOAT, readAltitude: FLOAT, computeHeatIndex: FLOAT, width: INT(16), height: INT(16), Color: INT(32, false), ColorHSV: INT(32, false), getPixelColor: INT(32, false), numPixels: INT(16, false) };
      const cls = obj.t.cls;
      const t = cls === 'DHT' && m === 'begin' ? VOID : (this.classRet(cls, m) ?? ret[m] ?? VOID);
      const otags = outs.map((o) => `'${tag(o.t)}'`);
      if (BLOCKING[cls]?.includes(m)) return { c: `(yield* rt.objWait(${obj.c}, '${m}', [${args.join(', ')}]))`, t };
      return { c: `rt.obj(${obj.c}, '${m}', [${args.join(', ')}], [${otags.join(', ')}])`, t };
    }
    throw new SimError(`.${m}() cannot be used on a ${typeName(obj.t)}.`, line);
  }
}

const CONSTS: Record<string, [number, CT]> = {
  HIGH: [1, INT(16)],
  LOW: [0, INT(16)],
  INPUT: [0, INT(16)],
  OUTPUT: [1, INT(16)],
  INPUT_PULLUP: [2, INT(16)],
  INPUT_PULLDOWN: [3, INT(16)],
  DEC: [10, INT(16)],
  HEX: [16, INT(16)],
  BIN: [2, INT(16)],
  OCT: [8, INT(16)],
  DHT11: [11, INT(16)],
  DHT22: [22, INT(16)],
  SSD1306_SWITCHCAPVCC: [2, INT(16)],
  NEO_GRB: [82, INT(16)],
  NEO_RGB: [6, INT(16)],
  NEO_GRBW: [210, INT(16)],
  NEO_KHZ800: [0, INT(16)],
  NEO_KHZ400: [256, INT(16)],
  SSD1306_WHITE: [1, INT(16)],
  SSD1306_BLACK: [0, INT(16)],
  SSD1306_INVERSE: [2, INT(16)],
  WHITE: [1, INT(16)],
  BLACK: [0, INT(16)],
  MSBFIRST: [1, INT(16)],
  LSBFIRST: [0, INT(16)],
  NO_KEY: [0, { k: 'char' }],
  SEG_A: [1, INT(16)],
  SEG_B: [2, INT(16)],
  SEG_C: [4, INT(16)],
  SEG_D: [8, INT(16)],
  SEG_E: [16, INT(16)],
  SEG_F: [32, INT(16)],
  SEG_G: [64, INT(16)],
  SEG_DP: [128, INT(16)],
  MPU6050_RANGE_2_G: [0, INT(16)],
  MPU6050_RANGE_4_G: [1, INT(16)],
  MPU6050_RANGE_8_G: [2, INT(16)],
  MPU6050_RANGE_16_G: [3, INT(16)],
  MPU6050_RANGE_250_DEG: [0, INT(16)],
  MPU6050_RANGE_500_DEG: [1, INT(16)],
  MPU6050_RANGE_1000_DEG: [2, INT(16)],
  MPU6050_RANGE_2000_DEG: [3, INT(16)],
  MPU6050_BAND_260_HZ: [0, INT(16)],
  MPU6050_BAND_184_HZ: [1, INT(16)],
  MPU6050_BAND_94_HZ: [2, INT(16)],
  MPU6050_BAND_44_HZ: [3, INT(16)],
  MPU6050_BAND_21_HZ: [4, INT(16)],
  MPU6050_BAND_10_HZ: [5, INT(16)],
  MPU6050_BAND_5_HZ: [6, INT(16)],
  DEVICE_DISCONNECTED_C: [-127, INT(16)],
  RELEASED: [3, INT(16)],
  PRESSED: [1, INT(16)],
  HOLD: [2, INT(16)],
  IDLE: [0, INT(16)],
  PI: [Math.PI, FLOAT],
  HALF_PI: [Math.PI / 2, FLOAT],
  TWO_PI: [Math.PI * 2, FLOAT],
  DEG_TO_RAD: [Math.PI / 180, FLOAT],
  RAD_TO_DEG: [180 / Math.PI, FLOAT],
};

const BUILTIN_NAMES = new Set([
  'pinMode', 'digitalWrite', 'digitalRead', 'analogRead', 'analogWrite', 'delay', 'delayMicroseconds', 'millis', 'micros', 'map', 'constrain', 'min', 'max', 'abs', 'sq', 'sqrt', 'pow',
  'sin', 'cos', 'tan', 'random', 'randomSeed', 'tone', 'noTone', 'isnan', 'round', 'floor', 'ceil', 'String', 'bitRead', 'Serial',
  'F', 'makeKeymap', 'shiftOut',
]);

function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
