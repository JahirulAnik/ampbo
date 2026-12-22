// Parser for the Arduino C++ subset: types (also struct, class and enum), globals, functions, statements and expressions.
import { notHere } from './builtins';
import { SimError, type Token } from './lexer';
import { didYouMean } from './suggest';

export interface TypeSpec {
  /** Base name: int, long, char, String, Servo, ... or the name of a struct, class or enum of the sketch. */
  name: string;
  unsigned: boolean;
  /** const in front: the value, or what the pointer points to, cannot be changed. */
  isConst: boolean;
  /** How many * follow the name. */
  ptr: number;
  /** int &x: another name for the same variable. */
  ref: boolean;
  /** A type the sketch made itself. */
  def?: StructNode | EnumNode;
  /** A pointer to a function: void (*name)(int). */
  fn?: { ret: TypeSpec; params: Param[] };
}

export type Expr =
  | { k: 'num'; value: number; float: boolean; suffix?: string; based?: boolean; line: number }
  | { k: 'str'; value: string; line: number }
  | { k: 'char'; value: number; line: number }
  | { k: 'bool'; value: number; line: number }
  | { k: 'null'; line: number }
  /** global: written as ::name, so a local variable with the same name does not count */
  | { k: 'id'; name: string; global?: boolean; line: number }
  | { k: 'this'; line: number }
  /** State::ON, Button::count */
  | { k: 'scope'; def: StructNode | EnumNode; name: string; line: number }
  | { k: 'unary'; op: string; arg: Expr; line: number }
  | { k: 'update'; op: '++' | '--'; prefix: boolean; arg: Expr; line: number }
  | { k: 'bin'; op: string; l: Expr; r: Expr; line: number }
  | { k: 'assign'; op: string; target: Expr; value: Expr; /** Written in extra brackets: if ((x = f())) */ paren?: boolean; line: number }
  | { k: 'cond'; test: Expr; a: Expr; b: Expr; line: number }
  | { k: 'call'; callee: Expr; args: Expr[]; line: number }
  | { k: 'member'; obj: Expr; prop: string; arrow: boolean; line: number }
  | { k: 'index'; obj: Expr; index: Expr; line: number }
  | { k: 'cast'; type: TypeSpec; arg: Expr; line: number }
  /** int(x), Point(1, 2), Point{1, 2} */
  | { k: 'make'; type: TypeSpec; args: Expr[]; names?: string[]; list: boolean; line: number }
  | { k: 'sizeof'; arg: Expr | null; type: TypeSpec | null; line: number }
  /** {1, 2}; `names` when the parts are named: {.x = 1} */
  | { k: 'list'; items: Expr[]; names?: string[]; line: number };

export interface DeclItem {
  name: string;
  type: TypeSpec;
  /** The variable itself cannot be changed (const int x, char* const p). */
  isConst: boolean;
  /** One size per [ ]; null for "[]", which counts the values. Empty when it is not an array. */
  dims: (Expr | null)[];
  init?: Expr;
  /** Starting values in round brackets: Led led(13); */
  args?: Expr[];
  /** int Led::count = 0; gives a static part of a class its value. */
  owner?: StructNode;
  line: number;
}

export type Stmt =
  | { k: 'block'; body: Stmt[]; line: number }
  /** Several statements that are not a block of their own. */
  | { k: 'seq'; body: Stmt[]; line: number }
  | { k: 'types'; defs: (StructNode | EnumNode)[]; line: number }
  | { k: 'decl'; isStatic: boolean; isVolatile: boolean; /** PROGMEM: kept in program memory */ inFlash: boolean; items: DeclItem[]; line: number }
  | { k: 'if'; test: Expr; then: Stmt; else: Stmt | null; line: number }
  | { k: 'while'; test: Expr; body: Stmt; line: number }
  | { k: 'do'; test: Expr; body: Stmt; line: number }
  | { k: 'for'; init: Stmt | null; test: Expr | null; update: Expr | null; body: Stmt; line: number }
  /** for (int x : list) */
  | { k: 'each'; item: DeclItem; list: Expr; body: Stmt; line: number }
  | { k: 'return'; value: Expr | null; line: number }
  | { k: 'break'; line: number }
  | { k: 'continue'; line: number }
  | { k: 'switch'; disc: Expr; cases: { test: Expr | null; to?: Expr; body: Stmt[]; line: number }[]; line: number }
  | { k: 'expr'; expr: Expr; line: number }
  | { k: 'empty'; line: number };

export type Block = Stmt & { k: 'block' };
export type Decl = Stmt & { k: 'decl' };
export type TypesStmt = Stmt & { k: 'types' };

export interface Param {
  type: TypeSpec;
  /** Empty when the function gives it no name. */
  name: string;
  isConst: boolean;
  /** Written with [ ]. */
  dims: (Expr | null)[];
  /** Value used when the caller leaves it out: int times = 1 */
  def?: Expr;
  line: number;
}

export interface Func {
  name: string;
  ret: TypeSpec;
  params: Param[];
  /** null: only announced (int add(int a, int b);). */
  body: Block | null;
  line: number;
  /** IRAM_ATTR: kept in fast memory, which the ESP boards want for interrupt functions. */
  iram: boolean;
  /** How it was announced before: int add(int a, int b); */
  first?: { ret: TypeSpec; line: number };
  /** The class it belongs to. */
  owner?: StructNode;
  priv?: boolean;
  isStatic?: boolean;
  isConst?: boolean;
  /** Constructors: starting values of the parts, as in Led(int p) : pin(p), on(false) { } */
  inits?: { name: string; args: Expr[]; list: boolean; line: number }[];
}

export interface Field extends DeclItem {
  priv: boolean;
  isStatic: boolean;
}

export interface StructNode {
  k: 'struct';
  name: string;
  kind: 'struct' | 'class';
  fields: Field[];
  methods: Func[];
  ctors: Func[];
  /** Types written inside it, by name, and in the order they appear. */
  types: TypeNames;
  inner: (StructNode | EnumNode)[];
  /** __attribute__((packed)): no gaps between the parts. */
  packed: boolean;
  /** False while only announced: struct Led; */
  done: boolean;
  line: number;
}

export interface EnumNode {
  k: 'enum';
  name: string;
  /** enum class: its names need State:: in front. */
  scoped: boolean;
  base?: TypeSpec;
  items: { name: string; value: Expr | null; line: number }[];
  line: number;
}

type TypeNames = Map<string, StructNode | EnumNode | TypeSpec>;

