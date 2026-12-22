// Runs a sketch on a virtual board in step with real time.
import type { Board, Connection, PlacedPart } from '../engine';
import { compileSketch } from './compile';
import { SimError } from './lexer';
import { simProfile } from './profile';
import { Runtime, SimRuntimeError } from './runtime';

export { SimError } from './lexer';
export { simProfile, type SimProfile } from './profile';
export { Runtime, type Note } from './runtime';

export type SimStatus = 'running' | 'paused' | 'error' | 'done';

/** Time a slice of busy work (a loop with no delay) costs on the virtual clock, at most: it never goes past the end of a step. */
const BUSY_SLICE_MS = 1;
/** Slices of work an interrupt function may take before it counts as never ending. */
const IRQ_SLICES = 500;
/** Time a busy computer may lose for a moment and still catch up. When it is always too slow, the clock runs slower instead. */
const CATCH_UP_MS = 100;

export class Simulation {
  rt: Runtime;
  status: SimStatus = 'running';
  error: { line: number; message: string } | null = null;
  private gen: Generator<number, void, unknown>;
  private waitUntil = 0;
  /** Time the clock is behind the real one (the computer was busy), or before it when negative (an interrupt function that waits). */
  private behind = 0;

  /** Compiles the sketch. Throws SimError (with a line number) when it cannot run. */
  constructor(src: string, board: Board, parts: PlacedPart[], wiring: Connection[]) {
    if (board.language === 'python') throw new SimError(`The simulator runs Arduino sketches. The ${board.name} is programmed in Python, which is not simulated yet.`, 1);
    const profile = simProfile(board);
    const compiled = compileSketch(src, profile);
    this.rt = new Runtime(profile, parts, wiring);
    this.rt.notes.push(...compiled.notes);
    this.gen = compiled.main(this.rt);
  }

  /** Stops the sketch with a message. */
  private stopWith(e: unknown) {
    this.status = 'error';
    const line = e instanceof SimRuntimeError || e instanceof SimError ? e.line : this.rt.line;
    const message = e instanceof Error ? (e instanceof RangeError ? 'The sketch ran out of memory (too much recursion?).' : e.message) : String(e);
    this.error = { line, message };
  }

  /** Runs the functions of attachInterrupt() whose pin changed, before the sketch goes on. */
  private interrupts() {
    const { rt } = this;
    const { line, ops } = rt;
    for (const q of rt.irq.take()) {
      rt.irq.running = q;
      try {
        const gen = q.run();
        let slices = 0;
        for (let r = gen.next(); !r.done; r = gen.next()) {
          if (r.value > 0) rt.now += r.value;
          else {
            rt.ops = 0;
            if (++slices > IRQ_SLICES) rt.fail(`${q.name}() never ends. It is an interrupt function: nothing else can run until it is done.`);
          }
        }
      } catch (e) {
        this.stopWith(e);
        return;
      } finally {
        rt.irq.running = null;
      }
    }
    rt.line = line;
    rt.ops = ops;
  }

  /** Runs the sketch for `ms` of virtual time, spending at most `budgetMs` of real time. */
  advance(ms: number, budgetMs = 12): void {
    if (this.status !== 'running') return;
    const target = this.rt.now + ms + this.behind;
    if (target > this.rt.now) this.go(target, budgetMs);
    this.behind = Math.min(CATCH_UP_MS, target - this.rt.now);
    this.rt.pause();
  }

  /** Runs until the virtual clock shows `target`. */
  private go(target: number, budgetMs: number) {
    const rt = this.rt;
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    // the circuit was just worked out: which pins with an interrupt changed?
    if (rt.irq.used) rt.irq.look();
    for (;;) {
      if (rt.irq.used) {
        this.interrupts();
        if (this.status !== 'running') return;
      }
      if (this.waitUntil > rt.now) {
        if (this.waitUntil > target) {
          rt.now = Math.max(rt.now, target);
          rt.update();
          return;
        }
        rt.now = this.waitUntil;
        rt.update();
      }
      if (clock() - start > budgetMs) return;
      let r: IteratorResult<number, void>;
      try {
        r = this.gen.next();
      } catch (e) {
        this.stopWith(e);
        return;
      }
      if (r.done) {
        this.status = 'done';
        return;
      }
      if (r.value > 0) this.waitUntil = rt.now + r.value;
      else {
        rt.ops = 0;
        rt.now = Math.max(rt.now, Math.min(target, rt.now + BUSY_SLICE_MS));
        rt.update();
      }
      if (rt.now >= target) return;
    }
  }

  /** Runs straight through `ms` of virtual time (for tests). */
  runFor(ms: number): void {
    const end = this.rt.now + ms;
    while (this.rt.now < end && this.status === 'running') this.advance(Math.min(5, end - this.rt.now), 1000);
  }
}
