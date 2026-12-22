// The C text functions of a sketch (sprintf, strcpy, strtok, atoi ...) and the methods of String.
import { Box, decode, encode, Ptr } from './memory';
import type { Runtime } from './runtime';

/** One value given to sprintf(), as the compiler passes it: a number of 2, 4 or 8 bytes, a decimal number, text or another pointer. */
export type ArgKind = 'i2' | 'i4' | 'i8' | 'f' | 's' | 'p';

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);

export class CText {
  /** Where strtok() goes on: the array and the index in it. */
  private rest: { a: number[]; i: number } | null = null;

  constructor(private rt: Runtime) {}

  // ---------- reading and writing text in memory ----------

  /** The bytes a text pointer points to, up to the closing 0 (which is left out), or at most `max`. */
  bytes(p: unknown, max = Infinity): number[] {
    const { m } = this.rt;
    if (p === null || p === undefined) this.rt.fail('This text pointer is empty (nullptr). Check it first with if (p != nullptr).');
    if (p instanceof Box) {
      const c = Number(p.v);
      if (c) this.unclosed();
      return c ? [c & 255] : [];
    }
    const from = p instanceof Ptr ? Number(p.i) : 0;
    const all = (p instanceof Ptr ? p.a : p) as string | number[];
    const list = typeof all === 'string' ? m.textBytes(all) : all;
    if (!Array.isArray(list)) this.rt.fail('This is not text.');
    if (from < 0 || from > list.length) m.load(p, 0);
    const out: number[] = [];
    let i = from;
    for (; i < list.length && out.length < max; i++) {
      const c = list[i] & 255;
      if (!c) break;
      out.push(c);
    }
    if (i >= list.length && out.length < max) this.unclosed();
    this.rt.ops += out.length >> 4;
    return out;
  }

  private unclosed() {
    this.rt.note('unclosed', 'This char array has no closing 0 at its end, so a real board would go on with the random characters behind it. A text needs one place more than its letters: char name[6] for "hello".');
  }

  /** Text a pointer points to, for printing or for a String. An empty pointer prints nothing. */
  text(p: unknown): string {
    return p === null || p === undefined ? '' : decode(this.bytes(p));
  }

  /** Free places from where a pointer points to the end of its array. */
  private room(p: unknown, fn: string): { a: number[]; i: number; n: number } {
    if (p === null || p === undefined) this.rt.fail(`${fn}() got an empty pointer (nullptr) to write to.`);
    const a = p instanceof Ptr ? p.a : p;
    const i = p instanceof Ptr ? Number(p.i) : 0;
    if (typeof a === 'string') this.rt.fail(`${fn}() cannot write into this text, because it is part of the program. Make an array for it: char text[20];`);
    if (!Array.isArray(a)) this.rt.fail(`${fn}() needs a char array to write to, not a single char.`);
    return { a, i, n: Math.max(0, a.length - i) };
  }

  /** Writes text and its closing 0, if there is room: a real board would write over other variables. */
  private put(p: unknown, bytes: number[], fn: string, close = true): void {
    const { a, i, n } = this.room(p, fn);
    const need = bytes.length + (close ? 1 : 0);
    if (need > n) this.rt.fail(`${fn}(): this text needs ${need} places${close ? ' (its letters and the closing 0)' : ''}, but the char array has room for ${n}. Make the array bigger.`);
    for (let k = 0; k < bytes.length; k++) a[i + k] = this.rt.m.char(bytes[k]);
    if (close) a[i + bytes.length] = 0;
    this.rt.ops += need >> 4;
  }

  private count(n: number, fn: string): number {
    if (n < 0) this.rt.fail(`${fn}() got a negative length (${n}).`);
    return Math.trunc(n);
  }

  // ---------- string.h ----------

  strlen(s: unknown): number {
    return this.bytes(s).length;
  }

  strnlen(s: unknown, n: number): number {
    return this.bytes(s, n).length;
  }

