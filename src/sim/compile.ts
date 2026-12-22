// Compiles a parsed sketch into JavaScript generator functions that run on a Runtime.
// Generated code can only reach the runtime object: user names get a prefix and only
// known functions and methods are allowed, so a sketch cannot touch the page.
import { BLOCKING, BUILTIN_NAMES, C_TEXT, CHAR_TESTS, CONSTS, FIELDS, INT_LIMITS, LIBRARY_NAMES, methodReturns, notHere, OBJ_CLASSES, OTHER_NAMES, REGISTER, STRING_CHANGES, STRING_READS, STRING_TEXT_ARGS, SUPPORTED_INCLUDES } from './builtins';
import { SimError } from './lexer';
import { parse, type Decl, type DeclItem, type EnumNode, type Expr, type Func, type Param, type Program, type Stmt, type StructNode, type TypeSpec } from './parser';
import { preprocess } from './preprocess';
import { boardDefines, type SimProfile } from './profile';
import { didYouMean } from './suggest';
import { BOOL, BYTE, CHAR, FLOAT, INT, isChars, isNum, isText, layOut, NULL, pointer, same, say, sizeOf, STR, TEXT, VOID, type CT, type EnumInfo, type MemoryModel, type StructInfo } from './types';

export { LIBRARY_NAMES } from './builtins';

/** Something with a name: a variable, a parameter, a part of the class the code is in, or a constant. */
interface Sym {
  name: string;
  /** Code that reads it. */
  js: string;
  t: CT;
  isConst: boolean;
  /** Value of a const number known while compiling (const byte ROWS = 4;), for array sizes. */
  cv?: number;
  /** Code that makes a reference to it, when it is not a plain variable. */
  ref?: string;
  isGlobal?: boolean;
  isVolatile?: boolean;
  /** Lives only as long as the function runs. */
  isLocal?: boolean;
  /** An array that came in as a parameter: only its start is known. */
  isListParam?: boolean;
  line: number;
}

/** Where a value is kept, so that it can be read and changed without working anything out twice. */
interface Place {
  /** Code that must run first; ends with ", " when there is any. */
  pre: string;
  get: string;
  set: (v: string) => string;
  /** Code that makes a reference to it. */
  ref: string;
}

/** Compiled expression: its code and its type. */
interface Out {
  c: string;
  t: CT;
  /** Its value, when it is known before the sketch runs. */
  cv?: number;
  /** A "text" written in the sketch. */
  lit?: string;
  /** A struct that nobody else holds, so it needs no copy. */
  fresh?: boolean;
  /** It is const, or part of something const. */
  isConst?: boolean;
  /** Its name in the sketch, for messages. */
  name?: string;
  sym?: Sym;
  func?: FuncSym;
  place?: () => Place;
  /** Code for a pointer to it, for elements of an array. */
  addr?: string;
  /** { ... } given to a function: its type comes from the parameter. */
  list?: Expr & { k: 'list' };
}

interface ParamInfo {
  name: string;
  t: CT;
  /** value: a copy; ref: a reference to a number, text or pointer; alias: the struct or object itself. */
  mode: 'value' | 'ref' | 'alias';
  def?: Expr;
  isConst: boolean;
  isList: boolean;
  line: number;
}

interface FuncSym {
  js: string;
  name: string;
  node: Func;
  owner: Struct | null;
  sig: () => { ret: CT; params: ParamInfo[] };
}

interface Struct extends StructInfo {
  node: StructNode;
  statics: Map<string, Sym & { defined: boolean }>;
  /** Names of the enums written inside it. */
  consts: Map<string, Sym>;
  methods: Map<string, FuncSym[]>;
  ctors: FuncSym[];
}

/** Values in braces, read from left to right. */
interface Cursor {
  items: Expr[];
  names?: string[];
  pos: number;
  /** The value at `pos`, when it was compiled already. */
  out?: Out;
  line: number;
}

/** The function whose code is being compiled. */
interface Current {
  f: FuncSym;
  isCtor: boolean;
  reads: Set<Sym>;
  writes: Set<Sym>;
}

const SERIALS = new Set(['Serial', 'Serial1', 'Serial2', 'Serial3']);
const WIRES = new Set(['Wire', 'Wire1']);
/** Loop turns and calls between two pauses, in which the page can do other things. */
const BUDGET = 3000;
const PAUSE = `if (++rt.ops > ${BUDGET}) yield 0;`;
const MAX_NODES = 200_000;
/** Library objects one array may hold. */
const MAX_OBJECTS = 64;
/** Code that can be repeated without doing anything twice: a name or a part of it. */
const SIMPLE = /^[\w$]+(?:\.[\w$]+)*$/;

/** Whether the table itself has the name (not something every JavaScript object has, like "constructor"). */
const own = (table: object, name: string) => Object.prototype.hasOwnProperty.call(table, name);
const tag = (t: CT): string => (t.k === 'float' ? 'f' : t.k === 'char' ? 'c' : t.k === 'bool' ? 'b' : t.k === 'int' && !t.signed ? 'u' : 'i');
/** Where C++ expects a pointer, an array is a pointer to its first element. */
const decay = (t: CT, isConst = false): CT => (t.k === 'arr' ? pointer(t.of, isConst) : t);
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const isScalar = (t: CT) => t.k !== 'arr' && t.k !== 'struct' && t.k !== 'obj' && t.k !== 'void';

export interface Compiled {
  /** Generator function that runs the whole sketch: globals, setup(), then loop() forever. */
  main: (rt: unknown) => Generator<number, void, unknown>;
  /** The generated JavaScript, for debugging. */
  js: string;
  /** Hints about things that work here but may not on a real board. */
  notes: { line: number; message: string }[];
}

/** Compiles sketch source for a board. Throws SimError with a line number on problems. */
export function compileSketch(src: string, profile: SimProfile): Compiled {
  try {
    const constant = (name: string) => (own(CONSTS, name) ? CONSTS[name][0] : own(profile.constants, name) ? profile.constants[name] : undefined);
    const { tokens, includes } = preprocess(src, { defines: boardDefines(profile), constant });
    for (const inc of includes) {
      if (SUPPORTED_INCLUDES.has(inc.name)) continue;
      // many examples write libraries like that too: #include "BluetoothSerial.h"
      if (inc.ownFile) throw new SimError(`The simulator does not have "${inc.name}". Is it a file of your own? Then copy its text to the top of the sketch instead of this line. Is it a library? The simulator can run ${LIBRARY_NAMES}.`, inc.line);
      throw new SimError(`The library <${inc.name}> is not available in the simulator. It can run: ${LIBRARY_NAMES}.`, inc.line);
    }
    const c = new Compiler(profile, new Set(includes.map((i) => i.name)));
    const js = c.program(parse(tokens));
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const factory = new Function('rt', js) as (rt: unknown) => () => Generator<number, void, unknown>;
    return { main: (rt) => factory(rt)(), js, notes: c.notes };
  } catch (e) {
    // the sketch is nested deeper than the browser can follow
    if (e instanceof RangeError) throw new SimError('This sketch is too big for the simulator.', 1);
    throw e;
  }
}

class Compiler {
  notes: { line: number; message: string }[] = [];
  private scopes: Map<string, Sym>[] = [new Map()];
  private funcs = new Map<string, FuncSym[]>();
  /** Functions that are announced, but whose code is missing. */
  private announced = new Map<string, Func>();
  private structs = new Map<StructNode, Struct>();
  private enums = new Map<EnumNode, EnumInfo>();
  /** Structs in the order they were made; their functions are written at the end. */
  private made: Struct[] = [];
  /** Names of all variables that live as long as the sketch. */
  private lets: string[] = [];
  /** Code that gives the global variables their starting values. */
  private init: string[] = [];
  /** Descriptions of types for EEPROM and memcpy(): code -> name. */
  private descs = new Map<string, string>();
  private temps = 0;
  private maxTemps = 0;
  private fn: Current | null = null;
  /** The class whose parts can be used by name here. */
  private cls: Struct | null = null;
  private loopDepth = 0;
  private switchDepth = 0;
  /** Inside switch: variables are declared before it, so that every case can use them. */
  private hoist: string[] | null = null;
  private uid = 0;
  private nodes = 0;
  /** RAM taken by global arrays and structs, in bytes. */
  private ram = 0;
  /** Functions given to attachInterrupt(). */
  private isrs = new Map<FuncSym, number>();
  private used = new Map<FuncSym, Current>();
  private mem: MemoryModel;
  private avr: boolean;
  private INT: CT;
  private UINT: CT;
  private DOUBLE: CT;

  constructor(
    private p: SimProfile,
    private includes: Set<string>,
  ) {
    const { mcu } = p.board;
    this.avr = p.avr;
    this.mem = { avr: p.avr, intBits: p.intBits, shortEnums: /^(?:RP2|STM32|RA4)/i.test(mcu), stringBytes: p.avr ? 6 : /^ESP32/.test(mcu) ? 16 : 12 };
    this.INT = INT(p.intBits);
    this.UINT = INT(p.intBits, false);
    this.DOUBLE = { k: 'float', bits: p.avr ? 32 : 64 };
  }

  // ---------- types ----------

  type(ts: TypeSpec, line: number): CT {
    let t = this.baseType(ts, line);
    for (let i = 0; i < ts.ptr; i++) t = pointer(t, i === 0 && ts.isConst);
    return t;
  }

  private baseType(ts: TypeSpec, line: number): CT {
    if (ts.fn) return { k: 'fn', ret: this.type(ts.fn.ret, line), params: ts.fn.params.map((p) => this.param(p).t) };
    if (ts.def?.k === 'enum') return { k: 'enum', e: this.enumOf(ts.def) };
    if (ts.def?.k === 'struct') {
      const s = this.structOf(ts.def);
      if (!s.ready && !ts.ptr) {
        throw new SimError(ts.def.done ? `${s.name} cannot hold another ${s.name} inside itself: it would never end. Use a pointer: ${s.name} *next;` : `${s.name} is only announced here: write ${s.kind} ${s.name} { ... }; before you use it.`, line);
      }
      return { k: 'struct', s };
    }
    switch (ts.name) {
      case 'void':
      case 'auto': // filled from the starting value
        return VOID;
      case 'bool':
      case 'boolean':
        return BOOL;
      case 'char':
        return ts.unsigned ? BYTE : CHAR;
      case 'byte':
      case 'uint8_t':
        return BYTE;
      case 'int8_t':
        return INT(8);
      case 'short':
      case 'int16_t':
        return INT(16, !ts.unsigned);
      case 'word':
      case 'uint16_t':
        return INT(16, false);
      case 'int':
        return ts.unsigned ? this.UINT : this.INT;
      case 'long':
      case 'int32_t':
        return INT(32, !ts.unsigned);
      case 'uint32_t':
        return INT(32, false);
      case 'size_t':
        return this.UINT;
      case 'int64_t':
        return INT(64);
      case 'uint64_t':
        return INT(64, false);
      case 'float':
        return { k: 'float', bits: 32 };
      case 'double':
        return this.DOUBLE;
      case 'String':
        return STR;
      default:
        if (OBJ_CLASSES.has(ts.name)) return { k: 'obj', cls: ts.name };
        throw new SimError(`Unknown type "${ts.name}".`, line);
    }
  }

  /** The type as C++ writes it, for messages. */
  private cpp(t: CT): string {
    switch (t.k) {
      case 'int': {
        const { bits, signed } = t;
        if (bits === this.p.intBits) return signed ? 'int' : 'unsigned int';
        return bits === 8 ? (signed ? 'int8_t' : 'byte') : bits === 32 ? (signed ? 'long' : 'unsigned long') : `${signed ? '' : 'u'}int${bits}_t`;
      }
      case 'float':
        return t.bits === 64 ? 'double' : 'float';
      case 'str':
        return 'String';
      case 'enum':
        return t.e.name || 'enum';
      case 'struct':
        return t.s.name || t.s.kind;
      case 'obj':
        return t.cls;
      case 'arr':
        return `${this.cpp(t.of)}[]`;
      case 'ptr':
        return `${this.cpp(t.to)}*`;
      case 'fn':
        return 'function';
      case 'null':
        return 'nullptr';
      default:
        return t.k;
    }
  }

  /** Runs `read` as if it stood at the top of the sketch, or in a class. */
  private at<T>(cls: Struct | null, read: () => T): T {
    const keep = { scopes: this.scopes, cls: this.cls };
    this.scopes = [this.scopes[0]];
    this.cls = cls;
    try {
      return read();
    } finally {
      this.scopes = keep.scopes;
      this.cls = keep.cls;
    }
  }

  private enumOf(node: EnumNode): EnumInfo {
    const known = this.enums.get(node);
    if (known) return known;
    const e: EnumInfo = { name: node.name, scoped: node.scoped, bits: this.p.intBits, signed: true, items: new Map() };
    this.enums.set(node, e);
    // each name can be used for the ones after it: enum { A = 5, B = A * 2 };
    this.push();
    let next = 0;
    let low = 0;
    let high = 0;
    for (const item of node.items) {
      if (item.value) {
        const { cv } = this.ex(item.value);
        if (cv === undefined || !Number.isInteger(cv)) throw new SimError(`The value of ${item.name} must be a fixed whole number.`, item.line);
        next = cv;
      }
      if (e.items.has(item.name)) throw new SimError(`"${item.name}" is in this enum twice.`, item.line);
      e.items.set(item.name, next);
      this.constant(item.name, { k: 'enum', e }, next, item.line);
      low = Math.min(low, next);
      high = Math.max(high, next);
      next++;
    }
    this.pop();
    if (node.base) {
      const t = this.type(node.base, node.line);
      if (t.k !== 'int' && t.k !== 'char' && t.k !== 'bool') throw new SimError('The numbers of an enum need a whole number type, like enum State : byte { ... }.', node.line);
      e.bits = t.k === 'int' ? t.bits : 8;
      e.signed = t.k === 'int' ? t.signed : false;
    } else {
      const fits = (bits: number, signed: boolean) => (signed ? low >= -(2 ** (bits - 1)) && high < 2 ** (bits - 1) : low >= 0 && high < 2 ** bits);
      const sizes: [number, boolean][] = this.mem.shortEnums && !node.scoped ? [[8, false], [8, true], [16, false], [16, true]] : [[this.p.intBits, true], [this.p.intBits, false]];
      [e.bits, e.signed] = sizes.find(([b, s]) => fits(b, s)) ?? [32, low < 0];
    }
    return e;
  }

  private structOf(node: StructNode): Struct {
    const known = this.structs.get(node);
    if (known) return known;
    const s: Struct = { node, name: node.name, kind: node.kind, id: `${node.name}_${this.uid++}`, fields: [], plain: !node.ctors.length, size: 1, align: 1, ready: false, statics: new Map(), consts: new Map(), methods: new Map(), ctors: [] };
    this.structs.set(node, s);
    if (!node.done) return s;
    this.at(s, () => {
      for (const d of node.inner) {
        if (d.k === 'struct') this.structOf(d);
        else if (!d.scoped) {
          const e = this.enumOf(d);
          for (const [name, v] of e.items) s.consts.set(name, { name, js: num(v), t: { k: 'enum', e }, isConst: true, cv: v, line: d.line });
        }
      }
      for (const f of node.fields) {
        let t = this.type(f.type, f.line);
        if (t.k === 'void') throw new SimError(f.type.name === 'auto' ? '"auto" cannot be used here: write the type.' : 'A variable cannot be void.', f.line);
        if (f.type.ref) throw new SimError(`A reference (${this.cpp(t)} &${f.name}) as a part of a ${s.kind} is not supported in the simulator. Use a pointer: ${this.cpp(t)} *${f.name};`, f.line);
        for (let i = f.dims.length - 1; i >= 0; i--) {
          const e = f.dims[i];
          if (!e && !(f.isStatic && f.init)) throw new SimError(`Give the size of ${f.name}, like ${f.name}[10].`, f.line);
          t = { k: 'arr', of: t, len: e ? this.arraySize(e, f.line) : 0 };
        }
        if (f.isStatic) this.staticPart(s, f, t);
        else {
          s.fields.push({ name: f.name, js: `m_${f.name}`, t, isConst: f.isConst, priv: f.priv, init: f.init, at: 0, line: f.line });
          let of: CT = t;
          while (of.k === 'arr') of = of.of;
          if (f.init || (of.k === 'struct' && !of.s.plain)) s.plain = false;
        }
      }
    });
    layOut(s, this.mem, node.packed);
    s.ready = true;
    this.made.push(s);
    for (const m of node.methods) {
      if (s.fields.some((f) => f.name === m.name)) throw new SimError(`"${m.name}" is a variable and a function of ${s.name} at the same time.`, m.line);
      const list = s.methods.get(m.name) ?? [];
      list.push(this.makeFunc(m, `m_${s.id}_${m.name}_${list.length}`, s));
      s.methods.set(m.name, list);
    }
    s.ctors = node.ctors.map((c, i) => this.makeFunc(c, `c_${s.id}_${i}`, s));
    return s;
  }

  /** static int count; inside a class: one variable for all its objects. */
  private staticPart(s: Struct, f: DeclItem, t: CT) {
    if (this.fn) throw new SimError(`A ${s.kind} inside a function cannot have static parts. Move ${s.name} out of the function.`, f.line);
    const js = `g_${f.name}_${this.uid++}`;
    this.lets.push(js);
    const sym: Sym & { defined: boolean } = { name: f.name, js, t, isConst: f.isConst, isGlobal: true, line: f.line, defined: Boolean(f.init) || f.isConst };
    s.statics.set(f.name, sym);
    if (!f.init) {
      this.init.push(`rt.line = ${f.line}; ${js} = ${this.zero(t)};`);
      return;
    }
    if (!f.isConst) throw new SimError(`Give ${s.name}::${f.name} its value below the ${s.kind}: ${this.cpp(t)} ${s.name}::${f.name} = ...;`, f.line);
    this.init.push(this.startValue(sym, f, t, f.init));
  }

  /** Code that gives a variable its first value; keeps the value of a const number for array sizes. */
  private startValue(sym: Sym, it: DeclItem, t: CT, init: Expr): string {
    let c: string;
    if (it.isConst && isScalar(t) && init.k !== 'list') {
      const o = this.ex(init);
      c = this.coerce(o, t, it.line);
      sym.cv = this.constantAs(o.cv, t);
    } else if (t.k === 'arr' && it.dims[0] === null) {
      const a = this.arrayValue(t.of, null, init, it.line);
      sym.t = { ...t, len: a.len };
      c = a.c;
    } else c = this.initial(t, init, it.line);
    return `rt.line = ${it.line}; ${sym.js} = ${c};`;
  }

