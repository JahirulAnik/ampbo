// Nobody may lose work: one bad project, a full storage or leaving a page quickly must never cost other projects.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fingerprint, localChanges, planSync } from '../src/account/sync';
import { readProjectFile } from '../src/circuit/files';
import { decodeProject, encodeProject, loadProjects, newProject, readProject, readShared, saveProjects, saveProjectsSoon, unreadableProjects, type StudioProject } from '../src/circuit/project';
import { getItem, getJson, isTextList, setItem } from '../src/storage';

const KEY = 'board-explorer:projects';
const store = new Map<string, string>();
let full = false;
const fakeStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
    store.set(k, v);
  },
  removeItem: (k: string) => void store.delete(k),
};

const proj = (name: string, extra: Partial<StudioProject> = {}): StudioProject => ({ ...newProject('arduino-uno-r3', name), ...extra });
const part = (id: string, type: string) => ({ id, type, x: 0, y: 0, rot: 0 as const, props: {} });
const names = () => loadProjects().map((p) => p.name);
const good = () => [proj('My robot'), proj('My clock')];

/** Projects this version cannot open, and why. */
const BAD: [string, unknown, 'damaged' | 'newer'][] = [
  ['a part is empty', { ...proj('Bad'), parts: [null] }, 'damaged'],
  ['parts without a name', { ...proj('Bad'), parts: [{ type: 'led' }, { type: 'led' }] }, 'damaged'],
  ['a wire without ends', { ...proj('Bad'), wires: [{ id: 'w1' }] }, 'damaged'],
  ['a part from a newer version', { ...proj('Bad'), parts: [part('X1', 'future-part')] }, 'newer'],
  ['a newer part on a breadboard', { ...proj('Bad'), parts: [part('B1', 'breadboard'), part('X1', 'future-part')] }, 'newer'],
  ['a board from a newer version', { ...proj('Bad'), boardId: 'future-board' }, 'newer'],
  ['no project at all', { hello: 1 }, 'damaged'],
];

