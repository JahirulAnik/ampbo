// Describes a project in plain words: the board, the parts, what is connected to what, the code and what the
// simulator saw. Used by "Ask AI" (text the user pastes into Claude or ChatGPT) and by the Claude connector.
import type { Board } from '../engine';
import { withBreadboards } from './breadboard';
import type { CircuitFinding } from './checks';
import { compDef, ohms } from './library';
import { refKey, type StudioPart, type StudioProject, type TermRef } from './project';
import type { PartResult, SolveResult } from './solver';

export interface DescribeOptions {
  /** Solved circuit (readings of every part). */
  result?: SolveResult | null;
  /** True when the readings were taken while the code was running. */
  running?: boolean;
  findings?: CircuitFinding[];
  /** What the sketch printed on the serial monitor. */
  serial?: string;
  /** A code error (compile or run). */
  error?: { line?: number; message: string } | null;
  burnt?: Set<string>;
  includeCode?: boolean;
}

/** "220 Ω", "red", "50%": a part's settings in words. */
function settings(p: StudioPart): string {
  const def = compDef(p.type);
  return def.props
    .map((d) => {
      const v = p.props[d.key] ?? d.value;
      if (d.key === 'ohms') return ohms(Number(v));
      if (d.choices) return `${d.label.toLowerCase()}: ${d.choices.find((c) => String(c.value) === String(v))?.label ?? v}`;
      if (d.kind === 'slider' && d.max === 1) return `${d.label.toLowerCase()}: ${Math.round(Number(v) * 100)}%`;
      return `${d.label.toLowerCase()}: ${v}${d.unit ? ` ${d.unit}` : ''}`;
    })
    .join(', ');
}

const mA = (a: number) => `${(Math.abs(a) * 1000).toFixed(Math.abs(a) < 0.01 ? 1 : 0)} mA`;

/** A part's live readings in words. */
function readings(r: PartResult | undefined): string {
  if (!r) return '';
  const out: string[] = [];
  if (r.brightness !== undefined) out.push(`brightness ${Math.round(r.brightness * 100)}%`);
  if (r.rgb) out.push(`red ${Math.round(r.rgb[0] * 100)}%, green ${Math.round(r.rgb[1] * 100)}%, blue ${Math.round(r.rgb[2] * 100)}%`);
  if (r.i !== undefined && Math.abs(r.i) > 1e-6) out.push(`current ${mA(r.i)}`);
  if (r.v !== undefined && Math.abs(r.v) > 0.005) out.push(`${r.v.toFixed(2)} V across it`);
  if (r.on !== undefined) out.push(r.on ? 'on' : 'off');
  if (r.powered !== undefined) out.push(r.powered ? 'powered' : 'not powered');
  if (r.speed !== undefined) out.push(`speed ${Math.round(r.speed * 100)}%`);
  if (r.region) out.push(`transistor ${r.region}`);
  if (r.overcurrent) out.push('TOO MUCH CURRENT');
  return out.join(', ');
}

/** Name of one end of a wire: "pin D9" or "LED1 Anode (+, long leg)". */
export function termName(project: StudioProject, r: TermRef): string {
  if ('pin' in r) return `pin ${r.pin}`;
  const part = project.parts.find((p) => p.id === r.part);
  if (part?.type === 'breadboard') return `${r.part} hole ${r.term}`;
  return `${r.part} ${(part && compDef(part.type).terminals.find((t) => t.id === r.term)?.label) ?? r.term}`;
}

