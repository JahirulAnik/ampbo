// The VS Code extension: the guide for Claude and ChatGPT, the check they run, the small changes written into the file, and its colours.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { boards } from '../src/data';
import { EXAMPLES } from '../src/circuit/examples';
import { LIBRARY } from '../src/circuit/library';
import { projectFileText, readProjectText } from '../src/circuit/projectFile';
import { whatChanged } from '../src/host';
import { keepCursor } from '../src/ui/bench/CodeEditor';
import { checkText, report } from '../vscode/check';
import { addGuide, guideFiles, guideIsOld, removeGuide, skillText } from '../vscode/guide';
import { followVsCode } from '../vscode/page/theme';

const color = vi.hoisted(() => ({ kind: 1 }));
vi.mock('vscode', () => ({
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  Uri: { joinPath: (dir: string, file: string) => `${dir}/${file}` },
  window: { activeColorTheme: color },
}));
const { changedPart, pageHtml } = await import('../vscode/extension');

const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
const traffic = EXAMPLES.find((e) => e.id === 'traffic')!.build(uno);
const temp = mkdtempSync(join(tmpdir(), 'ampbo-test-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

describe('the guide for Claude and ChatGPT', () => {
  it('shows a project that really works', () => {
    const json = skillText('check').match(/```json\n([\s\S]*?)```/)![1];
    const r = checkText(json);
    expect(r.notes).toEqual([]);
    expect(r.test!.changes.join()).toContain('LED1 brightness changed');
  });

  it('has the header a skill needs', () => {
    const [, head] = skillText('"C:/a b/check.cmd"').split('---\n');
    expect(head).toMatch(/^name: ampbo\ndescription: .+\n$/);
    // the limits of the skill format
    expect(head.match(/description: (.*)/)![1].length).toBeLessThan(1024);
    expect(head.match(/description: (.*)/)![1]).not.toMatch(/: |[<>]/);
  });

  it('names every part, and every board with its pins', () => {
    const files = guideFiles('check');
    for (const d of LIBRARY) expect(files['parts.md']).toContain(`${d.type}: `);
    for (const b of boards) for (const p of b.pins) expect(files[`boards/${b.id}.md`]).toContain(p.id);
    // an assistant reads them whole: they must stay small
    for (const [name, text] of Object.entries(files)) expect(text.length, name).toBeLessThan(45_000);
  });

  it('is written, renewed and removed, and never touches a skill that is not ours', () => {
    const homes = [join(temp, 'claude', 'skills'), join(temp, 'agents', 'skills')];
    const checkFile = join(temp, 'check.cjs');
    writeFileSync(checkFile, '// check');
    mkdirSync(join(homes[1], 'ampbo'), { recursive: true });
    writeFileSync(join(homes[1], 'ampbo', 'SKILL.md'), 'mine');
    const o = { homes, checkFile, exe: 'C:\\VS Code\\Code.exe', version: '1.0.0', windows: true };
    expect(addGuide(o)).toEqual([join(homes[0], 'ampbo')]);
    expect(readFileSync(join(homes[1], 'ampbo', 'SKILL.md'), 'utf8')).toBe('mine');
    const skill = readFileSync(join(homes[0], 'ampbo', 'SKILL.md'), 'utf8');
    expect(skill).toContain(`"${join(homes[0], 'ampbo', 'check.cmd').replace(/\\/g, '/')}" "path/to`);
    expect(readFileSync(join(homes[0], 'ampbo', 'check.cmd'), 'utf8')).toContain('"C:\\VS Code\\Code.exe" "%~dp0check.cjs" %*');
    expect(guideIsOld(o)).toBe(false);
    expect(guideIsOld({ ...o, version: '1.0.1' })).toBe(true);
    expect(removeGuide(homes)).toEqual([join(homes[0], 'ampbo')]);
    expect(existsSync(join(homes[0], 'ampbo'))).toBe(false);
    expect(existsSync(join(homes[1], 'ampbo', 'SKILL.md'))).toBe(true);
    expect(guideIsOld({ ...o, version: '1.0.1' })).toBe(false);
  });

  it('takes the place of the guide from before the app was renamed', () => {
    const homes = [join(temp, 'old', 'claude'), join(temp, 'old', 'agents')];
    const checkFile = join(temp, 'check.cjs');
    writeFileSync(checkFile, '// check');
    for (const h of homes) mkdirSync(join(h, 'diodebench', 'boards'), { recursive: true });
    writeFileSync(join(homes[0], 'diodebench', 'made-by-diodebench.txt'), '0.1.0');
    writeFileSync(join(homes[1], 'diodebench', 'SKILL.md'), 'mine');
    expect(addGuide({ homes, checkFile, exe: 'code', version: '1.0.0', windows: true })).toEqual(homes.map((h) => join(h, 'ampbo')));
    expect(existsSync(join(homes[0], 'diodebench'))).toBe(false);
    expect(readFileSync(join(homes[1], 'diodebench', 'SKILL.md'), 'utf8')).toBe('mine');
  });
});

describe('the check', () => {
  it('finds nothing in the examples that a learner opens first', () => {
    for (const e of EXAMPLES) {
      const text = projectFileText(e.build(uno));
      const { notes } = checkText(text, 1);
      expect(notes.filter((n) => n.severity === 'error'), e.id).toEqual([]);
    }
  });

  it('says the line of a mistake in the circuit and in the code', () => {
    const text = projectFileText({ ...traffic, code: traffic.code.replace('pinMode(RED, OUTPUT);', 'pinMode(RED, OUTPUT)') });
    const line = text.split('\n').findIndex((l) => l.includes('pinMode(RED, OUTPUT)')) + 1;
    const r = checkText(text);
    expect(r.notes.some((n) => n.severity === 'error')).toBe(true);
    const named = [...report(text, r).matchAll(/- line (\d+): error/g)].map((m) => Number(m[1]));
    expect(named.some((n) => Math.abs(n - line) <= 1), `${named} near ${line}`).toBe(true);

    // an LED without a resistor: the note stands on the LED
    const bare = JSON.stringify({ boardId: uno.id, parts: [{ id: 'LED1', type: 'led' }], wires: [{ a: 'D9', b: 'LED1.a' }, { a: 'LED1.k', b: 'GND1' }], code: ['void setup() {', '  pinMode(9, OUTPUT);', '  digitalWrite(9, HIGH);', '}', 'void loop() {', '}'] }, null, 1);
    const b = checkText(bare);
    expect(b.notes.length).toBeGreaterThan(0);
    expect(b.notes.some((n) => bare.slice(n.from, n.to).includes('LED1'))).toBe(true);
  });

  it('answers for a file that cannot be opened', () => {
    expect(report('{', checkText('{'))).toMatch(/^The file cannot be opened\.\n1 problem found\. Fix it and check again:\n- line 1: error: /);
  });
});

describe('changes in the file', () => {
  const apply = (a: string, b: string) => {
    const [start, endA, endB] = changedPart(a, b);
    return { text: a.slice(0, start) + b.slice(start, endB) + a.slice(endA), size: endB - start, start, endA };
  };
  it('writes only the lines that are different', () => {
    const a = projectFileText(traffic);
    const b = projectFileText({ ...traffic, parts: traffic.parts.map((p, i) => (i === 1 ? { ...p, x: 999 } : p)) });
    const r = apply(a, b);
    expect(r.text).toBe(b);
    expect(b.slice(r.start, r.start + r.size).split('\n').filter(Boolean)).toHaveLength(1);
  });
  it('is right for any two texts', () => {
    const some = ['', '\n', 'a', 'a\n', 'a\nb', 'a\nb\n', 'a\na\na\n', 'a\na\n', 'b\na\nb\na\n', '\n\n\n', 'x\na\nb\n', 'a\r\nb\r\n', 'a\r\nc\r\nb\r\n'];
    for (const a of some) for (const b of some) expect(apply(a, b).text, JSON.stringify([a, b])).toBe(b);
    const { project } = readProjectText(projectFileText(traffic));
    expect(whatChanged(traffic, project!)).toBe('');
  });
  it('keeps the text cursor at its place when the code changes around it', () => {
    const at = (before: string, after: string) => {
      const n = keepCursor(before.replace('|', ''), after, before.indexOf('|'));
      return `${after.slice(0, n)}|${after.slice(n)}`;
    };
    expect(at('abc|def', 'abcdefX')).toBe('abc|defX');
    expect(at('abc|def', 'Xabcdef')).toBe('Xabc|def');
    expect(at('one two| 3', 'one 3')).toBe('one |3');
    expect(at('abc|', 'abc')).toBe('abc|');
    expect(at('a|', '')).toBe('|');
    expect(at('x = 1|00;', 'x = 25;')).toBe('x = 2|5;');
  });
  it('tells in words what an assistant changed', () => {
    const next = { ...traffic, code: 'x', parts: [...traffic.parts.slice(1), { id: 'BUZ1', type: 'buzzer', x: 0, y: 0, rot: 0 as const, props: {} }], wires: [...traffic.wires.filter((w) => !JSON.stringify(w).includes('LED1')), { id: 'n1', a: { part: 'BUZ1', term: 'n' }, b: { pin: 'GND1' }, color: '#212121' }] };
    expect(whatChanged(traffic, next)).toBe('added BUZ1, removed LED1, 1 new wire, 2 wires removed, new code');
    expect(whatChanged(traffic, { ...traffic, updated: 5 })).toBe('');
  });
});

describe('the colours of VS Code', () => {
  /** What the extension gets from VS Code, what VS Code writes on the page, and how the Workbench should look. */
  const THEMES = [
    [1, 'vscode-light', 'light'],
    [2, 'vscode-dark', 'dark'],
    [3, 'vscode-high-contrast', 'dark'],
    [4, 'vscode-high-contrast-light', 'light'],
  ] as const;
  afterEach(() => vi.unstubAllGlobals());

  it('are there from the first picture on', () => {
    const web = { cspSource: 'own', asWebviewUri: (u: unknown) => u } as never;
    for (const [kind, name, look] of THEMES) {
      color.kind = kind;
      expect(pageHtml(web, 'page' as never), name).toContain(`<html lang="en" data-theme="${look}">`);
    }
  });

  it('change when the user picks another theme', () => {
    const html = { dataset: {} as { theme?: string } };
    const body = { dataset: {} as { vscodeThemeKind?: string } };
    let tell = () => undefined as void;
    let watched: unknown;
    vi.stubGlobal('document', { documentElement: html, body });
    vi.stubGlobal('MutationObserver', class {
      constructor(fn: () => void) {
        tell = fn;
      }
      observe(...on: unknown[]) {
        watched = on;
      }
    });
    body.dataset.vscodeThemeKind = 'vscode-dark';
    followVsCode();
    expect(html.dataset.theme).toBe('dark');
    expect(watched).toEqual([body, { attributes: true, attributeFilter: ['data-vscode-theme-kind'] }]);
    for (const [, name, look] of [...THEMES, ...THEMES].reverse()) {
      body.dataset.vscodeThemeKind = name;
      tell();
      expect(html.dataset.theme, name).toBe(look);
    }
  });
});

// the built programs, when they are there (npm run build:vscode)
const built = 'release/vscode/check.cjs';
describe.skipIf(!existsSync(built))('the built check', () => {
  it('runs as a program, with a file or as JSON', () => {
    const file = join(temp, 'my traffic light.ampbo');
    writeFileSync(file, projectFileText(traffic));
    expect(execFileSync(process.execPath, [built, file], { encoding: 'utf8' })).toContain('No problems found.');
    expect(spawnSync(process.execPath, [built, join(temp, 'no.ampbo')], { encoding: 'utf8' })).toMatchObject({ status: 2 });
    const r = spawnSync(process.execPath, [built, '--json'], { encoding: 'utf8', input: '{"boardId":"x"}' });
    expect(JSON.parse(r.stdout)[0].message).toContain('arduino-uno-r3');
  });
});
