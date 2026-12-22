// The types a sketch can use, and how many bytes each one takes on the board.
import type { Expr } from './parser';

/** Type of a value. */
export type CT =
  | { k: 'int'; bits: number; signed: boolean }
  | { k: 'float'; bits: number }
  | { k: 'bool' }
  | { k: 'char' }
  /** An Arduino String. */
  | { k: 'str' }
  | { k: 'void' }
  | { k: 'enum'; e: EnumInfo }
  | { k: 'struct'; s: StructInfo }
  /** An object of a library, like Servo. */
  | { k: 'obj'; cls: string }
  | { k: 'arr'; of: CT; len: number }
  /** `cast`: made from a pointer to another type, so what is read must be converted. */
  | { k: 'ptr'; to: CT; isConst: boolean; cast?: boolean }
  | { k: 'fn'; ret: CT; params: CT[] }
  | { k: 'null' };

export interface EnumInfo {
  name: string;
  /** enum class: its names need State:: in front, and it is not a number by itself. */
  scoped: boolean;
  bits: number;
  signed: boolean;
  items: Map<string, number>;
}

export interface FieldInfo {
  name: string;
  /** Its name in the generated code. */
  js: string;
  t: CT;
  isConst: boolean;
  priv: boolean;
  /** Value it starts with: int x = 5; */
  init?: Expr;
  /** Byte where it starts. */
  at: number;
  line: number;
}

/** A struct or class of the sketch. */
export interface StructInfo {
  name: string;
  kind: 'struct' | 'class';
  /** Part of the names of its functions in the generated code. */
  id: string;
  fields: FieldInfo[];
  /** Nothing of the sketch has to run to make one: no constructor and no starting values. */
  plain: boolean;
  size: number;
  align: number;
  /** False while only announced, or while its own parts are being read. */
  ready: boolean;
}

export const INT = (bits: number, signed = true): CT => ({ k: 'int', bits, signed });
export const FLOAT: CT = { k: 'float', bits: 32 };
export const BOOL: CT = { k: 'bool' };
export const CHAR: CT = { k: 'char' };
export const STR: CT = { k: 'str' };
export const VOID: CT = { k: 'void' };
export const NULL: CT = { k: 'null' };
export const BYTE: CT = INT(8, false);
export const pointer = (to: CT, isConst = false): CT & { k: 'ptr' } => ({ k: 'ptr', to, isConst });
/** Text in the program: const char*. */
export const TEXT = pointer(CHAR, true);

/** A number, or something C++ uses as one. */
export const isNum = (t: CT) => t.k === 'int' || t.k === 'float' || t.k === 'bool' || t.k === 'char' || (t.k === 'enum' && !t.e.scoped);
/** Text made of single characters: char name[10], const char* p. */
export const isChars = (t: CT) => (t.k === 'ptr' && t.to.k === 'char') || (t.k === 'arr' && t.of.k === 'char');
export const isText = (t: CT) => t.k === 'str' || isChars(t);

export function same(a: CT, b: CT): boolean {
  if (a.k === 'int' && b.k === 'int') return a.bits === b.bits && a.signed === b.signed;
  if (a.k === 'float' && b.k === 'float') return a.bits === b.bits;
  if (a.k === 'enum' && b.k === 'enum') return a.e === b.e;
  if (a.k === 'struct' && b.k === 'struct') return a.s === b.s;
  if (a.k === 'obj' && b.k === 'obj') return a.cls === b.cls;
  if (a.k === 'arr' && b.k === 'arr') return a.len === b.len && same(a.of, b.of);
  if (a.k === 'ptr' && b.k === 'ptr') return same(a.to, b.to);
  if (a.k === 'fn' && b.k === 'fn') return same(a.ret, b.ret) && a.params.length === b.params.length && a.params.every((p, i) => same(p, b.params[i]));
  return a.k === b.k;
}

/** How the board keeps values in memory. */
export interface MemoryModel {
  /** 8-bit boards put everything side by side; the others leave gaps so that numbers start at round addresses. */
  avr: boolean;
  intBits: number;
  /** ARM compilers use the smallest number that fits for an enum. */
  shortEnums: boolean;
  /** Size of a String object (its text is kept somewhere else). */
  stringBytes: number;
}

export function sizeOf(t: CT, m: MemoryModel): number {
  switch (t.k) {
    case 'int':
    case 'float':
      return t.bits / 8;
    case 'enum':
      return t.e.bits / 8;
    case 'bool':
    case 'char':
    case 'void':
      return 1;
    case 'str':
      return m.stringBytes;
    case 'arr':
      return t.len * sizeOf(t.of, m);
    case 'struct':
      return t.s.size;
    case 'obj':
      return 2;
    default:
      return m.avr ? 2 : 4;
  }
}

export function alignOf(t: CT, m: MemoryModel): number {
  if (m.avr) return 1;
  if (t.k === 'arr') return alignOf(t.of, m);
  if (t.k === 'struct') return t.s.align;
  if (t.k === 'str') return 4;
  return sizeOf(t, m);
}

/** Gives every part of a struct its place, and works out the size of the whole. */
export function layOut(s: StructInfo, m: MemoryModel, packed: boolean) {
  let at = 0;
  for (const f of s.fields) {
    const align = packed ? 1 : alignOf(f.t, m);
    at = Math.ceil(at / align) * align;
    f.at = at;
    at += sizeOf(f.t, m);
    s.align = Math.max(s.align, align);
  }
  s.size = Math.max(1, Math.ceil(at / s.align) * s.align);
}

/** A type in words, for messages. */
export function say(t: CT): string {
  switch (t.k) {
    case 'int':
    case 'float':
    case 'bool':
    case 'char':
      return 'a number';
    case 'str':
      return 'text (a String)';
    case 'void':
      return 'nothing (void)';
    case 'enum':
      return t.e.name ? `a ${t.e.name}` : 'a number';
    case 'struct':
      return `a ${t.s.name || 'struct'}`;
    case 'obj':
      return `a ${t.cls}`;
    case 'arr':
      return t.of.k === 'char' ? 'text (a char array)' : 'an array';
    case 'ptr':
      return t.to.k === 'char' ? 'text (a char pointer)' : 'a pointer';
    case 'fn':
      return 'a function';
    case 'null':
      return 'a null pointer';
  }
}