/** Groups of things joined together (each group is one electrical connection), breadboard strips included. */
export function connectionGroups(project: StudioProject): { members: string[]; unconnected: string[] } {
  const up = new Map<string, string>();
  const find = (a: string): string => {
    while (up.has(a) && up.get(a) !== a) a = up.get(a)!;
    return a;
  };
  const refs = new Map<string, TermRef>();
  for (const w of withBreadboards(project).wires) {
    refs.set(refKey(w.a), w.a);
    refs.set(refKey(w.b), w.b);
    const a = find(refKey(w.a));
    const b = find(refKey(w.b));
    if (a !== b) up.set(a, b);
  }
  const isHole = (r: TermRef) => 'part' in r && project.parts.find((p) => p.id === r.part)?.type === 'breadboard';
  const groups = new Map<string, string[]>();
  for (const [k, r] of refs) {
    if (isHole(r)) continue;
    const root = find(k);
    (groups.get(root) ?? groups.set(root, []).get(root)!).push(termName(project, r));
  }
  const joined = new Set([...refs.keys()]);
  const unconnected: string[] = [];
  for (const p of project.parts) {
    if (p.type === 'breadboard') continue;
    for (const t of compDef(p.type).terminals) if (!joined.has(`${p.id}.${t.id}`)) unconnected.push(`${p.id} ${t.label}`);
  }
  return { members: [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => Number(b.startsWith('pin ')) - Number(a.startsWith('pin ')) || a.localeCompare(b)).join(' + ')), unconnected };
}

/** The whole project in plain words (Markdown). */
export function describeProject(project: StudioProject, board: Board, o: DescribeOptions = {}): string {
  const lines: string[] = [];
  lines.push(`Board: ${board.name} (${board.logicVoltage} V logic)`);
  lines.push('');
  const parts = project.parts.filter((p) => p.type !== 'breadboard');
  const bbs = project.parts.filter((p) => p.type === 'breadboard');
  lines.push('Parts:');
  if (!parts.length) lines.push('- (no parts yet, only the board)');
  for (const p of parts) {
    const s = settings(p);
    const r = o.result ? readings(o.result.parts[p.id]) : '';
    const burnt = o.burnt?.has(p.id) ? ' — BURNT OUT' : '';
    lines.push(`- ${p.id}: ${compDef(p.type).name}${s ? ` (${s})` : ''}${r ? ` → ${r}` : ''}${burnt}`);
  }
  if (bbs.length) lines.push(`- ${bbs.map((b) => b.id).join(', ')}: breadboard (holes in the same column half, and each side rail, are joined inside)`);
  lines.push('');
  const g = connectionGroups(project);
  lines.push('Connections (each line is one group of things joined together by wires or breadboard strips):');
  if (!g.members.length) lines.push('- (nothing is connected yet)');
  for (const m of g.members) lines.push(`- ${m}`);
  if (g.unconnected.length) lines.push(`Not connected to anything: ${g.unconnected.join(', ')}`);
  if (o.includeCode !== false) {
    lines.push('');
    lines.push('Code:');
    lines.push('```cpp');
    lines.push(project.code.trimEnd());
    lines.push('```');
  }
  if (o.error) {
    lines.push('');
    lines.push(`Code error${o.error.line ? ` on line ${o.error.line}` : ''}: ${o.error.message}`);
  }
  const issues = (o.findings ?? []).filter((f) => f.severity !== 'info');
  if (o.result || issues.length) {
    lines.push('');
    lines.push(o.running ? 'The simulator was running the code when this was written.' : 'The simulator was not running the code (board unpowered; batteries still work).');
  }
  if (issues.length) {
    lines.push('Problems the simulator found:');
    for (const f of issues) lines.push(`- ${f.severity === 'error' ? 'Error' : 'Warning'}: ${f.message}`);
  }
  const serial = (o.serial ?? '').trim();
  if (serial) {
    lines.push('');
    lines.push('Serial monitor output (last lines):');
    lines.push('```');
    lines.push(serial.split('\n').slice(-20).join('\n'));
    lines.push('```');
  }
  return lines.join('\n');
}

/** Text to paste into Claude or ChatGPT: a short intro, the question, then the project. */
export function aiQuestion(project: StudioProject, board: Board, question: string, o: DescribeOptions = {}): string {
  return [
    `I'm learning electronics with Diodebench, a simulator for Arduino-style boards. My project is called "${project.name}".`,
    '',
    `My question: ${question.trim() || 'Please look at my project and tell me if anything is wrong.'}`,
    '',
    'Please answer in simple words for a beginner. If you change the code, show the whole new code. If I should change the wiring, say exactly which part leg goes to which pin.',
    '',
    '--- My project ---',
    describeProject(project, board, o),
  ].join('\n');
}