  /** The value a constant has as this type, as far as it is known. */
  private constantAs(v: number | undefined, t: CT): number | undefined {
    if (v === undefined) return undefined;
    if (t.k === 'bool') return v ? 1 : 0;
    const bits = t.k === 'int' ? t.bits : t.k === 'char' ? 8 : t.k === 'enum' ? t.e.bits : 0;
    if (!bits) return undefined;
    const signed = t.k === 'int' ? t.signed : t.k === 'enum' ? t.e.signed : this.avr;
    return wrap(v, bits, signed);
  }

  private makeFunc(node: Func, js: string, owner: Struct | null): FuncSym {
    let sig: ReturnType<FuncSym['sig']> | null = null;
    return {
      js,
      name: owner ? `${owner.name}::${node.name}` : node.name,
      node,
      owner,
      sig: () =>
        (sig ??= this.at(owner, () => {
          const ret = this.type(node.ret, node.line);
          if (node.ret.name === 'auto' && !node.ret.def) throw new SimError(`Write what ${node.name}() gives back instead of "auto".`, node.line);
          if (node.ret.ref && isScalar(ret) && !node.ret.isConst) throw new SimError(`Giving back a reference (${this.cpp(ret)}&) is not supported in the simulator. Give back the value: ${this.cpp(ret)} ${node.name}(...).`, node.line);
          if (node.first) {
            const { ret: other, line } = node.first;
            const before = this.type(other, line);
            if (!same(before, ret)) throw new SimError(`${owner ? `${owner.name}::` : ''}${node.name}() gives back ${this.cpp(ret)} here, but ${this.cpp(before)} in line ${line}. Both must be the same.`, node.line);
          }
          const first = node.params.findIndex((p) => p.def);
          const bare = first < 0 ? undefined : node.params.slice(first).find((p) => !p.def);
          if (bare) throw new SimError(`"${bare.name || 'the last one'}" needs a value too, or must stand before "${node.params[first].name}": values that can be left out come last.`, node.line);
          return { ret, params: node.params.map((p) => this.param(p)) };
        })),
    };
  }

  private param(p: Param): ParamInfo {
    let t = this.type(p.type, p.line);
    if (t.k === 'void') throw new SimError(p.type.name === 'auto' ? 'Write the type of every value a function takes: "auto" cannot be used here.' : 'A value of a function cannot be void.', p.line);
    let mode: ParamInfo['mode'] = 'value';
    if (p.dims.length) {
      for (let i = p.dims.length - 1; i > 0; i--) t = { k: 'arr', of: t, len: this.arraySize(p.dims[i]!, p.line) };
      t = pointer(t, p.type.isConst);
    } else if (p.type.ref) {
      if (t.k === 'struct' || t.k === 'obj') mode = 'alias';
      else if (!p.type.isConst || t.k === 'ptr') mode = 'ref';
    }
    return { name: p.name, t, mode, def: p.def, isConst: p.isConst || (p.type.ref && p.type.isConst && t.k !== 'ptr'), isList: p.dims.length > 0, line: p.line };
  }

  /** Makes the types written in a statement known: the names of its enums, and its structs. */
  private declareTypes(defs: (StructNode | EnumNode)[]) {
    for (const d of defs) {
      if (d.k === 'struct') this.structOf(d);
      else {
        const e = this.enumOf(d);
        if (!d.scoped) for (const x of d.items) this.constant(x.name, { k: 'enum', e }, e.items.get(x.name)!, x.line);
      }
    }
  }

  // ---------- turning a value into another type ----------

  /** Code for `o` as a value of type `to`. explicit: the sketch asked for it, as in (int)x. alias: the struct itself will do, no copy. */
  private coerce(o: Out, to: CT, line: number, opt: { what?: string; explicit?: boolean; alias?: boolean } = {}): string {
    const from = o.t;
    if (o.list) return this.initial(to, o.list, line);
    if (to.k === 'void') return o.c;
    if (from.k === 'void') throw new SimError(o.name ? `${o.name}() gives nothing back (void), so there is no value to use here.` : 'There is no value to use here.', line);
    if (from.k === 'fn' && to.k !== 'fn') throw new SimError(callIt(o), line);
    switch (to.k) {
      case 'int':
      case 'char':
      case 'float':
      case 'enum': {
        if (from.k === 'str') throw new SimError(to.k === 'char' ? "Cannot store text in a char. Use 'x' (single quotes) for one character." : `Cannot store text in a number. Use ${to.k === 'float' ? '.toFloat()' : '.toInt()'} to convert a String.`, line);
        if (isChars(from)) throw new SimError(to.k === 'char' ? "Cannot store text in a char. Use 'x' (single quotes) for one character." : `Cannot store text in a number. Use ${to.k === 'float' ? 'atof(text)' : 'atoi(text)'} to convert it.`, line);
        if (from.k === 'null') return '0';
        const number = isNum(from) || (from.k === 'enum' && (opt.explicit || same(from, to)));
        if (from.k === 'enum' && !number) throw new SimError(`${say(from)} is no number by itself, because it is an enum class. Write (int)${o.name ?? 'x'} to get its number.`.replace(/^a/, 'A'), line);
        if (!number) throw new SimError(`Cannot use ${say(from)} as a number.${from.k === 'ptr' ? ` Write *${o.name ?? 'p'} for the value it points to.` : ''}`, line);
        if (to.k === 'float') return o.c;
        if (to.k === 'enum') {
          if (from.k === 'enum' && from.e !== to.e && !opt.explicit) throw new SimError(`This is a ${from.e.name}, but it needs to be a ${to.e.name}.`, line);
          if (same(from, to)) return o.c;
          if (to.e.scoped && !opt.explicit) throw new SimError(`A number is not a ${to.e.name} by itself. Write a name like ${to.e.name}::${[...to.e.items.keys()][0] ?? 'NAME'}, or (${to.e.name})${o.name ?? 'x'}.`, line);
          return `rt.w(${o.c}, ${to.e.bits}, ${to.e.signed})`;
        }
        if (to.k === 'char') return from.k === 'char' ? o.c : `rt.w(${o.c}, 8, ${this.avr})`;
        if (from.k === 'int' && from.bits === to.bits && from.signed === to.signed) return o.c;
        if (from.k === 'bool') return o.c;
        return o.cv !== undefined && wrap(o.cv, to.bits, to.signed) === o.cv ? o.c : `rt.w(${o.c}, ${to.bits}, ${to.signed})`;
      }
      case 'bool':
        if (from.k === 'bool') return o.c;
        if (from.k === 'str') return `(${o.c}.length ? 1 : 0)`;
        if (isNum(from) || (from.k === 'enum' && opt.explicit)) return `((${o.c}) ? 1 : 0)`;
        if (from.k === 'ptr') return `((${o.c}) !== null ? 1 : 0)`;
        if (from.k === 'null') return '0';
        throw new SimError(`Cannot use ${say(from)} as true or false.`, line);
      case 'str': {
        if (isText(from)) return this.textOf(o);
        if (from.k === 'null') return '""';
        const { c, tag: kind } = this.printable(o, line, 'turned into text');
        return `rt.str(${c}, '${kind}')`;
      }
      case 'obj': {
        if (from.k === 'obj' && from.cls === to.cls) return o.c;
        throw new SimError(`Expected a ${to.cls} ${opt.what ?? 'value'}.${from.k === 'ptr' && same(from.to, to) ? ` Write *${o.name ?? 'p'} for the ${to.cls} it points to.` : ''}`, line);
      }
      case 'struct': {
        if (from.k === 'struct' && from.s === to.s) return o.fresh || opt.alias ? o.c : `k_${to.s.id}(${o.c})`;
        // a value for a constructor with one parameter: Led led = 13;
        const s = to.s as Struct;
        const takes = s.ctors.filter((c) => c.sig().params.length && c.sig().params.slice(1).every((p) => p.def) && this.score(o, c.sig().params[0]) >= 0);
        if (takes.length) {
          const c = this.pick(takes, [o], s.name, line);
          return `(yield* ${c.js}(n_${s.id}()${this.passAll(c, [o], line).map((x) => `, ${x}`).join('')}))`;
        }
        throw new SimError(from.k === 'ptr' && same(from.to, to) ? `Expected a ${s.name} ${opt.what ?? 'value'}, but this is a pointer. Write *${o.name ?? 'p'}.` : `Expected a ${s.name} ${opt.what ?? 'value'}, not ${say(from)}.`, line);
      }
      case 'ptr':
        return this.toPointer(o, to, line, opt.explicit);
      case 'fn': {
        if (from.k === 'null' || (from.k === 'int' && o.cv === 0)) return 'null';
        if (from.k !== 'fn') throw new SimError(`Expected the name of a function, not ${say(from)}.`, line);
        if (from.params.length !== to.params.length || !same(from.ret, to.ret) || !from.params.every((p, i) => same(p, to.params[i]))) throw new SimError(`The function ${o.name ?? ''} takes or gives back other values than expected here.`.replace('  ', ' '), line);
        return o.c;
      }
      case 'arr':
        throw new SimError(`Expected an array ${opt.what ?? 'value'}.`, line);
      case 'null':
        return 'null';
    }
  }

  private toPointer(o: Out, to: CT & { k: 'ptr' }, line: number, explicit = false): string {
    const from = decay(o.t);
    if (from.k === 'null' || (from.k === 'int' && o.cv === 0)) return 'null';
    if (from.k === 'ptr') {
      if (same(from.to, to.to) || to.to.k === 'void' || (explicit && from.to.k === 'void')) return o.c;
      // char, byte and int8_t are all one byte; for a bool the real compiler wants (byte *) before it
      const small = (t: CT) => t.k === 'char' || (explicit && t.k === 'bool') || (t.k === 'int' && t.bits === 8);
      if (small(from.to) && small(to.to)) return o.c;
      const ints = from.to.k === 'int' && to.to.k === 'int' && from.to.bits === to.to.bits;
      if (explicit && ints) return o.c;
      if (explicit) throw new SimError(`Looking at ${this.cpp(from.to)} values as ${this.cpp(to.to)} through a pointer is not supported in the simulator. Copy the bytes with memcpy() instead.`, line);
      throw new SimError(`This needs a pointer to ${this.cpp(to.to)}, but ${o.name ?? 'it'} points to ${this.cpp(from.to)}.`, line);
    }
    if (from.k === 'str' && to.to.k === 'char') throw new SimError(`This needs a char text, not a String. Write ${o.name ?? 'text'}.c_str().`, line);
    if (same(from, to.to)) throw new SimError(`This needs a pointer: write &${o.name ?? 'x'}.`, line);
    throw new SimError(`This needs ${to.to.k === 'char' ? 'a text' : `a pointer or an array of ${this.cpp(to.to)}`}, not ${say(from)}.`, line);
  }

  /** Code for text as a JavaScript string. Only for types that isText() accepts. */
  private textOf(o: Out): string {
    if (o.lit !== undefined) return JSON.stringify(o.lit.split('\0')[0]);
    return o.t.k === 'str' ? o.c : `rt.s.text(${o.c})`;
  }

  /** A value as print() takes it: its code, and a letter for its type. */
  private printable(o: Out, line: number, what = 'printed'): { c: string; tag: string } {
    const { t } = o;
    if (isText(t)) return { c: this.textOf(o), tag: 's' };
    if (isNum(t)) return { c: o.c, tag: tag(t) };
    if (t.k === 'enum') throw new SimError(`A ${t.e.name} is an enum class and cannot be ${what} by itself. Write (int)${o.name ?? 'x'} for its number.`, line);
    const bytes = decay(t);
    if (bytes.k === 'ptr') {
      const { to } = bytes;
      const text = to.k === 'int' && to.bits === 8 ? ' If it holds text, write (char*) before it.' : '';
      throw new SimError(t.k === 'arr' ? `A whole array cannot be ${what}. Use a loop and take one element at a time, like ${o.name ?? 'list'}[i].${text}` : `A pointer cannot be ${what}. Write *${o.name ?? 'p'} for the value it points to.${text}`, line);
    }
    if (t.k === 'void') throw new SimError(`${o.name ? `${o.name}()` : 'This'} gives nothing back (void), so there is nothing to be ${what}.`, line);
    if (t.k === 'fn') throw new SimError(callIt(o), line);
    if (t.k === 'struct') throw new SimError(`${say(t)} cannot be ${what} as a whole. Take its parts one by one${t.s.fields[0] ? `, like ${o.name ?? 'x'}.${t.s.fields[0].name}` : ''}.`.replace(/^a/, 'A'), line);
    throw new SimError(`${say(t)} cannot be ${what}.`.replace(/^a/, 'A'), line);
  }

  /** Result type of arithmetic on a and b. */
  private arith(a: CT, b: CT): CT {
    if (a.k === 'float' || b.k === 'float') return { k: 'float', bits: Math.max(a.k === 'float' ? a.bits : 32, b.k === 'float' ? b.bits : 32) };
    const bits = (t: CT) => (t.k === 'int' ? t.bits : t.k === 'enum' ? t.e.bits : this.p.intBits);
    const ab = Math.max(bits(a), bits(b), this.p.intBits);
    const unsigned = (t: CT) => t.k === 'int' && !t.signed && t.bits >= ab;
    return INT(ab, !(unsigned(a) || unsigned(b)));
  }

  // ---------- names ----------

  private push() {
    this.scopes.push(new Map());
  }
  private pop() {
    this.scopes.pop();
  }

  private checkName(name: string, line: number) {
    if (this.scopes[this.scopes.length - 1].has(name)) throw new SimError(`"${name}" is already declared here.`, line);
    if (own(this.p.constants, name) || ['HIGH', 'LOW', 'INPUT', 'OUTPUT', 'INPUT_PULLUP'].includes(name)) {
      throw new SimError(`"${name}" is a built-in name on this board: pick another variable name.`, line);
    }
  }

  private declare(name: string, t: CT, isConst: boolean, line: number, lasting = false): Sym {
    this.checkName(name, line);
    const isGlobal = this.scopes.length === 1;
    const sym: Sym = { name, js: `${isGlobal || lasting ? 'g' : 'v'}_${name}_${this.uid++}`, t, isConst, isGlobal, isLocal: !isGlobal && !lasting, line };
    this.scopes[this.scopes.length - 1].set(name, sym);
    return sym;
  }

  private constant(name: string, t: CT, v: number, line: number) {
    this.checkName(name, line);
    this.scopes[this.scopes.length - 1].set(name, { name, js: num(v), t, isConst: true, cv: v, line });
  }

  /** A part of the class the code is in: x for this->x. */
  private ownPart(name: string, line: number): Sym | undefined {
    const s = this.cls;
    if (!s) return undefined;
    const f = s.fields.find((x) => x.name === name);
    if (!f) return s.statics.get(name) ?? s.consts.get(name);
    if (!this.fn || this.fn.f.owner !== s || this.fn.f.node.isStatic) throw new SimError(`"${name}" belongs to one ${s.name}, so it cannot be used here, where there is no ${s.name}.`, line);
    return { name, js: `self.${f.js}`, t: f.t, isConst: f.isConst || (Boolean(this.fn.f.node.isConst)), ref: `rt.m.part(self, '${f.js}')`, line: f.line };
  }

  private find(name: string, line: number): Sym | undefined {
    for (let i = this.scopes.length - 1; i > 0; i--) {
      const s = this.scopes[i].get(name);
      if (s) return s;
    }
    return this.ownPart(name, line) ?? this.scopes[0].get(name);
  }

  private suggest(name: string): string {
    if (REGISTER.test(name)) return ' It is a register of the chip, and the simulator has no registers. Use digitalWrite(), digitalRead(), analogRead() or millis() instead.';
    const parts = this.cls ? [...this.cls.fields.map((f) => f.name), ...this.cls.methods.keys(), ...this.cls.statics.keys()] : [];
    return didYouMean(name, [...this.scopes.flatMap((s) => [...s.keys()]), ...parts, ...this.funcs.keys(), ...Object.keys(this.p.constants), ...BUILTIN_NAMES, ...OTHER_NAMES]);
  }

  private temp(): string {
    const n = this.temps++;
    this.maxTemps = Math.max(this.maxTemps, this.temps);
    return `t${n}`;
  }

  private takeTemps(): string {
    const code = this.maxTemps ? `let ${Array.from({ length: this.maxTemps }, (_, i) => `t${i}`).join(', ')};` : '';
    this.temps = this.maxTemps = 0;
    return code;
  }

  // ---------- program ----------

  program(prog: Program): string {
    for (const f of prog.announced) this.announced.set(f.name, f);
    // Every function is known first, so they can call each other in any order.
    for (const f of prog.funcs) {
      if (BUILTIN_NAMES.has(f.name) || SERIALS.has(f.name)) throw new SimError(`"${f.name}" is a built-in function: give your function another name.`, f.line);
      const list = this.funcs.get(f.name) ?? [];
      list.push(this.makeFunc(f, `f_${f.name}${list.length ? `_${list.length}` : ''}`, null));
      this.funcs.set(f.name, list);
    }
    if (!this.funcs.has('setup')) throw new SimError('Every sketch needs a void setup() { } function.', 1);
    if (!this.funcs.has('loop')) throw new SimError('Every sketch needs a void loop() { } function.', 1);

    for (const g of prog.globals) {
      this.temps = 0;
      if (g.k === 'types') this.declareTypes(g.defs);
      else this.init.push(...this.decl(g));
    }
    const temps = this.takeTemps();
    const bodies: string[] = [];
    for (const list of this.funcs.values()) for (const f of list) bodies.push(this.func(f));
    // structs made inside functions are found while those are compiled
    for (let i = 0; i < this.made.length; i++) bodies.push(...this.structCode(this.made[i]));
    for (const s of this.made) for (const v of s.statics.values()) if (!v.defined) throw new SimError(`${s.name}::${v.name} has no place in memory yet. Add this line below the ${s.kind}: ${this.cpp(v.t)} ${s.name}::${v.name};`, v.line);
    this.checkShared();
    return [
      '"use strict";',
      ...(this.lets.length ? [`let ${this.lets.join(', ')};`] : []),
      ...[...this.descs].map(([code, name]) => `const ${name} = ${code};`),
      ...bodies,
      'return function* main() {',
      temps,
      ...this.init,
      '  yield* f_setup();',
      '  for (;;) {',
      '    yield* f_loop();',
      `    ${PAUSE}`,
      '  }',
      '};',
    ].join('\n');
  }