beforeEach(() => {
  store.clear();
  full = false;
  vi.stubGlobal('localStorage', fakeStorage);
});
afterEach(() => {
  full = false;
  setItem(KEY, '[]');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('one bad project never costs the others', () => {
  it.each(BAD)('%s: the other projects stay, and the bad one is kept untouched', (_, bad, problem) => {
    store.set(KEY, JSON.stringify([bad, ...good()]));
    expect(names()).toEqual(['My robot', 'My clock']);
    expect(unreadableProjects()).toMatchObject([{ problem }]);
    // My projects saves the list when it opens: that used to erase everything
    saveProjects(loadProjects());
    saveProjects(loadProjects().slice(1));
    expect(names()).toEqual(['My clock']);
    expect(unreadableProjects()[0].raw).toEqual(bad);
  });

  it('a bad project is not deleted from the account', () => {
    const [a, b] = good();
    const bad = { ...proj('Bad'), parts: [null] };
    const base = { [a.id]: fingerprint(a), [b.id]: fingerprint(b), [bad.id]: 'x' };
    store.set(KEY, JSON.stringify([bad, a, b]));
    const unreadable = new Set(unreadableProjects().map((u) => u.id!));
    expect(localChanges(loadProjects(), base, unreadable)).toMatchObject({ upsert: [], remove: [] });
    // a project that really was deleted here still is
    expect(localChanges([a], base, unreadable).remove).toEqual([b.id]);
  });

  it('it can be deleted on purpose', () => {
    store.set(KEY, JSON.stringify([{ ...proj('Bad'), parts: [null] }, ...good()]));
    saveProjects(loadProjects(), (u) => u.name === 'Bad');
    expect(unreadableProjects()).toEqual([]);
    expect(names()).toEqual(['My robot', 'My clock']);
  });

  it('a list that is not even readable is kept as a copy', () => {
    store.set(KEY, '[{"id":"p1","name":"Half a fi');
    expect(loadProjects()).toEqual([]);
    expect(store.get(`${KEY}-damaged`)).toContain('Half a fi');
  });
});

describe('the account and projects this version cannot read', () => {
  const [a] = good();
  const newer = { ...proj('New parts'), parts: [part('X1', 'future-part')] };

  it('leaves a newer project alone, here and online', () => {
    const base = { [a.id]: fingerprint(a), [newer.id]: 'known' };
    const plan = planSync([a], [], [{ id: a.id, data: a }, { id: newer.id, data: newer }], base);
    expect(plan.merged).toMatchObject({ upsert: [], remove: [], changed: false });
    expect(plan.untouched).toEqual({ [newer.id]: 'known' });
  });

  it('keeps the older copy here when the account has a newer one it cannot read', () => {
    const here = { ...newer, parts: [], name: 'Older copy' } as StudioProject;
    const plan = planSync([here], [], [{ id: newer.id, data: newer }], { [here.id]: fingerprint(here) });
    expect(plan.merged.local.map((p) => p.name)).toEqual(['Older copy']);
    expect(plan.merged).toMatchObject({ upsert: [], remove: [] });
  });

  it('replaces a damaged copy with the good one from the account', () => {
    const plan = planSync([], [{ id: a.id, name: a.name, updated: a.updated, problem: 'damaged', raw: {} }], [{ id: a.id, data: a }], { [a.id]: fingerprint(a) });
    expect(plan.merged.local.map((p) => p.id)).toEqual([a.id]);
    expect(plan.merged.remove).toEqual([]);
    expect([...plan.repaired]).toEqual([a.id]);
  });

  it('but not when the copy here is newer than the account', () => {
    const plan = planSync([], [{ id: a.id, name: a.name, updated: a.updated + 1000, problem: 'newer', raw: {} }], [{ id: a.id, data: a }], { [a.id]: 'old' });
    expect(plan.merged).toMatchObject({ local: [], upsert: [], remove: [] });
    expect(plan.repaired.size).toBe(0);
  });
});

describe('the last change is never lost', () => {
  it('a page that opens right after a change reads the change', () => {
    vi.useFakeTimers();
    const list = good();
    saveProjects(list);
    saveProjectsSoon([{ ...list[0], description: 'typed just before leaving' }, list[1]]);
    expect(store.get(KEY)).not.toContain('typed just before leaving');
    // My projects loads the list and saves it again
    saveProjects(loadProjects());
    vi.advanceTimersByTime(1000);
    expect(loadProjects()[0].description).toBe('typed just before leaving');
  });

  it('many small changes are saved once', () => {
    vi.useFakeTimers();
    const p = proj('Typing');
    for (const text of ['a', 'ab', 'abc']) {
      saveProjectsSoon([{ ...p, code: text }]);
      vi.advanceTimersByTime(100);
    }
    expect(store.has(KEY)).toBe(false);
    vi.advanceTimersByTime(300);
    expect(loadProjects()[0].code).toBe('abc');
  });
});

describe('a full or blocked storage', () => {
  it('does not break anything, and the projects stay until the tab closes', () => {
    saveProjects(good());
    full = true;
    const list = [...loadProjects(), proj('Made while full')];
    expect(() => saveProjects(list)).not.toThrow();
    expect(names()).toContain('Made while full');
    full = false;
    saveProjects(loadProjects());
    expect(store.get(KEY)).toContain('Made while full');
  });

  it('works when the browser blocks the storage completely', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } });
    expect(() => saveProjects([proj('Only in memory')])).not.toThrow();
    expect(names()).toEqual(['Only in memory']);
    vi.stubGlobal('localStorage', fakeStorage);
  });

  it('a damaged setting falls back to its usual value', () => {
    store.set('some-list', '{broken');
    expect(getJson('some-list', ['x'], isTextList)).toEqual(['x']);
    store.set('some-list', '{"a":1}');
    expect(getJson('some-list', [], isTextList)).toEqual([]);
    expect(getItem('nothing')).toBeNull();
  });
});

describe('opening files and links', () => {
  const file = (data: unknown) => ({ text: async () => (typeof data === 'string' ? data : JSON.stringify(data)) }) as unknown as File;

  it.each(BAD)('%s: refused with a reason', async (_, bad, problem) => {
    expect((await readProjectFile(file(bad))).problem).toBe(problem);
    expect((await readShared(await encodeProject(bad as StudioProject))).problem).toBe(problem);
  });

  it('a good project still opens from a file and a link, and a broken file does not', async () => {
    const p = proj('Fine', { parts: [part('LED1', 'led')] });
    expect((await readProjectFile(file(p))).project?.name).toBe('Fine');
    expect((await decodeProject(await encodeProject(p)))?.parts).toEqual(p.parts);
    expect((await readProjectFile(file('not json'))).problem).toBe('damaged');
    expect((await readShared('zzzz')).problem).toBe('damaged');
  });

  it('fills small gaps from old versions, and leaves complete projects exactly as they are', () => {
    const old = { ...proj('Old'), description: undefined, parts: [{ id: 'LED1', type: 'led', x: 1, y: 2 }] };
    expect(readProject(old).project).toMatchObject({ description: '', parts: [{ rot: 0, props: {} }] });
    const p = proj('Complete', { parts: [part('LED1', 'led')] });
    expect(readProject(p).project).toBe(p);
    // a number that was not a number is stored as null: the part gets its usual value, the project still opens
    const odd = { ...p, parts: [{ ...part('LED1', 'led'), x: null, props: { ohms: null, color: { bad: true }, size: 5 } }] };
    expect(readProject(odd).project?.parts).toEqual([{ ...part('LED1', 'led'), props: { size: 5 } }]);
  });
});
