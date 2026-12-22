// The # lines of a sketch: #include, #define (also with parameters) and #if / #ifdef, worked out as the C++ preprocessor does.
import { Scanner, SimError, type Token } from './lexer';

/** Far more than any real sketch needs; stops #defines that multiply each other. */
const MAX_TOKENS = 100_000;
const MAX_STEPS = 500_000;
/** Filling in a macro is more work than reading a token. */
const MACRO_STEPS = 10;
const MAX_DEPTH = 200;

interface Macro {
  /** null: a plain #define NAME value. */
  params: string[] | null;
  /** The last parameter takes all the values that are left (...). */
  rest: boolean;
  body: Token[];
}

export interface Preprocessed {
  tokens: Token[];
  includes: Include[];
}

export interface Include {
  name: string;
  /** Written as "name.h": a file of the sketch itself. */
  ownFile: boolean;
  line: number;
}

export interface PreprocessOptions {
  /** Names the board's Arduino software defines, like ESP32 or __AVR__, with their value. */
  defines?: Record<string, string>;
  /** Value of a built-in constant such as LED_BUILTIN or HIGH, for #ifdef and #if. */
  constant?: (name: string) => number | undefined;
}

const union = (a: ReadonlySet<string> | undefined, b: ReadonlySet<string>): ReadonlySet<string> => {
  if (!a) return b;
  for (const x of b) if (!a.has(x)) return new Set([...a, ...b]);
  return a;
};

const COND_PREC: Record<string, number> = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };

/** Turns source text into tokens, with every #define filled in and only the parts that #if keeps. */
export function preprocess(src: string, options: PreprocessOptions = {}): Preprocessed {
  const out: Token[] = [];
  const includes: Include[] = [];
  const macros = new Map<string, Macro>();
  const constant = options.constant ?? (() => undefined);
  let steps = 0;

  const tooBig = (line: number) => new SimError('This sketch is too big for the simulator.', line);
  const readAll = (text: string, line: number): Token[] => {
    const sc = new Scanner(text, line, true);
    const list: Token[] = [];
    for (let t = sc.next(); t; t = sc.next()) list.push(t as Token);
    return list;
  };
  for (const [name, value] of Object.entries(options.defines ?? {})) macros.set(name, { params: null, rest: false, body: readAll(value, 0) });

  // ---------- filling in #defines ----------

  /** The text of tokens as they were written, for #x in a macro. */
  const written = (list: Token[]): string =>
    list.map((t, i) => (t.sp && i ? ' ' : '') + (t.kind === 'str' ? JSON.stringify(t.text) : t.kind === 'char' ? `'${t.text}'` : t.text)).join('');

  /** One token out of two: PIN_ ## 1 is PIN_1. */
  const paste = (a: Token | undefined, b: Token | undefined, line: number): Token[] => {
    if (!a || !b) return a ? [a] : b ? [b] : [];
    const both = readAll(a.text + b.text, line);
    if (both.length !== 1) throw new SimError(`## cannot join "${a.text}" and "${b.text}".`, line);
    return [{ ...both[0], line, hide: a.hide }];
  };

  const fill = (m: Macro, name: string, call: Token, args: Token[][], depth: number): Token[] => {
    const hide = union(call.hide, new Set([name]));
    // most tokens of a value share the names that are hidden in them
    const joined = new Map<ReadonlySet<string> | undefined, ReadonlySet<string>>();
    const withHide = (x: Token): Token => {
      let h = joined.get(x.hide);
      if (!h) joined.set(x.hide, (h = union(x.hide, hide)));
      return { ...x, hide: h };
    };
    const full = new Map<number, Token[]>();
    const argOf = (t: Token) => (t.kind === 'id' && m.params ? m.params.indexOf(t.text) : -1);
    const body: Token[] = [];
    for (let i = 0; i < m.body.length; i++) {
      const t = m.body[i];
      const next = m.body[i + 1];
      if (m.params && t.text === '#' && t.kind === 'op') {
        const k = next ? argOf(next) : -1;
        if (k < 0) throw new SimError(`In #define ${name}, # must stand before one of its parameters.`, call.line);
        body.push({ kind: 'str', text: written(args[k]), line: call.line, sp: t.sp });
        i++;
      } else if (next?.text === '##' && next.kind === 'op') {
        // a ## b ## c: the parameters are used exactly as they were given
        const raw = (x: Token | undefined): Token[] => (x && argOf(x) >= 0 ? args[argOf(x)] : x ? [x] : []);
        let left = raw(t);
        while (m.body[i + 1]?.text === '##' && m.body[i + 1].kind === 'op') {
          const right = raw(m.body[i + 2]);
          left = [...left.slice(0, -1), ...paste(left[left.length - 1], right[0], call.line), ...right.slice(1)];
          i += 2;
        }
        for (const x of left) body.push({ ...withHide(x), line: call.line, from: name });
      } else {
        const k = argOf(t);
        if (k < 0) body.push({ ...t, hide, line: call.line, from: name });
        else {
          let list = full.get(k);
          if (!list) full.set(k, (list = expand(args[k], depth + 1)));
          for (const x of list) body.push(withHide(x));
        }
      }
      if (body.length > MAX_TOKENS) throw tooBig(call.line);
    }
    return body;
  };

  /** Replaces every macro in a list of tokens. */
  function expand(input: Token[], depth = 0): Token[] {
    if (depth > MAX_DEPTH) throw new SimError('Too many macros inside each other.', input[0]?.line ?? 1);
    const done: Token[] = [];
    // a pile with the next token on top: what a macro turns into is put back, so macros in it are replaced too
    const pile = [...input].reverse();
    while (pile.length) {
      const t = pile.pop()!;
      if (++steps > MAX_STEPS || done.length > MAX_TOKENS || pile.length > MAX_TOKENS) throw tooBig(t.line);
      if (t.kind === 'id' && t.text === '__LINE__') {
        done.push({ kind: 'num', text: String(t.line), value: t.line, line: t.line, sp: t.sp });
        continue;
      }
      const m = t.kind === 'id' && !t.hide?.has(t.text) ? macros.get(t.text) : undefined;
      if (!m) {
        done.push(t);
        continue;
      }
      steps += MACRO_STEPS;
      const args: Token[][] = [];
      if (m.params) {
        const open = pile[pile.length - 1];
        // without brackets the name is just a name
        if (open?.kind !== 'op' || open.text !== '(') {
          done.push(t);
          continue;
        }
        pile.pop();
        let arg: Token[] = [];
        for (let level = 0; ; ) {
          const x = pile.pop();
          if (!x) throw new SimError(`${t.text}( is never closed: a ")" is missing.`, t.line);
          if (x.kind === 'op') {
            if (x.text === ')' && level === 0) break;
            if (x.text === '(') level++;
            else if (x.text === ')') level--;
            else if (x.text === ',' && level === 0 && !(m.rest && args.length === m.params.length - 1)) {
              args.push(arg);
              arg = [];
              continue;
            }
          }
          arg.push(x);
        }
        args.push(arg);
        if (!m.params.length && args.length === 1 && !args[0].length) args.pop();
        if (m.rest && args.length === m.params.length - 1) args.push([]);
        if (args.length !== m.params.length) throw new SimError(`${t.text}() takes ${m.params.length} value${m.params.length === 1 ? '' : 's'}, but got ${args.length}.`, t.line);
      }
      const body = fill(m, t.text, t, args, depth);
      if (body.length && t.sp) body[0] = { ...body[0], sp: true };
      for (let i = body.length - 1; i >= 0; i--) pile.push(body[i]);
    }
    return done;
  }

  const emit = (list: Token[]) => {
    for (const t of expand(list)) {
      if (out.length > MAX_TOKENS) throw tooBig(t.line);
      const prev = out[out.length - 1];
      // texts next to each other join, as in C
      if (t.kind === 'str' && prev?.kind === 'str') prev.text += t.text;
      else out.push({ kind: t.kind, text: t.text, value: t.value, float: t.float, suffix: t.suffix, based: t.based, line: t.line, from: t.from });
    }
  };

  // ---------- #if ----------

  const isDefined = (name: string) => macros.has(name) || constant(name) !== undefined;

  const condition = (text: string, line: number, what: string): boolean => {
    const raw = readAll(text, line);
    const known: Token[] = [];
    for (let i = 0; i < raw.length; i++) {
      if (raw[i].kind !== 'id' || raw[i].text !== 'defined') {
        known.push(raw[i]);
        continue;
      }
      const br = raw[i + 1]?.text === '(';
      const name = raw[i + (br ? 2 : 1)];
      if (name?.kind !== 'id' || (br && raw[i + 3]?.text !== ')')) throw new SimError(`Write ${what} defined(NAME).`, line);
      known.push({ kind: 'num', text: '', value: isDefined(name.text) ? 1 : 0, line });
      i += br ? 3 : 1;
    }
    const list = expand(known);
    let p = 0;
    let depth = 0;
    const bad = () => new SimError(`${what} ${text.length > 60 ? `${text.slice(0, 60)}…` : text} cannot be worked out: use numbers, #define names, defined(NAME), &&, ||, ! and comparisons.`, line);
    const value = (): number => {
      const t = list[p++];
      if (!t || ++depth > MAX_DEPTH) throw bad();
      let v: number;
      if (t.kind === 'num' && !t.float) v = t.value!;
      else if (t.kind === 'char') v = t.value!;
      else if (t.kind === 'id') v = t.text === 'true' ? 1 : (constant(t.text) ?? 0);
      else if (t.text === '!') v = value() ? 0 : 1;
      else if (t.text === '-') v = -value();
      else if (t.text === '+') v = value();
      else if (t.text === '~') v = ~value();
      else if (t.text === '(') {
        v = whole();
        if (list[p++]?.text !== ')') throw bad();
      } else throw bad();
      depth--;
      return v;
    };
    const binary = (min: number): number => {
      let a = value();
      for (;;) {
        const op = list[p]?.kind === 'op' ? list[p].text : '';
        const prec = COND_PREC[op];
        if (prec === undefined || prec < min) return a;
        p++;
        const b = binary(prec + 1);
        if ((op === '/' || op === '%') && !b) throw new SimError(`${what}: division by zero.`, line);
        a = ({ '||': a || b ? 1 : 0, '&&': a && b ? 1 : 0, '|': a | b, '^': a ^ b, '&': a & b, '==': a === b ? 1 : 0, '!=': a !== b ? 1 : 0, '<': a < b ? 1 : 0, '>': a > b ? 1 : 0, '<=': a <= b ? 1 : 0, '>=': a >= b ? 1 : 0, '<<': a << b, '>>': a >> b, '+': a + b, '-': a - b, '*': a * b, '/': Math.trunc(a / b), '%': a % b } as Record<string, number>)[op];
      }
    };
    const whole = (): number => {
      const test = binary(1);
      if (list[p]?.text !== '?') return test;
      p++;
      const a = whole();
      if (list[p++]?.text !== ':') throw bad();
      const b = whole();
      return test ? a : b;
    };
    const v = whole();
    if (p < list.length) throw bad();
    return v !== 0;
  };

  // ---------- reading ----------

  /** The #if blocks around the current line. `on`: this part is used; `taken`: one of its parts was already used. */
  const blocks: { on: boolean; taken: boolean; outer: boolean; last: boolean; line: number; what: string }[] = [];
  const active = () => !blocks.length || blocks[blocks.length - 1].on;

  const define = (text: string, line: number) => {
    const m = /^([A-Za-z_]\w*)(\(([^)]*)\))?([\s\S]*)$/.exec(text);
    if (!m) throw new SimError('Write #define NAME value.', line);
    let params: string[] | null = null;
    let rest = false;
    if (m[2] !== undefined) {
      params = m[3].trim() ? m[3].split(',').map((x) => x.trim()) : [];
      if (params[params.length - 1]?.endsWith('...')) {
        rest = true;
        params[params.length - 1] = params[params.length - 1].slice(0, -3).trim() || '__VA_ARGS__';
      }
      if (params.some((x) => !/^[A-Za-z_]\w*$/.test(x))) throw new SimError(`The parameters of #define ${m[1]} must be names with commas between them.`, line);
    }
    macros.set(m[1], { params, rest, body: readAll(m[4], line) });
  };

  const sc = new Scanner(src);
  let run: Token[] = [];
  for (;;) {
    const t = active() ? sc.next() : sc.skipToDirective();
    if (!t) break;
    if (!('directive' in t)) {
      run.push(t);
      if (run.length > MAX_TOKENS) throw tooBig(t.line);
      continue;
    }
    emit(run);
    run = [];
    const { line } = t;
    const [, word, rest] = /^#\s*([A-Za-z_]*)\s*([\s\S]*)$/.exec(t.directive)!;
    const top = blocks[blocks.length - 1];
    switch (word) {
      case 'if':
      case 'ifdef':
      case 'ifndef': {
        const outer = active();
        const name = /^([A-Za-z_]\w*)/.exec(rest)?.[1];
        if (outer && word !== 'if' && !name) throw new SimError(`Write #${word} NAME.`, line);
        const on = outer && (word === 'if' ? condition(rest, line, '#if') : isDefined(name!) === (word === 'ifdef'));
        if (blocks.length > MAX_DEPTH) throw new SimError('Too many #if blocks inside each other.', line);
        blocks.push({ on, taken: on, outer, last: false, line, what: `#${word}` });
        continue;
      }
      case 'elif':
      case 'else':
        if (!top) throw new SimError(`#${word} without an #if before it.`, line);
        if (top.last) throw new SimError(`#${word} after #else: #else must be the last part.`, line);
        top.on = top.outer && !top.taken && (word === 'else' || condition(rest, line, '#elif'));
        top.taken = top.taken || top.on;
        top.last = word === 'else';
        continue;
      case 'endif':
        if (!blocks.pop()) throw new SimError('#endif without an #if before it.', line);
        continue;
    }
    if (!active()) continue;
    switch (word) {
      case 'include': {
        const name = /^[<"]([^>"]+)[>"]/.exec(rest)?.[1];
        if (!name) throw new SimError('Write #include <Name.h>.', line);
        includes.push({ name: name.trim(), ownFile: rest[0] === '"', line });
        break;
      }
      case 'define':
        define(rest, line);
        break;
      case 'undef':
        macros.delete(rest.trim());
        break;
      case 'error':
        throw new SimError(`#error: ${rest.replace(/^"|"$/g, '') || 'the sketch stops here.'}`, line);
      case '':
      case 'pragma':
      case 'warning':
      case 'line':
        break;
      default:
        throw new SimError(`Unknown preprocessor line: ${t.directive}`, line);
    }
  }
  emit(run);
  if (blocks.length) throw new SimError(`This ${blocks[blocks.length - 1].what} is never closed: an #endif is missing.`, blocks[blocks.length - 1].line);
  out.push({ kind: 'eof', text: '', line: sc.line });
  return { tokens: out, includes };
}