  private func(f: FuncSym): string {
    const { node, owner } = f;
    const sig = f.sig();
    const isCtor = Boolean(owner?.ctors.includes(f));
    if (!node.body) throw new SimError(`${f.name}() is announced, but its code is missing.`, node.line);
    this.fn = { f, isCtor, reads: new Set(), writes: new Set() };
    this.used.set(f, this.fn);
    this.cls = owner;
    this.scopes = [this.scopes[0]];
    this.temps = this.maxTemps = 0;
    this.push();
    const names = sig.params.map((p) => {
      if (!p.name) return `v_${this.uid++}`;
      const s = this.declare(p.name, p.t, p.isConst, p.line);
      s.isListParam = p.isList;
      if (p.mode === 'alias') s.isLocal = false;
      if (p.mode !== 'ref') return s.js;
      s.ref = s.js;
      s.js = `${s.js}.v`;
      return s.ref;
    });
    if (owner && !node.isStatic) names.unshift('self');
    const start = isCtor ? this.partValues(owner!, node) : [];
    const body = node.body.body.map((s) => this.stmt(s));
    this.pop();
    const { ret } = sig;
    if (isCtor) body.push('return self;');
    else if (ret.k !== 'void' && node.body.body[node.body.body.length - 1]?.k !== 'return') body.push(`return rt.noReturn(${JSON.stringify(f.name)}, ${node.line}, ${isScalar(ret) ? this.zero(ret) : 'undefined'});`);
    const temps = this.takeTemps();
    this.fn = null;
    this.cls = null;
    return `function* ${f.js}(${names.join(', ')}) {\n${temps}\n${PAUSE}\n${[...start, ...body].join('\n')}\n}`;
  }

  /** Starting values of all parts, before the code of a constructor runs: Led(int p) : pin(p) { } */
  private partValues(s: Struct, node: Func | null): string[] {
    const inits = node?.inits ?? [];
    if (inits.length === 1 && inits[0].name === s.name) {
      // Led() : Led(13) { }  uses another constructor
      const outs = inits[0].args.map((a) => this.arg(a));
      const c = this.pick(s.ctors, outs, s.name, inits[0].line);
      return [`yield* ${c.js}(${['self', ...this.passAll(c, outs, inits[0].line)].join(', ')});`];
    }
    const seen = new Set<string>();
    for (const i of inits) {
      if (!s.fields.some((f) => f.name === i.name)) throw new SimError(`"${i.name}" is not a part of ${s.kind} ${s.name}.${didYouMean(i.name, s.fields.map((f) => f.name))}`, i.line);
      if (seen.has(i.name)) throw new SimError(`"${i.name}" gets its starting value twice.`, i.line);
      seen.add(i.name);
    }
    const out: string[] = [];
    for (const f of s.fields) {
      const i = inits.find((x) => x.name === f.name);
      let c: string | null = null;
      if (i) {
        const list: Expr & { k: 'list' } = { k: 'list', items: i.args, line: i.line };
        if (f.t.k === 'struct') c = i.list ? this.initial(f.t, list, i.line) : this.construct(f.t.s as Struct, i.args, i.line);
        else if (f.t.k === 'obj') c = this.makeObject(f.t.cls, i.args, i.line);
        else if (!i.args.length) c = this.fresh(f.t, i.line);
        else if (f.t.k === 'arr' && !i.list) throw new SimError(`Fill the array ${f.name} with braces: ${f.name}{1, 2, 3}.`, i.line);
        else c = this.initial(f.t, list, i.line);
      } else if (f.init) c = this.initial(f.t, f.init, f.line);
      else if (this.zeroPart(f.t, s) === 'null' && !(f.t.k === 'ptr' || f.t.k === 'fn')) c = this.fresh(f.t, f.line);
      if (c !== null) out.push(`rt.line = ${i?.line ?? f.line}; self.${f.js} = ${c};`);
    }
    return out;
  }

  /** The functions every struct has: new, copy, assign, and the ones the sketch wrote. */
  private structCode(s: Struct): string[] {
    const { id } = s;
    const parts = (code: (f: Struct['fields'][number]) => string) => s.fields.map((f) => `${f.js}: ${code(f)}`).join(', ');
    const out = [
      `function n_${id}() { return { ${parts((f) => this.zeroPart(f.t, s))} }; }`,
      `function k_${id}(o) { return { ${parts((f) => this.copyOf(f.t, `o.${f.js}`))} }; }`,
      `function a_${id}(d, o) { ${s.fields.map((f) => `${this.copyInto(f.t, `d.${f.js}`, `o.${f.js}`)};`).join(' ')} return d; }`,
    ];
    if (!s.plain && !s.ctors.length) {
      // no constructor, but parts with a starting value
      this.at(s, () => {
        this.temps = this.maxTemps = 0;
        const lines = this.partValues(s, null);
        out.push(`function* d_${id}() { ${this.takeTemps()} const self = n_${id}();\n${lines.join('\n')}\nreturn self; }`);
      });
    }
    for (const c of s.ctors) out.push(this.func(c));
    for (const list of s.methods.values()) for (const m of list) if (m.node.body) out.push(this.func(m));
    return out;
  }

  /** What a part holds before its constructor or starting value comes. Things that need a constructor stay empty until then. */
  private zeroPart(t: CT, s: Struct): string {
    if (t.k === 'struct') return t.s.plain ? `n_${t.s.id}()` : 'null';
    if (t.k === 'obj') return s.plain ? `rt.make('${t.cls}', [])` : 'null';
    if (t.k !== 'arr') return this.zero(t);
    const one = this.zeroPart(t.of, s);
    if (one === 'null' && t.of.k !== 'ptr' && t.of.k !== 'fn') return 'null';
    return isScalar(t.of) ? `rt.arr(${t.len}, [], ${one})` : `rt.m.many(${t.len}, [], () => ${one})`;
  }

  private copyOf(t: CT, c: string): string {
    if (t.k === 'struct') return `k_${t.s.id}(${c})`;
    if (t.k !== 'arr') return c;
    if (t.of.k === 'struct') return `rt.m.copy(${c}, k_${t.of.s.id})`;
    return t.of.k === 'arr' ? `rt.m.copy(${c}, (o) => ${this.copyOf(t.of, 'o')})` : `rt.m.copy(${c})`;
  }

  private copyInto(t: CT, to: string, from: string): string {
    if (t.k === 'struct') return `a_${t.s.id}(${to}, ${from})`;
    if (t.k !== 'arr') return `${to} = ${from}`;
    if (t.of.k === 'struct') return `rt.m.into(${to}, ${from}, a_${t.of.s.id})`;
    return t.of.k === 'arr' ? `rt.m.into(${to}, ${from}, (d, o) => ${this.copyInto(t.of, 'd', 'o')})` : `rt.m.into(${to}, ${from})`;
  }

  /** A variable changed by an interrupt function and used elsewhere must be volatile, or a real board may miss the change. */
  private checkShared() {
    for (const [f] of this.isrs) {
      for (const v of this.used.get(f)?.writes ?? []) {
        if (v.isVolatile || !isScalar(v.t) || v.t.k === 'str') continue;
        if (![...this.used.values()].some((u) => u.f !== f && u.reads.has(v))) continue;
        this.notes.push({ line: v.line, message: `"${v.name}" is changed by the interrupt function ${f.name}(), so write volatile in front of it: volatile ${this.cpp(v.t)} ${v.name}. Without it, a real board may not notice the change.` });
      }
    }
  }

  // ---------- variables and their starting values ----------

  private decl(d: Decl): string[] {
    return d.items.map((it) => this.declItem(d, it));
  }

  private declItem(d: Decl, it: DeclItem): string {
    const { line } = it;
    const start = `rt.line = ${line}; `;
    if (it.owner) return this.staticValue(it);
    const global = this.scopes.length === 1;
    const lasting = global || d.isStatic;
    const auto = it.type.name === 'auto' && !it.type.def && !it.type.fn;
    let first: Out | null = null;
    let t: CT;
    if (auto) {
      if (!it.init || it.dims.length) throw new SimError('"auto" needs a starting value.', line);
      if (it.init.k === 'list') throw new SimError('"auto" cannot take a list in braces: write the type.', line);
      first = this.ex(it.init);
      t = first.t.k === 'null' ? pointer(VOID) : it.type.ref ? first.t : decay(first.t, first.isConst);
      if (t.k === 'void') throw new SimError(`${first.name ? `${first.name}()` : 'This'} gives nothing back (void), so "${it.name}" would have no value.`, line);
      if (it.type.ptr && t.k !== 'ptr') throw new SimError(`"${it.name}" is written as a pointer, but its starting value is ${say(t)}.`, line);
    } else t = this.type(it.type, line);
    if (t.k === 'void') throw new SimError('A variable cannot be void.', line);
    if (it.type.ref) return this.refItem(it, t, first, lasting);

    let value: string;
    let cv: number | undefined;
    if (it.dims.length) {
      const dims = it.dims.map((e) => (e ? this.arraySize(e, line, it.dims.length > 1) : null));
      for (let i = dims.length - 1; i > 0; i--) t = { k: 'arr', of: t, len: dims[i]! };
      if (dims[0] !== null) this.reserve({ k: 'arr', of: t, len: dims[0] }, d, it, lasting);
      const a = this.arrayValue(t, dims[0], it.init, line);
      t = { k: 'arr', of: t, len: a.len };
      if (dims[0] === null) this.reserve(t, d, it, lasting);
      value = a.c;
    } else {
      if (t.k === 'struct') this.reserve(t, d, it, lasting);
      if (it.args) value = t.k === 'struct' ? this.construct(t.s as Struct, it.args, line) : t.k === 'obj' ? this.makeObject(t.cls, it.args, line) : this.oneValue(t, it.args, line);
      else if (first) value = this.coerce(first, t, line);
      else if (!it.init) {
        if (it.isConst && isScalar(t)) throw new SimError(`"${it.name}" is const, so it needs its value right here: const ${this.cpp(t)} ${it.name} = ...;`, line);
        value = this.fresh(t, line);
      } else if (isScalar(t) && it.init.k !== 'list') {
        const o = this.ex(it.init);
        value = this.coerce(o, t, line);
        if (it.isConst) cv = this.constantAs(o.cv, t);
      } else value = this.initial(t, it.init, line);
    }
    const sym = this.declare(it.name, t, it.isConst, line, lasting);
    sym.isVolatile = d.isVolatile;
    if (cv !== undefined) sym.cv = cv;
    if (lasting) this.lets.push(sym.js);
    if (global) return `${start}${sym.js} = ${value};`;
    if (lasting) {
      // a static variable gets its value the first time the code comes here
      this.lets.push(`${sym.js}_ok`);
      return `if (!${sym.js}_ok) { ${sym.js}_ok = 1; ${start}${sym.js} = ${value}; }`;
    }
    if (this.hoist) {
      this.hoist.push(sym.js);
      return `${start}${sym.js} = ${value};`;
    }
    return `${start}let ${sym.js} = ${value};`;
  }

  /** int &x = list[2]; another name for the same variable. */
  private refItem(it: DeclItem, t: CT, first: Out | null, lasting: boolean): string {
    const { line } = it;
    if (!it.init) throw new SimError(`The reference "${it.name}" needs a variable to stand for: ${this.cpp(t)} &${it.name} = other;`, line);
    const o = first ?? this.arg(it.init);
    let c: string;
    let byRef = false;
    if (t.k === 'struct' || t.k === 'obj') c = this.coerce(o, t, line, { alias: true });
    else if (t.k === 'arr') c = o.c;
    else if (it.type.isConst && t.k !== 'ptr') c = this.coerce(o, t, line);
    else {
      c = this.reference(o, t, line, `"${it.name}"`);
      byRef = true;
    }
    const sym = this.declare(it.name, t, it.isConst || Boolean(o.isConst && !byRef), line, lasting);
    const name = sym.js;
    sym.isLocal = false;
    if (byRef) {
      sym.ref = name;
      sym.js = `${name}.v`;
    }
    if (lasting) this.lets.push(name);
    else if (this.hoist) this.hoist.push(name);
    return `rt.line = ${line}; ${lasting || this.hoist ? '' : 'let '}${name} = ${c};`;
  }

  /** Code for a reference to a number, a String or a pointer variable. */
  private reference(o: Out, t: CT, line: number, who: string): string {
    if (!o.place) throw new SimError(o.isConst && o.name ? `"${o.name}" is const, but ${who} can change its value.` : `${who} can change its value, so it needs a variable here, not a fixed value or a calculation.`, line);
    this.changeable(o, line);
    if (!same(o.t, t)) throw new SimError(`${who} changes ${withArticle(this.cpp(t))}, but ${o.name ? `"${o.name}"` : 'this'} is ${withArticle(this.cpp(o.t))}. Both must have the same type.`, line);
    const p = o.place();
    return p.pre ? `(${p.pre}${p.ref})` : p.ref;
  }

  /** int Led::count = 0; */
  private staticValue(it: DeclItem): string {
    const s = this.structOf(it.owner!);
    const sym = s.statics.get(it.name);
    if (!sym) throw new SimError(`${s.name} has no static part "${it.name}". Write static ${this.cpp(this.type(it.type, it.line))} ${it.name}; inside ${s.kind} ${s.name}.`, it.line);
    if (sym.defined && !sym.isConst) throw new SimError(`${s.name}::${it.name} gets its value twice.`, it.line);
    sym.defined = true;
    return this.at(s, () => {
      if (it.init) return this.startValue(sym, it, sym.t, it.init);
      const c = it.args ? (sym.t.k === 'struct' ? this.construct(sym.t.s as Struct, it.args, it.line) : this.oneValue(sym.t, it.args, it.line)) : this.fresh(sym.t, it.line);
      return `rt.line = ${it.line}; ${sym.js} = ${c};`;
    });
  }

  private oneValue(t: CT, args: Expr[], line: number): string {
    if (args.length !== 1) throw new SimError('Give one starting value in brackets.', line);
    return this.coerce(this.ex(args[0]), t, line);
  }

  private arraySize(e: Expr, line: number, several = false): number {
    const { cv, t } = this.ex(e);
    if (cv === undefined || t.k === 'float') throw new SimError(several ? 'The sizes of an array must be constant numbers.' : 'The size of an array must be a constant number.', line);
    if (cv < 0) throw new SimError(`The size of an array cannot be negative (${cv}).`, line);
    return cv;
  }

  /** Zero for numbers, "" for a String, nothing for a pointer. */
  private zero(t: CT): string {
    return t.k === 'str' ? '""' : t.k === 'ptr' || t.k === 'fn' || t.k === 'null' ? 'null' : '0';
  }

  /** A new value without anything given for it. */
  private fresh(t: CT, line: number): string {
    if (t.k === 'struct') return this.construct(t.s as Struct, [], line);
    if (t.k === 'obj') return `rt.make('${t.cls}', [])`;
    return t.k === 'arr' ? this.items(t.of, t.len, [], line) : this.zero(t);
  }

  /** A new value from what the sketch wrote after "=". */
  private initial(t: CT, e: Expr, line: number): string {
    if (t.k === 'arr') return this.arrayValue(t.of, t.len, e, line).c;
    if (e.k !== 'list') return this.coerce(this.ex(e), t, line);
    if (t.k === 'struct') {
      const s = t.s as Struct;
      if (s.ctors.length) return this.construct(s, e.items, line);
      if (!e.items.length) return this.fresh(t, line);
      if (e.items.length === 1 && !e.names && e.items[0].k !== 'list') {
        // Point p{other};
        const o = this.ex(e.items[0]);
        if (same(o.t, t)) return this.coerce(o, t, line);
        return this.allParts(s, { items: e.items, pos: 0, out: o, line: e.line });
      }
      return this.allParts(s, { items: e.items, names: e.names, pos: 0, line: e.line });
    }
    if (t.k === 'obj') return this.makeObject(t.cls, e.items, line);
    if (!e.items.length) return this.zero(t);
    if (e.items.length > 1) throw new SimError('Braces { } with several values are only for arrays and structs.', line);
    return this.initial(t, e.items[0], line);
  }

  private allParts(s: Struct, cur: Cursor): string {
    if (this.avr && s.fields.some((f) => f.init)) {
      throw new SimError(`${s.name} has starting values inside the ${s.kind}, so on the ${this.p.board.name} it cannot be filled with { }. Give ${s.name} a constructor, or remove the starting values.`, cur.line);
    }
    if (s.fields.some((f) => f.priv)) throw new SimError(`${s.name} has private parts, so it cannot be filled with { }. Give it a constructor: ${s.name}(...) { ... }.`, cur.line);
    const c = this.parts(s, cur);
    if (cur.pos < cur.items.length) throw new SimError(`Too many values: ${s.name} has ${plural(s.fields.length, 'part')}.`, cur.line);
    return c;
  }

  /** The parts of a struct, from the values in braces. */
  private parts(s: Struct, cur: Cursor): string {
    if (cur.names) {
      const names = s.fields.map((f) => f.name);
      cur.items.forEach((_, i) => {
        const name = cur.names![i];
        if (name === undefined) throw new SimError('Name all the values, or none of them.', cur.line);
        if (!names.includes(name)) throw new SimError(`${s.name} has no part "${name}".${didYouMean(name, names)}`, cur.line);
        if (i && names.indexOf(name) <= names.indexOf(cur.names![i - 1])) throw new SimError(`Write the values in the same order as in ${s.kind} ${s.name}: ${names.join(', ')}.`, cur.line);
      });
    }
    const out = s.fields.map((f) => {
      const given = cur.pos < cur.items.length && (!cur.names || cur.names[cur.pos] === f.name);
      return `${f.js}: ${given ? this.fill(f.t, cur) : f.init ? this.at(s, () => this.initial(f.t, f.init!, f.line)) : this.fresh(f.t, cur.line)}`;
    });
    return `({ ${out.join(', ')} })`;
  }

  /** Takes as many values from a list as one value of this type needs. */
  private fill(t: CT, cur: Cursor): string {
    if (++this.nodes > MAX_NODES) throw new SimError('This sketch is too big for the simulator.', cur.line);
    const e = cur.items[cur.pos];
    if (e.k === 'list') {
      cur.pos++;
      return this.initial(t, e, e.line);
    }
    if (t.k === 'arr') {
      const text = literal(e, t.of);
      if (text !== null) {
        cur.pos++;
        return this.chars(text, t.len, e.line).c;
      }
      // values without their own braces: {1, 2, 3, 4} for [2][2]
      const out: string[] = [];
      while (cur.pos < cur.items.length && out.length < t.len) out.push(this.fill(t.of, cur));
      return this.items(t.of, t.len, out, e.line);
    }
    const o = (cur.out ??= this.ex(e));
    if (t.k === 'struct' && !same(o.t, t) && !(t.s as Struct).ctors.length) {
      if (!t.s.fields.length) throw new SimError(`${t.s.name} has no parts, so it takes no values.`, e.line);
      return this.parts(t.s as Struct, cur);
    }
    cur.out = undefined;
    cur.pos++;
    return this.coerce(o, t, e.line, { what: 'array value' });
  }

