// Parser for the Arduino C++ subset: globals, functions, statements and expressions.
import { SimError, type Token } from './lexer';

export interface TypeSpec {
  /** Base name: int, long, short, char, byte, bool, float, double, void, String, Servo, DHT, ... */
  name: string;
  unsigned: boolean;
  /** char* / const char*: treated as text. */
  pointer: boolean;
}

export type Expr =
  | { k: 'num'; value: number; float: boolean; line: number }
  | { k: 'str'; value: string; line: number }
  | { k: 'char'; value: number; line: number }
  | { k: 'id'; name: string; line: number }
  | { k: 'unary'; op: string; arg: Expr; line: number }
  | { k: 'update'; op: '++' | '--'; prefix: boolean; arg: Expr; line: number }
  | { k: 'bin'; op: string; l: Expr; r: Expr; line: number }
  | { k: 'assign'; op: string; target: Expr; value: Expr; line: number }
  | { k: 'cond'; test: Expr; a: Expr; b: Expr; line: number }
  | { k: 'call'; callee: Expr; args: Expr[]; line: number }
  | { k: 'member'; obj: Expr; prop: string; line: number }
  | { k: 'index'; obj: Expr; index: Expr; line: number }
  | { k: 'cast'; type: TypeSpec; arg: Expr; line: number }
  | { k: 'sizeof'; arg: Expr | null; type: TypeSpec | null; line: number }
  | { k: 'list'; items: Expr[]; line: number };

export interface DeclItem {
  name: string;
  /** Array: size expression, or null for "[]". Undefined when not an array. */
  size?: Expr | null;
  /** Second size of a two-dimensional array, like char keys[4][4]. */
  size2?: Expr;
  init?: Expr;
  ctorArgs?: Expr[];
  line: number;
}

export type Stmt =
  | { k: 'block'; body: Stmt[]; line: number }
  | { k: 'decl'; type: TypeSpec; isConst: boolean; isStatic: boolean; items: DeclItem[]; line: number }
  | { k: 'if'; test: Expr; then: Stmt; else: Stmt | null; line: number }
  | { k: 'while'; test: Expr; body: Stmt; line: number }
  | { k: 'do'; test: Expr; body: Stmt; line: number }
  | { k: 'for'; init: Stmt | null; test: Expr | null; update: Expr | null; body: Stmt; line: number }
  | { k: 'return'; value: Expr | null; line: number }
  | { k: 'break'; line: number }
  | { k: 'continue'; line: number }
  | { k: 'switch'; disc: Expr; cases: { test: Expr | null; body: Stmt[]; line: number }[]; line: number }
  | { k: 'expr'; expr: Expr; line: number }
  | { k: 'empty'; line: number };

export interface Param {
  type: TypeSpec;
  name: string;
  isArray: boolean;
}

export interface Func {
  name: string;
  ret: TypeSpec;
  params: Param[];
  body: Stmt & { k: 'block' };
  line: number;
}

export interface Program {
  globals: (Stmt & { k: 'decl' })[];
  funcs: Func[];
}

const BASE_TYPES = new Set([
  'void', 'int', 'long', 'short', 'char', 'byte', 'word', 'bool', 'boolean', 'float', 'double', 'String', 'size_t', 'auto',
  'uint8_t', 'int8_t', 'uint16_t', 'int16_t', 'uint32_t', 'int32_t', 'uint64_t', 'int64_t',
  'Servo', 'DHT', 'Adafruit_BME280', 'Adafruit_SSD1306', 'LiquidCrystal_I2C', 'Adafruit_NeoPixel',
  'Keypad', 'Stepper', 'TM1637Display', 'LedControl', 'RTC_DS3231', 'DateTime', 'HX711', 'OneWire', 'DallasTemperature',
  'Adafruit_MPU6050', 'sensors_event_t', 'MPU6050',
]);
const MODIFIERS = new Set(['const', 'static', 'volatile', 'unsigned', 'signed', 'long', 'short', 'inline']);

const BIN_PREC: Record<string, number> = {
  '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
};
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