  private compare(a: number[], b: number[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] ?? 0) - (b[i] ?? 0);
      if (d) return d;
    }
    return 0;
  }

  private lower(list: number[]): number[] {
    return list.map((c) => (c >= 65 && c <= 90 ? c + 32 : c));
  }

  strcmp(a: unknown, b: unknown): number {
    return this.compare(this.bytes(a), this.bytes(b));
  }

  strncmp(a: unknown, b: unknown, n: number): number {
    return this.compare(this.bytes(a, n), this.bytes(b, n));
  }

  strcasecmp(a: unknown, b: unknown): number {
    return this.compare(this.lower(this.bytes(a)), this.lower(this.bytes(b)));
  }

  strncasecmp(a: unknown, b: unknown, n: number): number {
    return this.compare(this.lower(this.bytes(a, n)), this.lower(this.bytes(b, n)));
  }

  strcpy(to: unknown, from: unknown): unknown {
    this.put(to, this.bytes(from), 'strcpy');
    return to;
  }

  strncpy(to: unknown, from: unknown, n: number): unknown {
    // fills up with zeros, but a text that is too long gets no closing 0
    const list = this.bytes(from, this.count(n, 'strncpy'));
    if (n > 4_000_000) this.rt.fail(`strncpy() got a length of ${n}.`);
    while (list.length < n) list.push(0);
    this.put(to, list, 'strncpy', false);
    return to;
  }

  strlcpy(to: unknown, from: unknown, size: number): number {
    const list = this.bytes(from);
    if (size > 0) this.put(to, list.slice(0, size - 1), 'strlcpy');
    return list.length;
  }

  strcat(to: unknown, from: unknown): unknown {
    this.put(to, [...this.bytes(to), ...this.bytes(from)], 'strcat');
    return to;
  }

  strncat(to: unknown, from: unknown, n: number): unknown {
    this.put(to, [...this.bytes(to), ...this.bytes(from, this.count(n, 'strncat'))], 'strncat');
    return to;
  }

  strlcat(to: unknown, from: unknown, size: number): number {
    const a = this.bytes(to);
    const b = this.bytes(from);
    if (size > a.length) this.put(to, [...a, ...b.slice(0, size - 1 - a.length)], 'strlcat');
    return a.length + b.length;
  }

  strchr(s: unknown, c: number): unknown {
    const list = this.bytes(s);
    const i = (c & 255) === 0 ? list.length : list.indexOf(c & 255);
    return i < 0 ? null : this.rt.m.add(s, i);
  }

  strrchr(s: unknown, c: number): unknown {
    const list = this.bytes(s);
    const i = (c & 255) === 0 ? list.length : list.lastIndexOf(c & 255);
    return i < 0 ? null : this.rt.m.add(s, i);
  }

  strstr(s: unknown, find: unknown): unknown {
    const i = this.latin(this.bytes(s)).indexOf(this.latin(this.bytes(find)));
    return i < 0 ? null : this.rt.m.add(s, i);
  }

  /** One character per byte, to search in. */
  private latin(list: number[]): string {
    return list.map((c) => String.fromCharCode(c)).join('');
  }

  strtok(s: unknown, cut: unknown): unknown {
    if (s !== null && s !== undefined) {
      const { a, i } = this.room(s, 'strtok');
      this.rest = { a, i };
    }
    if (!this.rest) return null;
    const { a } = this.rest;
    let { i } = this.rest;
    const marks = this.bytes(cut);
    const at = (k: number) => (a[k] ?? 0) & 255;
    while (at(i) && marks.includes(at(i))) i++;
    if (!at(i)) {
      this.rest = null;
      return null;
    }
    const start = i;
    while (at(i) && !marks.includes(at(i))) i++;
    this.rt.ops += (i - start) >> 4;
    if (at(i)) {
      a[i] = 0;
      this.rest = { a, i: i + 1 };
    } else this.rest = { a, i };
    return new Ptr(a, start);
  }

  // ---------- numbers and text ----------

  private wrap(v: number, long: boolean): number {
    return this.rt.w(v, long ? 32 : this.rt.profile.intBits, true);
  }

  atol(s: unknown): number {
    return this.wrap(parseInt(this.latin(this.bytes(s)), 10) || 0, true);
  }

  atoi(s: unknown): number {
    return this.wrap(this.atol(s), false);
  }

  atof(s: unknown): number {
    return parseFloat(this.latin(this.bytes(s))) || 0;
  }

  private toNumber(s: unknown, end: unknown, base: number): number {
    const text = this.latin(this.bytes(s));
    let i = 0;
    while (isSpace(text.charCodeAt(i))) i++;
    const negative = text[i] === '-';
    if (text[i] === '-' || text[i] === '+') i++;
    if ((base === 0 || base === 16) && /^0x[0-9a-f]/i.test(text.slice(i, i + 3))) {
      i += 2;
      base = 16;
    } else if (base === 0) base = text[i] === '0' ? 8 : 10;
    let v = 0;
    let used = 0;
    for (; i < text.length; i++, used++) {
      const d = DIGITS.indexOf(text[i].toLowerCase());
      if (d < 0 || d >= base) break;
      v = v * base + d;
    }
    if (end instanceof Ptr || end instanceof Box) end.v = this.rt.m.add(s, used ? i : 0);
    return negative ? -v : v;
  }

  strtol(s: unknown, end: unknown, base: number): number {
    return Math.max(-2147483648, Math.min(2147483647, this.toNumber(s, end, base)));
  }

  strtoul(s: unknown, end: unknown, base: number): number {
    return this.rt.w(this.toNumber(s, end, base), 32, false);
  }

  strtod(s: unknown, end: unknown): number {
    const text = this.latin(this.bytes(s));
    const m = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(text);
    if (end instanceof Ptr || end instanceof Box) end.v = this.rt.m.add(s, m ? m[0].length : 0);
    return m ? parseFloat(m[0]) : 0;
  }

  private toText(v: number, to: unknown, base: number, bits: number, signed: boolean, fn: string): unknown {
    if (base < 2 || base > 36) this.rt.fail(`${fn}() writes a number in base 2 to 36, but got base ${base}. Use 10 for a normal number.`);
    const n = this.rt.w(v, bits, signed && base === 10);
    this.put(to, encode(n.toString(base)), fn);
    return to;
  }

  /** String(255, HEX) is "ff" (Serial.print(255, HEX) uses capitals). */
  inBase(v: number, base: number, bits: number): string {
    if (base < 2 || base > 36) this.rt.fail(`String(number, base) takes a base from 2 to 36, like String(x, HEX), but got ${base}.`);
    return (base === 10 || v >= 0 ? v : this.rt.w(v, bits, false)).toString(base);
  }

  itoa(v: number, to: unknown, base: number): unknown {
    return this.toText(v, to, base, this.rt.profile.intBits, true, 'itoa');
  }
  utoa(v: number, to: unknown, base: number): unknown {
    return this.toText(v, to, base, this.rt.profile.intBits, false, 'utoa');
  }
  ltoa(v: number, to: unknown, base: number): unknown {
    return this.toText(v, to, base, 32, true, 'ltoa');
  }
  ultoa(v: number, to: unknown, base: number): unknown {
    return this.toText(v, to, base, 32, false, 'ultoa');
  }

  /** dtostrf(3.14159, 6, 2, text): "  3.14" */
  dtostrf(v: number, width: number, digits: number, to: unknown): unknown {
    this.rt.ops += 5;
    const s = this.decimal(v, Math.max(0, Math.min(100, digits)));
    if (Math.abs(width) > 100_000) this.rt.fail(`dtostrf() got a width of ${width}.`);
    this.put(to, encode(width < 0 ? s.padEnd(-width) : s.padStart(width)), 'dtostrf');
    return to;
  }

  private decimal(v: number, digits: number): string {
    if (Number.isNaN(v)) return 'nan';
    if (!Number.isFinite(v)) return v < 0 ? '-inf' : 'inf';
    // toFixed() writes 1e21 and more with an e
    return Math.abs(v) < 1e21 ? v.toFixed(digits) : BigInt(Math.round(v)).toString() + (digits ? `.${'0'.repeat(digits)}` : '');
  }

  // ---------- characters ----------

  toupper(c: number): number {
    return c >= 97 && c <= 122 ? c - 32 : c;
  }
  tolower(c: number): number {
    return c >= 65 && c <= 90 ? c + 32 : c;
  }

  /** isDigit(c), isAlpha(c) ... by the kind of character. */
  is(kind: string, c: number): number {
    const digit = c >= 48 && c <= 57;
    const alpha = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    const visible = c > 32 && c < 127;
    const yes: Record<string, boolean> = {
      digit,
      alpha,
      alnum: digit || alpha,
      space: isSpace(c),
      blank: c === 32 || c === 9,
      upper: c >= 65 && c <= 90,
      lower: c >= 97 && c <= 122,
      punct: visible && !digit && !alpha,
      xdigit: digit || (c >= 65 && c <= 70) || (c >= 97 && c <= 102),
      cntrl: (c >= 0 && c < 32) || c === 127,
      graph: visible,
      print: c === 32 || visible,
      ascii: c >= 0 && c < 128,
    };
    return yes[kind] ? 1 : 0;
  }

  // ---------- sprintf ----------

  sprintf(to: unknown, format: unknown, args: unknown[], kinds: ArgKind[]): number {
    const out = this.format(format, args, kinds, 'sprintf');
    this.put(to, out, 'sprintf');
    return out.length;
  }

  snprintf(to: unknown, size: number, format: unknown, args: unknown[], kinds: ArgKind[]): number {
    const out = this.format(format, args, kinds, 'snprintf');
    if (size > 0) this.put(to, out.slice(0, size - 1), 'snprintf');
    return out.length;
  }

  /** The text for Serial.printf(). */
  printf(format: unknown, args: unknown[], kinds: ArgKind[]): string {
    return decode(this.format(format, args, kinds, 'printf'));
  }

  /**
   * Fills in the % signs. The values lie behind each other in memory and each % sign takes as many bytes as its type has,
   * as on the chip: with %d for a long, an Uno takes only half of the number and reads the next values wrongly.
   */
  private format(format: unknown, args: unknown[], kinds: ArgKind[], fn: string): number[] {
    const { rt } = this;
    // much more work than a normal line, here and on a board
    rt.ops += 20;
    const { avr } = rt.profile;
    const board = rt.profile.board.name;
    const unit = avr ? 2 : 4;
    const unitsOf = (k: ArgKind) => (k === 'f' ? 2 : k === 's' || k === 'p' ? 1 : Math.max(1, Number(k[1]) / unit));
    const pieces: { arg: number; part: number }[] = [];
    args.forEach((_, arg) => {
      for (let part = 0; part < unitsOf(kinds[arg]); part++) pieces.push({ arg, part });
    });
    let at = 0;
    const half = 2 ** (8 * unit);
    /** One piece of a value, as a number without sign. */
    const raw = (piece: { arg: number; part: number }): number => {
      const v = args[piece.arg];
      if (kinds[piece.arg] === 'f') {
        const view = new DataView(new ArrayBuffer(8));
        if (avr) view.setFloat32(0, Number(v), true);
        else view.setFloat64(0, Number(v), true);
        return avr ? view.getUint16(piece.part * 2, true) : view.getUint32(piece.part * 4, true);
      }
      if (typeof v !== 'number') return 0;
      const n = Math.trunc(v) || 0;
      const shifted = Math.floor(n / half ** piece.part);
      return ((shifted % half) + half) % half;
    };
    /** The value for one % sign, or null when none is left. */
    const take = (units: number, sign: string): { arg: number; whole: boolean; raw: number } | null => {
      const list = pieces.slice(at, at + units);
      at += units;
      if (!list.length) {
        rt.note(`few:${rt.line}`, `${fn}() has more % signs than values: there is nothing left for ${sign}. A real board prints random numbers here.`);
        return null;
      }
      const { arg, part } = list[0];
      return { arg, whole: part === 0 && unitsOf(kinds[arg]) === units, raw: list.reduce((sum, p, k) => sum + raw(p) * half ** k, 0) };
    };

    const src = this.bytes(format);
    const out: number[] = [];
    const push = (bytes: number[]) => {
      if (out.length + bytes.length > 100_000) rt.fail(`${fn}() makes a text that is too long.`);
      for (const b of bytes) out.push(b);
    };
    const pad = (s: string, width: number, left: boolean) => (left ? s.padEnd(width) : s.padStart(width));

    for (let i = 0; i < src.length; ) {
      if (src[i] !== 37) {
        out.push(src[i++]);
        continue;
      }
      const m = /^%([-+ 0#]*)(\*|\d*)(?:\.(\*|\d*))?(hh|h|ll|l|z|j|t|L)?([a-zA-Z%]?)/.exec(this.latin(src.slice(i, i + 40)))!;
      const [sign, flags, w, p, size = '', conv] = m;
      i += sign.length;
      if (conv === '%') {
        out.push(37);
        continue;
      }
      if (!conv) {
        rt.note(`lone:${rt.line}`, `${fn}(): a % sign needs a letter, like %d. Write %% to print the sign itself.`);
        continue;
      }
      if (avr && (w === '*' || p === '*')) {
        rt.note(`star:${rt.line}`, `${fn}(): "${sign}" with a * does not work on the ${board}. Write the number itself, like %5d.`);
        break;
      }
      const star = () => {
        const v = take(1, sign);
        return v ? rt.w(v.raw, 32, true) : 0;
      };
      let left = flags.includes('-');
      let width = w === '*' ? star() : Number(w || 0);
      if (width < 0) {
        left = true;
        width = -width;
      }
      const digits = p === undefined ? undefined : p === '*' ? star() : Number(p || 0);
      if (width > 100_000 || (digits ?? 0) > 100_000) rt.fail(`${fn}(): the width in "${sign}" is too big.`);

      if (conv === 's' || conv === 'S') {
        const v = take(1, sign);
        if (!v) continue;
        if (kinds[v.arg] !== 's' || !v.whole) rt.fail(`${fn}(): ${sign} needs text, but value ${v.arg + 1} is a number. Use %d for a whole number.`);
        const t = args[v.arg];
        const bytes = t === null || t === undefined ? encode('(null)') : this.bytes(t, digits ?? Infinity);
        const fill = new Array(Math.max(0, width - bytes.length)).fill(32);
        push(left ? [...bytes, ...fill] : [...fill, ...bytes]);
        continue;
      }

      if (/[fFeEgGaA]/.test(conv)) {
        const v = take(2, sign);
        if (avr) {
          rt.note(`float:${fn}`, `${fn}() cannot write decimal numbers on the ${board}: it writes a "?" for ${sign}. Turn the number into text first with dtostrf(x, 4, 2, text), or print it with Serial.print(x, 2).`);
          push(encode(pad('?', width, left)));
          continue;
        }
        if (/^STM32/i.test(rt.profile.board.mcu)) {
          rt.note(`float:${fn}`, `${fn}() writes nothing for ${sign} on the ${board} with the normal settings. Turn the number into text first with String(x, 2) or dtostrf(x, 4, 2, text).`);
          push(encode(pad('', width, left)));
          continue;
        }
        if (!v) continue;
        if (kinds[v.arg] === 's' || kinds[v.arg] === 'p') rt.fail(`${fn}(): ${sign} needs a decimal number, but value ${v.arg + 1} is text. Use %s for text.`);
        if (kinds[v.arg] !== 'f' || !v.whole) rt.note(`notfloat:${rt.line}`, `${fn}(): ${sign} needs a decimal number (float), but value ${v.arg + 1} is a whole number. Use %d, or write (float)x.`);
        const x = kinds[v.arg] === 'f' && v.whole ? Number(args[v.arg]) : 0;
        push(encode(this.pad(this.floatText(Math.abs(x), conv, digits ?? 6, flags.includes('#')), x < 0 || Object.is(x, -0), flags, width, left, !Number.isFinite(x))));
        continue;
      }

      if (!/[diuxXocp]/.test(conv)) {
        rt.note(`conv:${rt.line}`, `${fn}() does not know "${sign}". Use %d for a whole number, %s for text and %c for one character.`);
        push(encode(sign));
        continue;
      }
      // int is 2 bytes on the 8-bit boards, long is 4 bytes everywhere
      const bytes = conv === 'c' || conv === 'p' ? unit : size === 'll' || size === 'j' ? 8 : size === 'l' ? 4 : unit;
      const v = take(bytes / unit, sign);
      if (!v) continue;
      const kind = kinds[v.arg];
      if (kind === 's' && conv !== 'p') rt.fail(`${fn}(): ${sign} needs a number, but value ${v.arg + 1} is text. Use %s for text.`);
      if (kind === 'f') {
        rt.note(`isfloat:${rt.line}`, `${fn}(): value ${v.arg + 1} is a decimal number, so ${sign} prints nonsense, as on a real board. ${avr ? 'Write (int)x, or turn it into text with dtostrf().' : 'Use %.2f, or write (int)x.'}`);
      } else if (!v.whole) {
        const big = kind === 'i4' || kind === 'i8';
        const letter = conv === 'i' ? 'd' : conv;
        rt.note(`size:${rt.line}`, big && bytes < Number(kind[1])
          ? `${fn}(): value ${v.arg + 1} is a long number, but ${sign} takes only half of it on the ${board}, so it prints a wrong number. Use %${kind === 'i8' ? 'll' : 'l'}${letter}.`
          : `${fn}(): ${sign} needs a long number, but value ${v.arg + 1} is smaller, so it prints a wrong number. Use %${letter}, or write (long)x.`);
      }
      if (conv === 'c') {
        const c = v.raw & 255;
        const fill = new Array(Math.max(0, width - 1)).fill(32);
        push(left ? [c, ...fill] : [...fill, c]);
        continue;
      }
      const small = size === 'hh' ? 1 : size === 'h' ? 2 : bytes;
      const signed = conv === 'd' || conv === 'i';
      // JavaScript numbers are exact up to 2^53, enough for every number a sketch counts to
      const n = signed && kind !== 'f' && v.whole && bytes === 8 ? Math.trunc(Number(args[v.arg])) : rt.w(v.raw, small * 8, signed);
      const base = conv === 'x' || conv === 'X' || conv === 'p' ? 16 : conv === 'o' ? 8 : 10;
      let s = Math.abs(n).toString(base);
      if (digits !== undefined) s = digits === 0 && n === 0 ? '' : s.padStart(digits, '0');
      let front = '';
      if (conv === 'p' || (flags.includes('#') && base === 16 && n)) front = '0x';
      else if (flags.includes('#') && base === 8 && !s.startsWith('0')) front = '0';
      let text = this.pad(s, n < 0, signed ? flags : flags.replace(/[+ ]/g, ''), width, left, digits !== undefined, front);
      if (conv === 'X') text = text.toUpperCase();
      push(encode(text));
    }
    return out;
  }

  /** Puts the sign, the zeros and the spaces around a number. */
  private pad(s: string, negative: boolean, flags: string, width: number, left: boolean, noZeros: boolean, front = ''): string {
    const start = (negative ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '') + front;
    if (left) return (start + s).padEnd(width);
    if (flags.includes('0') && !noZeros) return start + s.padStart(width - start.length, '0');
    return (start + s).padStart(width);
  }

  /** %f, %e and %g without the sign. */
  private floatText(x: number, conv: string, digits: number, keep: boolean): string {
    const big = conv === conv.toUpperCase();
    const d = Math.min(100, digits);
    const exp = (v: number, n: number) => v.toExponential(n).replace(/e([-+])(\d)$/, 'e$10$2');
    let s: string;
    if (!Number.isFinite(x)) s = Number.isNaN(x) ? 'nan' : 'inf';
    else if (/f/i.test(conv)) s = this.decimal(x, d);
    else if (/e/i.test(conv)) s = exp(x, d);
    else {
      const p = d || 1;
      const e = x ? Number(x.toExponential(p - 1).split('e')[1]) : 0;
      s = e < -4 || e >= p ? exp(x, p - 1) : x.toFixed(Math.min(100, Math.max(0, p - 1 - e)));
      if (!keep && s.includes('.')) s = s.replace(/\.?0+(?=e|$)/, '');
    }
    return big ? s.toUpperCase() : s;
  }

  // ---------- String ----------

  /** Methods that look at a String. */
  get(s: string, method: string, args: unknown[]): unknown {
    const n = (i: number, d = 0) => (args[i] === undefined ? d : Math.trunc(Number(args[i])));
    const t = (i: number) => String(args[i]);
    switch (method) {
      case 'length':
        return s.length;
      case 'isEmpty':
        return s.length ? 0 : 1;
      case 'toInt':
        return this.rt.w(parseInt(s, 10) || 0, 32, true);
      case 'toFloat':
      case 'toDouble':
        return parseFloat(s) || 0;
      case 'indexOf':
        return n(1) < 0 || n(1) >= Math.max(1, s.length) ? -1 : s.indexOf(t(0), n(1));
      case 'lastIndexOf':
        return args[1] === undefined ? s.lastIndexOf(t(0)) : n(1) < 0 ? -1 : s.lastIndexOf(t(0), n(1));
      case 'substring':
        return s.substring(n(0), args[1] === undefined ? undefined : n(1));
      case 'charAt':
        return n(0) < 0 || n(0) >= s.length ? 0 : this.rt.m.char(s.charCodeAt(n(0)));
      case 'equals':
        return s === t(0) ? 1 : 0;
      case 'equalsIgnoreCase':
        return s.toLowerCase() === t(0).toLowerCase() ? 1 : 0;
      case 'compareTo':
        return this.compare(encode(s), encode(t(0)));
      case 'startsWith':
        return s.startsWith(t(0), n(1)) ? 1 : 0;
      case 'endsWith':
        return s.endsWith(t(0)) ? 1 : 0;
      default:
        return this.rt.fail(`String.${method}() is not available in the simulator.`);
    }
  }

  /** The new text after a method that changes the String itself. */
  change(s: string, method: string, args: unknown[]): string {
    const n = (i: number, d = 0) => (args[i] === undefined ? d : Math.trunc(Number(args[i])));
    switch (method) {
      case 'toUpperCase':
        return s.replace(/[a-z]+/g, (x) => x.toUpperCase());
      case 'toLowerCase':
        return s.replace(/[A-Z]+/g, (x) => x.toLowerCase());
      case 'trim':
        return s.replace(/^[\s\0]+|[\s\0]+$/g, '');
      case 'replace': {
        const find = String(args[0]);
        return find ? this.rt.long(s.split(find).join(String(args[1]))) : s;
      }
      case 'remove': {
        const from = n(0);
        if (from < 0 || from >= s.length) return s;
        const count = args[1] === undefined ? Infinity : n(1);
        return count <= 0 ? s : s.slice(0, from) + s.slice(from + count);
      }
      case 'setCharAt': {
        const i = n(0);
        return i < 0 || i >= s.length ? s : s.slice(0, i) + String.fromCharCode(n(1) & 255) + s.slice(i + 1);
      }
      case 'clear':
        return '';
      default:
        return this.rt.fail(`String.${method}() is not available in the simulator.`);
    }
  }

  /** s.toCharArray(text, sizeof(text)) */
  toCharArray(s: string, to: unknown, size: number, from = 0): void {
    if (size > 0) this.put(to, encode(s.slice(Math.max(0, from))).slice(0, size - 1), 'toCharArray');
  }
}