  private arrayValue(of: CT, len: number | null, e: Expr | undefined, line: number): { c: string; len: number } {
    if (!e) {
      if (len === null) throw new SimError('Give the size of the array, like [5], or its values, like = {1, 2, 3}.', line);
      return { c: this.items(of, len, [], line), len };
    }
    const text = literal(e, of);
    if (text !== null) return this.chars(text, len, line);
    if (e.k !== 'list') throw new SimError('An array is filled with a list in braces, like {1, 2, 3}.', line);
    if (e.names) throw new SimError('Names like .x = are only for the parts of a struct.', line);
    const cur: Cursor = { items: e.items, pos: 0, line: e.line };
    const out: string[] = [];
    while (cur.pos < cur.items.length && (len === null || out.length < len)) {
      const { pos } = cur;
      out.push(this.fill(of, cur));
      if (cur.pos === pos) break;
    }
    if (cur.pos < cur.items.length) throw new SimError(`Too many values: the array has room for ${len ?? 0}.`, line);
    return { c: this.items(of, len ?? out.length, out, line), len: len ?? out.length };
  }

  /** char name[] = "Ana"; one number per letter, and a 0 at the end. */
  private chars(text: string, len: number | null, line: number): { c: string; len: number } {
    // letters such as é or ° take two places
    const bytes = [...new TextEncoder().encode(text)];
    const n = len ?? bytes.length + 1;
    if (bytes.length + 1 > n) throw new SimError(`The text "${text.length > 20 ? `${text.slice(0, 20)}…` : text}" needs ${bytes.length + 1} places (${plural(bytes.length, 'letter')} and a closing 0), but the array has room for ${n}.`, line);
    return { c: `rt.arr(${n}, [${bytes.map((b) => (this.avr && b > 127 ? b - 256 : b)).join(', ')}], 0)`, len: n };
  }

  private items(of: CT, n: number, out: string[], line: number): string {
    const list = `[${out.join(', ')}]`;
    if (isScalar(of)) return `rt.arr(${n}, ${list}, ${this.zero(of)})`;
    if (out.length === n) return list;
    const one = this.fresh(of, line);
    return one.includes('yield') ? `(yield* rt.m.build(${n}, ${list}, function* () { return ${one}; }))` : `rt.m.many(${n}, ${list}, () => ${one})`;
  }

  /** A new struct: Led(13), or Led led; */
  private construct(s: Struct, args: Expr[], line: number): string {
    this.mustFit(s.size, line);
    if (!s.ctors.length) {
      if (!args.length) return s.plain ? `n_${s.id}()` : `(yield* d_${s.id}())`;
      const o = args.length === 1 ? this.arg(args[0]) : null;
      if (o && !o.list && o.t.k === 'struct' && o.t.s === s) return this.coerce(o, o.t, line);
      throw new SimError(`${s.name} has no constructor, so it takes no values in ( ). Fill it with braces: ${s.name} name = { ... };`, line);
    }
    const outs = args.map((a) => this.arg(a));
    if (outs.length === 1 && outs[0].t.k === 'struct' && outs[0].t.s === s) return this.coerce(outs[0], outs[0].t, line);
    const c = this.pick(s.ctors, outs, s.name, line);
    return `(yield* ${c.js}(${[`n_${s.id}()`, ...this.passAll(c, outs, line)].join(', ')}))`;
  }

  /** A new library object: LedControl(12, 11, 10, 1) */
  private makeObject(cls: string, args: Expr[], line: number): string {
    const outs = args.map((a) => (a.k === 'id' && WIRES.has(a.name) && !this.find(a.name, a.line) ? null : this.ex(a)));
    if (outs.length === 1 && outs[0]?.t.k === 'obj' && outs[0].t.cls === cls) return outs[0].c;
    // Wire stands for the I2C bus: MPU6050 mpu(Wire);
    return `rt.make('${cls}', [${outs.map((o) => (o ? this.objectArg(o, line).c : '0')).join(', ')}])`;
  }

  // ---------- memory ----------

  private room(inFlash: boolean): number {
    const { ramKB, flashKB } = this.p.board.specs;
    return Math.min((inFlash ? flashKB : ramKB) * 1024, 4_000_000);
  }

  private mustFit(bytes: number, line: number) {
    if (bytes > this.room(false)) throw new SimError(`Not enough memory: this needs ${bytesText(bytes)}, but the ${this.p.board.name} has ${bytesText(this.p.board.specs.ramKB * 1024)} of RAM. Make it smaller.`, line);
  }

  /** An array must fit into the board's memory, as on the real board. Only AVR boards also copy constants into RAM. */
  private reserve(t: CT, d: Decl, it: DeclItem, lasting: boolean) {
    const objects = this.objectsIn(t);
    if (objects.n > MAX_OBJECTS) throw new SimError(`An array can hold at most ${MAX_OBJECTS} ${objects.cls} objects in the simulator.`, it.line);
    const bytes = sizeOf(t, this.mem);
    const inFlash = d.inFlash || (it.isConst && !this.avr);
    const used = inFlash || !lasting ? bytes : (this.ram += bytes);
    if (used <= this.room(inFlash)) return;
    const all = this.p.board.specs[inFlash ? 'flashKB' : 'ramKB'] * 1024;
    throw new SimError(`Not enough memory: ${used > bytes ? 'your arrays need' : t.k === 'arr' ? 'this array needs' : 'this needs'} ${bytesText(used)}, but the ${this.p.board.name} has ${bytesText(all)} of ${inFlash ? 'program memory' : 'RAM'}. Make it smaller.`, it.line);
  }

  private objectsIn(t: CT): { n: number; cls: string } {
    if (t.k === 'obj') return { n: 1, cls: t.cls };
    if (t.k === 'arr') {
      const one = this.objectsIn(t.of);
      return { n: one.n * t.len, cls: one.cls };
    }
    if (t.k !== 'struct') return { n: 0, cls: '' };
    const all = t.s.fields.map((f) => this.objectsIn(f.t));
    return { n: all.reduce((sum, x) => sum + x.n, 0), cls: all.find((x) => x.n)?.cls ?? '' };
  }

  /** Name of the description of a type's bytes, for EEPROM and memcpy(). */
  private desc(t: CT, line: number, fn: string): string {
    const bytes = sizeOf(t, this.mem);
    let code: string;
    switch (t.k) {
      case 'int':
        code = `{ k: 'i', n: ${bytes}, s: ${t.signed} }`;
        break;
      case 'enum':
        code = `{ k: 'i', n: ${bytes}, s: ${t.e.signed} }`;
        break;
      case 'char':
        code = `{ k: 'i', n: 1, s: ${this.avr} }`;
        break;
      case 'bool':
        code = `{ k: 'i', n: 1, s: false }`;
        break;
      case 'float':
        code = `{ k: 'f', n: ${bytes} }`;
        break;
      case 'arr':
        code = `{ k: 'a', n: ${bytes}, of: ${this.desc(t.of, line, fn)}, len: ${t.len} }`;
        break;
      case 'struct':
        code = `{ k: 's', n: ${bytes}, f: [${t.s.fields.map((f) => `['${f.js}', ${f.at}, ${this.desc(f.t, line, fn)}]`).join(', ')}] }`;
        break;
      case 'str':
        throw new SimError(`${fn} works on the bytes of a value, but a String keeps its text somewhere else. Use a char array, like char name[20];`, line);
      default:
        throw new SimError(`${fn} cannot be used with ${say(t)}.`, line);
    }
    let name = this.descs.get(code);
    if (!name) this.descs.set(code, (name = `D${this.descs.size}`));
    return name;
  }

  // ---------- statements ----------

  private stmt(s: Stmt): string {
    this.temps = 0;
    const L = `rt.line = ${s.line}; `;
    switch (s.k) {
      case 'block': {
        const { hoist } = this;
        this.hoist = null;
        this.push();
        const body = s.body.map((x) => this.stmt(x)).join('\n');
        this.pop();
        this.hoist = hoist;
        return `{\n${body}\n}`;
      }
      case 'seq':
        return s.body.map((x) => this.stmt(x)).join('\n');
      case 'types':
        this.declareTypes(s.defs);
        return '';
      case 'decl':
        return this.decl(s).join('\n');
      case 'empty':
        return '';
      case 'expr': {
        const o = this.ex(s.expr);
        if (o.t.k === 'fn' && s.expr.k !== 'assign') throw new SimError(callIt(o), s.line);
        return `${L}${o.c};`;
      }
      case 'if':
        return `${L}if (${this.cond(s.test)}) ${this.wrap(s.then)}${s.else ? ` else ${this.wrap(s.else)}` : ''}`;
      case 'while': {
        const test = this.cond(s.test);
        return `${L}while (${test}) { ${PAUSE} ${this.loop(s.body)} }`;
      }
      case 'do': {
        const body = this.loop(s.body);
        this.temps = 0;
        return `${L}do { ${PAUSE} ${body} } while (${this.cond(s.test)});`;
      }
      case 'for': {
        this.push();
        const init = s.init ? this.stmt(s.init) : '';
        this.temps = 0;
        const test = s.test ? this.cond(s.test) : '';
        const update = s.update ? this.ex(s.update).c : '';
        const body = this.loop(s.body);
        this.pop();
        return `{ ${init}\n${L}for (; ${test}; ${update}) { ${PAUSE} ${body} } }`;
      }
      case 'each':
        return this.each(s);
      case 'return':
        return L + this.giveBack(s.value, s.line);
      case 'break':
        if (!this.loopDepth && !this.switchDepth) throw new SimError('"break" can only be used inside a loop or switch.', s.line);
        return `${L}break;`;
      case 'continue':
        if (!this.loopDepth) throw new SimError('"continue" can only be used inside a loop.', s.line);
        return `${L}continue;`;
      case 'switch':
        return this.choose(s);
    }
  }

  private wrap(s: Stmt): string {
    this.push();
    const body = this.stmt(s);
    this.pop();
    return s.k === 'block' ? body : `{ ${body} }`;
  }

  private loop(s: Stmt): string {
    this.loopDepth++;
    const body = this.wrap(s);
    this.loopDepth--;
    return body;
  }

  private giveBack(value: Expr | null, line: number): string {
    const { f, isCtor } = this.fn!;
    const { ret } = f.sig();
    if (isCtor) {
      if (value) throw new SimError('A constructor cannot give back a value.', line);
      return 'return self;';
    }
    if (!value) {
      if (ret.k !== 'void') throw new SimError(`${f.name}() must return a value.`, line);
      return 'return;';
    }
    const o = this.arg(value);
    if (ret.k === 'void') {
      if (o.t.k === 'void' && !o.list) return `${o.c}; return;`;
      throw new SimError(`${f.name}() is void: it cannot return a value.`, line);
    }
    if (o.t.k === 'arr' && o.sym?.isLocal && ret.k === 'ptr') throw new SimError(`${o.name} is gone when ${f.name}() ends, so it cannot be given back. Make it static, or let the caller pass an array that ${f.name}() fills.`, line);
    // a local struct is not needed any more, so it needs no copy
    const alias = f.node.ret.ref || (o.t.k === 'struct' && o.sym?.isLocal);
    return `return ${this.coerce(o, ret, line, { what: 'return value', alias })};`;
  }

  /** for (int x : list) */
  private each(s: Stmt & { k: 'each' }): string {
    const { item, line } = s;
    const list = this.listed(s.list, item, line);
    const id = this.uid++;
    const a = `a_${id}`;
    const i = `i_${id}`;
    if (list.t.k === 'ptr') throw new SimError(`A function gets only the start of an array, so it cannot know where ${list.name ? `"${list.name}"` : 'it'} ends. Pass the length too, and use for (int i = 0; i < length; i++).`, line);
    if (list.t.k !== 'arr' && list.t.k !== 'str') throw new SimError(`for ( : ) needs an array or a String after the ":", not ${say(list.t)}.`, line);
    if (item.dims.length) throw new SimError('Write for (int x : list), without [ ].', line);
    const of = list.t.k === 'arr' ? list.t.of : CHAR;
    const auto = item.type.name === 'auto' && !item.type.def;
    const isRef = item.type.ref;
    if (auto && item.type.ptr && of.k !== 'ptr') throw new SimError(`"${item.name}" is written as a pointer, but the list holds ${say(of)} each time. Write auto &${item.name}.`, line);
    const t = auto ? (isRef ? of : decay(of)) : this.type(item.type, line);
    const element: Out = { c: list.t.k === 'arr' ? `${a}[${i}]` : `rt.m.char(${a}.charCodeAt(${i}))`, t: of, isConst: list.isConst, name: list.name };
    this.push();
    let start = '';
    if (isRef && t.k !== 'struct' && t.k !== 'obj' && (t.k === 'arr' || !item.type.isConst)) {
      // x is the element itself
      if (list.t.k === 'str') throw new SimError('The letters of a String cannot be changed here. Write for (char c : text), or use text.setCharAt(i, c).', line);
      if (!same(t, of)) throw new SimError(`"${item.name}" stands for the elements themselves, so it must have their type: ${this.cpp(of)} &${item.name}.`, line);
      const sym = this.declare(item.name, t, item.type.isConst || Boolean(list.isConst), line);
      sym.js = element.c;
      sym.ref = `rt.m.part(${a}, ${i})`;
      sym.isLocal = false;
    } else {
      const c = this.coerce(element, t, line, { alias: isRef });
      const sym = this.declare(item.name, t, item.isConst || (isRef && (item.type.isConst || Boolean(list.isConst))), line);
      if (isRef) sym.isLocal = false;
      start = `let ${sym.js} = ${c};`;
    }
    const body = this.loop(s.body);
    this.pop();
    return `{ rt.line = ${line}; const ${a} = ${list.c};\nfor (let ${i} = 0; ${i} < ${a}.length; ${i}++) { ${PAUSE} ${start} ${body} } }`;
  }

  /** What a for ( : ) goes through: also a text in quotes, or a list in braces. */
  private listed(e: Expr, item: DeclItem, line: number): Out {
    if (e.k !== 'list') {
      const o = this.ex(e);
      if (o.lit === undefined) return o;
      const a = this.chars(o.lit, null, line);
      return { c: a.c, t: { k: 'arr', of: CHAR, len: a.len }, isConst: true };
    }
    if (!e.items.length) throw new SimError('Write the values between the braces, like {1, 2, 3}.', line);
    const of = item.type.name === 'auto' && !item.type.def ? decay(this.ex(e.items[0]).t) : { ...this.type(item.type, line) };
    const a = this.arrayValue(of, null, e, line);
    return { c: a.c, t: { k: 'arr', of, len: a.len }, isConst: true };
  }

  private choose(s: Stmt & { k: 'switch' }): string {
    const disc = this.ex(s.disc);
    if (isText(disc.t)) throw new SimError(`switch works with numbers only. Compare text with if (${disc.t.k === 'str' ? 'text == "on"' : 'strcmp(text, "on") == 0'}) ... else if ...`, s.line);
    if ((!isNum(disc.t) && disc.t.k !== 'enum') || disc.t.k === 'float') throw new SimError('switch needs a whole number, a char or an enum.', s.line);
    const { hoist } = this;
    const names: string[] = [];
    this.hoist = names;
    this.switchDepth++;
    this.push();
    const seen = new Set<number>();
    let last = false;
    const label = (e: Expr): number => {
      const o = this.ex(e);
      if (isText(o.t)) throw new SimError("case needs a number or one character in single quotes, like case 'a':", e.line);
      if (o.t.k === 'enum' && o.t.e.scoped && !same(o.t, disc.t)) throw new SimError(`This is a ${o.t.e.name}, but the switch looks at ${say(disc.t)}.`, e.line);
      if (disc.t.k === 'enum' && disc.t.e.scoped && !same(o.t, disc.t)) throw new SimError(`Use the names of ${disc.t.e.name} here, like case ${disc.t.e.name}::${[...disc.t.e.items.keys()][0] ?? 'NAME'}:`, e.line);
      if (o.cv === undefined || o.t.k === 'float') throw new SimError('case needs a fixed whole number: a number, a const or an enum name, not a variable.', e.line);
      return o.cv;
    };
    const cases = s.cases.map((cs) => {
      let head = 'default:';
      if (cs.test) {
        const from = label(cs.test);
        const to = cs.to ? label(cs.to) : from;
        if (to < from || to - from > 1000) throw new SimError(to < from ? 'The range of this case goes backwards.' : 'The range of this case is too long for the simulator: use if.', cs.line);
        const values = Array.from({ length: to - from + 1 }, (_, k) => from + k);
        for (const v of values) {
          if (seen.has(v)) throw new SimError(`case ${cs.test.k === 'id' ? `${cs.test.name} (${v})` : v} is in this switch twice.`, cs.line);
          seen.add(v);
        }
        head = values.map((v) => `case ${v}:`).join(' ');
      } else if (last) throw new SimError('This switch has two default parts.', cs.line);
      else last = true;
      this.hoist = names;
      return `${head}\n${cs.body.map((b) => this.stmt(b)).join('\n')}`;
    });
    this.pop();
    this.switchDepth--;
    this.hoist = hoist;
    return `{ ${names.length ? `let ${names.join(', ')};` : ''} rt.line = ${s.line}; switch (${disc.c}) {\n${cases.join('\n')}\n} }`;
  }

  /** Code that is true or false, for if, while, && and !. */
  private cond(e: Expr): string {
    if (e.k === 'assign' && e.op === '=' && !e.paren) {
      // if (x = 5) is almost always a typo for ==
      throw new SimError('This compares with "=", which stores a value. Use "==" to compare.', e.line);
    }
    // while (!Serial); waits for the USB connection, which is always there
    if (e.k === 'id' && SERIALS.has(e.name) && !this.find(e.name, e.line)) return '1';
    const o = this.ex(e);
    if (o.t.k === 'str') return `(${o.c}).length`;
    if (isNum(o.t)) return o.c;
    if (o.t.k === 'ptr' || (o.t.k === 'fn' && !o.func)) return `(${o.c}) !== null`;
    if (o.t.k === 'null') return '0';
    if (o.t.k === 'fn') throw new SimError(callIt(o), e.line);
    if (o.t.k === 'arr') throw new SimError(`An array is not true or false. Look at one element, like ${o.name ?? 'list'}[0].`, e.line);
    if (o.t.k === 'void') throw new SimError(`${o.name ? `${o.name}()` : 'This'} gives nothing back (void), so it is not true or false.`, e.line);
    throw new SimError(`${say(o.t)} cannot be used as a condition.${o.t.k === 'enum' ? ` Compare it: == ${o.t.e.name}::${[...o.t.e.items.keys()][0] ?? 'NAME'}.` : ''}`.replace(/^a/, 'A'), e.line);
  }