export interface Program {
  globals: (Decl | TypesStmt)[];
  funcs: Func[];
  /** Functions that are announced but whose code is missing. */
  announced: Func[];
}

/** Words that make up number types: unsigned long int. */
const NUMBER_WORDS = new Set(['int', 'long', 'short', 'char', 'double', 'unsigned', 'signed']);
const BASE_TYPES = new Set([
  'void', 'byte', 'word', 'bool', 'boolean', 'float', 'String', 'size_t', 'auto',
  'uint8_t', 'int8_t', 'uint16_t', 'int16_t', 'uint32_t', 'int32_t', 'uint64_t', 'int64_t',
  'Servo', 'DHT', 'Adafruit_BME280', 'Adafruit_SSD1306', 'LiquidCrystal_I2C', 'Adafruit_NeoPixel',
  'Keypad', 'Stepper', 'TM1637Display', 'LedControl', 'RTC_DS3231', 'DateTime', 'HX711', 'OneWire', 'DallasTemperature',
  'Adafruit_MPU6050', 'sensors_event_t', 'MPU6050',
]);
/** Types that are no words of C++ itself, so a variable may have their name: String word = "hello"; */
const TYPE_OR_NAME = new Set(['word', 'byte', 'boolean']);
const MADE = new Set(['struct', 'class', 'enum', 'union']);
const IRAM = new Set(['IRAM_ATTR', 'ICACHE_RAM_ATTR', 'ARDUINO_ISR_ATTR']);
/** Words before a type that change nothing in the simulator. */
const SKIPPED = new Set(['inline', 'register', 'mutable', 'typename']);
const MODIFIERS = new Set(['const', 'constexpr', 'static', 'volatile', 'extern', '__attribute__', 'PROGMEM', ...SKIPPED, ...IRAM]);
const NO_GOTO = 'Jumping with goto is not supported in the simulator. Use while, for or a function instead.';
const NO_STD = 'The names of "std::" are not supported in the simulator. Use String for text and a normal array for a list.';
const RESERVED = new Set([
  'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue', 'return', 'goto', 'typedef', 'using', 'template', 'namespace', 'operator', 'new', 'delete',
  'public', 'private', 'protected', 'friend', 'virtual', 'explicit', 'try', 'catch', 'throw', 'asm', 'this', 'sizeof', 'true', 'false', 'nullptr',
]);

const BIN_PREC: Record<string, number> = {
  '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
};
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

const MAX_DEPTH = 256;

/** What stands before the names in a declaration: static const unsigned long */
interface Base {
  type: TypeSpec;
  isStatic: boolean;
  isVolatile: boolean;
  isExtern: boolean;
  iram: boolean;
  inFlash: boolean;
}

