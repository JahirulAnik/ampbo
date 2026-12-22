// Tests a project: runs it for a few seconds of simulated time and tells what happened.
// Used by the Claude connector and by the check of the VS Code extension.
import type { Board } from '../engine';
import { checkCircuit, type CircuitFinding } from './checks';
import { describeProject } from './describe';
import { StudioEngine } from './engine';
import type { StudioProject } from './project';

export interface TestRun {
  /** The project and what the simulator saw, in words. */
  description: string;
  /** What changed while it ran, like "LED1 brightness changed between 0% and 72%". */
  changes: string[];
  /** Number of problems: findings that matter, a code error and burnt parts. */
  problems: number;
  /** The code does not compile, or it stopped. */
  error: { line: number; message: string } | null;
  findings: CircuitFinding[];
  burnt: string[];
}

export function testProject(project: StudioProject, board: Board, seconds = 3, includeCode = true): TestRun {
  const eng = new StudioEngine(project, board);
  let error = board.language === 'python' ? null : eng.start(project.code);
  const seen = new Map<string, { lo: number; hi: number; what: string }>();
  const note = (id: string, what: string, v: number) => {
    const s = seen.get(id) ?? { lo: v, hi: v, what };
    s.lo = Math.min(s.lo, v);
    s.hi = Math.max(s.hi, v);
    seen.set(id, s);
  };
  if (!error && eng.sim) {
    for (let t = 0; t < seconds * 1000; t += 20) {
      eng.step(20);
      for (const [id, r] of Object.entries(eng.result.parts)) {
        if (r.brightness !== undefined) note(id, 'brightness', r.brightness);
        if (r.on !== undefined) note(id, 'on', r.on ? 1 : 0);
        if (r.speed !== undefined) note(id, 'speed', r.speed);
      }
    }
    // the code can also stop while it runs
    error = eng.sim.error ?? null;
  }
  const findings = checkCircuit(project, board, eng.result, eng.burnt, Boolean(eng.sim));
  const changes = [...seen].filter(([, s]) => s.hi - s.lo > 0.05).map(([id, s]) => (s.what === 'on' ? `${id} switched on and off` : `${id} ${s.what} changed between ${Math.round(s.lo * 100)}% and ${Math.round(s.hi * 100)}%`));
  const description = describeProject(project, board, { result: eng.result, running: Boolean(eng.sim), findings, serial: eng.sim?.rt.serialOut ?? '', error, burnt: eng.burnt, includeCode });
  const problems = findings.filter((f) => f.severity !== 'info').length + (error ? 1 : 0) + eng.burnt.size;
  return { description, changes, problems, error, findings, burnt: [...eng.burnt] };
}