  // ---------- expressions ----------

  /** Compiles an expression. The limit stops sketches that would take forever to compile. */
  private ex(e: Expr): Out {
    if (++this.nodes > MAX_NODES) throw new SimError('This sketch is too big for the simulator.', e.line);
    return this.expr(e);
  }

  /** A value for a function, which may also be a list in braces. */
  private arg(e: Expr): Out {
    return e.k === 'list' ? { c: '', t: VOID, list: e } : this.ex(e);
  }

  private expr(e: Expr): Out {
    switch (e.k) {
      case 'num':
        return this.number(e);
      case 'str':
        return { c: JSON.stringify(e.value), t: TEXT, lit: e.value, isConst: true };
      case 'char':
        return { c: num(this.avr && e.value > 127 ? (e.value & 255) - (e.value & 128 ? 256 : 0) : e.value & 255), t: CHAR, cv: this.avr && e.value > 127 ? wrap(e.value, 8, true) : e.value & 255 };
      case 'bool':
        return { c: String(e.value), t: BOOL, cv: e.value };
      case 'null':
        return { c: 'null', t: NULL };
      case 'id':
        return e.global ? this.at(null, () => this.ident(e.name, e.line)) : this.ident(e.name, e.line);
      case 'this': {
        const f = this.fn?.f;
        if (!f?.owner || f.node.isStatic) throw new SimError('"this" can only be used in the functions of a class or struct.', e.line);
        return { c: 'self', t: pointer({ k: 'struct', s: f.owner }, Boolean(f.node.isConst)), name: 'this' };
      }
      case 'scope':
        return this.scoped(e);
      case 'list':
        throw new SimError('A list in braces { } can only start an array or a struct.', e.line);
      case 'cast':
        return this.cast(this.ex(e.arg), this.type(e.type, e.line), e.line);
      case 'make':
        return this.make(e);
      case 'sizeof': {
        const o = e.type ? { t: this.type(e.type, e.line), c: '' } : this.ex(e.arg!);
        const { sym, lit } = o as Out;
        if (sym?.isListParam) this.notes.push({ line: e.line, message: `sizeof(${sym.name}) is the size of a pointer here (${sizeOf(sym.t, this.mem)}), not of the array: a function gets only the start of an array. Pass the length as another value.` });
        const n = lit !== undefined ? new TextEncoder().encode(lit).length + 1 : sizeOf(o.t, this.mem);
        return { c: String(n), t: this.UINT, cv: n };
      }
      case 'unary':
        return this.unary(e);
      case 'cond':
        return this.ternary(e);
      case 'bin':
        if (e.op === '&&' || e.op === '||') {
          const l = this.cond(e.l);
          const r = this.cond(e.r);
          return { c: `((${l}) ${e.op} (${r}) ? 1 : 0)`, t: BOOL };
        }
        return this.binary(e.op, this.ex(e.l), this.ex(e.r), e.line);
      case 'assign':
        return this.assign(e);
      case 'update':
        return this.update(e);
      case 'index': {
        if (this.isEeprom(e.obj)) return this.eepromCell(this.ex(e.index), e.line);
        return this.element(this.ex(e.obj), this.ex(e.index), e.line);
      }
      case 'member':
        return this.member(e);
      case 'call':
        return this.call(e);
    }
  }

  /** A number has the first of int, long and long long that is big enough. */
  private number(e: Expr & { k: 'num' }): Out {
    const { value, suffix = '' } = e;
    if (e.float) return { c: String(value), t: suffix === 'f' ? FLOAT : this.DOUBLE };
    const u = suffix.includes('u');
    const longs = suffix.split('l').length - 1;
    const sizes = [this.p.intBits, 32, 64].filter((bits) => bits >= (longs > 1 ? 64 : longs ? 32 : 0));
    for (const bits of sizes) {
      if (!u && value < 2 ** (bits - 1)) return { c: String(value), t: INT(bits), cv: value };
      if ((u || e.based) && value < 2 ** bits) return { c: String(value), t: INT(bits, false), cv: value };
    }
    throw new SimError(`${e.value} is too big for a whole number.`, e.line);
  }

  private symOut(s: Sym): Out {
    if (s.isGlobal) this.fn?.reads.add(s);
    if (s.isConst && s.cv !== undefined) return { c: num(s.cv), t: s.t, cv: s.cv, isConst: true, name: s.name, sym: s };
    return {
      c: s.js,
      t: s.t,
      isConst: s.isConst,
      name: s.name,
      sym: s,
      place: () => ({ pre: '', get: s.js, set: (v) => `${s.js} = ${v}`, ref: s.ref ?? `rt.m.box('${s.js}', () => ${s.js}, (v) => { ${s.js} = v; })` }),
    };
  }

  private funcOut(list: FuncSym[], line: number): Out {
    if (list.length > 1) throw new SimError(`There are ${list.length} functions with the name ${list[0].name}, so it is not clear which one is meant here.`, line);
    const { ret, params } = list[0].sig();
    return { c: list[0].js, t: { k: 'fn', ret, params: params.map((p) => p.t) }, name: list[0].name, func: list[0] };
  }

