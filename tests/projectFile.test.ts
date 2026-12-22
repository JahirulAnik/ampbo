// The .diodebench file: people, Claude and ChatGPT change it by hand, so it must be easy to read, forgiving, and exact about mistakes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { boards } from '../src/data';
import { EXAMPLES } from '../src/circuit/examples';
import { autoBreadboard } from '../src/circuit/autoBreadboard';
import { partBox, boxesTouch, boardZone, PART_3D } from '../src/circuit/arrange';
import { projectFileText, readProjectText } from '../src/circuit/projectFile';
import { testProject } from '../src/circuit/testRun';
import type { StudioProject } from '../src/circuit/project';

const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
const traffic = () => EXAMPLES.find((e) => e.id === 'traffic')!.build(uno);
/** The line (from 1) a note stands on. */
const lineOf = (text: string, at: number) => text.slice(0, at).split('\n').length;

describe('writing a project file', () => {
  it('gives back every example exactly, also on a breadboard', () => {
    for (const board of boards.filter((b) => b.language !== 'python').slice(0, 6))
      for (const e of EXAMPLES)
        for (const p of [e.build(board), autoBreadboard(e.build(board), board).project]) {
          const r = readProjectText(projectFileText(p));
          expect(r.notes, `${e.id} on ${board.id}`).toEqual([]);
          expect(r.project).toEqual(p);
        }
  });

  it('has one line per part, wire and line of code, and is plain JSON', () => {
    const p = traffic();
    const text = projectFileText(p);
    const lines = text.split('\n');
    for (const part of p.parts) expect(lines.filter((l) => l.includes(`"id": "${part.id}"`))).toHaveLength(1);
    expect(lines).toContain(`    ${JSON.stringify(p.code.split('\n')[0])},`);
    expect(JSON.parse(text).code.join('\n')).toBe(p.code);
    // only the changed line is different, so a change is easy to see
    const next = projectFileText({ ...p, parts: p.parts.map((x, i) => (i ? x : { ...x, x: x.x + 10 })) }).split('\n');
    expect(next.filter((l, i) => l !== lines[i])).toHaveLength(1);
  });

  it('keeps odd code: quotes, backslashes, tabs, empty and very old line ends', () => {
    for (const code of ['', '\n', 'Serial.println("a\\n\\"b\\"");\n\tx();', 'über 🚦 \u2028 end']) expect(readProjectText(projectFileText({ ...traffic(), code })).project!.code).toBe(code);
    expect(readProjectText(JSON.stringify({ ...traffic(), code: 'a\r\nb' })).project!.code).toBe('a\nb');
  });
});