export function parse(tokens: Token[]): Program {
  let p = 0;
  const peek = (o = 0) => tokens[Math.min(p + o, tokens.length - 1)];
  const next = () => tokens[p++];
  const is = (text: string, o = 0) => {
    const t = peek(o);
    return (t.kind === 'op' || t.kind === 'id') && t.text === text;
  };
  /** A sign that is wrong because of what a #define holds, like #define LED 13; */
  const fromDefine = (t: Token) => (!t.from ? '' : t.text === ';' ? ` Remove the ";" at the end of #define ${t.from}.` : t.text === '=' ? ` Write #define ${t.from} without "=".` : '');
  const expect = (text: string, what?: string): Token => {
    const t = peek();
    if ((t.kind === 'op' || t.kind === 'id') && t.text === text) return next();
    const got = t.kind === 'eof' ? 'the end of the sketch' : `"${t.text}"`;
    const hint = fromDefine(t) || (text === ';' ? ' Is a semicolon missing at the end of the line before?' : '');
    throw new SimError(`Expected ${what ?? `"${text}"`} but found ${got}.${hint}`, t.kind === 'eof' ? t.line : text === ';' ? (tokens[p - 1]?.line ?? t.line) : t.line);
  };
  const ident = (what = 'a name'): Token => {
    const t = peek();
    if (t.kind !== 'id') throw new SimError(`Expected ${what} but found "${t.text || 'the end'}".${fromDefine(t)}`, t.line);
    return next();
  };

  // brackets, blocks and signs inside each other: C++ compilers stop at 256 levels too
  let depth = 0;
  const nested = <T>(read: () => T): T => {
    if (++depth > MAX_DEPTH) throw new SimError('Too many brackets or blocks inside each other.', peek().line);
    try {
      return read();
    } finally {
      depth--;
    }
  };

  // ---------- types ----------

  /** string text; Timer *t = 0; vector<int> list; */
  const looksLikeType = (): boolean => {
    let n = 1;
    if (is('<', n)) {
      while (peek(n).kind === 'id' || is('<', n) || is(',', n) || is('::', n)) n++;
      if (!is('>', n)) return false;
      n++;
    } else if (is('*', n) && is('=', n + 2)) n++;
    return peek(n).kind === 'id' && peek(n).line === peek().line;
  };

  /** A name before another name on one line, like "string text", is a type nobody knows (or a misspelled word). */
  const unknownType = (): SimError | null => {
    const t = peek();
    if (t.kind !== 'id' || RESERVED.has(t.text) || !looksLikeType()) return null;
    if (lookUp(t.text) === HIDDEN) return new SimError(`"${t.text}" is the name of a variable here, so it is no type any more. Give the variable another name.`, t.line);
    // State Machine::next() { ... } below a class needs the name of the class twice
    for (const found of typeScopes[0].values()) {
      if ('k' in found && found.k === 'struct' && found.types.has(t.text)) return new SimError(`"${t.text}" is made inside ${found.name}, so write ${found.name}::${t.text} here.`, t.line);
    }
    const known = notHere(t.text);
    if (known) return new SimError(known, t.line);
    const hint = didYouMean(t.text, [...NUMBER_WORDS, ...BASE_TYPES, ...typeScopes.flatMap((x) => [...x.keys()]), ...RESERVED]);
    return new SimError(`The simulator does not know the type "${t.text}".${hint}`, t.line);
  };

  /** Types the sketch made, one list per block. */
  const typeScopes: TypeNames[] = [new Map()];
  /** Types read since the last statement: struct Led { ... } led; makes a type and a variable. */
  let made: (StructNode | EnumNode)[] = [];
  const plain = (name: string, more: Partial<TypeSpec> = {}): TypeSpec => ({ name, unsigned: false, isConst: false, ptr: 0, ref: false, ...more });
  /** Stands in a list of types for a name that is a variable in this block. */
  const HIDDEN = plain('');
  const lookUp = (name: string) => {
    for (let i = typeScopes.length - 1; i >= 0; i--) {
      const t = typeScopes[i].get(name);
      if (t) return t;
    }
    return undefined;
  };
  const findType = (name: string) => {
    const t = lookUp(name);
    return t === HIDDEN ? undefined : t;
  };
  /** int, byte, String, Servo ... */
  const isBuiltIn = (name: string) => NUMBER_WORDS.has(name) || (BASE_TYPES.has(name) && lookUp(name) !== HIDDEN);
  const specOf = (t: StructNode | EnumNode | TypeSpec): TypeSpec => ('k' in t ? plain(t.name, { def: t }) : { ...t });

  /** How many tokens a type name at offset o takes (Button::Mode takes 3), or 0 when it is no type. */
  const typeLength = (o = 0): number => {
    const t = peek(o);
    if (t.kind !== 'id') return 0;
    if (isBuiltIn(t.text)) return 1;
    let type = findType(t.text);
    if (!type) return 0;
    let n = 1;
    while (is('::', o + n) && 'k' in type && type.k === 'struct') {
      const inner: StructNode | EnumNode | TypeSpec | undefined = type.types.get(peek(o + n + 1).text);
      if (!inner) break;
      type = inner;
      n += 2;
    }
    return n;
  };
  /** True if a type starts at offset o (and not a value like State::ON). */
  const startsType = (o = 0): boolean => {
    const t = peek(o);
    if (t.kind !== 'id') return false;
    if (MODIFIERS.has(t.text) || MADE.has(t.text)) return true;
    const n = typeLength(o);
    return n > 0 && !is('::', o + n);
  };
  /** True when a variable is made here: a type followed by a name, * or &. "Led(3);" and "State::ON;" are calculations. */
  const startsDecl = (): boolean => {
    const t = peek();
    if (t.kind !== 'id') return false;
    if (MODIFIERS.has(t.text) || MADE.has(t.text)) return true;
    const n = typeLength();
    if (!n) return false;
    const a = peek(n);
    return a.kind === 'id' || is('*', n) || is('&', n) || (is('(', n) && is('*', n + 1));
  };

  const skipAttribute = (): boolean => {
    next();
    expect('(');
    let packed = false;
    for (let level = 1; level > 0; ) {
      const t = next();
      if (t.kind === 'eof') throw new SimError('A ")" is missing.', t.line);
      if (t.text === '(') level++;
      else if (t.text === ')') level--;
      else if (/packed/.test(t.text)) packed = true;
    }
    return packed;
  };

  /** Reads what comes before the names: static const unsigned long, struct Led { ... }, Button::Mode */
  const readBase = (): Base => {
    const b: Base = { type: plain(''), isStatic: false, isVolatile: false, isExtern: false, iram: false, inFlash: false };
    const words: string[] = [];
    let named = false;
    let isConst = false;
    while (peek().kind === 'id') {
      const t = peek();
      const w = t.text;
      if (w === '__attribute__') {
        skipAttribute();
        continue;
      }
      if (MODIFIERS.has(w)) {
        next();
        if (w === 'const' || w === 'constexpr') isConst = true;
        else if (w === 'static') b.isStatic = true;
        else if (w === 'volatile') b.isVolatile = true;
        else if (w === 'extern') b.isExtern = true;
        else if (w === 'PROGMEM') b.inFlash = true;
        else if (IRAM.has(w)) b.iram = true;
        continue;
      }
      if (NUMBER_WORDS.has(w) && !named) {
        next();
        words.push(w);
        continue;
      }
      if (named || words.length) break;
      if (MADE.has(w)) b.type = specOf(w === 'enum' ? readEnum() : readStruct());
      else if (isBuiltIn(w)) {
        next();
        b.type = plain(w);
      } else {
        const n = typeLength();
        if (!n) break;
        let type = findType(w)!;
        for (let i = 2; i < n; i += 2) type = (type as StructNode).types.get(peek(i).text)!;
        p += n;
        b.type = specOf(type);
      }
      named = true;
    }
    if (words.length) {
      const has = (w: string) => words.includes(w);
      const longs = words.filter((w) => w === 'long').length;
      const unsigned = has('unsigned');
      if (has('char')) b.type = has('signed') ? plain('int8_t') : plain('char', { unsigned });
      else if (has('double')) b.type = plain('double');
      else if (longs > 1) b.type = plain(unsigned ? 'uint64_t' : 'int64_t');
      else b.type = plain(longs ? 'long' : has('short') ? 'short' : 'int', { unsigned });
    } else if (!named) {
      const t = peek();
      if (t.kind === 'id') throw new SimError(`A type is missing before "${t.text}". Write for example "const int ${t.text}".`, t.line);
      throw new SimError(`Expected a type but found "${t.text || 'the end'}".`, t.line);
    }
    if (isConst) b.type.isConst = true;
    return b;
  };

  /** Reads the * and & between the type and the name. */
  const readPointer = (base: TypeSpec): { type: TypeSpec; fixed: boolean } => {
    const type = { ...base };
    let fixed = false;
    for (;;) {
      if (is('*')) {
        next();
        type.ptr++;
        fixed = false;
      } else if (is('const')) {
        next();
        if (type.ptr) fixed = true;
        else type.isConst = true;
      } else if (is('volatile')) next();
      else if (is('&')) {
        next();
        type.ref = true;
      } else if (is('&&')) throw new SimError('"&&" after a type is not supported in the simulator. Use "&".', peek().line);
      else return { type, fixed };
    }
  };

  const readSizes = (): (Expr | null)[] => {
    const dims: (Expr | null)[] = [];
    while (is('[')) {
      const { line } = next();
      if (is(']')) {
        if (dims.length) throw new SimError('Give the second size of a two-dimensional array, like [4][4].', line);
        dims.push(null);
      } else dims.push(expr());
      expect(']');
    }
    return dims;
  };

  interface Declarator {
    name: string;
    type: TypeSpec;
    isConst: boolean;
    dims: (Expr | null)[];
    owner?: StructNode;
    line: number;
  }
  /** Reads one name with its * & and [ ]. */
  const readDeclarator = (base: Base, nameless = false): Declarator => {
    const { type, fixed } = readPointer(base.type);
    if (is('(') && is('*', 1)) {
      // a pointer to a function: void (*name)(int)
      next();
      next();
      const name = peek().kind === 'id' ? next() : null;
      const dims = readSizes();
      expect(')');
      const params = readParams();
      return { name: name?.text ?? '', type: plain('function', { fn: { ret: type, params } }), isConst: false, dims, line: name?.line ?? peek().line };
    }
    const attributes = () => {
      while (peek().kind === 'id' && (IRAM.has(peek().text) || is('PROGMEM') || is('__attribute__'))) {
        if (is('__attribute__')) skipAttribute();
        else if (next().text === 'PROGMEM') base.inFlash = true;
        else base.iram = true;
      }
    };
    attributes();
    const t = peek();
    if (nameless && t.kind !== 'id') return { name: '', type, isConst: false, dims: readSizes(), line: t.line };
    if (is('operator')) throw new SimError('Giving + or == a new meaning (operator) is not supported in the simulator. Use a normal function, like add(a, b).', t.line);
    let owner: StructNode | undefined;
    if (t.kind === 'id' && is('::', 1)) {
      const o = findType(t.text);
      const node = o && ('k' in o ? o : o.def);
      if (node?.k !== 'struct') throw new SimError(`"${t.text}" is not a class or struct, so "${t.text}::" has no meaning here.`, t.line);
      owner = node;
      next();
      next();
    }
    const name = ident('a variable name');
    if (TYPE_OR_NAME.has(name.text) && peek().kind !== 'id') typeScopes[typeScopes.length - 1].set(name.text, HIDDEN);
    else if (isBuiltIn(name.text) || MODIFIERS.has(name.text) || MADE.has(name.text)) throw new SimError(`"${name.text}" is a type, so it cannot be a name here. Is something missing before it?`, name.line);
    if (RESERVED.has(name.text)) throw new SimError(`"${name.text}" is a word of the language, so it cannot be a name.`, name.line);
    const dims = readSizes();
    attributes();
    return { name: name.text, type, isConst: fixed || (type.isConst && !type.ptr), dims, owner, line: name.line };
  };

  const closeType = (what: string) => {
    const close = expect('}');
    let packed = false;
    while (is('__attribute__')) packed = skipAttribute() || packed;
    const t = peek();
    const word = t.kind === 'id' && (NUMBER_WORDS.has(t.text) || BASE_TYPES.has(t.text) || MADE.has(t.text) || (MODIFIERS.has(t.text) && !IRAM.has(t.text)) || RESERVED.has(t.text));
    if (t.kind === 'eof' || is('}') || word) throw new SimError(`A ";" is missing after the } of ${what}.`, close.line);
    return packed;
  };

  const readEnum = (): EnumNode => {
    const { line } = next();
    const scoped = is('class') || is('struct');
    if (scoped) next();
    const name = peek().kind === 'id' ? next().text : '';
    let base: TypeSpec | undefined;
    if (is(':')) {
      next();
      base = readBase().type;
    }
    if (!is('{')) {
      const known = name ? findType(name) : undefined;
      const node = known && ('k' in known ? known : known.def);
      if (node?.k === 'enum') return node;
      throw new SimError(name ? `enum ${name} is not made yet: write enum ${name} { ... }; above this line.` : 'Write enum Name { FIRST, SECOND };', line);
    }
    next();
    const node: EnumNode = { k: 'enum', name, scoped, base, items: [], line };
    while (!is('}')) {
      const item = ident('a name');
      if (RESERVED.has(item.text) || BASE_TYPES.has(item.text) || NUMBER_WORDS.has(item.text)) throw new SimError(`"${item.text}" is a word of the language, so it cannot be a name.`, item.line);
      let value: Expr | null = null;
      if (is('=')) {
        next();
        value = conditional();
      }
      node.items.push({ name: item.text, value, line: item.line });
      if (!is('}')) expect(',', '"," or "}"');
    }
    closeType(`enum ${name}`.trim());
    if (name) {
      const scope = typeScopes[typeScopes.length - 1];
      if (scope.has(name)) throw new SimError(`"${name}" is made twice.`, line);
      scope.set(name, node);
    }
    made.push(node);
    return node;
  };

  const blank = (name: string, kind: 'struct' | 'class', line: number): StructNode => ({ k: 'struct', name, kind, fields: [], methods: [], ctors: [], types: new Map(), inner: [], packed: false, done: false, line });

  const readStruct = (): StructNode => nested(() => {
    const word = next();
    if (word.text === 'union') throw new SimError('"union" is not supported in the simulator.', word.line);
    const kind = word.text as 'struct' | 'class';
    let packed = false;
    while (is('__attribute__')) packed = skipAttribute() || packed;
    const name = peek().kind === 'id' ? next().text : '';
    if (name && is(':')) throw new SimError(`Building "${name}" on another class (inheritance) is not supported in the simulator yet. Put the parts it needs into ${name} itself.`, word.line);
    const scope = typeScopes[typeScopes.length - 1];
    if (!is('{')) {
      if (!name) throw new SimError(`Write ${kind} Name { ... };`, word.line);
      const known = findType(name);
      const node = known && ('k' in known ? known : known.def);
      if (node?.k === 'struct') return node;
      if (known) throw new SimError(`"${name}" is not a ${kind}.`, word.line);
      const later = blank(name, kind, word.line);
      scope.set(name, later);
      return later;
    }
    const known = name ? scope.get(name) : undefined;
    if (known && !('k' in known && known.k === 'struct' && !known.done)) throw new SimError(`"${name}" is made twice.`, word.line);
    const node = (known as StructNode | undefined) ?? blank(name, kind, word.line);
    node.line = word.line;
    if (name) scope.set(name, node);
    next();
    const before = made;
    made = [];
    typeScopes.push(node.types);
    let priv = kind === 'class';
    while (!is('}')) {
      const t = peek();
      if (t.kind === 'eof') throw new SimError(`The { of ${kind} ${name} is never closed: a "}" is missing.`, word.line);
      if ((is('public') || is('private') || is('protected')) && is(':', 1)) {
        priv = t.text !== 'public';
        next();
        next();
      } else if (is(';')) next();
      else readMember(node, priv);
    }
    typeScopes.pop();
    node.inner = made;
    made = before;
    node.packed = closeType(`${kind} ${name}`.trim()) || packed;
    node.done = true;
    made.push(node);
    return node;
  });

  const readMember = (node: StructNode, priv: boolean) => {
    const t = peek();
    if (is('explicit')) next();
    if (is('~')) throw new SimError(`A destructor (~${node.name}) is not supported in the simulator.`, t.line);
    if (is('typedef') || is('using')) return readTypedef();
    if (is('virtual') || is('friend') || is('template') || is('operator')) throw new SimError(`"${t.text}" inside a ${node.kind} is not supported in the simulator.`, t.line);
    if (peek().kind === 'id' && peek().text === node.name && is('(', 1)) {
      const { line } = next();
      node.ctors.push({ ...readFunction(node.name, plain('void'), line, node, true), priv });
      return;
    }
    if (!startsType()) {
      const unknown = unknownType();
      if (unknown) throw unknown;
      throw new SimError(`Expected a part of ${node.kind} ${node.name}, like "int x;", but found "${t.text}".`, t.line);
    }
    const base = readBase();
    if (is(';')) return;
    for (;;) {
      const d = readDeclarator(base);
      if (is('(') && (!d.type.fn || base.type.fn)) {
        const f = readFunction(d.name, d.type, d.line, node);
        node.methods.push({ ...f, priv, isStatic: base.isStatic, iram: base.iram });
        return;
      }
      if (is(':')) throw new SimError('Parts of a few bits ("int x : 3;") are not supported in the simulator. Use a byte.', d.line);
      const field: Field = { ...d, priv, isStatic: base.isStatic };
      if (is('=')) {
        next();
        field.init = assignment();
      } else if (is('{')) field.init = primary();
      if (node.fields.some((f) => f.name === d.name)) throw new SimError(`"${d.name}" is already a part of ${node.kind} ${node.name}.`, d.line);
      node.fields.push(field);
      if (!is(',')) break;
      next();
    }
    expect(';');
  };

  // ---------- functions ----------

  const readParams = (): Param[] => {
    expect('(');
    const params: Param[] = [];
    if (is('void') && is(')', 1)) next();
    while (!is(')')) {
      const t = peek();
      if (is('...')) throw new SimError('A function that takes any number of values (...) is not supported in the simulator.', t.line);
      if (!startsType()) throw new SimError(t.kind === 'id' ? `Give every value of a function a type, like "int ${t.text}".` : `Expected a type but found "${t.text || 'the end'}".`, t.line);
      const d = readDeclarator(readBase(), true);
      const param: Param = { type: d.type, name: d.name, isConst: d.isConst, dims: d.dims, line: d.line };
      if (is('=')) {
        next();
        param.def = assignment();
      }
      if (param.name && params.some((x) => x.name === param.name)) throw new SimError(`Two values of this function have the same name "${param.name}".`, param.line);
      params.push(param);
      if (!is(')')) expect(',', '"," or ")"');
    }
    expect(')');
    return params;
  };

  /** Reads a function from its "(" on: parameters, and the code or a ";". */
  const readFunction = (name: string, ret: TypeSpec, line: number, owner?: StructNode, ctor = false): Func => {
    if (owner) typeScopes.push(owner.types);
    typeScopes.push(new Map());
    // types made in the code of this function belong to it, not to the class around it
    const before = made;
    made = [];
    try {
      const f: Func = { name, ret, params: readParams(), body: null, line, iram: false, owner };
      while (is('const') || is('noexcept') || is('override') || is('__attribute__')) {
        if (is('const')) f.isConst = true;
        if (is('__attribute__')) skipAttribute();
        else next();
      }
      if (ctor && is(':')) {
        next();
        f.inits = [];
        for (;;) {
          const part = ident('the name of a part');
          const list = is('{');
          if (!list && !is('(')) expect('(');
          next();
          const args: Expr[] = [];
          const end = list ? '}' : ')';
          while (!is(end)) {
            args.push(assignment());
            if (!is(end)) expect(',', `"," or "${end}"`);
          }
          expect(end);
          f.inits.push({ name: part.text, args, list, line: part.line });
          if (!is(',')) break;
          next();
        }
      }
      if (is('=') && (is('default', 1) || is('0', 1) || is('delete', 1) || peek(1).kind === 'num')) {
        if (!is('default', 1)) throw new SimError('Functions without code ("= 0") are not supported in the simulator.', line);
        next();
        next();
        expect(';');
        f.body = { k: 'block', body: [], line };
        return f;
      }
      if (is(';')) {
        next();
        return f;
      }
      f.body = block();
      return f;
    } finally {
      made = before;
      typeScopes.pop();
      if (owner) typeScopes.pop();
    }
  };

  // ---------- expressions ----------

  const readArgs = (): Expr[] => {
    const args: Expr[] = [];
    while (!is(')')) {
      if (peek().kind === 'id' && startsDecl() && peek(typeLength()).kind === 'id') throw new SimError(`Write only the value here, without its type: remove "${peek().text}".`, peek().line);
      args.push(assignment());
      if (!is(')')) expect(',', '"," or ")"');
    }
    expect(')');
    return args;
  };

  const readList = (line: number): Expr & { k: 'list' } => {
    const items: Expr[] = [];
    const names: string[] = [];
    while (!is('}')) {
      if (is('.') && peek(1).kind === 'id') {
        next();
        names[items.length] = next().text;
        if (is('=')) next();
      }
      items.push(assignment());
      if (!is('}')) expect(',', '"," or "}"');
    }
    expect('}');
    return { k: 'list', items, ...(names.length ? { names } : {}), line };
  };

  /** An expression that starts with a type: int(x), Point{1, 2}, State::ON. Null when it does not. */
  const typeExpr = (): Expr | null => {
    const n = typeLength();
    if (!n) return null;
    const { line } = peek();
    if (is('(', n) || is('{', n)) {
      const { type } = readBase();
      if (next().text === '(') return { k: 'make', type, args: readArgs(), list: false, line };
      const list = readList(line);
      return { k: 'make', type, args: list.items, names: list.names, list: true, line };
    }
    if (is('::', n)) {
      const { type } = readBase();
      next();
      const name = ident('a name after "::"');
      if (!type.def) throw new SimError(`"${type.name}::" is not supported in the simulator.`, line);
      return { k: 'scope', def: type.def, name: name.text, line };
    }
    return null;
  };

  const primary = (): Expr => {
    const typed = peek().kind === 'id' ? typeExpr() : null;
    if (typed) return typed;
    const t = next();
    switch (t.kind) {
      case 'num':
        return { k: 'num', value: t.value!, float: Boolean(t.float), suffix: t.suffix, based: t.based, line: t.line };
      case 'str':
        return { k: 'str', value: t.text, line: t.line };
      case 'char':
        return { k: 'char', value: t.value!, line: t.line };
      case 'id':
        switch (t.text) {
          case 'sizeof':
            if (is('(') && startsType(1)) {
              const save = p;
              next();
              const { type } = readPointer(readBase().type);
              if (is(')')) {
                next();
                return { k: 'sizeof', arg: null, type, line: t.line };
              }
              p = save;
            }
            return { k: 'sizeof', arg: unary(), type: null, line: t.line };
          case 'true':
          case 'false':
            return { k: 'bool', value: t.text === 'true' ? 1 : 0, line: t.line };
          case 'nullptr':
          case 'NULL':
            return { k: 'null', line: t.line };
          case 'this':
            return { k: 'this', line: t.line };
          case 'static_cast':
          case 'reinterpret_cast':
          case 'const_cast': {
            expect('<');
            const { type } = readPointer(readBase().type);
            expect('>');
            expect('(');
            const arg = expr();
            expect(')');
            return { k: 'cast', type, arg, line: t.line };
          }
          case 'new':
          case 'delete':
            throw new SimError(`"${t.text}" is not supported in the simulator. Make a normal variable or an array instead: on small boards that is safer too.`, t.line);
          case 'else':
            throw new SimError('Unexpected "else": there is no "if" right before it. Is there a "}" too many, or a ";" after the if ( )?', t.line);
          case 'case':
          case 'default':
            throw new SimError(`"${t.text}" can only stand directly inside switch ( ) { }.`, t.line);
        }
        if (RESERVED.has(t.text)) throw new SimError(`Unexpected "${t.text}".`, t.line);
        if (isBuiltIn(t.text) || MODIFIERS.has(t.text) || MADE.has(t.text)) throw new SimError(`Unexpected "${t.text}": a type cannot stand here.`, t.line);
        return { k: 'id', name: t.text, line: t.line };
      case 'op':
        if (t.text === '(') {
          // cast: (int) x
          if (startsType() && !is('(', 1)) {
            const save = p;
            const { type } = readPointer(readBase().type);
            if (is(')')) {
              next();
              if (is('{')) {
                next();
                const list = readList(t.line);
                return { k: 'make', type, args: list.items, names: list.names, list: true, line: t.line };
              }
              return { k: 'cast', type, arg: unary(), line: t.line };
            }
            p = save;
          }
          const e = expr();
          expect(')');
          return e.k === 'assign' ? { ...e, paren: true } : e;
        }
        if (t.text === '{') return readList(t.line);
        if (t.text === '::') return { k: 'id', name: ident('a name after "::"').text, global: true, line: t.line };
        if (t.text === '[') throw new SimError('Functions without a name ([ ]( ) { }) are not supported in the simulator. Write a normal function and use its name.', t.line);
        throw new SimError(`Unexpected "${t.text}".${fromDefine(t)}`, t.line);
      default:
        throw new SimError('The sketch ended too early: is a closing } or ) missing?', t.line);
    }
  };

  const postfix = (): Expr => {
    let e = primary();
    for (;;) {
      const t = peek();
      if (is('(')) {
        next();
        e = { k: 'call', callee: e, args: readArgs(), line: t.line };
      } else if (is('[')) {
        next();
        const index = expr();
        expect(']');
        e = { k: 'index', obj: e, index, line: t.line };
      } else if (is('.') || is('->')) {
        next();
        e = { k: 'member', obj: e, prop: ident(`a name after "${t.text}"`).text, arrow: t.text === '->', line: t.line };
      } else if (is('++') || is('--')) {
        next();
        e = { k: 'update', op: t.text as '++' | '--', prefix: false, arg: e, line: t.line };
      } else if (is('::')) {
        if (e.k === 'id' && e.name === 'std') throw new SimError(NO_STD, t.line);
        throw new SimError(e.k === 'id' ? `"${e.name}" is not a class, struct or enum of this sketch, so "::" cannot follow it.` : '"::" cannot stand here.', t.line);
      } else return e;
    }
  };

  const unary = (): Expr => nested(readUnary);
  const readUnary = (): Expr => {
    const t = peek();
    if (t.kind === 'op' && (t.text === '++' || t.text === '--')) {
      next();
      return { k: 'update', op: t.text as '++' | '--', prefix: true, arg: unary(), line: t.line };
    }
    // &Wire is passed to the display constructor: the address of the I2C bus. Treat it as Wire.
    if (is('&') && peek(1).kind === 'id' && /^Wire1?$/.test(peek(1).text)) {
      next();
      next();
      return { k: 'num', value: 0, float: false, line: t.line };
    }
    if (t.kind === 'op' && /^[-!+~&*]$/.test(t.text)) {
      next();
      return { k: 'unary', op: t.text, arg: unary(), line: t.line };
    }
    return postfix();
  };

  const binary = (minPrec: number): Expr => {
    let left = unary();
    for (;;) {
      const t = peek();
      const prec = t.kind === 'op' ? BIN_PREC[t.text] : undefined;
      if (prec === undefined || prec < minPrec) return left;
      next();
      const right = binary(prec + 1);
      left = { k: 'bin', op: t.text, l: left, r: right, line: t.line };
    }
  };

  const conditional = (): Expr => {
    const test = binary(1);
    if (is('?')) {
      const t = next();
      const a = assignment();
      expect(':');
      const b = assignment();
      return { k: 'cond', test, a, b, line: t.line };
    }
    return test;
  };

  const assignment = (): Expr => {
    const left = conditional();
    const t = peek();
    if (t.kind === 'op' && ASSIGN.has(t.text)) {
      next();
      const place = left.k === 'id' || left.k === 'index' || left.k === 'member' || left.k === 'scope' || (left.k === 'unary' && left.op === '*');
      if (!place) throw new SimError('You can only assign to a variable or an array element.', t.line);
      return { k: 'assign', op: t.text, target: left, value: assignment(), line: t.line };
    }
    return left;
  };

  const expr = (): Expr => {
    let e = assignment();
    while (is(',')) {
      const t = next();
      // comma operator: evaluate both, keep the right one
      e = { k: 'bin', op: ',', l: e, r: assignment(), line: t.line };
    }
    return e;
  };

  // ---------- statements ----------

  const readDecl = (base: Base, line: number, allowArgs: boolean): Decl => {
    const items: DeclItem[] = [];
    for (;;) {
      const item: DeclItem = readDeclarator(base);
      if (is('=')) {
        next();
        item.init = assignment();
      } else if (is('{')) item.init = primary();
      else if (is('(') && allowArgs) {
        if (is(')', 1)) {
          if (is('{', 2)) throw new SimError(`A function cannot start inside another function: is a "}" missing before ${item.name}()?`, item.line);
          throw new SimError(`Write "${item.type.name} ${item.name};" without the brackets ( ): with them C++ reads it as a function.`, item.line);
        }
        if (startsType(1) && !is('(', 1 + typeLength(1))) throw new SimError(`A function cannot start inside another function: is a "}" missing before ${item.name}()?`, item.line);
        next();
        item.args = readArgs();
      }
      items.push(item);
      if (!is(',')) break;
      next();
    }
    expect(';');
    return { k: 'decl', isStatic: base.isStatic, isVolatile: base.isVolatile, inFlash: base.inFlash, items, line };
  };

  const readTypedef = () => {
    const { line, text } = next();
    if (text === 'using') {
      if (is('namespace')) {
        // using namespace std; changes nothing here
        while (peek().kind === 'id' || is('::')) next();
      } else {
        const name = ident('a type name');
        expect('=');
        const d = readDeclarator(readBase(), true);
        typeScopes[typeScopes.length - 1].set(name.text, d.type);
      }
      expect(';');
      return;
    }
    const base = readBase();
    for (;;) {
      const d = readDeclarator(base);
      if (is('(')) throw new SimError(`For a function, write the name with a star in brackets: typedef void (*${d.name})();`, d.line);
      if (d.dims.length) throw new SimError('A typedef for an array is not supported in the simulator. Put the array in a struct.', d.line);
      const scope = typeScopes[typeScopes.length - 1];
      const known = scope.get(d.name);
      const def = known && ('k' in known ? known : known.def);
      if (known && def !== d.type.def) throw new SimError(`"${d.name}" is made twice.`, d.line);
      // typedef struct { ... } Led; gives the struct its name
      if (d.type.def && !d.type.def.name && !d.type.ptr) {
        d.type.def.name = d.name;
        d.type.name = d.name;
      }
      if (!(known && 'k' in known)) scope.set(d.name, d.type.def && !d.type.ptr && !d.type.isConst ? d.type.def : d.type);
      if (!is(',')) break;
      next();
    }
    if (peek().kind === 'eof') throw new SimError('A ";" is missing after this typedef.', line);
    expect(';');
  };

  const block = (): Block => {
    const t = expect('{');
    const body: Stmt[] = [];
    typeScopes.push(new Map());
    while (!is('}')) {
      if (peek().kind === 'eof') throw new SimError('A "{" is never closed: a "}" is missing.', t.line);
      body.push(statement());
    }
    typeScopes.pop();
    expect('}');
    return { k: 'block', body, line: t.line };
  };

  /** What stands in the brackets of if, while and switch; it may make a variable: if (int n = Serial.available()) */
  const condition = (): { decl: Decl | null; test: Expr } => {
    expect('(');
    let decl: Decl | null = null;
    let test: Expr;
    if (startsDecl()) {
      const base = readBase();
      const item: DeclItem = readDeclarator(base);
      expect('=');
      item.init = assignment();
      decl = { k: 'decl', isStatic: base.isStatic, isVolatile: base.isVolatile, inFlash: base.inFlash, items: [item], line: item.line };
      test = { k: 'id', name: item.name, line: item.line };
    } else test = expr();
    expect(')');
    return { decl, test };
  };

  /** A variable made in the brackets of for, if, while or switch is gone after it. */
  const inScope = <T>(read: () => T): T => {
    typeScopes.push(new Map());
    const r = read();
    typeScopes.pop();
    return r;
  };
  const statement = (): Stmt => nested(() => (is('for') || is('if') || is('while') || is('switch') ? inScope(readStatement) : readStatement()));
  const readStatement = (): Stmt => {
    const t = peek();
    if (is('{')) return block();
    if (is(';')) {
      next();
      return { k: 'empty', line: t.line };
    }
    if (t.kind === 'id') {
      switch (t.text) {
        case 'if': {
          next();
          const { decl, test } = condition();
          const then = statement();
          let els: Stmt | null = null;
          if (is('else')) {
            next();
            els = statement();
          }
          const s: Stmt = { k: 'if', test, then, else: els, line: t.line };
          return decl ? { k: 'block', body: [decl, s], line: t.line } : s;
        }
        case 'while': {
          next();
          const { decl, test } = condition();
          const body = statement();
          if (!decl) return { k: 'while', test, body, line: t.line };
          // while (char c = *p++): made anew in every turn
          const stop: Stmt = { k: 'if', test, then: { k: 'empty', line: t.line }, else: { k: 'break', line: t.line }, line: t.line };
          return { k: 'while', test: { k: 'bool', value: 1, line: t.line }, body: { k: 'block', body: [decl, stop, body], line: t.line }, line: t.line };
        }
        case 'do': {
          next();
          const body = statement();
          expect('while');
          expect('(');
          const test = expr();
          expect(')');
          expect(';');
          return { k: 'do', test, body, line: t.line };
        }
        case 'for': {
          next();
          expect('(');
          let init: Stmt | null = null;
          if (is(';')) next();
          else if (startsDecl()) {
            const base = readBase();
            const save = p;
            const item = readDeclarator(base);
            if (is(':')) {
              next();
              const list = expr();
              expect(')');
              return { k: 'each', item, list, body: statement(), line: t.line };
            }
            p = save;
            init = readDecl(base, t.line, false);
          } else {
            init = { k: 'expr', expr: expr(), line: t.line };
            expect(';');
          }
          const test = is(';') ? null : expr();
          expect(';');
          const update = is(')') ? null : expr();
          expect(')');
          return { k: 'for', init, test, update, body: statement(), line: t.line };
        }
        case 'return': {
          next();
          const value = is(';') ? null : expr();
          expect(';');
          return { k: 'return', value, line: t.line };
        }
        case 'break':
          next();
          expect(';');
          return { k: 'break', line: t.line };
        case 'continue':
          next();
          expect(';');
          return { k: 'continue', line: t.line };
        case 'switch': {
          next();
          const { decl, test: disc } = condition();
          expect('{');
          const cases: { test: Expr | null; to?: Expr; body: Stmt[]; line: number }[] = [];
          typeScopes.push(new Map());
          while (!is('}')) {
            const ct = peek();
            if (ct.kind === 'eof') throw new SimError('The { of this switch is never closed: a "}" is missing.', t.line);
            if (is('case')) {
              next();
              const test = conditional();
              let to: Expr | undefined;
              if (is('...')) {
                next();
                to = conditional();
              }
              expect(':');
              cases.push({ test, to, body: [], line: ct.line });
            } else if (is('default')) {
              next();
              expect(':');
              cases.push({ test: null, body: [], line: ct.line });
            } else {
              if (!cases.length) throw new SimError('Expected "case" inside switch.', ct.line);
              cases[cases.length - 1].body.push(statement());
            }
          }
          typeScopes.pop();
          expect('}');
          const s: Stmt = { k: 'switch', disc, cases, line: t.line };
          return decl ? { k: 'block', body: [decl, s], line: t.line } : s;
        }
        case 'typedef':
        case 'using': {
          readTypedef();
          return { k: 'types', defs: made.splice(0), line: t.line };
        }
        case 'goto':
          throw new SimError(NO_GOTO, t.line);
        case 'template':
        case 'namespace':
        case 'try':
        case 'throw':
        case 'asm':
          throw new SimError(`"${t.text}" is not supported in the simulator.`, t.line);
      }
      if (startsDecl()) {
        const base = readBase();
        const defs = made.splice(0);
        const types: Stmt = { k: 'types', defs, line: t.line };
        if (is(';')) {
          next();
          return types;
        }
        const decl = readDecl(base, t.line, true);
        return defs.length ? { k: 'seq', body: [types, decl], line: t.line } : decl;
      }
      if (is(':', 1) && !RESERVED.has(t.text)) throw new SimError(NO_GOTO, t.line);
      const unknown = unknownType();
      if (unknown) throw unknown;
    }
    const e = expr();
    expect(';');
    return { k: 'expr', expr: e, line: t.line };
  };

  // ---------- top level ----------

  /** The same types, so the same function: void f(int) and void f(int x). */
  const signature = (f: Func) => f.params.map((x) => `${x.type.unsigned ? 'u' : ''}${x.type.name}${'*'.repeat(x.type.ptr + (x.dims.length ? 1 : 0))}${x.type.ref ? '&' : ''}`).join(',');

  const globals: (Decl | TypesStmt)[] = [];
  const funcs: Func[] = [];
  const protos: Func[] = [];

  /** Puts the code of void Button::begin() { ... } into its class. */
  const fillMethod = (f: Func, list: Func[]) => {
    const owner = f.owner!;
    const what = f.name === owner.name ? owner.name : `${owner.name}::${f.name}`;
    const same = list.filter((m) => m.name === f.name && m.params.length === f.params.length);
    const m = same.length > 1 ? same.find((x) => signature(x) === signature(f)) : same[0];
    if (!m) {
      const other = list.find((x) => x.name === f.name);
      throw new SimError(other ? `${what}(${signature(f)}) does not match line ${other.line}, where ${owner.kind} ${owner.name} announces ${f.name}(${signature(other)}). Both must be the same.` : `${what}() is not announced in ${owner.kind} ${owner.name}. Add it there first.`, f.line);
    }
    if (m.body) throw new SimError(`The function ${what}() is defined twice.`, f.line);
    m.body = f.body;
    m.inits = f.inits;
    m.first = { ret: m.ret, line: m.line };
    m.ret = f.ret;
    m.iram ||= f.iram;
    m.line = f.line;
    f.params.forEach((x, i) => {
      x.def ??= m.params[i].def;
    });
    m.params = f.params;
  };

  while (peek().kind !== 'eof') {
    const t = peek();
    if (is(';')) {
      next();
      continue;
    }
    if (t.kind === 'id') {
      if (t.text === 'typedef' || t.text === 'using') {
        readTypedef();
        globals.push({ k: 'types', defs: made.splice(0), line: t.line });
        continue;
      }
      if (t.text === 'template' || t.text === 'namespace') throw new SimError(`"${t.text}" is not supported in the simulator.`, t.line);
      if (t.text === 'ISR') throw new SimError('ISR( ) and timer registers are not supported in the simulator. Use attachInterrupt() for a pin, or millis() to do something every few milliseconds.', t.line);
      if (t.text === 'extern' && peek(1).kind === 'str') throw new SimError('extern "C" is not supported in the simulator.', t.line);
      // the code of a constructor: Button::Button(int p) { ... }
      const own = findType(t.text);
      if (own && 'k' in own && own.k === 'struct' && is('::', 1) && is(t.text, 2) && is('(', 3)) {
        p += 3;
        const f = readFunction(t.text, plain('void'), t.line, own, true);
        if (f.body) fillMethod(f, own.ctors);
        continue;
      }
    }
    if (!startsType()) {
      const unknown = unknownType();
      if (unknown) throw unknown;
      throw new SimError(`Expected a variable or a function, but found "${t.text}".${fromDefine(t)} Code outside setup() and loop() can only declare things.`, t.line);
    }
    const base = readBase();
    if (made.length) globals.push({ k: 'types', defs: made.splice(0), line: t.line });
    if (is(';')) {
      next();
      continue;
    }
    const start = p;
    const d = readDeclarator(base);
    // A function if the brackets hold parameters (or nothing); otherwise an object built with arguments, like DHT dht(2, DHT22);
    const n = typeLength(1);
    const value = n > 0 && (is('{', 1 + n) || (is('(', 1 + n) && !is('*', 2 + n)));
    if (is('(') && (!d.type.fn || base.type.fn) && (is(')', 1) || (startsType(1) && !value))) {
      const f = { ...readFunction(d.name, d.type, d.line, d.owner), iram: base.iram };
      if (d.owner) {
        if (f.body) fillMethod(f, d.owner.methods);
      } else if (!f.body) protos.push(f);
      else if (funcs.some((x) => x.name === f.name && signature(x) === signature(f))) throw new SimError(`The function ${f.name}() is defined twice.`, f.line);
      else funcs.push(f);
      continue;
    }
    p = start;
    const decl = readDecl(base, t.line, true);
    // extern int x; only says that x is made somewhere else
    if (!base.isExtern || decl.items.some((x) => x.init)) globals.push(decl);
  }

  // values left out can also be given where the function is announced: void blink(int times = 3);
  const announced: Func[] = [];
  for (const a of protos) {
    const f = funcs.find((x) => x.name === a.name && signature(x) === signature(a));
    if (!f) announced.push(a);
    else {
      f.first = { ret: a.ret, line: a.line };
      f.iram ||= a.iram;
      f.params.forEach((x, i) => (x.def ??= a.params[i].def));
    }
  }
  return { globals, funcs, announced };
}
