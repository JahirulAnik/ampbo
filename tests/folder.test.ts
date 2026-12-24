import { describe, expect, it } from 'vitest';
import { scanFolder, sketchName, writeFolder, type FolderIndex } from '../src/account/folder';
import type { StudioProject } from '../src/circuit/project';
import { FakeDir, FakeFile, tick } from './pretend';

const proj = (id: string, name: string, extra: Partial<StudioProject> = {}): StudioProject => ({
  id,
  name,
  description: '',
  boardId: 'arduino-uno-r3',
  parts: [],
  wires: [],
  code: `// ${name}\nvoid setup() {}\nvoid loop() {}\n`,
  created: 1,
  updated: 10,
  layout: 3,
  ...extra,
});

describe('A project folder on the PC', () => {
  it('names folders the way the Arduino IDE accepts', () => {
    expect(sketchName('Blinking LED')).toBe('Blinking_LED');
    expect(sketchName('Ampel (Übung 2)!')).toBe('Ampel_Ubung_2');
    expect(sketchName('???')).toBe('Project');
  });

  it('saves each project in its own sketch folder, and only again when it changed', async () => {
    const root = new FakeDir('Ampbo');
    const a = proj('a', 'Blinking LED');
    const b = proj('b', 'Weather station', { boardId: 'raspberry-pi-4' });
    let r = await writeFolder(root, [a, b], {});
    expect(r.written).toBe(2);
    expect(root.tree()).toEqual(['Blinking_LED/Blinking_LED.ampbo', 'Blinking_LED/Blinking_LED.ino', 'Weather_station/Weather_station.ampbo', 'Weather_station/main.py']);
    expect(root.at('Blinking_LED/Blinking_LED.ino')!.data).toBe(a.code);
    expect(JSON.parse(root.at('Blinking_LED/Blinking_LED.ampbo')!.data).id).toBe('a');
    r = await writeFolder(root, [a, b], r.index);
    expect(r.written).toBe(0);
    r = await writeFolder(root, [{ ...a, code: 'changed', updated: 20 }, b], r.index);
    expect(r.written).toBe(1);
    expect(root.at('Blinking_LED/Blinking_LED.ino')!.data).toBe('changed');
  });

  it('never writes into a folder that belongs to something else', async () => {
    const root = new FakeDir('Ampbo');
    const theirs = await root.getDirectoryHandle('Blink', { create: true });
    await (await theirs.getFileHandle('Blink.ino', { create: true }).then((h) => h.createWritable())).write('');
    root.at('Blink/Blink.ino')!.data = 'my own sketch';
    await writeFolder(root, [proj('a', 'Blink')], {});
    expect(root.at('Blink/Blink.ino')!.data).toBe('my own sketch');
    expect(root.at('Blink_2/Blink_2.ino')).toBeDefined();
  });

  it('a project renamed in the app moves to a new folder; the old one goes only if it holds nothing else', async () => {
    const root = new FakeDir('Ampbo');
    let r = await writeFolder(root, [proj('a', 'Blink'), proj('b', 'Fan')], {});
    root.at('Fan/Fan.ino'); // the learner adds a note to the Fan folder
    (await root.getDirectoryHandle('Fan')).entries.set('notes.txt', new FakeFile('notes.txt', 'wiring notes'));
    r = await writeFolder(root, [proj('a', 'Blink fast', { updated: 20 }), proj('b', 'Cooling fan', { updated: 20 })], r.index);
    expect(root.tree()).toEqual([
      'Blink_fast/Blink_fast.ampbo',
      'Blink_fast/Blink_fast.ino',
      'Cooling_fan/Cooling_fan.ampbo',
      'Cooling_fan/Cooling_fan.ino',
      'Fan/Fan.ampbo',
      'Fan/Fan.ino',
      'Fan/notes.txt',
    ]);
    expect(r.index.a.dir).toBe('Blink_fast');
  });

  it('a deleted project keeps its files and is not opened again', async () => {
    const root = new FakeDir('Ampbo');
    let r = await writeFolder(root, [proj('a', 'Blink'), proj('b', 'Fan')], {});
    r = await writeFolder(root, [proj('b', 'Fan')], r.index);
    expect(root.at('Blink/Blink.ino')).toBeDefined();
    expect(r.index.a.gone).toBe(true);
    const s = await scanFolder(root, [proj('b', 'Fan')], r.index);
    expect(s.added).toEqual([]);
    expect(s.projects.map((p) => p.id)).toEqual(['b']);
  });

  it('opens projects put into the folder, also a loose .ampbo file', async () => {
    const root = new FakeDir('Ampbo');
    const other = new FakeDir('From USB');
    await writeFolder(other, [proj('x', 'Traffic light')], {});
    root.entries.set('Traffic_light', other.entries.get('Traffic_light')!);
    root.entries.set('robot.ampbo', new FakeFile('robot.ampbo', JSON.stringify(proj('y', 'Robot')), tick()));
    root.entries.set('junk.ampbo', new FakeFile('junk.ampbo', 'not json', tick()));
    // saved when the app had other names
    root.entries.set('old.circuitnest', new FakeFile('old.circuitnest', JSON.stringify(proj('z', 'Old project')), tick()));
    root.entries.set('fan.diodebench', new FakeFile('fan.diodebench', JSON.stringify(proj('w', 'Fan')), tick()));
    const s = await scanFolder(root, [proj('a', 'Blink')], {});
    expect(s.added.sort()).toEqual(['Fan', 'Old project', 'Robot', 'Traffic light']);
    expect(s.projects.map((p) => p.id).sort()).toEqual(['a', 'w', 'x', 'y', 'z']);
    expect(s.index.x.dir).toBe('Traffic_light');
  });

  it('goes on with a folder from when the app had another name', async () => {
    const root = new FakeDir('Diodebench');
    const a = proj('a', 'Blink');
    const index = (await writeFolder(root, [a], {})).index;
    // as the old version left it
    const dir = root.entries.get('Blink') as FakeDir;
    const file = root.at('Blink/Blink.ampbo')!;
    dir.entries.delete('Blink.ampbo');
    dir.entries.set('Blink.diodebench', new FakeFile('Blink.diodebench', file.data, file.time));

    // nothing changed: nothing is written, and the old file still counts
    let s = await scanFolder(root, [a], index);
    expect(s).toMatchObject({ changed: false, added: [] });
    let w = await writeFolder(root, s.projects, s.index);
    expect(w.written).toBe(0);
    expect(root.tree()).toEqual(['Blink/Blink.diodebench', 'Blink/Blink.ino']);

    // changed by hand in the old file: it is taken, and saved with the new ending only
    const old = root.at('Blink/Blink.diodebench')!;
    old.data = JSON.stringify({ ...a, description: 'By hand' });
    old.time = tick();
    s = await scanFolder(root, s.projects, w.index);
    expect(s.projects[0].description).toBe('By hand');
    w = await writeFolder(root, [{ ...s.projects[0], code: '// new code' }], s.index);
    expect(w.written).toBe(1);
    expect(root.tree()).toEqual(['Blink/Blink.ampbo', 'Blink/Blink.ino']);
    expect(JSON.parse(root.at('Blink/Blink.ampbo')!.data)).toMatchObject({ id: 'a', description: 'By hand' });
  });

  it('a project with a new name leaves no folder with an old file behind', async () => {
    const root = new FakeDir('Diodebench');
    const a = proj('a', 'Blink');
    const { index } = await writeFolder(root, [a], {});
    const dir = root.entries.get('Blink') as FakeDir;
    const file = root.at('Blink/Blink.ampbo')!;
    dir.entries.delete('Blink.ampbo');
    dir.entries.set('Blink.diodebench', new FakeFile('Blink.diodebench', file.data, file.time));
    const r = await writeFolder(root, [{ ...a, name: 'Fast blink' }], index);
    expect(root.tree()).toEqual(['Fast_blink/Fast_blink.ampbo', 'Fast_blink/Fast_blink.ino']);
    expect(r.index.a.dir).toBe('Fast_blink');
  });

  it('takes code edited in the Arduino IDE', async () => {
    const root = new FakeDir('Ampbo');
    const a = proj('a', 'Blink');
    const r = await writeFolder(root, [a], {});
    let s = await scanFolder(root, [a], r.index);
    expect(s.changed).toBe(false);
    const ino = root.at('Blink/Blink.ino')!;
    ino.data = 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() {}\n';
    ino.time = tick();
    s = await scanFolder(root, [a], r.index);
    expect(s.codeChanged).toEqual(['Blink']);
    expect(s.projects[0].code).toContain('pinMode(13, OUTPUT)');
    // seen once: not taken again
    const again = await scanFolder(root, s.projects, s.index);
    expect(again.changed).toBe(false);
  });

  it('takes a circuit changed by Claude or by hand, who leave the date in the file as it was', async () => {
    const root = new FakeDir('Ampbo');
    const a = proj('a', 'Blink', { updated: 10, layout: 4 });
    const r = await writeFolder(root, [a], {});
    const file = root.at('Blink/Blink.ampbo')!;
    file.data = file.data.replace('"parts": []', '"parts": [{ "id": "LED1", "type": "ledmod" }]');
    file.time = tick();
    const s = await scanFolder(root, [a], r.index);
    expect(s.projects[0].parts.map((x) => x.id)).toEqual(['LED1']);
    expect(s.projects[0].updated).toBeGreaterThan(10);
    // newer work in the app wins
    const newer = { ...a, code: 'newer in the app', updated: tick() + 100 };
    expect((await scanFolder(root, [newer], r.index)).projects[0].code).toBe('newer in the app');
    // seen once: not taken again, and saved like any other change
    expect((await scanFolder(root, s.projects, s.index)).changed).toBe(false);
    expect((await writeFolder(root, s.projects, s.index)).written).toBe(1);
  });

  it('choosing a folder again does not replace newer work in the app with older files', async () => {
    const root = new FakeDir('Ampbo');
    const a = proj('a', 'Blink', { updated: 10 });
    await writeFolder(root, [a], {});
    const newer = { ...a, code: 'newer in the app', updated: tick() + 100 };
    const s = await scanFolder(root, [newer], {}); // the index was cleared
    expect(s.projects[0].code).toBe('newer in the app');
    const w = await writeFolder(root, s.projects, s.index);
    expect(w.written).toBe(1);
    expect(root.at('Blink/Blink.ino')!.data).toBe('newer in the app');
    expect(root.tree()).toEqual(['Blink/Blink.ampbo', 'Blink/Blink.ino']);
  });

  it('untouched starter projects are not written', async () => {
    const root = new FakeDir('Ampbo');
    const r = await writeFolder(root, [proj('s', 'Blinking LED', { starter: true, created: 5, updated: 5 })], {});
    expect(r.written).toBe(0);
    expect(root.tree()).toEqual([]);
  });

  it('index entries survive as plain data', async () => {
    const root = new FakeDir('Ampbo');
    const r = await writeFolder(root, [proj('a', 'Blink')], {});
    const copy = JSON.parse(JSON.stringify(r.index)) as FolderIndex;
    expect((await writeFolder(root, [proj('a', 'Blink')], copy)).written).toBe(0);
  });
});
