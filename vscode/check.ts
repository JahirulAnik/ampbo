// Checks a project file: reads it, runs it for a few seconds in the simulator and lists every problem with its line.
// Claude and ChatGPT run it from their guide:   check.cmd "path/to/project.diodebench"
// The extension runs it for the Problems list:  check.cjs --json   (the text comes in, the notes go out)
import { readFileSync } from 'node:fs';
import { boards } from '../src/data';
import { readProjectText, type FileNote } from '../src/circuit/projectFile';
import { testProject, type TestRun } from '../src/circuit/testRun';

export interface CheckResult {
  notes: FileNote[];
  test?: TestRun;
  title?: string;
}

export function checkText(text: string, seconds = 3): CheckResult {
  const { project, notes, find } = readProjectText(text);
  const board = project && boards.find((b) => b.id === project.boardId);
  if (!project || !board) return { notes };
  const test = testProject(project, board, seconds, false);
  const all = [...notes];
  const add = (severity: FileNote['severity'], message: string, at: Parameters<typeof find>[0]) => {
    const { from, to } = find(at);
    all.push({ severity, message, from, to });
  };
  if (test.error) add('error', `The code: ${test.error.message}`, { line: test.error.line || 1 });
  for (const f of test.findings) if (f.severity !== 'info') add(f.severity, f.message, { part: f.part, pin: f.pin });
  for (const id of test.burnt) if (!test.findings.some((f) => f.part === id && f.severity === 'error')) add('error', `${id} burnt out.`, { part: id });
  return { notes: all, test, title: `"${project.name}" on the ${board.name}` };
}

/** The result as text, for an AI assistant. */
export function report(text: string, r: CheckResult, seconds = 3): string {
  const line = (at: number) => text.slice(0, at).split('\n').length;
  return [
    r.title ? `${r.title}.` : 'The file cannot be opened.',
    r.notes.length ? `${r.notes.length} problem${r.notes.length === 1 ? '' : 's'} found. Fix ${r.notes.length === 1 ? 'it' : 'them'} and check again:` : `Ran for ${seconds} s in the simulator. No problems found.`,
    ...r.notes.map((n) => `- line ${line(n.from)}: ${n.severity}: ${n.message}`),
    ...(r.test?.changes.length ? [`What changed while it ran: ${r.test.changes.join('; ')}.`] : []),
    ...(r.test ? ['', r.test.description] : []),
  ].join('\n');
}

function main(args: string[]) {
  if (args.includes('--json')) {
    process.stdout.write(JSON.stringify(checkText(readFileSync(0, 'utf8')).notes));
    return;
  }
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) {
    console.log('Usage: check "path/to/project.diodebench"');
    process.exitCode = 2;
    return;
  }
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    console.log(`There is no file ${file}.`);
    process.exitCode = 2;
    return;
  }
  const r = checkText(text);
  console.log(report(text, r));
  if (r.notes.length) process.exitCode = 1;
}

// run as a program (not when a test imports it)
if (process.argv[1] && /check\.cjs$/.test(process.argv[1])) main(process.argv.slice(2));
