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

/** Time a slice of busy work (a loop with no delay) costs on the virtual clock. */
const BUSY_SLICE_MS = 10;

export class Simulation {
  rt: Runtime;
  status: SimStatus = 'running';
  error: { line: number; message: string } | null = null;
  private gen: Generator<number, void, unknown>;
  private waitUntil = 0;

  /** Compiles the sketch. Throws SimError (with a line number) when it cannot run. */
  constructor(src: string, board: Board, parts: PlacedPart[], wiring: Connection[]) {
    if (board.language === 'python') throw new SimError(`The simulator runs Arduino sketches. The ${board.name} is programmed in Python, which is not simulated yet.`, 1);
    const profile = simProfile(board);
    const compiled = compileSketch(src, profile);
    this.rt = new Runtime(profile, parts, wiring);
    this.gen = compiled.main(this.rt);
  }

  /** Runs the sketch for `ms` of virtual time, spending at most `budgetMs` of real time. */
  advance(ms: number, budgetMs = 12): void {
    if (this.status !== 'running') return;
    const rt = this.rt;
    const target = rt.now + ms;
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    for (;;) {
      if (this.waitUntil > rt.now) {
        if (this.waitUntil > target) {
          rt.now = target;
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
        this.status = 'error';
        const line = e instanceof SimRuntimeError || e instanceof SimError ? e.line : rt.line;
        const message = e instanceof Error ? (e instanceof RangeError ? 'The sketch ran out of memory (too much recursion?).' : e.message) : String(e);
        this.error = { line, message };
        return;
      }
      if (r.done) {
        this.status = 'done';
        return;
      }
      if (r.value > 0) this.waitUntil = rt.now + r.value;
      else {
        rt.ops = 0;
        rt.now += BUSY_SLICE_MS;
        rt.update();
      }
      if (rt.now >= target && this.waitUntil <= rt.now) return;
    }
  }

  /** Runs straight through `ms` of virtual time (for tests). */
  runFor(ms: number): void {
    const end = this.rt.now + ms;
    while (this.rt.now < end && this.status === 'running') this.advance(Math.min(5, end - this.rt.now), 1000);
  }
}