  private ident(name: string, line: number): Out {
    const s = this.find(name, line);
    if (s) return this.symOut(s);
    if (own(CONSTS, name)) return { c: num(CONSTS[name][0]), t: CONSTS[name][1], ...(CONSTS[name][1].k === 'float' ? {} : { cv: CONSTS[name][0] }), isConst: true, name };
    if (own(INT_LIMITS, name)) {
      const v = INT_LIMITS[name][this.p.intBits === 16 ? 0 : 1];
      return { c: num(v), t: INT(this.p.intBits, !INT_LIMITS[name][2]), cv: v, isConst: true, name };
    }
    if (name === '__DATE__' || name === '__TIME__') {
      // the moment the sketch was compiled, as the C compiler writes it: "Dec 20 2026" and "14:05:09"
      const d = new Date();
      const two = (n: number) => String(n).padStart(2, '0');
      const text = name === '__DATE__' ? `${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getDate()).padStart(2, ' ')} ${d.getFullYear()}` : `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
      return { c: JSON.stringify(text), t: TEXT, lit: text, isConst: true };
    }
    if (name === '__func__' || name === '__FUNCTION__') return { c: JSON.stringify(this.fn?.f.node.name ?? ''), t: TEXT, lit: this.fn?.f.node.name ?? '', isConst: true };
    if (name === '__FILE__') return { c: '"sketch.ino"', t: TEXT, lit: 'sketch.ino', isConst: true };
    if (own(this.p.constants, name)) return { c: String(this.p.constants[name]), t: this.INT, cv: this.p.constants[name], isConst: true, name };
    if (/^A\d+$/.test(name) || /^D\d+$/.test(name) || /^P[A-C]\d+$/.test(name) || /^GP\d+$/.test(name)) {
      throw new SimError(`Pin ${name} does not exist on the ${this.p.board.name}.`, line);
    }
    if (SERIALS.has(name) || WIRES.has(name) || name === 'EEPROM') throw new SimError(`${name} needs a method, like ${name}.${name === 'EEPROM' ? 'read(0)' : 'begin()'}.`, line);
    if (this.cls?.methods.has(name)) throw new SimError(`${name} is a function of ${this.cls.name}: call it with brackets, like ${name}( ).`, line);
    const f = this.funcs.get(name);
    if (f) return this.funcOut(f, line);
    if (BUILTIN_NAMES.has(name) || own(C_TEXT, name) || own(CHAR_TESTS, name)) throw new SimError(`${name} is a function: call it with brackets, like ${name}( ).`, line);
    throw new SimError(notHere(name) ?? `"${name}" is not declared.${this.suggest(name)}`, line);
  }

  /** State::ON, Button::count */
  private scoped(e: Expr & { k: 'scope' }): Out {
    const { name, line } = e;
    if (e.def.k === 'enum') {
      const info = this.enumOf(e.def);
      const v = info.items.get(name);
      if (v === undefined) throw new SimError(`${info.name} has no "${name}".${didYouMean(name, info.items.keys())}`, line);
      return { c: num(v), t: { k: 'enum', e: info }, cv: v, isConst: true, name: `${info.name}::${name}` };
    }
    const s = this.structOf(e.def);
    const sym = s.statics.get(name) ?? s.consts.get(name);
    if (sym) {
      this.checkPrivate(s, name, line);
      return this.symOut(sym);
    }
    const m = s.methods.get(name);
    if (m) {
      if (!m[0].node.isStatic) throw new SimError(`${s.name}::${name}() needs an object to work on, like led.${name}(). Only a static function can be used with ${s.name}::.`, line);
      this.checkPrivate(s, name, line);
      return this.funcOut(m, line);
    }
    if (s.fields.some((f) => f.name === name)) throw new SimError(`"${name}" belongs to one ${s.name}: write the name of the variable and a point, like led.${name}.`, line);
    throw new SimError(`${s.name} has no "${name}".${didYouMean(name, [...s.statics.keys(), ...s.consts.keys(), ...s.methods.keys()])}`, line);
  }

  private unary(e: Expr & { k: 'unary' }): Out {
    const { op, line } = e;
    if (op === '!') {
      const c = this.cond(e.arg);
      return { c: `((${c}) ? 0 : 1)`, t: BOOL };
    }
    const a = this.ex(e.arg);
    if (op === '&') return this.addressOf(a, line);
    if (op === '*') {
      // (*action)() is the same as action()
      if (a.t.k === 'fn') return a;
      if (a.t.k !== 'ptr' && a.t.k !== 'arr') throw new SimError(`"*" needs a pointer, but ${a.name ? `"${a.name}"` : 'this'} is ${say(a.t)}.`, line);
      return this.element(a, { c: '0', t: this.INT, cv: 0 }, line);
    }
    if (!isNum(a.t)) throw new SimError(`"${op}" needs a number.`, line);
    if (a.t.k === 'float') {
      if (op === '~') throw new SimError('"~" works on whole numbers only.', line);
      return { c: `(${op}(${a.c}))`, t: a.t };
    }
    const t = this.arith(a.t, a.t) as CT & { k: 'int' };
    const fold = (v: number): Out => ({ c: num(v), t, cv: v });
    if (op === '~') return a.cv !== undefined ? fold(t.signed ? ~a.cv : wrap(~a.cv, t.bits, false)) : { c: t.signed ? `(~(${a.c}))` : `rt.w(~(${a.c}), ${t.bits}, false)`, t };
    if (op === '-') return a.cv !== undefined ? fold(t.signed ? 0 - a.cv : wrap(-a.cv, t.bits, false)) : { c: t.signed ? `(-(${a.c}))` : `rt.w(-(${a.c}), ${t.bits}, false)`, t };
    return a.cv !== undefined ? fold(a.cv) : { c: `(+(${a.c}))`, t };
  }

  /** &x */
  private addressOf(o: Out, line: number): Out {
    if (o.func) return o;
    const { t } = o;
    if (t.k === 'arr') return { c: o.c, t: pointer(t.of, o.isConst), name: o.name };
    if (o.addr) return { c: o.addr, t: pointer(t, o.isConst), name: o.name };
    if ((t.k === 'struct' && !o.fresh) || t.k === 'obj') return { c: o.c, t: pointer(t, o.isConst), name: o.name };
    if (!o.place) {
      // const numbers have no place of their own here, but a pointer to one can still be read
      if (o.sym && o.isConst) return { c: `[${o.c}]`, t: pointer(t, true), name: o.name };
      throw new SimError('"&" needs a variable: it gives the place where a variable is kept.', line);
    }
    if (o.sym?.isGlobal && !o.isConst) this.fn?.writes.add(o.sym);
    const p = o.place();
    return { c: p.pre ? `(${p.pre}${p.ref})` : p.ref, t: pointer(t, o.isConst), name: o.name };
  }

  /** list[i], *p and text[i] */
  private element(list: Out, i: Out, line: number): Out {
    const { t } = list;
    if (t.k !== 'arr' && t.k !== 'ptr' && t.k !== 'str') throw new SimError('Only arrays can be indexed with [ ].', line);
    if (i.t.k === 'float') throw new SimError('An array index must be a whole number.', line);
    if (!isNum(i.t)) throw new SimError(i.t.k === 'enum' ? `An array index must be a number. Write (int)${i.name ?? 'x'} for the number of a ${i.t.e.name}.` : 'An array index must be a number.', line);
    if (t.k === 'str') {
      const { place } = list;
      return {
        c: `rt.s.get(${list.c}, 'charAt', [${i.c}])`,
        t: CHAR,
        isConst: list.isConst,
        name: list.name,
        place: place && (() => {
          const p = place();
          const n = this.temp();
          return { pre: `${p.pre}${n} = ${i.c}, `, get: `rt.s.get(${p.get}, 'charAt', [${n}])`, set: (v) => p.set(`rt.s.change(${p.get}, 'setCharAt', [${n}, ${v}])`), ref: 'null' };
        }),
      };
    }
    if (t.k === 'arr') {
      return {
        c: `rt.at(${list.c}, ${i.c})`,
        t: t.of,
        isConst: list.isConst,
        name: list.name && `${list.name}[${i.cv ?? i.name ?? 'i'}]`,
        addr: `rt.m.add(${list.c}, ${i.c})`,
        place: () => {
          // a row like keys[i++] is worked out once, not every time it is used
          const row = SIMPLE.test(list.c) ? list.c : this.temp();
          const n = this.temp();
          return { pre: `${row === list.c ? '' : `${row} = ${list.c}, `}${n} = rt.idx(${row}, ${i.c}), `, get: `${row}[${n}]`, set: (v) => `${row}[${n}] = ${v}`, ref: `rt.m.part(${row}, ${n})` };
        },
      };
    }
    if (t.to.k === 'void') throw new SimError('A void pointer has no type, so its value cannot be read. Give it the type first, like (int*)p.', line);
    const c = `rt.m.load(${list.c}, ${i.c})`;
    return {
      c: t.cast ? `rt.w(${c}, ${t.to.k === 'int' ? t.to.bits : 8}, ${t.to.k === 'int' ? t.to.signed : this.avr})` : c,
      t: t.to,
      isConst: t.isConst,
      name: list.name && (i.cv === 0 ? `*${list.name}` : `${list.name}[${i.cv ?? i.name ?? 'i'}]`),
      addr: i.cv === 0 ? list.c : `rt.m.add(${list.c}, ${i.c})`,
      place: () => {
        const p = this.temp();
        return { pre: `${p} = rt.m.cell(${list.c}, ${i.c}), `, get: `${p}.v`, set: (v) => `${p}.v = ${v}`, ref: p };
      },
    };
  }

  /** The struct or object before "." or "->". */
  private follow(o: Out, arrow: boolean, prop: string, line: number): Out {
    const name = o.name ?? 'x';
    if (arrow) {
      if (o.t.k !== 'ptr' && o.t.k !== 'arr') throw new SimError(`${o.name ? `"${name}"` : 'This'} is not a pointer: write ${name}.${prop} with a point.`, line);
      const { to, isConst } = decay(o.t, o.isConst) as CT & { k: 'ptr' };
      return { c: o.c === 'self' ? 'self' : `rt.m.one(${o.c})`, t: to, isConst, name: o.name };
    }
    if (o.t.k === 'ptr' && (o.t.to.k === 'struct' || o.t.to.k === 'obj' || o.t.to.k === 'str')) throw new SimError(`"${name}" is a pointer: write ${name}->${prop} with an arrow.`, line);
    if (o.t.k === 'arr' && (o.t.of.k === 'struct' || o.t.of.k === 'obj')) throw new SimError(`"${name}" is an array: take one of its elements, like ${name}[0].${prop}.`, line);
    return o;
  }

  private checkPrivate(s: Struct, name: string, line: number) {
    if (this.cls === s) return;
    const hidden = s.fields.find((f) => f.name === name)?.priv ?? s.methods.get(name)?.[0].node.priv ?? s.node.fields.find((f) => f.name === name)?.priv;
    if (hidden) throw new SimError(`"${name}" is private: only ${s.name} itself can use it. Write it below "public:" in ${s.kind} ${s.name} to use it here.`, line);
  }

  private member(e: Expr & { k: 'member' }): Out {
    const { prop, line } = e;
    if (e.obj.k === 'id' && (SERIALS.has(e.obj.name) || WIRES.has(e.obj.name) || e.obj.name === 'EEPROM') && !this.find(e.obj.name, line)) throw new SimError(`".${prop}" needs brackets: write .${prop}( ).`, line);
    const o = this.follow(this.ex(e.obj), e.arrow, prop, line);
    if (o.t.k === 'struct') {
      const s = o.t.s as Struct;
      const f = s.fields.find((x) => x.name === prop);
      if (!f) {
        const sym = s.statics.get(prop) ?? s.consts.get(prop);
        if (sym) {
          this.checkPrivate(s, prop, line);
          return this.symOut(sym);
        }
        if (s.methods.has(prop)) throw new SimError(`".${prop}" needs brackets: write .${prop}( ).`, line);
        throw new SimError(`${s.name} has no part "${prop}".${didYouMean(prop, [...s.fields.map((x) => x.name), ...s.methods.keys()])}`, line);
      }
      this.checkPrivate(s, prop, line);
      return {
        c: `${o.c}.${f.js}`,
        t: f.t,
        isConst: f.isConst || o.isConst,
        name: o.name && `${o.name}${e.arrow ? '->' : '.'}${prop}`,
        place: () => {
          const base = SIMPLE.test(o.c) ? o.c : this.temp();
          return { pre: base === o.c ? '' : `${base} = ${o.c}, `, get: `${base}.${f.js}`, set: (v) => `${base}.${f.js} = ${v}`, ref: `rt.m.part(${base}, '${f.js}')` };
        },
      };
    }
    const ft = o.t.k === 'obj' && own(FIELDS, o.t.cls) && own(FIELDS[o.t.cls], prop) ? FIELDS[o.t.cls][prop] : undefined;
    if (ft) return { c: `rt.field(${o.c}, '${prop}')`, t: ft };
    if (o.t.k === 'obj' || o.t.k === 'str') throw new SimError(`".${prop}" needs brackets: write .${prop}( ).`, line);
    throw new SimError(`${o.name ? `"${o.name}"` : 'This'} is ${say(o.t)}, so it has no part "${prop}".`, line);
  }

  private ternary(e: Expr & { k: 'cond' }): Out {
    const test = this.cond(e.test);
    const a = this.ex(e.a);
    const b = this.ex(e.b);
    let t: CT;
    if (same(a.t, b.t) && a.t.k !== 'arr') t = a.t;
    else if (isNum(a.t) && isNum(b.t)) t = this.arith(a.t, b.t);
    else if (a.t.k === 'str' || b.t.k === 'str') t = STR;
    else if (isChars(a.t) && isChars(b.t)) t = TEXT;
    else if (a.t.k === 'null' || (a.t.k === 'int' && a.cv === 0)) t = decay(b.t, b.isConst);
    else t = decay(a.t, a.isConst);
    const opt = { alias: true };
    return { c: `((${test}) ? ${this.coerce(a, t, e.line, opt)} : ${this.coerce(b, t, e.line, opt)})`, t, fresh: a.fresh && b.fresh };
  }

  private binary(op: string, a: Out, b: Out, line: number): Out {
    if (op === ',') return { c: `(${a.c}, ${b.c})`, t: b.t };
    const compare = op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=';
    if (isText(a.t) || isText(b.t)) return this.textBinary(op, a, b, compare, line);
    const pa = decay(a.t, a.isConst);
    const pb = decay(b.t, b.isConst);
    if (pa.k === 'ptr' || pb.k === 'ptr' || pa.k === 'null' || pb.k === 'null' || pa.k === 'fn' || pb.k === 'fn') return this.pointerBinary(op, a, b, pa, pb, compare, line);
    if (a.t.k === 'enum' && b.t.k === 'enum' && a.t.e.scoped && a.t.e === b.t.e && compare) return { c: `(${a.c} ${jsOp(op)} ${b.c} ? 1 : 0)`, t: BOOL };
    if (!isNum(a.t) || !isNum(b.t)) {
      const other = isNum(a.t) ? b : a;
      if (other.t.k === 'enum') throw new SimError(`${other.t.e.name} is an enum class, so it can only be compared with its own names, like ${other.t.e.name}::${[...other.t.e.items.keys()][0] ?? 'NAME'}. Write (int)${other.name ?? 'x'} to use its number.`, line);
      if (other.t.k === 'struct' && compare) throw new SimError(`Two ${other.t.s.name} values cannot be compared as a whole. Compare their parts, like a.${other.t.s.fields[0]?.name ?? 'x'} == b.${other.t.s.fields[0]?.name ?? 'x'}.`, line);
      if (other.t.k === 'void') throw new SimError(`${other.name ? `${other.name}()` : 'This'} gives nothing back (void), so "${op}" has no value to work with.`, line);
      throw new SimError(`"${op}" needs numbers, not ${say(other.t)}.`, line);
    }
    const t = this.arith(a.t, b.t);
    if (compare) return { c: `(${a.c} ${jsOp(op)} ${b.c} ? 1 : 0)`, t: BOOL };
    const whole = () => {
      if (t.k === 'float') throw new SimError(op === '%' ? '"%" works on whole numbers only. Use fmod() for decimals.' : `"${op}" works on whole numbers only.`, line);
    };
    const signed = t.k === 'int' && t.signed;
    const bits = t.k === 'int' ? t.bits : 0;
    // JavaScript counts bits as signed 32-bit numbers
    const bitwise = (c: string, to = t as CT & { k: 'int' }) => (!to.signed || to.bits < 32 ? `rt.w(${c}, ${Math.min(32, to.bits)}, ${to.signed})` : `(${c})`);
    const known = a.cv !== undefined && b.cv !== undefined && t.k === 'int' && bits <= 32 ? fold(op, a.cv, b.cv) : undefined;
    if (known !== undefined) {
      const v = op === '+' || op === '-' || op === '*' ? known : wrap(known, bits, signed);
      return { c: num(v), t, cv: v };
    }
    switch (op) {
      case '+':
      case '-':
      case '*':
        return { c: `(${a.c} ${op} ${b.c})`, t };
      case '/':
        return { c: t.k === 'float' ? `(${a.c} / ${b.c})` : `rt.idiv(${a.c}, ${b.c})`, t };
      case '%':
        whole();
        return { c: `rt.imod(${a.c}, ${b.c})`, t };
      case '&':
      case '|':
      case '^':
        whole();
        return { c: signed ? `(${a.c} ${op} ${b.c})` : bitwise(`${a.c} ${op} ${b.c}`), t };
      case '<<':
      case '>>': {
        whole();
        // the type of a shift is the type of its left side
        const left = this.arith(a.t, a.t) as CT & { k: 'int' };
        if (op === '<<') return { c: bitwise(`${a.c} << ${b.c}`, left), t: left };
        return { c: `(${a.c} ${left.signed ? '>>' : '>>>'} ${b.c})`, t: left };
      }
    }
    throw new SimError(`Unknown operator "${op}".`, line);
  }

  private textBinary(op: string, a: Out, b: Out, compare: boolean, line: number): Out {
    const strings = a.t.k === 'str' || b.t.k === 'str';
    if (op === '+' && strings) {
      const x = this.printable(a, line, 'added to text');
      const y = this.printable(b, line, 'added to text');
      return { c: `rt.cat(${x.c}, '${x.tag}', ${y.c}, '${y.tag}')`, t: STR };
    }
    const nothing = (o: Out) => o.t.k === 'null' || (o.t.k === 'int' && o.cv === 0);
    if (compare && !strings && (nothing(a) || nothing(b))) return { c: `((${nothing(a) ? b.c : a.c}) ${op === '==' ? '===' : '!=='} null ? 1 : 0)`, t: BOOL };
    if (compare && strings) {
      if (!isText(a.t) || !isText(b.t)) throw new SimError('Compare text with text: both sides need to be Strings or "text".', line);
      return { c: `(${this.textOf(a)} ${jsOp(op)} ${this.textOf(b)} ? 1 : 0)`, t: BOOL };
    }
    if (compare && isText(a.t) && isText(b.t)) {
      const [x, y] = [a, b].map((o) => (o.lit !== undefined ? `"${o.lit}"` : (o.name ?? 'text')));
      if (a.t.k === 'ptr' && b.t.k === 'ptr' && a.lit === undefined && b.lit === undefined && op !== '==' && op !== '!=') return this.pointerBinary(op, a, b, a.t, b.t, true, line);
      throw new SimError(`"${op}" compares where the two texts are kept, not their letters. Write strcmp(${x}, ${y}) ${op} 0, or use a String.`, line);
    }
    if (compare) {
      const letter = [a, b].find((o) => o.lit !== undefined && o.lit.length === 1);
      if (letter) throw new SimError(`This compares a number or char with a text. Use single quotes for one character: '${letter.lit}'.`, line);
      throw new SimError('Compare text with text: both sides need to be Strings or "text".', line);
    }
    if (op === '+' && (a.lit !== undefined || b.lit !== undefined)) {
      const first = a.lit !== undefined ? a : b;
      const other = first === a ? b : a;
      const short = first.lit!.length > 20 ? `${first.lit!.slice(0, 20)}…` : first.lit!;
      throw new SimError(`"text" + ${isNum(other.t) ? 'a number' : 'text'} does not join them on a real board. Write String("${short}") + ${other.lit !== undefined ? `"${other.lit}"` : (other.name ?? 'x')}, or print them one after the other.`, line);
    }
    if (op === '+' || op === '-') return this.pointerBinary(op, a, b, decay(a.t, a.isConst), decay(b.t, b.isConst), false, line);
    throw new SimError(`"${op}" does not work on text.`, line);
  }

  private pointerBinary(op: string, a: Out, b: Out, pa: CT, pb: CT, compare: boolean, line: number): Out {
    const empty = (o: Out) => o.t.k === 'null' || (o.t.k === 'int' && o.cv === 0);
    if (pa.k === 'ptr' && pb.k === 'ptr') {
      if (op === '==' || op === '!=') return { c: `(rt.m.eq(${a.c}, ${b.c}) ? ${op === '==' ? '1 : 0' : '0 : 1'})`, t: BOOL };
      if (compare) return { c: `(rt.m.sub(${a.c}, ${b.c}) ${op} 0 ? 1 : 0)`, t: BOOL };
      if (op === '-') return { c: `rt.m.sub(${a.c}, ${b.c})`, t: this.INT };
    }
    const pointerLike = (t: CT) => t.k === 'ptr' || t.k === 'fn' || t.k === 'null';
    if ((op === '==' || op === '!=') && ((pointerLike(pa) && empty(b)) || (pointerLike(pb) && empty(a)) || (pa.k === 'fn' && pb.k === 'fn'))) {
      return { c: `((${a.t.k === 'int' ? 'null' : a.c}) ${jsOp(op)} (${b.t.k === 'int' ? 'null' : b.c}) ? 1 : 0)`, t: BOOL };
    }
    if (pa.k === 'ptr' && (op === '+' || op === '-') && isNum(b.t) && b.t.k !== 'float') return { c: `rt.m.add(${a.c}, ${op === '-' ? `-(${b.c})` : b.c})`, t: pa, name: a.name };
    if (pb.k === 'ptr' && op === '+' && isNum(a.t) && a.t.k !== 'float') return { c: `rt.m.add(${b.c}, ${a.c})`, t: pb, name: b.name };
    const p = pa.k === 'ptr' ? a : b;
    if (p.t.k === 'arr') throw new SimError(`"${op}" does not work on a whole array. Use one element, like ${p.name ?? 'list'}[0].`, line);
    if (p.t.k === 'fn') throw new SimError(callIt(p), line);
    throw new SimError(`"${op}" does not work on a pointer here. Write *${p.name ?? 'p'} for the value it points to.`, line);
  }

  /** Makes sure that a value can be changed, with a helpful message when it cannot. */
  private changeable(o: Out, line: number) {
    if (o.isConst) {
      const name = o.name ?? 'This';
      if (o.sym === undefined && o.cv !== undefined) throw new SimError(`${name} is a built-in constant: it cannot be changed.`, line);
      if (o.lit !== undefined) throw new SimError('A text in quotes cannot be changed.', line);
      const inConst = this.fn?.f.node.isConst && o.c.startsWith('self.');
      throw new SimError(inConst ? `${this.fn!.f.name}() is written with const at its end, so it cannot change "${name}".` : `"${name}" is const: it cannot be changed.`, line);
    }
    if (!o.place) throw new SimError(o.func ? `${o.name} is a function: it cannot be changed.` : 'You can only change a variable or an array element.', line);
    if (o.sym?.isGlobal) this.fn?.writes.add(o.sym);
  }

  private assign(e: Expr & { k: 'assign' }): Out {
    const { line } = e;
    const o = this.ex(e.target);
    this.changeable(o, line);
    const { t } = o;
    if (t.k === 'arr') throw new SimError(t.of.k === 'char' ? `A char array cannot be filled with "=". Write strcpy(${o.name ?? 'text'}, "new text");` : 'A whole array cannot be assigned; set one element, like a[0] = 5.', line);
    if (t.k === 'struct' || t.k === 'obj') {
      if (e.op !== '=') throw new SimError(`"${e.op}" does not work on ${say(t)}. Change its parts one by one.`, line);
      const v = this.arg(e.value);
      if (t.k === 'struct') return { ...o, c: `a_${t.s.id}(${o.c}, ${this.coerce(v, t, line, { alias: true })})` };
      const p = o.place!();
      return { c: `(${p.pre}${p.set(this.coerce(v, t, line))})`, t };
    }
    const p = o.place!();
    const v = this.arg(e.value);
    const value = e.op === '=' ? v : this.binary(e.op.slice(0, -1), { c: p.get, t, name: o.name }, v, line);
    if (e.op !== '=' && t.k === 'enum') throw new SimError(`"${e.op}" does not work on an enum. Write ${o.name ?? 'x'} = (${t.e.name})(${o.name ?? 'x'} ${e.op.slice(0, -1)} ...);`, line);
    return { c: `(${p.pre}${p.set(this.coerce(value, t, line))})`, t, name: o.name };
  }

  private update(e: Expr & { k: 'update' }): Out {
    const o = this.ex(e.arg);
    const { t } = o;
    const { line } = e;
    if (t.k === 'enum') throw new SimError(`"${e.op}" does not work on an enum. Write ${o.name ?? 'x'} = (${t.e.name})(${o.name ?? 'x'} ${e.op[0]} 1);`, line);
    if (!isNum(t) && t.k !== 'ptr') throw new SimError(`"${e.op}" needs a number.`, line);
    this.changeable(o, line);
    const p = o.place!();
    const next = (get: string) => (t.k === 'ptr' ? `rt.m.add(${get}, ${e.op === '++' ? 1 : -1})` : this.coerce({ c: `(${get} ${e.op[0]} 1)`, t: t.k === 'float' ? t : INT(64) }, t, line));
    if (e.prefix) return { c: `(${p.pre}${p.set(next(p.get))})`, t, name: o.name };
    const old = this.temp();
    return { c: `(${p.pre}${old} = ${p.get}, ${p.set(next(old))}, ${old})`, t, name: o.name };
  }

  private cast(o: Out, t: CT, line: number): Out {
    if (t.k === 'void') return { c: o.c, t };
    if (t.k === 'ptr') {
      const from = decay(o.t, o.isConst);
      const c = this.coerce(o, t, line, { explicit: true });
      return { c, t: from.k === 'ptr' && !same(from.to, t.to) ? { ...t, cast: true } : t, name: o.name, lit: t.to.k === 'char' ? o.lit : undefined };
    }
    const cv = isScalar(t) && t.k !== 'float' && isNum(o.t) && o.t.k !== 'float' ? this.constantAs(o.cv, t) : undefined;
    if (cv !== undefined) return { c: num(cv), t, cv };
    return { c: this.coerce(o, t, line, { explicit: true }), t, fresh: t.k === 'struct' };
  }

  /** int(x), Point(1, 2), String(x, 2) */
  private make(e: Expr & { k: 'make' }): Out {
    const { line, args } = e;
    const t = this.type(e.type, line);
    if (t.k === 'struct') return { c: e.list ? this.initial(t, { k: 'list', items: args, names: e.names, line }, line) : this.construct(t.s as Struct, args, line), t, fresh: true };
    if (t.k === 'obj') return { c: this.makeObject(t.cls, args, line), t, fresh: true };
    if (t.k === 'str') {
      if (args.length > 2) throw new SimError(`String() takes 1 or 2 values, but got ${args.length}.`, line);
      if (!args.length) return { c: '""', t };
      const a = this.ex(args[0]);
      if (args.length === 1) return { c: this.coerce(a, STR, line), t };
      const { c, tag: kind } = this.printable(a, line, 'turned into text');
      const second = this.num(this.ex(args[1]), line, 'String');
      if (kind === 'i' || kind === 'u') return { c: `rt.s.inBase(${c}, ${second}, ${Math.max(this.p.intBits, a.t.k === 'int' ? a.t.bits : 0)})`, t };
      return { c: `rt.str(${c}, '${kind}', ${second})`, t };
    }
    if (e.type.name === 'word' && args.length === 2) {
      const [h, l] = args.map((a) => this.num(this.ex(a), line, 'word'));
      return { c: `((((${h}) & 255) << 8) | ((${l}) & 255))`, t };
    }
    if (!args.length) return { c: this.zero(t), t, cv: isScalar(t) && t.k !== 'ptr' && t.k !== 'float' && t.k !== 'fn' ? 0 : undefined };
    if (args.length > 1) throw new SimError(`${e.type.name}() takes 1 value, but got ${args.length}.`, line);
    return this.cast(this.ex(args[0]), t, line);
  }

  // ---------- calls ----------

  private args(e: Expr & { k: 'call' }, min: number, max: number, name: string): Out[] {
    if (e.args.length < min || e.args.length > max) {
      const want = min === max ? `${min}` : `${min} to ${max}`;
      throw new SimError(`${name}() takes ${want} value${max === 1 ? '' : 's'}, but got ${e.args.length}.`, e.line);
    }
    return e.args.map((a) => this.ex(a));
  }

  private num(o: Out, line: number, name: string): string {
    if (o.t.k === 'fn') throw new SimError(callIt(o), line);
    if (o.t.k === 'enum' && o.t.e.scoped) throw new SimError(`${name}() needs a number here. Write (int)${o.name ?? 'x'} for the number of a ${o.t.e.name}.`, line);
    if (!isNum(o.t)) throw new SimError(`${name}() needs a number here, not ${say(o.t)}.`, line);
    return o.c;
  }

  /**
   * How well a value fits a parameter, in the steps of C++: 0 it has this type, 1 a small number becomes an int, 3 another number type,
   * 7 it needs a constructor, such as text for a String. -1 is not at all.
   */
  private score(o: Out, p: ParamInfo): number {
    const b = p.t;
    if (o.list) return b.k === 'struct' ? 0 : b.k === 'ptr' ? -1 : 7;
    const a = decay(o.t, o.isConst);
    if (p.mode === 'ref') return o.place && !o.isConst && same(a, b) ? 0 : -1;
    if (same(a, b)) return 0;
    if (isNum(a) && isNum(b)) {
      if (b.k === 'enum') return 9;
      const grows = a.k === 'float' ? b.k === 'float' && b.bits > a.bits : (a.k !== 'int' || a.bits < this.p.intBits) && same(this.arith(a, a), b);
      return grows ? 1 : 3;
    }
    if (a.k === 'ptr' && b.k === 'ptr') return b.to.k === 'void' ? 3 : !same(a.to, b.to) ? -1 : a.isConst && !b.isConst ? 5 : 0;
    if (b.k === 'str' && isChars(a)) return 7;
    if (b.k === 'ptr' || b.k === 'fn') return a.k === 'null' || (a.k === 'int' && o.cv === 0) ? 3 : a.k === b.k ? 0 : -1;
    if (b.k === 'bool' && a.k === 'ptr') return 3;
    if (b.k === 'struct' && a.k !== 'struct') return (b.s as Struct).ctors.some((c) => c.sig().params.length === 1 && c.sig().params[0].t.k !== 'struct' && this.score(o, c.sig().params[0]) >= 0) ? 7 : -1;
    return -1;
  }

  /** The function that fits the values best, when there are several with the same name. */
  private pick(list: FuncSym[], args: Out[], name: string, line: number): FuncSym {
    const need = (f: FuncSym) => f.sig().params.filter((p) => !p.def).length;
    const fits = list.filter((f) => args.length >= need(f) && args.length <= f.sig().params.length);
    if (!fits.length) {
      const f = list[0];
      const max = f.sig().params.length;
      const isCtor = f.owner?.ctors.includes(f);
      if (isCtor && !args.length) throw new SimError(`A ${name} needs its starting values: ${name} name(${f.sig().params.map((p) => p.name || '...').join(', ')});`, line);
      const min = need(f);
      throw new SimError(list.length > 1 ? `There is no ${name}() that takes ${plural(args.length, 'value')}.` : `${name}() takes ${min === max ? plural(max, 'value') : `${min} to ${max} values`}, but got ${args.length}.`, line);
    }
    if (fits.length === 1) return fits[0];
    const able = fits.map((f) => ({ f, scores: args.map((a, i) => this.score(a, f.sig().params[i])) })).filter((x) => x.scores.every((s) => s >= 0));
    if (!able.length) throw new SimError(`No ${name}() takes these types of values.`, line);
    // the best one fits no value worse than the others do
    const best = able.filter((x) => able.every((y) => x.scores.every((s, i) => s <= y.scores[i])));
    if (best.length !== 1) {
      const way = (f: FuncSym) => `${name}(${f.sig().params.map((p) => this.cpp(p.t)).join(', ')})`;
      const [x, y] = best.length ? best : able;
      throw new SimError(`It is not clear which ${name}() is meant here: ${way(x.f)} and ${way(y.f)} fit equally well. Give the value the exact type, like (${this.cpp(x.f.sig().params.find((_, i) => x.scores[i])?.t ?? INT(16))})x.`, line);
    }
    return best[0].f;
  }

  /** Code for the values of a call, with the ones that were left out. */
  private passAll(f: FuncSym, args: Out[], line: number): string[] {
    return f.sig().params.map((p, i) => (i < args.length ? this.pass(f, p, args[i], line) : this.at(f.owner, () => this.pass(f, p, this.arg(p.def!), line))));
  }

  private pass(f: FuncSym, p: ParamInfo, o: Out, line: number): string {
    if (p.mode === 'ref') return this.reference(o, p.t, line, `${f.name}()`);
    if (p.mode === 'alias') {
      if (o.isConst && !p.isConst && same(o.t, p.t)) throw new SimError(`"${o.name}" is const, but ${f.name}() can change it.`, line);
      if (o.sym?.isGlobal && !p.isConst) this.fn?.writes.add(o.sym);
      return this.coerce(o, p.t, line, { what: 'argument', alias: true });
    }
    return this.coerce(o, p.t, line, { what: 'argument' });
  }

  private callUser(list: FuncSym[], self: string | null, args: Expr[], line: number): Out {
    const outs = args.map((a) => this.arg(a));
    const { name } = list[0].node;
    const f = this.pick(list, outs, name, line);
    if (!f.node.body) throw new SimError(`${f.name}() is announced, but its code is missing.`, line);
    const { ret } = f.sig();
    const codes = this.passAll(f, outs, line);
    if (f.owner && !f.node.isStatic) codes.unshift(self!);
    const isAlias = f.node.ret.ref;
    return { c: `(yield* ${f.js}(${codes.join(', ')}))`, t: ret, fresh: !isAlias, isConst: isAlias && f.node.ret.isConst, name };
  }

  /** Calls a function that is kept in a variable: void (*action)(); */
  private callPointer(o: Out, args: Expr[], line: number): Out {
    const t = o.t as CT & { k: 'fn' };
    if (args.length !== t.params.length) throw new SimError(`${o.name ?? 'This function'}() takes ${plural(t.params.length, 'value')}, but got ${args.length}.`, line);
    const codes = args.map((a, i) => this.coerce(this.arg(a), t.params[i], line, { what: 'argument' }));
    return { c: `(yield* rt.fn(${o.c})(${codes.join(', ')}))`, t: t.ret, fresh: true, name: o.name };
  }

  private call(e: Expr & { k: 'call' }): Out {
    const { callee, line } = e;
    if (callee.k === 'member') return this.method(e, callee);
    if (callee.k === 'scope' && callee.def.k === 'struct') {
      const s = this.structOf(callee.def);
      const list = s.methods.get(callee.name);
      if (list && this.cls === s && this.fn && !this.fn.f.node.isStatic) return this.callUser(list, 'self', e.args, line);
      const o = this.scoped(callee);
      return o.func ? this.callUser(list!, null, e.args, line) : this.callPointer(o, e.args, line);
    }
    if (callee.k !== 'id') {
      const o = this.ex(callee);
      if (o.t.k !== 'fn') throw new SimError('Only functions can be called.', line);
      return this.callPointer(o, e.args, line);
    }
    const { name } = callee;
    if (callee.global && this.funcs.has(name)) return this.callUser(this.funcs.get(name)!, null, e.args, line);
    const methods = this.scopes.slice(1).some((s) => s.has(name)) ? undefined : this.cls?.methods.get(name);
    if (methods) {
      if (!methods[0].node.isStatic && this.fn?.f.node.isStatic) throw new SimError(`${name}() needs an object, but ${this.fn.f.name}() is static and has none.`, line);
      return this.callUser(methods, 'self', e.args, line);
    }
    const v = this.find(name, line);
    if (v) {
      if (v.t.k !== 'fn') throw new SimError(`"${name}" is a variable, not a function.`, line);
      return this.callPointer(this.symOut(v), e.args, line);
    }
    const user = this.funcs.get(name);
    if (user) return this.callUser(user, null, e.args, line);
    const o = this.builtin(e, name);
    return o.name ? o : { ...o, name };
  }

  private builtin(e: Expr & { k: 'call' }, name: string): Out {
    const { line } = e;
    const N = (o: Out) => this.num(o, line, name);
    // the _P functions read text from program memory, which is the same here
    const base = name.endsWith('_P') ? name.slice(0, -2) : name;
    if (own(C_TEXT, base)) return this.cText(e, base, name);
    if (own(CHAR_TESTS, name)) return { c: `rt.s.is('${CHAR_TESTS[name]}', ${N(this.args(e, 1, 1, name)[0])})`, t: BOOL };
    switch (base) {
      case 'F':
      case 'PSTR':
      case 'FPSTR': {
        const [a] = this.args(e, 1, 1, name);
        if (!isText(a.t)) throw new SimError(`${name}() needs a text in quotes.`, line);
        return a;
      }
      case 'makeKeymap': {
        const [a] = this.args(e, 1, 1, name);
        if (a.t.k !== 'arr') throw new SimError('makeKeymap() takes the array of keys.', line);
        return { c: a.c, t: { k: 'arr', of: BYTE, len: a.t.len } };
      }
      case 'shiftOut':
        return { c: `rt.shiftOut(${this.args(e, 4, 4, name).map(N).join(', ')})`, t: VOID };
      case 'pinMode':
      case 'digitalWrite':
      case 'analogWrite':
        return { c: `rt.${name}(${this.args(e, 2, 2, name).map(N).join(', ')})`, t: VOID };
      case 'digitalRead':
      case 'analogRead':
        return { c: `rt.${name}(${N(this.args(e, 1, 1, name)[0])})`, t: this.INT };
      case 'analogReference': {
        const how = e.args.length === 1 && e.args[0].k === 'id' ? e.args[0].name : '';
        if (/^(?:EXTERNAL|INTERNAL\w*|AR_(?!DEFAULT)\w+)$/.test(how) && !this.find(how, line)) {
          throw new SimError(`analogReference(${how}) is not supported in the simulator yet: analogRead() always measures from 0 to ${this.p.board.logicVoltage} V.`, line);
        }
        if (!/^(?:AR_)?DEFAULT$/.test(how)) e.args.forEach((a) => this.ex(a));
        return { c: 'undefined', t: VOID };
      }
      case 'analogReadResolution':
      case 'analogWriteResolution':
      case 'randomSeed':
      case 'yield':
        e.args.forEach((a) => this.ex(a));
        return { c: 'undefined', t: VOID };
      case 'delay':
        return { c: `(yield* rt.delay(${N(this.args(e, 1, 1, name)[0])}))`, t: VOID };
      case 'delayMicroseconds':
        return { c: `(yield* rt.delayUs(${N(this.args(e, 1, 1, name)[0])}))`, t: VOID };
      case 'millis':
      case 'micros':
        this.args(e, 0, 0, name);
        return { c: `rt.${name}()`, t: INT(32, false) };
      case 'map':
        return { c: `rt.map(${this.args(e, 5, 5, name).map(N).join(', ')})`, t: INT(32) };
      case 'constrain': {
        const a = this.args(e, 3, 3, name);
        return { c: `rt.constrain(${a.map(N).join(', ')})`, t: this.arith(a[0].t, this.arith(a[1].t, a[2].t)) };
      }
      case 'min':
      case 'max': {
        const [a, b] = this.args(e, 2, 2, name);
        return { c: `Math.${name}(${N(a)}, ${N(b)})`, t: this.arith(a.t, b.t) };
      }
      case 'abs':
      case 'labs': {
        const [a] = this.args(e, 1, 1, name);
        return { c: `Math.abs(${N(a)})`, t: a.t.k === 'float' ? a.t : this.arith(a.t, a.t) };
      }
      case 'sq': {
        const [a] = this.args(e, 1, 1, name);
        return { c: `((${N(a)}) ** 2)`, t: a.t.k === 'float' ? a.t : this.arith(a.t, a.t) };
      }
      case 'sqrt':
      case 'cbrt':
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
      case 'trunc':
      case 'fabs':
        return { c: `Math.${name === 'fabs' ? 'abs' : name}(${N(this.args(e, 1, 1, name)[0])})`, t: this.DOUBLE };
      case 'radians':
        return { c: `((${N(this.args(e, 1, 1, name)[0])}) * ${Math.PI / 180})`, t: this.DOUBLE };
      case 'degrees':
        return { c: `((${N(this.args(e, 1, 1, name)[0])}) * ${180 / Math.PI})`, t: this.DOUBLE };
      case 'pow':
      case 'atan2':
      case 'hypot':
      case 'fmin':
      case 'fmax':
      case 'fmod': {
        const [a, b] = this.args(e, 2, 2, name).map(N);
        return { c: name === 'fmod' ? `((${a}) % (${b}))` : `Math.${name.replace(/^fm/, 'm')}(${a}, ${b})`, t: this.DOUBLE };
      }
      case 'round':
      case 'lround':
        return { c: `rt.round(${N(this.args(e, 1, 1, name)[0])})`, t: INT(32) };
      case 'random':
        return { c: `rt.random(${this.args(e, 1, 2, name).map(N).join(', ')})`, t: INT(32) };
      case 'tone':
        return { c: `rt.tone(${this.args(e, 2, 3, name).map(N).join(', ')})`, t: VOID };
      case 'noTone':
        return { c: `rt.noTone(${N(this.args(e, 1, 1, name)[0])})`, t: VOID };
      case 'isnan':
      case 'isinf': {
        const [a] = this.args(e, 1, 1, name);
        return { c: name === 'isnan' ? `(Number.isNaN(${N(a)}) ? 1 : 0)` : `rt.isinf(${N(a)})`, t: BOOL };
      }
      case 'bitRead': {
        const [a, b] = this.args(e, 2, 2, name);
        return { c: `((${N(a)} >> ${N(b)}) & 1)`, t: this.INT };
      }
      case 'bit':
        return { c: `rt.bit('Set', 0, ${N(this.args(e, 1, 1, name)[0])})`, t: INT(32, false) };
      case 'bitSet':
      case 'bitClear':
      case 'bitToggle':
      case 'bitWrite': {
        const n = name === 'bitWrite' ? 3 : 2;
        const [x, ...rest] = this.args(e, n, n, name);
        if (!isNum(x.t) || x.t.k === 'float') throw new SimError(`${name}() needs a whole number variable first, not ${x.t.k === 'float' ? 'a decimal number' : say(x.t)}.`, line);
        this.changeable(x, line);
        const p = x.place!();
        const value = this.coerce({ c: `rt.bit('${name.slice(3)}', ${p.get}, ${rest.map(N).join(', ')})`, t: INT(64) }, x.t, line, { explicit: true });
        return { c: `(${p.pre}${p.set(value)})`, t: x.t };
      }
      case 'lowByte':
        return { c: `((${N(this.args(e, 1, 1, name)[0])}) & 255)`, t: BYTE };
      case 'highByte':
        return { c: `((${N(this.args(e, 1, 1, name)[0])} >> 8) & 255)`, t: BYTE };
      case 'pulseIn':
      case 'pulseInLong':
        return { c: `(yield* rt.pulseIn(${this.args(e, 2, 3, name).map(N).join(', ')}))`, t: INT(32, false) };
      case 'digitalPinToInterrupt':
        return { c: `rt.irq.number(${N(this.args(e, 1, 1, name)[0])})`, t: this.INT };
      case 'attachInterrupt':
        return this.attachInterrupt(e);
      case 'detachInterrupt':
        return { c: `rt.irq.detach(${N(this.args(e, 1, 1, name)[0])})`, t: VOID };
      case 'interrupts':
      case 'sei':
      case 'noInterrupts':
      case 'cli':
        this.args(e, 0, 0, name);
        return { c: `(rt.irq.off = ${name === 'noInterrupts' || name === 'cli'})`, t: VOID };
      case 'memset': {
        const [p, v, n] = this.args(e, 3, 3, name);
        return { c: `rt.m.memset(${this.block(p, line, name, true)}, ${N(v)}, ${N(n)}, ${this.blockDesc(p, line, name)})`, t: pointer(VOID) };
      }
      case 'memcpy':
      case 'memmove': {
        const [to, from, n] = this.args(e, 3, 3, name);
        return { c: `rt.m.memcpy(${this.block(to, line, name, true)}, ${this.block(from, line, name)}, ${N(n)}, ${this.blockDesc(to, line, name)}, ${this.blockDesc(from, line, name)})`, t: pointer(VOID) };
      }
      case 'memcmp': {
        const [a, b, n] = this.args(e, 3, 3, name);
        return { c: `rt.m.memcmp(${this.block(a, line, name)}, ${this.block(b, line, name)}, ${N(n)}, ${this.blockDesc(a, line, name)}, ${this.blockDesc(b, line, name)})`, t: this.INT };
      }
      case 'sprintf': {
        const a = this.args(e, 2, 100, name);
        return { c: `rt.s.sprintf(${this.buffer(a[0], line, name)}, ${this.coerce(a[1], TEXT, line)}, ${this.values(a.slice(2), line, name)})`, t: this.INT };
      }
      case 'snprintf': {
        const a = this.args(e, 3, 100, name);
        return { c: `rt.s.snprintf(${this.buffer(a[0], line, name)}, ${N(a[1])}, ${this.coerce(a[2], TEXT, line)}, ${this.values(a.slice(3), line, name)})`, t: this.INT };
      }
      case 'printf': {
        if (!/^ESP/.test(this.p.board.mcu)) throw new SimError('printf() has nowhere to write to on this board. Use Serial.print(), or sprintf() and then Serial.println(text).', line);
        const a = this.args(e, 1, 100, name);
        return { c: `rt.serial('Serial', 'write', [rt.s.printf(${this.coerce(a[0], TEXT, line)}, ${this.values(a.slice(1), line, name)})], ['s'])`, t: this.INT };
      }
      case 'pgm_read_byte':
      case 'pgm_read_byte_near':
      case 'pgm_read_word':
      case 'pgm_read_word_near':
      case 'pgm_read_dword':
      case 'pgm_read_dword_near':
      case 'pgm_read_float':
      case 'pgm_read_float_near':
      case 'pgm_read_ptr': {
        const [p] = this.args(e, 1, 1, name);
        if (decay(p.t).k !== 'ptr') throw new SimError(`${name}() needs the address of a value: ${name}(&${p.name ?? 'list[i]'}).`, line);
        const o = this.element(p, { c: '0', t: this.INT, cv: 0 }, line);
        if (o.t.k === 'ptr') return { c: o.c, t: o.t };
        const t = /byte/.test(name) ? BYTE : /dword/.test(name) ? INT(32, false) : /float/.test(name) ? o.t : INT(16, false);
        return { c: this.coerce(o, t, line), t };
      }
    }
    const missing = this.announced.get(name);
    if (missing) throw new SimError(`${name}() is announced in line ${missing.line}, but its code is missing.`, line);
    throw new SimError(notHere(name, `${name}()`) ?? `"${name}()" is not declared.${this.suggest(name)}`, line);
  }

  /** strlen(), strcpy(), atoi() ... */
  private cText(e: Expr & { k: 'call' }, base: string, name: string): Out {
    const { line } = e;
    const [want, gives] = C_TEXT[base];
    const a = this.args(e, want.length, want.length, name);
    const codes = a.map((o, i) => {
      const kind = want[i];
      if (kind === 'n') return this.num(o, line, name);
      if (kind === 'b' || (kind === 'B' && o.t.k !== 'null')) return this.buffer(o, line, name);
      if (kind === 'B') return 'null';
      // char **end: where the text behind the number starts
      if (kind === 'e') return o.t.k === 'null' || o.cv === 0 ? 'null' : o.t.k === 'ptr' && o.t.to.k === 'ptr' && o.t.to.to.k === 'char' ? o.c : fail(`${name}() needs the address of a char pointer here, like &end, or NULL.`, line);
      return this.coerce(o, TEXT, line);
    });
    const types: Record<string, CT> = { i: this.INT, l: INT(32), L: INT(32, false), z: this.UINT, f: this.DOUBLE, b: pointer(CHAR) };
    return { c: `rt.s.${base}(${codes.join(', ')})`, t: types[gives] };
  }

  /** A char array that a function writes to. */
  private buffer(o: Out, line: number, name: string): string {
    if (o.lit !== undefined) throw new SimError(`${name}() writes into its first value, so it needs a char array there, not a text in quotes: char text[20];`, line);
    if (o.t.k === 'str') throw new SimError(`${name}() needs a char array to write to, not a String. Make one: char text[20];`, line);
    if (o.t.k === 'arr' && o.isConst) throw new SimError(`"${o.name}" is const: ${name}() cannot write into it.`, line);
    if (o.sym?.isGlobal) this.fn?.writes.add(o.sym);
    return this.coerce(o, pointer(CHAR), line);
  }

  /** What memset() and memcpy() work on. */
  private block(o: Out, line: number, name: string, write = false): string {
    const t = decay(o.t);
    if (t.k !== 'ptr') throw new SimError(`${name}() needs an array or the address of a variable: &${o.name ?? 'x'}.`, line);
    if (write && o.sym?.isGlobal) this.fn?.writes.add(o.sym);
    return o.c;
  }

  private blockDesc(o: Out, line: number, name: string): string {
    const t = decay(o.t) as CT & { k: 'ptr' };
    return this.desc(t.to.k === 'void' ? BYTE : t.to, line, `${name}()`);
  }

  /** The values for the % signs of sprintf(), and how many bytes each one takes. */
  private values(list: Out[], line: number, name: string): string {
    const kinds = list.map((o, i) => {
      const t = decay(o.t);
      if (t.k === 'str') throw new SimError(`${name}() cannot take a String. Write ${o.name ?? 'text'}.c_str() for value ${i + 1}.`, line);
      if (t.k === 'float') return 'f';
      if (isNum(t) || t.k === 'enum') return `i${Math.max(t.k === 'int' ? t.bits : t.k === 'enum' ? t.e.bits : 8, this.p.intBits) / 8}`;
      if (t.k === 'ptr') return t.to.k === 'char' || (t.to.k === 'int' && t.to.bits === 8) ? 's' : 'p';
      if (t.k === 'null') return 's';
      throw new SimError(`${name}() cannot take ${say(t)} as value ${i + 1}.`, line);
    });
    return `[${list.map((o) => o.c).join(', ')}], [${kinds.map((k) => `'${k}'`).join(', ')}]`;
  }

  private attachInterrupt(e: Expr & { k: 'call' }): Out {
    const { line } = e;
    const [pin, f, mode] = e.args;
    if (e.args.length !== 3) throw new SimError(`attachInterrupt() takes 3 values, but got ${e.args.length}: attachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);`, line);
    const number = this.num(this.ex(pin), line, 'attachInterrupt');
    if (f.k === 'call') throw new SimError(`Write only the name of the function here, without ( ): ${f.callee.k === 'id' ? f.callee.name : 'onPress'}. With ( ) it runs right now.`, line);
    const o = this.ex(f);
    if (o.t.k !== 'fn') throw new SimError(`attachInterrupt() needs the name of a function as its second value, not ${say(o.t)}.`, line);
    if (o.t.params.length) throw new SimError(`${o.name}() is used for an interrupt, so it cannot take values: write void ${o.name}().`, line);
    if (o.t.ret.k !== 'void') throw new SimError(`${o.name}() is used for an interrupt, so it cannot give back a value: write void ${o.name}().`, line);
    if (o.func) {
      if (!this.isrs.has(o.func) && /ESP8266/.test(this.p.board.mcu) && !o.func.node.iram) {
        this.notes.push({ line: o.func.node.line, message: `On the ${this.p.board.name} an interrupt function must be kept in fast memory, or the board restarts. Write void IRAM_ATTR ${o.name}() { ... }.` });
      }
      this.isrs.set(o.func, line);
    }
    const bare = !(pin.k === 'call' && pin.callee.k === 'id' && pin.callee.name === 'digitalPinToInterrupt');
    return { c: `rt.irq.attach(${number}, ${o.c}, ${this.num(this.ex(mode), line, 'attachInterrupt')}, ${JSON.stringify(o.name ?? 'the function')}, ${bare})`, t: VOID };
  }

  // ---------- methods ----------

  /** A value for a library object: text as text, arrays and pointers as plain arrays. */
  private objectArg(o: Out, line: number): { c: string; tag: string } {
    const { t } = o;
    if (isText(t)) return { c: this.textOf(o), tag: 's' };
    if (isNum(t)) return { c: o.c, tag: tag(t) };
    if (t.k === 'arr' || t.k === 'obj') return { c: o.c, tag: 'i' };
    if (t.k === 'ptr') return { c: t.to.k === 'obj' ? `rt.m.one(${o.c})` : `rt.m.list(${o.c})`, tag: 'i' };
    if (t.k === 'null') return { c: '0', tag: 'i' };
    return this.printable(o, line, 'used here');
  }

  private method(e: Expr & { k: 'call' }, callee: Expr & { k: 'member' }): Out {
    const { line } = e;
    const { obj, prop: m } = callee;
    if (obj.k === 'id' && !this.find(obj.name, line)) {
      if (SERIALS.has(obj.name)) return this.serial(e, obj.name, m);
      if (WIRES.has(obj.name)) return this.wire(e, obj.name, m);
      if (obj.name === 'EEPROM') return this.eeprom(e, m);
    }
    const o = this.follow(this.ex(obj), callee.arrow, `${m}()`, line);
    if (o.t.k === 'str') return this.stringMethod(e, o, m);
    if (o.t.k === 'struct') {
      const s = o.t.s as Struct;
      const list = s.methods.get(m);
      if (!list) {
        const f = s.fields.find((x) => x.name === m);
        if (f?.t.k === 'fn') return this.callPointer(this.member({ k: 'member', obj, prop: m, arrow: callee.arrow, line }), e.args, line);
        if (f) throw new SimError(`"${m}" is a variable of ${s.name}, not a function: write it without ( ).`, line);
        throw new SimError(`${s.name} has no function ${m}().${didYouMean(m, s.methods.keys())}`, line);
      }
      this.checkPrivate(s, m, line);
      if (o.sym?.isGlobal && !list[0].node.isConst) this.fn?.writes.add(o.sym);
      return this.callUser(list, o.c, e.args, line);
    }
    // compiled once: compiling them twice doubled the work with every print(print(...)) inside another
    const outs = e.args.map((a) => this.ex(a));
    if (o.t.k === 'obj') {
      const { cls } = o.t;
      const isPrint = m === 'print' || m === 'println';
      const args = outs.map((a, i) => (isPrint && i === 0 ? this.printable(a, line) : this.objectArg(a, line)));
      const t = methodReturns(cls, m);
      const list = `[${args.map((a) => a.c).join(', ')}]`;
      if (BLOCKING[cls]?.includes(m)) return { c: `(yield* rt.objWait(${o.c}, '${m}', ${list}))`, t, name: m };
      return { c: `rt.obj(${o.c}, '${m}', ${list}, [${args.map((a) => `'${a.tag}'`).join(', ')}])`, t, name: m };
    }
    if (isChars(o.t)) throw new SimError(`${o.name ? `"${o.name}"` : 'This'} is a char text, not a String, so it has no .${m}(). ${m === 'length' ? `Use strlen(${o.name ?? 'text'}).` : `Make a String of it first: String(${o.name ?? 'text'}).${m}(...)`}`, line);
    throw new SimError(`.${m}() cannot be used on ${say(o.t)}.`, line);
  }

  private stringMethod(e: Expr & { k: 'call' }, o: Out, m: string): Out {
    const { line } = e;
    const count = (min: number, max: number) => this.args(e, min, max, m);
    /** Text or one character, as text. */
    const text = (a: Out) => (a.t.k === 'char' || a.t.k === 'int' ? `rt.str(${a.c}, 'c')` : isText(a.t) ? this.textOf(a) : this.coerce(a, STR, line));
    const codes = (args: Out[]) => args.map((a, i) => (i < (STRING_TEXT_ARGS[m] ?? 0) ? text(a) : this.num(a, line, m))).join(', ');
    if (own(STRING_READS, m)) {
      const [min, max, gives] = STRING_READS[m];
      const types: Record<string, CT> = { z: this.UINT, o: BOOL, l: INT(32), f: this.DOUBLE, i: this.INT, s: STR, c: CHAR };
      return { c: `rt.s.get(${o.c}, '${m}', [${codes(count(min, max))}])`, t: types[gives], name: m };
    }
    if (own(STRING_CHANGES, m)) {
      const [min, max] = STRING_CHANGES[m];
      const args = count(min, max);
      if (o.isConst) this.changeable(o, line);
      // on a value that is in no variable the change is lost at once, as on a real board
      const p = o.place?.() ?? { pre: '', get: o.c, set: (v: string) => v };
      if (o.sym?.isGlobal) this.fn?.writes.add(o.sym);
      return { c: `(${p.pre}${p.set(`rt.s.change(${p.get}, '${m}', [${codes(args)}])`)}, undefined)`, t: VOID, name: m };
    }
    switch (m) {
      case 'c_str':
        count(0, 0);
        return { c: o.c, t: TEXT, name: o.name && `${o.name}.c_str()` };
      case 'concat': {
        const [a] = count(1, 1);
        this.changeable(o, line);
        const p = o.place!();
        const { c, tag: kind } = this.printable(a, line, 'added to text');
        return { c: `(${p.pre}${p.set(`rt.cat(${p.get}, 's', ${c}, '${kind}')`)}, 1)`, t: BOOL };
      }
      case 'reserve':
        // memory is no problem here
        return { c: `(${this.num(count(1, 1)[0], line, m)}, 1)`, t: BOOL };
      case 'toCharArray':
      case 'getBytes': {
        const [to, size, from] = count(2, 3);
        const list = decay(to.t);
        const c = list.k === 'ptr' && list.to.k === 'int' && list.to.bits === 8 ? to.c : this.buffer(to, line, m);
        return { c: `rt.s.toCharArray(${o.c}, ${c}, ${this.num(size, line, m)}${from ? `, ${this.num(from, line, m)}` : ''})`, t: VOID, name: m };
      }
    }
    throw new SimError(`String has no ${m}() in the simulator.${didYouMean(m, [...Object.keys(STRING_READS), ...Object.keys(STRING_CHANGES), 'c_str', 'concat', 'toCharArray', 'reserve'])}`, line);
  }

  private serial(e: Expr & { k: 'call' }, port: string, m: string): Out {
    const { line } = e;
    const { INT: int } = this;
    const returns: Record<string, CT> = {
      begin: VOID, end: VOID, flush: VOID, setTimeout: VOID, print: int, println: int, write: int, available: int, availableForWrite: int, read: int, peek: int, parseInt: INT(32), parseFloat: this.DOUBLE,
      readString: STR, readStringUntil: STR, readBytes: this.UINT, readBytesUntil: this.UINT, printf: int,
    };
    if (!own(returns, m)) throw new SimError(`${port}.${m}() is not available in the simulator.${didYouMean(m, Object.keys(returns))}`, line);
    const outs = e.args.map((a) => this.ex(a));
    const t = returns[m];
    const call = (method: string, args: { c: string; tag: string }[]): Out => ({ c: `rt.serial('${port}', '${method}', [${args.map((a) => a.c).join(', ')}], [${args.map((a) => `'${a.tag}'`).join(', ')}])`, t, name: `${port}.${m}` });
    if (m === 'printf') {
      if (!/^(?:ESP|RP2|STM32)/.test(this.p.board.mcu)) throw new SimError(`${port}.printf() does not exist on the ${this.p.board.name}. Use sprintf() with a char array: char text[40]; sprintf(text, "x = %d", x); ${port}.println(text);`, line);
      if (!outs.length) throw new SimError(`${port}.printf() needs a text in quotes.`, line);
      return call('write', [{ c: `rt.s.printf(${this.coerce(outs[0], TEXT, line)}, ${this.values(outs.slice(1), line, `${port}.printf`)})`, tag: 's' }]);
    }
    if (m === 'print' || m === 'println' || (m === 'write' && outs.length === 1)) {
      if (outs.length > 2 || (m !== 'println' && !outs.length)) throw new SimError(`${port}.${m}() prints one value at a time, but got ${outs.length}. Write one ${port}.print() for each.`, line);
      return call(m, outs.map((o, i) => (i ? { c: this.num(o, line, m), tag: 'i' } : this.printable(o, line))));
    }
    if (m === 'write') {
      const [list, n] = this.args(e, 2, 2, m);
      return call(m, [{ c: this.bytes(list, line, `${port}.write`), tag: 'l' }, { c: this.num(n, line, m), tag: 'i' }]);
    }
    if (m === 'readBytes' || m === 'readBytesUntil') {
      const until = m === 'readBytesUntil';
      if (outs.length !== (until ? 3 : 2)) throw new SimError(`${port}.${m}() takes ${until ? 3 : 2} values, but got ${outs.length}.`, line);
      const [list, n] = until ? outs.slice(1) : outs;
      const stop = until ? this.num(outs[0], line, m) : '-1';
      this.bytes(list, line, `${port}.${m}`);
      return { c: `rt.readBytes('${port}', ${list.c}, ${this.num(n, line, m)}, ${stop}, ${isChars(list.t)})`, t };
    }
    return call(m, outs.map((o) => ({ c: this.num(o, line, m), tag: tag(o.t) })));
  }

  /** An array of bytes for Serial or Wire. */
  private bytes(o: Out, line: number, name: string): string {
    const t = decay(o.t);
    if (t.k !== 'ptr' || !(t.to.k === 'char' || (t.to.k === 'int' && t.to.bits === 8))) throw new SimError(`${name}() needs an array of bytes or chars here, not ${say(o.t)}.`, line);
    return `rt.m.list(${o.c})`;
  }

  private wire(e: Expr & { k: 'call' }, port: string, m: string): Out {
    const { line } = e;
    const outs = e.args.map((a) => this.ex(a));
    const codes = outs.map((o, i) => (m === 'write' && i === 0 && !isNum(o.t) ? (outs.length > 1 ? this.bytes(o, line, 'Wire.write') : isText(o.t) ? this.textOf(o) : this.num(o, line, m)) : this.num(o, line, m)));
    const returns: Record<string, CT> = { endTransmission: BYTE, requestFrom: BYTE, available: this.INT, read: this.INT, write: BYTE };
    return { c: `rt.wire('${port}', '${m}', [${codes.join(', ')}])`, t: own(returns, m) ? returns[m] : VOID, name: `${port}.${m}` };
  }

  // ---------- EEPROM ----------

  private isEeprom(e: Expr): boolean {
    if (e.k !== 'id' || e.name !== 'EEPROM' || this.find(e.name, e.line)) return false;
    this.needEeprom(e.line);
    return true;
  }

  private needEeprom(line: number) {
    if (!this.includes.has('EEPROM.h')) throw new SimError('EEPROM needs its library: write #include <EEPROM.h> at the top of the sketch.', line);
  }

  /** EEPROM[address] */
  private eepromCell(i: Out, line: number): Out {
    const a = this.num(i, line, 'EEPROM[ ]');
    return {
      c: `rt.eep.read(${a})`,
      t: BYTE,
      name: 'EEPROM[ ]',
      place: () => {
        const n = this.temp();
        const v = this.temp();
        return { pre: `${n} = ${a}, `, get: `rt.eep.read(${n})`, set: (x) => `(${v} = ${x}, yield* rt.eep.write(${n}, ${v}), ${v})`, ref: 'null' };
      },
    };
  }

  private eeprom(e: Expr & { k: 'call' }, m: string): Out {
    const { line } = e;
    this.needEeprom(line);
    const what = `EEPROM.${m}`;
    const n = (o: Out) => this.num(o, line, what);
    switch (m) {
      case 'length':
        this.args(e, 0, 0, what);
        return { c: 'rt.eep.length()', t: INT(16, false) };
      case 'begin':
        return { c: `rt.eep.begin(${this.args(e, 0, 1, what).map(n).join('')})`, t: BOOL };
      case 'commit':
      case 'end':
        this.args(e, 0, 0, what);
        return { c: `rt.eep.${m}()`, t: BOOL };
      case 'read':
        return { c: `rt.eep.read(${n(this.args(e, 1, 1, what)[0])})`, t: BYTE };
      case 'write':
      case 'update': {
        const [a, v] = this.args(e, 2, 2, what);
        if (m === 'update' && !this.avr && /^ESP/.test(this.p.board.mcu)) this.notes.push({ line, message: `The EEPROM library of the ${this.p.board.name} has no update(). Use EEPROM.write(): there it changes only a copy until EEPROM.commit().` });
        if (v.t.k !== 'float' && v.cv !== undefined && (v.cv < -128 || v.cv > 255)) this.notes.push({ line, message: `${what}() keeps one byte (0 to 255), so ${v.cv} becomes ${v.cv & 255}. Use EEPROM.put() for bigger numbers.` });
        return { c: `(yield* rt.eep.${m}(${n(a)}, ${this.coerce(v, BYTE, line)}))`, t: VOID, name: what };
      }
      case 'put': {
        const [a, v] = this.args(e, 2, 2, what);
        if (v.lit !== undefined) throw new SimError('Put a char array in the EEPROM, not a text in quotes: char name[20] = "...";', line);
        return { c: `(yield* rt.eep.put(${n(a)}, ${this.desc(v.t, line, what)}, ${v.c}))`, t: VOID, name: what };
      }
      case 'get': {
        const [a, x] = this.args(e, 2, 2, what);
        const d = this.desc(x.t, line, what);
        this.changeable(x, line);
        if (!isScalar(x.t)) return { c: `rt.eep.get(${n(a)}, ${d}, ${x.c})`, t: x.t };
        const p = x.place!();
        return { c: `(${p.pre}${p.set(`rt.eep.get(${n(a)}, ${d}, ${p.get})`)})`, t: x.t };
      }
    }
    throw new SimError(`${what}() is not available in the simulator.${didYouMean(m, ['read', 'write', 'update', 'get', 'put', 'length', 'begin', 'commit', 'end'])}`, line);
  }
}

// ---------- small helpers ----------

/** A number in generated code. */
const num = (v: number) => (v < 0 || Object.is(v, -0) ? `(${v})` : String(v));
const jsOp = (op: string) => (op === '==' ? '===' : op === '!=' ? '!==' : op);
const callIt = (o: Out) => `${o.name ?? 'This'} is a function: call it with brackets, like ${o.name ?? 'name'}( ).`;
const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
const fail = (message: string, line: number): never => {
  throw new SimError(message, line);
};

/** A whole number in the range of a type, going around at its ends like the chip. */
function wrap(v: number, bits: number, signed: boolean): number {
  if (bits >= 64) return Math.trunc(v);
  const m = 2 ** bits;
  const x = ((Math.trunc(v) % m) + m) % m;
  return signed && x >= m / 2 ? x - m : x;
}

/** Works out a calculation with two known whole numbers; undefined when it must be done while the sketch runs. */
function fold(op: string, a: number, b: number): number | undefined {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b ? Math.trunc(a / b) : undefined;
    case '%':
      return b ? a % b : undefined;
    case '&':
      return a & b;
    case '|':
      return a | b;
    case '^':
      return a ^ b;
    case '<<':
      return b < 0 ? undefined : b < 32 ? a << b : 0;
    case '>>':
      return b < 0 ? undefined : b < 32 ? Math.floor(a / 2 ** b) : a < 0 ? -1 : 0;
  }
  return undefined;
}

/** The text that fills a char array: "abc" or {"abc"}; null when it is something else. */
function literal(e: Expr, of: CT): string | null {
  if (of.k !== 'char' && !(of.k === 'int' && of.bits === 8)) return null;
  if (e.k === 'list' && e.items.length === 1 && e.items[0].k === 'str') return e.items[0].value;
  return e.k === 'str' ? e.value : null;
}

const bytesText = (b: number) => (b < 1024 ? `${b} bytes` : b < 1024 ** 2 ? `${+(b / 1024).toFixed(1)} KB` : `${+(b / 1024 ** 2).toFixed(1)} MB`);
