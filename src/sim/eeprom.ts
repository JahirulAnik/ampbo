// The EEPROM: a small memory that keeps its values when the board is switched off.
import type { Board } from '../engine';
import { fromBytes, toBytes, type Desc } from './memory';
import type { Runtime } from './runtime';

/** Where the values stay between two runs of the sketch. */
export interface EepromStore {
  load(): Uint8Array | null;
  save(bytes: Uint8Array): void;
}

/** Keeps the values as long as the page is open. */
export function memoryStore(): EepromStore {
  let kept: Uint8Array | null = null;
  return { load: () => kept, save: (bytes) => (kept = bytes.slice()) };
}

interface Kind {
  size: number;
  /** Boards without a real EEPROM use a piece of their flash memory: begin(size) first, commit() to keep the changes. */
  begin: boolean;
}

export function eepromKind(board: Board): Kind {
  const { mcu } = board;
  if (/^ATmega2560/i.test(mcu)) return { size: 4096, begin: false };
  if (/^ATmega/i.test(mcu)) return { size: 1024, begin: false };
  if (/^RA4M1/i.test(mcu)) return { size: 8192, begin: false };
  if (/^STM32F4/i.test(mcu)) return { size: 16384, begin: false };
  if (/^STM32/i.test(mcu)) return { size: 1024, begin: false };
  return { size: 4096, begin: true };
}

/** Time to write one byte on an Uno, Nano or Mega. */
const WRITE_MS = 3.3;
/** Writes to one address in one run after which a hint comes: an address lasts about 100,000 writes. */
const MANY_WRITES = 1000;
/** Time a sketch gets to call commit() before a hint comes. */
const COMMIT_MS = 5000;

export class Eeprom {
  private kind: Kind;
  /** What the sketch sees. */
  private data: Uint8Array;
  private open: boolean;
  /** Sketch time of the first change that commit() has not kept yet, or null. */
  private changed: number | null = null;
  /** A real EEPROM holds new values that are not in the store yet. */
  private fresh = false;
  private writes = new Map<number, number>();

  constructor(
    private rt: Runtime,
    private store: EepromStore,
  ) {
    this.kind = eepromKind(rt.profile.board);
    this.open = !this.kind.begin;
    this.data = this.stored(this.open ? this.kind.size : 0);
  }

  /** The kept values. An address nobody wrote to holds 255. */
  private stored(size: number): Uint8Array {
    const all = new Uint8Array(size).fill(255);
    const kept = this.store.load();
    if (kept) all.set(kept.subarray(0, size));
    return all;
  }

  length(): number {
    return this.data.length;
  }

  begin(size?: number): number {
    const board = this.rt.profile.board.name;
    if (!this.kind.begin) {
      if (size !== undefined) this.rt.fail(`EEPROM.begin(${size}) is only for ESP32, ESP8266 and Pico boards. The ${board} has a real EEPROM: remove this line.`);
      return 0;
    }
    if (size === undefined || size < 1 || size > this.kind.size) this.rt.fail(`EEPROM.begin(size) needs a size from 1 to ${this.kind.size} on the ${board}, for example EEPROM.begin(512);`);
    this.data = this.stored(Math.trunc(size));
    this.open = true;
    return 1;
  }

  commit(): number {
    if (!this.kind.begin) this.rt.fail(`EEPROM.commit() is only for ESP32, ESP8266 and Pico boards. The ${this.rt.profile.board.name} keeps every value at once: remove this line.`);
    if (!this.open) return 0;
    if (this.changed !== null) this.keep();
    return 1;
  }

  end(): number {
    if (!this.kind.begin) return 0;
    const ok = this.commit();
    this.open = false;
    this.data = new Uint8Array(0);
    return ok;
  }

  private keep() {
    this.changed = null;
    this.fresh = false;
    let all = this.data;
    if (all.length < this.kind.size) {
      // begin(size) shows only the first part of the memory
      all = this.stored(this.kind.size);
      all.set(this.data);
    }
    this.store.save(all);
  }

  /** The address to use, or -1 when there is nothing to read or write. */
  private address(a: number, what: string): number {
    if (!this.open) {
      this.rt.note('eepbegin', `EEPROM.${what}() before EEPROM.begin(size): on the ${this.rt.profile.board.name} nothing is read or kept. Put EEPROM.begin(512); in setup().`);
      return -1;
    }
    const n = this.data.length;
    if (a >= 0 && a < n) return a;
    this.rt.note('eeprange', `The EEPROM address ${a} does not exist: ${this.kind.begin ? 'this EEPROM.begin() gives you' : `the ${this.rt.profile.board.name} has`} the addresses 0 to ${n - 1}.${this.rt.profile.avr ? ' A real board starts again at 0 there.' : ''}`);
    return this.rt.profile.avr ? ((a % n) + n) % n : -1;
  }

  read(a: number): number {
    const i = this.address(a, 'read');
    return i < 0 ? 0 : this.data[i];
  }

  *write(a: number, v: number): Generator<number, void, unknown> {
    const i = this.address(a, 'write');
    if (i < 0) return;
    const times = (this.writes.get(i) ?? 0) + 1;
    this.writes.set(i, times);
    if (times === MANY_WRITES && !this.kind.begin) this.rt.note('eepwear', `This sketch wrote ${MANY_WRITES} times to EEPROM address ${i}. An address lasts for about 100,000 writes, so write only when the value really changes.`);
    this.data[i] = v & 255;
    if (this.kind.begin) this.changed ??= this.rt.now;
    else this.fresh = true;
    if (this.rt.profile.avr) yield WRITE_MS;
  }

  *update(a: number, v: number): Generator<number, void, unknown> {
    const i = this.address(a, 'update');
    if (i >= 0 && this.data[i] !== (v & 255)) yield* this.write(i, v);
  }

  /** EEPROM.get(address, x): the value for x, read from as many bytes as its type has. */
  get(a: number, d: Desc, old: unknown): unknown {
    const bytes = new Uint8Array(d.n);
    for (let i = 0; i < d.n; i++) bytes[i] = this.read(a + i);
    return fromBytes(d, bytes, 0, old);
  }

  *put(a: number, d: Desc, v: unknown): Generator<number, void, unknown> {
    const bytes = new Uint8Array(d.n);
    toBytes(d, v, bytes);
    for (let i = 0; i < d.n; i++) yield* this.update(a + i, bytes[i]);
  }

  /** Called when the sketch pauses: a real EEPROM has kept its new values already, so they go to the store now, all at once. */
  pause() {
    if (this.fresh) this.keep();
  }

  /** Called as time passes: a change that is still not kept will be lost. */
  check() {
    if (this.changed === null || this.rt.now - this.changed < COMMIT_MS) return;
    this.rt.note('eepcommit', `The new values in the EEPROM are lost when the board restarts: on the ${this.rt.profile.board.name}, write EEPROM.commit(); after EEPROM.write() or EEPROM.put().`);
  }
}