const MAX_DEPTH = 256;

export function parse(tokens: Token[]): Program {
  let p = 0;
  const peek = (o = 0) => tokens[Math.min(p + o, tokens.length - 1)];
  const next = () => tokens[p++];
  const is = (text: string, o = 0) => {
    const t = peek(o);
    return (t.kind === 'op' || t.kind === 'id') && t.text === text;
  };
  const expect = (text: string, what?: string): Token => {
    const t = peek();
    if ((t.kind === 'op' || t.kind === 'id') && t.text === text) return next();
    const got = t.kind === 'eof' ? 'the end of the sketch' : `"${t.text}"`;
    throw new SimError(`Expected ${what ?? `"${text}"`} but found ${got}.${text === ';' ? ' Is a semicolon missing at the end of the line before?' : ''}`, t.kind === 'eof' ? t.line : text === ';' ? (tokens[p - 1]?.line ?? t.line) : t.line);
  };
  const ident = (what = 'a name'): Token => {
    const t = peek();
    if (t.kind !== 'id') throw new SimError(`Expected ${what} but found "${t.text || 'the end'}".`, t.line);
    return next();
  };

  /** True if a type starts at offset o. */
  const startsType = (o = 0): boolean => {
    const t = peek(o);
    if (t.kind !== 'id') return false;
    if (BASE_TYPES.has(t.text) || MODIFIERS.has(t.text)) {
      // "long" or "short" alone could still be a type; a variable can't be named like a type anyway.
      return true;
    }
    return false;
  };

  /** Reads a type. Returns the type and whether it was const. */
  const readType = (): { type: TypeSpec; isConst: boolean; isStatic: boolean } => {
    let isConst = false;
    let isStatic = false;
    let unsigned = false;
    let name = '';
    let longs = 0;
    while (peek().kind === 'id' && (MODIFIERS.has(peek().text) || BASE_TYPES.has(peek().text))) {
      const w = next().text;
      if (w === 'const') isConst = true;
      else if (w === 'unsigned') unsigned = true;
      else if (w === 'static') isStatic = true;
      else if (w === 'signed' || w === 'volatile' || w === 'inline') continue;
      else if (w === 'long') longs++;
      else if (w === 'short') name = 'short';
      else {
        if (name && name !== 'short') throw new SimError(`Two types in a row: "${name}" and "${w}".`, peek(-1).line);
        name = w;
      }
      if (name && name !== 'short' && !MODIFIERS.has(peek().text) && !(peek().text === 'long')) break;
    }
    if (!name) name = longs ? 'long' : 'int';
    if (longs && (name === 'int' || name === 'long')) name = 'long';
    if (longs && name === 'double') name = 'double';
    let pointer = false;
    if (is('*')) {
      next();
      pointer = true;
      if (name !== 'char') throw new SimError('Pointers are not supported in the simulator (only char* text).', peek().line);
    }
    if (is('&')) throw new SimError('References (&) are not supported in the simulator.', peek().line);
    if (is('const')) next();
    return { type: { name, unsigned, pointer }, isConst, isStatic };
  };

  // ---------- expressions ----------
  const primary = (): Expr => {
    const t = next();
    switch (t.kind) {
      case 'num':
        return { k: 'num', value: t.value!, float: Boolean(t.float), line: t.line };
      case 'str':
        return { k: 'str', value: t.text, line: t.line };
      case 'char':
        return { k: 'char', value: t.value!, line: t.line };
      case 'id':
        if (t.text === 'sizeof') {
          expect('(');
          let e: Expr;
          if (startsType()) {
            const { type } = readType();
            expect(')');
            return { k: 'sizeof', arg: null, type, line: t.line };
          }
          e = expr();
          expect(')');
          return { k: 'sizeof', arg: e, type: null, line: t.line };
        }
        if (t.text === 'true' || t.text === 'false') return { k: 'num', value: t.text === 'true' ? 1 : 0, float: false, line: t.line };
        return { k: 'id', name: t.text, line: t.line };
      case 'op':
        if (t.text === '(') {
          // cast: (int) x
          if (startsType() && !is('(', 1)) {
            const save = p;
            const { type } = readType();
            if (is(')')) {
              next();
              return { k: 'cast', type, arg: unary(), line: t.line };
            }
            p = save;
          }
          const e = expr();
          expect(')');
          return e;
        }
        if (t.text === '{') {
          const items: Expr[] = [];
          while (!is('}')) {
            items.push(assignment());
            if (!is('}')) expect(',');
          }
          expect('}');
          return { k: 'list', items, line: t.line };
        }
        throw new SimError(`Unexpected "${t.text}".`, t.line);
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
        const args: Expr[] = [];
        while (!is(')')) {
          args.push(assignment());
          if (!is(')')) expect(',', '"," or ")"');
        }
        expect(')');
        e = { k: 'call', callee: e, args, line: t.line };
      } else if (is('[')) {
        next();
        const index = expr();
        expect(']');
        e = { k: 'index', obj: e, index, line: t.line };
      } else if (is('.') || is('->')) {
        next();
        e = { k: 'member', obj: e, prop: ident('a name after "."').text, line: t.line };
      } else if (is('++') || is('--')) {
        next();
        e = { k: 'update', op: t.text as '++' | '--', prefix: false, arg: e, line: t.line };
      } else if (is('::')) {
        throw new SimError('"::" is not supported in the simulator.', t.line);
      } else return e;
    }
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

  const unary = (): Expr => nested(readUnary);
  const readUnary = (): Expr => {
    const t = peek();
    if (t.kind === 'op' && (t.text === '!' || t.text === '-' || t.text === '+' || t.text === '~')) {
      next();
      return { k: 'unary', op: t.text, arg: unary(), line: t.line };
    }
    if (t.kind === 'op' && (t.text === '++' || t.text === '--')) {
      next();
      return { k: 'update', op: t.text as '++' | '--', prefix: true, arg: unary(), line: t.line };
    }
    // &Wire is passed to the display constructor: the address of the I2C bus. Treat it as Wire.
    if (t.kind === 'op' && t.text === '&' && peek(1).kind === 'id' && /^Wire1?$/.test(peek(1).text)) {
      next();
      next();
      return { k: 'num', value: 0, float: false, line: t.line };
    }
    // &object passes a library object to another one, like DallasTemperature sensors(&oneWire);
    if (t.kind === 'op' && t.text === '&' && peek(1).kind === 'id') {
      next();
      return { k: 'unary', op: '&', arg: unary(), line: t.line };
    }
    if (t.kind === 'op' && (t.text === '&' || t.text === '*')) throw new SimError(`Pointers ("${t.text}") are not supported in the simulator.`, t.line);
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
      if (left.k !== 'id' && left.k !== 'index') throw new SimError('You can only assign to a variable or an array element.', t.line);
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
  const declRest = (type: TypeSpec, isConst: boolean, line: number, allowCtor: boolean, isStatic = false): Stmt & { k: 'decl' } => {
    const items: DeclItem[] = [];
    for (;;) {
      const name = ident('a variable name');
      const item: DeclItem = { name: name.text, line: name.line };
      if (is('[')) {
        next();
        item.size = is(']') ? null : expr();
        expect(']');
        if (is('[')) {
          next();
          if (is(']')) throw new SimError('Give the second size of a two-dimensional array, like [4][4].', name.line);
          item.size2 = expr();
          expect(']');
          if (is('[')) throw new SimError('Arrays with three or more dimensions are not supported in the simulator.', name.line);
        }
      }
      if (is('=')) {
        next();
        item.init = assignment();
      } else if (is('(') && allowCtor) {
        next();
        item.ctorArgs = [];
        while (!is(')')) {
          item.ctorArgs.push(assignment());
          if (!is(')')) expect(',');
        }
        expect(')');
      }
      items.push(item);
      if (is(',')) {
        next();
        continue;
      }
      break;
    }
    expect(';');
    return { k: 'decl', type, isConst, isStatic, items, line };
  };

  const block = (): Stmt & { k: 'block' } => {
    const t = expect('{');
    const body: Stmt[] = [];
    while (!is('}')) {
      if (peek().kind === 'eof') throw new SimError('A "{" is never closed: a "}" is missing.', t.line);
      body.push(statement());
    }
    expect('}');
    return { k: 'block', body, line: t.line };
  };

  const statement = (): Stmt => nested(readStatement);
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
          expect('(');
          const test = expr();
          expect(')');
          const then = statement();
          let els: Stmt | null = null;
          if (is('else')) {
            next();
            els = statement();
          }
          return { k: 'if', test, then, else: els, line: t.line };
        }
        case 'while': {
          next();
          expect('(');
          const test = expr();
          expect(')');
          return { k: 'while', test, body: statement(), line: t.line };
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
          else if (startsType()) {
            const { type, isConst } = readType();
            init = declRest(type, isConst, t.line, false);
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
          expect('(');
          const disc = expr();
          expect(')');
          expect('{');
          const cases: { test: Expr | null; body: Stmt[]; line: number }[] = [];
          while (!is('}')) {
            const ct = peek();
            if (is('case')) {
              next();
              const test = conditional();
              expect(':');
              cases.push({ test, body: [], line: ct.line });
            } else if (is('default')) {
              next();
              expect(':');
              cases.push({ test: null, body: [], line: ct.line });
            } else {
              if (!cases.length) throw new SimError('Expected "case" inside switch.', ct.line);
              cases[cases.length - 1].body.push(statement());
            }
          }
          expect('}');
          return { k: 'switch', disc, cases, line: t.line };
        }
        case 'goto':
          throw new SimError('"goto" is not supported in the simulator.', t.line);
        case 'class':
        case 'struct':
        case 'enum':
        case 'typedef':
        case 'template':
        case 'namespace':
          throw new SimError(`"${t.text}" is not supported in the simulator yet.`, t.line);
      }
      if (startsType() && (peek(1).kind === 'id' || peek(1).text === '*' || MODIFIERS.has(peek().text))) {
        const { type, isConst, isStatic } = readType();
        return declRest(type, isConst, t.line, true, isStatic);
      }
    }
    const e = expr();
    expect(';');
    return { k: 'expr', expr: e, line: t.line };
  };

  // ---------- top level ----------
  const globals: (Stmt & { k: 'decl' })[] = [];
  const funcs: Func[] = [];
  while (peek().kind !== 'eof') {
    const t = peek();
    if (is(';')) {
      next();
      continue;
    }
    if (t.kind === 'id' && ['class', 'struct', 'enum', 'typedef', 'template', 'namespace', 'using'].includes(t.text)) {
      throw new SimError(`"${t.text}" is not supported in the simulator yet.`, t.line);
    }
    if (!startsType()) {
      throw new SimError(`Expected a variable or a function, but found "${t.text}". Code outside setup() and loop() can only declare things.`, t.line);
    }
    const { type, isConst } = readType();
    // A function if the brackets hold parameters (or nothing); otherwise an object built with arguments, like DHT dht(2, DHT22);
    if (peek().kind === 'id' && is('(', 1) && (is(')', 2) || startsType(2))) {
      // function definition or prototype
      const name = next();
      expect('(');
      const params: Param[] = [];
      if (is('void') && is(')', 1)) next();
      while (!is(')')) {
        const { type: pt } = readType();
        const pn = ident('a parameter name');
        let isArray = false;
        if (is('[')) {
          next();
          expect(']');
          isArray = true;
        }
        params.push({ type: pt, name: pn.text, isArray });
        if (!is(')')) expect(',');
      }
      expect(')');
      if (is(';')) {
        next();
        continue;
      }
      const body = block();
      if (funcs.some((f) => f.name === name.text)) throw new SimError(`The function ${name.text}() is defined twice.`, name.line);
      funcs.push({ name: name.text, ret: type, params, body, line: name.line });
      continue;
    }
    globals.push(declRest(type, isConst, t.line, true));
  }
  return { globals, funcs };
}
