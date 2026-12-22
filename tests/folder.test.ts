import { describe, expect, it } from 'vitest';
import { scanFolder, sketchName, writeFolder, type DirHandleLike, type FileHandleLike, type FolderIndex } from '../src/account/folder';
import type { StudioProject } from '../src/circuit/project';

// ---------- a folder in memory, with the parts of the File System Access API the app uses ----------

let clock = 1_000;
class FakeFile implements FileHandleLike {
  kind = 'file' as const;
  constructor(
    public name: string,
    public data = '',
    public time = 0,
  ) {}
  async getFile() {
    return { lastModified: this.time, text: async () => this.data };
  }
  async createWritable() {
    let buf = '';
    return {
      write: async (d: string) => void (buf += d),
      close: async () => {
        this.data = buf;
        this.time = ++clock;
      },
    };
  }
}
class FakeDir implements DirHandleLike {
  kind = 'directory' as const;
  entries = new Map<string, FakeDir | FakeFile>();
  constructor(public name: string) {}
  async getDirectoryHandle(name: string, o?: { create?: boolean }) {
    let e = this.entries.get(name);
    if (!e && o?.create) this.entries.set(name, (e = new FakeDir(name)));
    if (!(e instanceof FakeDir)) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
    return e;
  }
  async getFileHandle(name: string, o?: { create?: boolean }) {
    let e = this.entries.get(name);
    if (!e && o?.create) this.entries.set(name, (e = new FakeFile(name)));
    if (!(e instanceof FakeFile)) throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
    return e;
  }
  async removeEntry(name: string) {
    this.entries.delete(name);
  }
  async *values() {
    yield* this.entries.values();
  }
  /** Test helper: the file at a path like "Blink/Blink.ino". */
  at(path: string): FakeFile | undefined {
    const [head, ...rest] = path.split('/');
    const e = this.entries.get(head);
    if (!rest.length) return e instanceof FakeFile ? e : undefined;
    return e instanceof FakeDir ? e.at(rest.join('/')) : undefined;
  }
  tree(): string[] {
    return [...this.entries.values()].flatMap((e) => (e instanceof FakeDir ? e.tree().map((t) => `${e.name}/${t}`) : [e.name])).sort();
  }
}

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
    const root = new FakeDir('Diodebench');
    const a = proj('a', 'Blinking LED');
    const b = proj('b', 'Weather station', { boardId: 'raspberry-pi-4' });
    let r = await writeFolder(root, [a, b], {});
    expect(r.written).toBe(2);
    expect(root.tree()).toEqual(['Blinking_LED/Blinking_LED.diodebench', 'Blinking_LED/Blinking_LED.ino', 'Weather_station/Weather_station.diodebench', 'Weather_station/main.py']);
    expect(root.at('Blinking_LED/Blinking_LED.ino')!.data).toBe(a.code);
    expect(JSON.parse(root.at('Blinking_LED/Blinking_LED.diodebench')!.data).id).toBe('a');
    r = await writeFolder(root, [a, b], r.index);
    expect(r.written).toBe(0);
    r = await writeFolder(root, [{ ...a, code: 'changed', updated: 20 }, b], r.index);
    expect(r.written).toBe(1);
    expect(root.at('Blinking_LED/Blinking_LED.ino')!.data).toBe('changed');
  });

  it('never writes into a folder that belongs to something else', async () => {
    const root = new FakeDir('Diodebench');
    const theirs = await root.getDirectoryHandle('Blink', { create: true });
    await (await theirs.getFileHandle('Blink.ino', { create: true }).then((h) => h.createWritable())).write('');
    root.at('Blink/Blink.ino')!.data = 'my own sketch';
    await writeFolder(root, [proj('a', 'Blink')], {});
    expect(root.at('Blink/Blink.ino')!.data).toBe('my own sketch');
    expect(root.at('Blink_2/Blink_2.ino')).toBeDefined();
  });

  it('a project renamed in the app moves to a new folder; the old one goes only if it holds nothing else', async () => {
    const root = new FakeDir('Diodebench');
    let r = await writeFolder(root, [proj('a', 'Blink'), proj('b', 'Fan')], {});
    root.at('Fan/Fan.ino'); // the learner adds a note to the Fan folder
    (await root.getDirectoryHandle('Fan')).entries.set('notes.txt', new FakeFile('notes.txt', 'wiring notes'));
    r = await writeFolder(root, [proj('a', 'Blink fast', { updated: 20 }), proj('b', 'Cooling fan', { updated: 20 })], r.index);
    expect(root.tree()).toEqual([
      'Blink_fast/Blink_fast.diodebench',
      'Blink_fast/Blink_fast.ino',
      'Cooling_fan/Cooling_fan.diodebench',
      'Cooling_fan/Cooling_fan.ino',
      'Fan/Fan.diodebench',
      'Fan/Fan.ino',
      'Fan/notes.txt',
    ]);
    expect(r.index.a.dir).toBe('Blink_fast');
  });

  it('a deleted project keeps its files and is not opened again', async () => {
    const root = new FakeDir('Diodebench');
    let r = await writeFolder(root, [proj('a', 'Blink'), proj('b', 'Fan')], {});
    r = await writeFolder(root, [proj('b', 'Fan')], r.index);
    expect(root.at('Blink/Blink.ino')).toBeDefined();
    expect(r.index.a.gone).toBe(true);
    const s = await scanFolder(root, [proj('b', 'Fan')], r.index);
    expect(s.added).toEqual([]);
    expect(s.projects.map((p) => p.id)).toEqual(['b']);
  });

  it('opens projects put into the folder, also a loose .diodebench file', async () => {
    const root = new FakeDir('Diodebench');
    const other = new FakeDir('From USB');
    await writeFolder(other, [proj('x', 'Traffic light')], {});
    root.entries.set('Traffic_light', other.entries.get('Traffic_light')!);
    root.entries.set('robot.diodebench', new FakeFile('robot.diodebench', JSON.stringify(proj('y', 'Robot')), ++clock));
    root.entries.set('junk.diodebench', new FakeFile('junk.diodebench', 'not json', ++clock));
    // saved before the app was renamed
    root.entries.set('old.circuitnest', new FakeFile('old.circuitnest', JSON.stringify(proj('z', 'Old project')), ++clock));
    const s = await scanFolder(root, [proj('a', 'Blink')], {});
    expect(s.added.sort()).toEqual(['Old project', 'Robot', 'Traffic light']);
    expect(s.projects.map((p) => p.id).sort()).toEqual(['a', 'x', 'y', 'z']);
    expect(s.index.x.dir).toBe('Traffic_light');
  });

  it('takes code edited in the Arduino IDE', async () => {
    const root = new FakeDir('Diodebench');
    const a = proj('a', 'Blink');
    const r = await writeFolder(root, [a], {});
    let s = await scanFolder(root, [a], r.index);
    expect(s.changed).toBe(false);
    const ino = root.at('Blink/Blink.ino')!;
    ino.data = 'void setup() { pinMode(13, OUTPUT); }\nvoid loop() {}\n';
    ino.time = ++clock;
    s = await scanFolder(root, [a], r.index);
    expect(s.codeChanged).toEqual(['Blink']);
    expect(s.projects[0].code).toContain('pinMode(13, OUTPUT)');
    // seen once: not taken again
    const again = await scanFolder(root, s.projects, s.index);
    expect(again.changed).toBe(false);
  });

  it('choosing a folder again does not replace newer work in the app with older files', async () => {
    const root = new FakeDir('Diodebench');
    const a = proj('a', 'Blink', { updated: 10 });
    await writeFolder(root, [a], {});
    const newer = { ...a, code: 'newer in the app', updated: clock + 100 };
    const s = await scanFolder(root, [newer], {}); // the index was cleared
    expect(s.projects[0].code).toBe('newer in the app');
    const w = await writeFolder(root, s.projects, s.index);
    expect(w.written).toBe(1);
    expect(root.at('Blink/Blink.ino')!.data).toBe('newer in the app');
    expect(root.tree()).toEqual(['Blink/Blink.diodebench', 'Blink/Blink.ino']);
  });

  it('untouched starter projects are not written', async () => {
    const root = new FakeDir('Diodebench');
    const r = await writeFolder(root, [proj('s', 'Blinking LED', { starter: true, created: 5, updated: 5 })], {});
    expect(r.written).toBe(0);
    expect(root.tree()).toEqual([]);
  });

  it('index entries survive as plain data', async () => {
    const root = new FakeDir('Diodebench');
    const r = await writeFolder(root, [proj('a', 'Blink')], {});
    const copy = JSON.parse(JSON.stringify(r.index)) as FolderIndex;
    expect((await writeFolder(root, [proj('a', 'Blink')], copy)).written).toBe(0);
  });
});
