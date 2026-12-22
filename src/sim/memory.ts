// Pointers, references and the bytes behind a value: int *p = &x, void f(int &x), memcpy(), EEPROM.put().
import type { Runtime } from './runtime';

/** One place in an array, a text or a struct: what &list[2] gives. */
export class Ptr {
  constructor(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    public a: any,
    /** Index in the array, or the name of a struct's part. */
    public i: number | string,
  ) {}
  get v(): unknown {
    return this.a[this.i];
  }
  set v(x: unknown) {
    this.a[this.i] = x;
  }
}

/** A plain variable: what &x gives. */
export class Box {
  constructor(
    public id: string,
    private get: () => unknown,
    private set: (v: unknown) => void,
  ) {}
  get v(): unknown {
    return this.get();
  }
  set v(x: unknown) {
    this.set(x);
  }
}

/** How a value looks in memory. Made by the compiler, which knows the types. */
export type Desc =
  | { k: 'i'; n: number; s: boolean }
  | { k: 'f'; n: number }
  | { k: 'a'; n: number; of: Desc; len: number }
  | { k: 's'; n: number; f: [name: string, at: number, desc: Desc][] };

/** Writes a value as the bytes the board would keep (all these boards put the low byte first). */
export function toBytes(d: Desc, v: unknown, out: Uint8Array, at = 0): void {
  if (d.k === 'a') for (let i = 0; i < d.len; i++) toBytes(d.of, (v as unknown[])[i], out, at + i * d.of.n);
  else if (d.k === 's') for (const [name, off, f] of d.f) toBytes(f, (v as Record<string, unknown>)[name], out, at + off);
  else if (d.k === 'f') {
    const view = new DataView(out.buffer, out.byteOffset + at, d.n);
    if (d.n === 8) view.setFloat64(0, Number(v), true);
    else view.setFloat32(0, Number(v), true);
  } else {
    let x = Math.trunc(Number(v)) || 0;
    for (let i = 0; i < d.n; i++) {
      out[at + i] = ((x % 256) + 256) % 256;
      x = Math.floor(x / 256);
    }
  }
}

/** Reads a value back from bytes. Arrays and structs are filled in place, so pointers to them stay right. */
export function fromBytes(d: Desc, bytes: Uint8Array, at: number, old: unknown): unknown {
  if (d.k === 'a') {
    const list = old as unknown[];
    for (let i = 0; i < d.len; i++) list[i] = fromBytes(d.of, bytes, at + i * d.of.n, list[i]);
    return list;
  }
  if (d.k === 's') {
    const o = old as Record<string, unknown>;
    for (const [name, off, f] of d.f) o[name] = fromBytes(f, bytes, at + off, o[name]);
    return o;
  }
  if (d.k === 'f') {
    const view = new DataView(bytes.buffer, bytes.byteOffset + at, d.n);
    return d.n === 8 ? view.getFloat64(0, true) : view.getFloat32(0, true);
  }
  let x = 0;
  for (let i = d.n - 1; i >= 0; i--) x = x * 256 + bytes[at + i];
  return d.s && bytes[at + d.n - 1] > 127 ? x - 2 ** (8 * d.n) : x;
}

/** Text as the bytes a board keeps (UTF-8). */
export function encode(text: string): number[] {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 127) return [...new TextEncoder().encode(text)];
  return Array.from(text, (c) => c.charCodeAt(0));
}

/** Bytes as text. Bytes that are no UTF-8 become one character each. */
export function decode(bytes: number[]): string {
  if (bytes.some((b) => b > 127)) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    } catch {
      // not UTF-8: shown byte by byte below
    }
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.slice(i, i + 4096));
  return s;
}

/**
 * What compiled code uses for pointers. A pointer is null, an array (its first element), a text of the program,
 * a Ptr, a Box, or a struct or library object itself.
 */
export class Memory {
  private lastText = '';
  private lastBytes = [0];

  constructor(private rt: Runtime) {}

  /** The board's char goes from -128 to 127 (Uno) or from 0 to 255 (32-bit boards). */
  char(b: number): number {
    return this.rt.profile.avr && b > 127 ? b - 256 : b;
  }

  /** The bytes of a text in the program, with its closing 0. */
  textBytes(s: string): number[] {
    if (s !== this.lastText) {
      this.lastText = s;
      this.lastBytes = [...encode(s), 0];
    }
    return this.lastBytes;
  }

  private nothing(): never {
    return this.rt.fail('This pointer points to nothing (nullptr). Check it first with if (p != nullptr), or give it a value like p = &x;');
  }

  private outside(i: number, n: number): never {
    return this.rt.fail(`This pointer is outside its array: it points at element ${i}, but the array has ${n} (0 to ${n - 1}).`);
  }

  /** p[i], to read it. */
  load(p: unknown, i: number): unknown {
    if (Array.isArray(p)) return p[this.rt.idx(p, i)];
    if (p === null || p === undefined) return this.nothing();
    const text = typeof p === 'string' ? p : p instanceof Ptr && typeof p.a === 'string' ? p.a : null;
    if (text !== null) {
      const bytes = this.textBytes(text);
      const k = i + (p instanceof Ptr ? Number(p.i) : 0);
      if (!(k >= 0 && k < bytes.length)) this.outside(k, bytes.length);
      return this.char(bytes[k]);
    }
    if (p instanceof Ptr || p instanceof Box) return this.cell(p, i).v;
    // a pointer to one struct
    if (i !== 0) this.outside(i, 1);
    return p;
  }