describe('reading a project file', () => {
  it('opens what older versions saved', () => {
    const p = traffic();
    expect(readProjectText(JSON.stringify(p, null, 2)).project).toEqual(p);
    for (const old of JSON.parse(readFileSync('tests/fixtures-user-projects.json', 'utf8')) as StudioProject[]) {
      const r = readProjectText(JSON.stringify(old));
      expect(r.project?.parts.map((x) => x.id)).toEqual(old.parts.map((x) => x.id));
    }
  });

  it('fills in what an assistant leaves out: places, wire names, colours and settings', () => {
    const p = traffic();
    const file = JSON.parse(projectFileText(p));
    file.parts.push({ id: 'BUZ1', type: 'buzzer' }, { id: 'LED9', type: 'ledmod', props: { color: 'blue' } });
    file.wires.push({ a: { pin: 'd8' }, b: { part: 'BUZ1', term: 'p' } }, { a: 'BUZ1.n', b: 'GND1' });
    const { project, notes } = readProjectText(JSON.stringify(file));
    expect(notes).toEqual([]);
    const buz = project!.parts.find((x) => x.id === 'BUZ1')!;
    const led = project!.parts.find((x) => x.id === 'LED9')!;
    expect(led.props.color).toBe('blue');
    // the new parts lie free: not on the board, and not on another part, in the flat view and in 3D
    for (const scale of [1, PART_3D])
      for (const mine of [buz, led])
        for (const other of [...project!.parts.filter((x) => x !== mine).map((x) => partBox(x, scale)), ...boardZone(uno)]) expect(boxesTouch(partBox(mine, scale), other)).toBe(false);
    // the parts that were there did not move
    expect(project!.parts.slice(0, p.parts.length)).toEqual(p.parts);
    const [w1, w2] = project!.wires.slice(-2);
    expect(w1.a).toEqual({ pin: 'D8' });
    expect(w2).toMatchObject({ a: { part: 'BUZ1', term: 'n' }, b: { pin: 'GND1' }, color: '#212121' });
    expect(new Set(project!.wires.map((w) => w.id)).size).toBe(project!.wires.length);
    // the same file always gives the same places
    expect(readProjectText(JSON.stringify(file)).project!.parts).toEqual(project!.parts);
  });

  it('opens a small file written by hand, and it works', () => {
    const { project, notes } = readProjectText(`{
      "name": "Blink",
      "boardId": "arduino-uno-r3",
      "parts": [{ "id": "LED1", "type": "ledmod" },],
      "wires": [{ "a": "D9", "b": "LED1.sig" }, { "a": "LED1.gnd", "b": "GND1" }],
      "code": [
        "void setup() { pinMode(9, OUTPUT); }",
        "void loop() { digitalWrite(9, HIGH); delay(200); digitalWrite(9, LOW); delay(200); }",
      ]
    }`);
    expect(notes).toEqual([]);
    const t = testProject(project!, uno, 1);
    expect(t.problems).toBe(0);
    expect(t.changes.join()).toContain('LED1 brightness changed');
  });

  it('says where a mistake is', () => {
    const text = projectFileText(traffic());
    const at = (from: string, to: string) => {
      expect(text.split(from).length).toBeGreaterThan(1);
      const t = text.replace(from, to);
      const r = readProjectText(t);
      return { ...r, lines: r.notes.map((n) => lineOf(t, n.from)), first: r.notes[0]?.message ?? '' };
    };
    const lines = text.split('\n');
    const led = lines.findIndex((l) => l.includes('"type": "ledmod"')) + 1;

    // a comma forgotten between two parts: the place is the start of the next one
    const noComma = at('},\n    {', '}\n    {');
    expect(noComma).toMatchObject({ problem: 'damaged' });
    expect(noComma.project).toBeUndefined();
    expect(noComma.first).toContain('comma');
    expect(noComma.lines).toEqual([lines.findIndex((l) => l.startsWith('    {')) + 2]);

    const type = at('"type": "ledmod"', '"type": "lamp"');
    expect(type).toMatchObject({ problem: 'newer', lines: [led] });
    expect(type.project).toBeUndefined();
    expect(type.first).toContain('There is no part type "lamp"');

    expect(at('"boardId": "arduino-uno-r3"', '"boardId": "arduino-one"').first).toContain('arduino-uno-r3');
    expect(at('"code": [', '"code": [ 5,').first).toContain('text in quotes');
    expect(at('"color": "', '"color": "very-').project?.parts.length).toBe(traffic().parts.length);

    // a wire to nowhere: the circuit still opens
    const pin = at('{ "pin": "', '{ "pin": "X');
    expect(pin.project).toBeTruthy();
    expect(pin.first).toMatch(/no pin "X\w+"\. Its pins: .*D9/);
    expect(() => testProject(pin.project!, uno, 1)).not.toThrow();
    const leg = at('"part": "LED1", "term": "', '"part": "LED7", "term": "');
    expect(leg.first).toContain('there is no part called LED7');
    expect(() => testProject(leg.project!, uno, 1)).not.toThrow();
  });

  it('never throws, whatever the text is', () => {
    const text = projectFileText(traffic());
    for (const t of ['', ' ', 'hello', '[]', '5', 'null', '{', '{}', '{"boardId":5}', '{"boardId":"arduino-uno-r3"}', '"', '{"a":"\n"}', '['.repeat(5000), '{"__proto__":{"x":1},"boardId":"arduino-uno-r3"}', '{"boardId":"arduino-uno-r3","parts":{},"wires":[1],"code":{}}']) {
      const r = readProjectText(t);
      expect(Boolean(r.project)).toBe(!r.problem);
      for (const n of r.notes) expect(n.from).toBeGreaterThanOrEqual(0);
    }
    // cut off anywhere
    for (let n = 0; n < text.length; n += 37) expect(readProjectText(text.slice(0, n)).project).toBeUndefined();
    // nothing but the board: an empty project
    expect(readProjectText('{"boardId":"arduino-uno-r3"}').project).toMatchObject({ parts: [], wires: [], name: 'My project' });
  });

  it('finds the line of a part, a pin and the code', () => {
    const p = traffic();
    const text = projectFileText(p);
    const r = readProjectText(text);
    const line = (at: { from: number }) => text.split('\n')[lineOf(text, at.from) - 1];
    expect(line(r.find({ part: p.parts[1].id }))).toContain(`"id": "${p.parts[1].id}"`);
    expect(line(r.find({ line: 3 }))).toContain(JSON.stringify(p.code.split('\n')[2]));
    const pin = p.wires.flatMap((w) => [w.a, w.b]).find((e) => 'pin' in e) as { pin: string };
    expect(line(r.find({ pin: pin.pin }))).toContain(`"pin": "${pin.pin}"`);
  });
});