  /** p[i], as a place that can be read and changed. */
  cell(p: unknown, i: number): Ptr | Box {
    if (Array.isArray(p)) return new Ptr(p, this.rt.idx(p, i));
    if (p === null || p === undefined) return this.nothing();
    if (typeof p === 'string' || (p instanceof Ptr && typeof p.a === 'string')) return this.rt.fail('This text is part of the program, so it cannot be changed. Keep it in an array: char name[] = "text";');
    if (p instanceof Ptr && typeof p.i === 'number') {
      const k = p.i + i;
      if (!(k >= 0 && k < p.a.length)) this.outside(k, p.a.length);
      return i ? new Ptr(p.a, k) : p;
    }
    if (i !== 0 || !(p instanceof Ptr || p instanceof Box)) return this.outside(i, 1);
    return p;
  }

  /** The struct or library object a pointer points to, for p->x. */
  one(p: unknown): unknown {
    return this.load(p, 0);
  }

  /** p + n */
  add(p: unknown, n: number): unknown {
    if (!n) return p;
    if (p === null || p === undefined) return this.nothing();
    if (p instanceof Ptr && typeof p.i === 'number') return new Ptr(p.a, p.i + n);
    if (Array.isArray(p) || typeof p === 'string') return new Ptr(p, n);
    return new Ptr([p], n);
  }

  /** Where a pointer points: the thing itself and the index in it. */
  private spot(p: unknown): [unknown, number | string] {
    if (p instanceof Ptr) return [p.a, p.i];
    if (p instanceof Box) return [p.id, 0];
    return [p, 0];
  }

  /** p - q, also for p < q */
  sub(p: unknown, q: unknown): number {
    const [a, i] = this.spot(p);
    const [b, j] = this.spot(q);
    if (a !== b || typeof i !== 'number' || typeof j !== 'number') return this.rt.fail('These two pointers do not point into the same array.');
    return i - j;
  }

  /** p == q */
  eq(p: unknown, q: unknown): number {
    const [a, i] = this.spot(p ?? null);
    const [b, j] = this.spot(q ?? null);
    return a === b && i === j ? 1 : 0;
  }

  box(id: string, get: () => unknown, set: (v: unknown) => void): Box {
    return new Box(id, get, set);
  }

  /** A reference to one part of a struct, or to an element that is known to exist. */
  part(o: unknown, name: string | number): Ptr {
    return new Ptr(o, name);
  }

  /** A pointer as a plain array, for library functions. */
  list(p: unknown): unknown[] {
    if (Array.isArray(p)) return p;
    if (p === null || p === undefined) return this.nothing();
    if (typeof p === 'string') return this.textBytes(p);
    if (p instanceof Ptr && typeof p.i === 'number') return typeof p.a === 'string' ? this.textBytes(p.a).slice(p.i) : p.a.slice(p.i);
    return [p instanceof Ptr || p instanceof Box ? p.v : p];
  }

  // ---------- arrays and copies ----------

  /** An array of structs, objects or rows: the given ones, then new ones. */
  many(len: number, items: unknown[], make: () => unknown): unknown[] {
    while (items.length < len) items.push(make());
    return items;
  }

  /** The same when making one runs code of the sketch (a constructor). */
  *build(len: number, items: unknown[], make: () => Generator<number, unknown, unknown>): Generator<number, unknown[], unknown> {
    while (items.length < len) items.push(yield* make());
    return items;
  }

  copy(from: unknown[], each?: (x: unknown) => unknown): unknown[] {
    this.rt.ops += from.length >> 4;
    return each ? from.map(each) : from.slice();
  }

  /** Copies an array into another one of the same size. */
  into(to: unknown[], from: unknown[], each?: (to: unknown, from: unknown) => unknown): unknown[] {
    this.rt.ops += from.length >> 4;
    for (let i = 0; i < to.length; i++) {
      if (each) each(to[i], from[i]);
      else to[i] = from[i];
    }
    return to;
  }

  // ---------- memset(), memcpy() ----------

  /** Reads n bytes from where p points. `d` is what p points to. */
  read(p: unknown, d: Desc, n: number): Uint8Array {
    const count = Math.ceil(n / d.n);
    const out = new Uint8Array(count * d.n);
    this.rt.ops += count >> 2;
    for (let i = 0; i < count; i++) toBytes(d, this.load(p, i), out, i * d.n);
    return out.subarray(0, n);
  }

  /** Writes bytes to where p points. */
  write(p: unknown, d: Desc, bytes: Uint8Array): void {
    const count = Math.floor(bytes.length / d.n);
    this.rt.ops += count >> 2;
    for (let i = 0; i < count; i++) {
      if (d.k === 's' || d.k === 'a') fromBytes(d, bytes, i * d.n, this.load(p, i));
      else this.cell(p, i).v = fromBytes(d, bytes, i * d.n, 0);
    }
    const left = bytes.length - count * d.n;
    if (left) {
      // the last element changes only in its first bytes
      const last = this.read(p === null ? p : this.add(p, count), d, d.n);
      last.set(bytes.subarray(count * d.n));
      this.write(this.add(p, count), d, last);
    }
  }

  private size(n: number, what: string): number {
    if (!(n >= 0 && n <= 4_000_000)) return this.rt.fail(`${what}() got a size of ${n} bytes.`);
    return Math.trunc(n);
  }

  memset(p: unknown, value: number, n: number, d: Desc): unknown {
    this.write(p, d, new Uint8Array(this.size(n, 'memset')).fill(value & 255));
    return p;
  }

  memcpy(to: unknown, from: unknown, n: number, dt: Desc, df: Desc): unknown {
    this.write(to, dt, this.read(from, df, this.size(n, 'memcpy')).slice());
    return to;
  }

  memcmp(a: unknown, b: unknown, n: number, da: Desc, db: Desc): number {
    const x = this.read(a, da, this.size(n, 'memcmp'));
    const y = this.read(b, db, x.length);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  }
}
