import { describe, expect, it } from 'vitest';
import { fingerprint, localChanges, merge, stableStringify } from '../src/account/sync';
import type { StudioProject } from '../src/circuit/project';

const proj = (id: string, updated: number, extra: Partial<StudioProject> = {}): StudioProject => ({
  id,
  name: `Project ${id}`,
  description: '',
  boardId: 'arduino-uno-r3',
  parts: [],
  wires: [],
  code: 'void setup() {}\nvoid loop() {}\n',
  created: 1,
  updated,
  layout: 3,
  ...extra,
});
const baseOf = (...ps: StudioProject[]) => Object.fromEntries(ps.map((p) => [p.id, fingerprint(p)]));
const ids = (ps: StudioProject[]) => ps.map((p) => p.id).sort();

describe('Keeping projects in step with the account', () => {
  it('the fingerprint ignores key order (the database reorders keys)', () => {
    const a = proj('a', 5, { parts: [{ id: 'LED1', type: 'led', x: 1, y: 2, rot: 0, props: { color: 'red', v: 2 } }] });
    const shuffled = JSON.parse(stableStringify(a)) as StudioProject;
    const reordered = Object.fromEntries(Object.entries(shuffled).reverse()) as unknown as StudioProject;
    expect(fingerprint(reordered)).toBe(fingerprint(a));
    expect(fingerprint({ ...a, code: 'x' })).not.toBe(fingerprint(a));
  });

  it('first login: projects of this browser go up, projects of the account come down', () => {
    const m = merge([proj('a', 5)], [proj('b', 7)], {});
    expect(ids(m.local)).toEqual(['a', 'b']);
    expect(ids(m.upsert)).toEqual(['a']);
    expect(m.remove).toEqual([]);
    expect(m.changed).toBe(true);
    expect(Object.keys(m.base).sort()).toEqual(['a', 'b']);
  });

  it('the newer copy wins when both sides changed', () => {
    const old = proj('a', 5);
    const here = { ...old, code: 'here', updated: 10 };
    const there = { ...old, code: 'there', updated: 20 };
    const m = merge([here], [there], baseOf(old));
    expect(m.local[0].code).toBe('there');
    expect(m.upsert).toEqual([]);
    const m2 = merge([{ ...here, updated: 30 }], [there], baseOf(old));
    expect(m2.local[0].code).toBe('here');
    expect(ids(m2.upsert)).toEqual(['a']);
  });

  it('a project deleted on another computer goes away here too, unless it was changed here since', () => {
    const a = proj('a', 5);
    expect(merge([a], [], baseOf(a)).local).toEqual([]);
    const changed = { ...a, code: 'new', updated: 9 };
    const m = merge([changed], [], baseOf(a));
    expect(ids(m.local)).toEqual(['a']);
    expect(ids(m.upsert)).toEqual(['a']);
  });

  it('a project deleted here is deleted in the account, unless it was changed there since', () => {
    const a = proj('a', 5);
    const m = merge([], [a], baseOf(a));
    expect(m.remove).toEqual(['a']);
    expect(m.local).toEqual([]);
    expect(m.base).toEqual({});
    const there = { ...a, code: 'edited elsewhere', updated: 9 };
    const m2 = merge([], [there], baseOf(a));
    expect(m2.remove).toEqual([]);
    expect(m2.local.map((p) => p.code)).toEqual(['edited elsewhere']);
  });

  it('the starter projects of a new computer are not added to the account a second time', () => {
    const inAccount = proj('a', 5, { name: 'Blinking LED' });
    const starter = { ...inAccount, id: 'zz', created: 100, updated: 100 };
    const m = merge([starter], [inAccount], {});
    expect(ids(m.local)).toEqual(['a']);
    expect(m.upsert).toEqual([]);
  });

  it('untouched starter projects stay out of the account', () => {
    const starter = proj('s', 100, { created: 100, starter: true });
    const own = proj('a', 5);
    // an account with projects: the starters leave this browser
    const m = merge([starter], [own], {});
    expect(ids(m.local)).toEqual(['a']);
    expect(m.upsert).toEqual([]);
    // an empty account: they stay here, but are not saved online
    const m2 = merge([starter], [], {});
    expect(ids(m2.local)).toEqual(['s']);
    expect(m2.upsert).toEqual([]);
    expect(m2.base).toEqual({});
    expect(localChanges([starter], {}).upsert).toEqual([]);
    // once changed, a starter is the learner's own project
    const edited = { ...starter, code: 'mine', updated: 200 };
    expect(ids(merge([edited], [own], {}).upsert)).toEqual(['s']);
    expect(ids(localChanges([edited], {}).upsert)).toEqual(['s']);
  });

  it('nothing to do when both sides are the same', () => {
    const a = proj('a', 5);
    const m = merge([a], [JSON.parse(JSON.stringify(a))], baseOf(a));
    expect(m.changed).toBe(false);
    expect(m.upsert).toEqual([]);
    expect(m.remove).toEqual([]);
  });

  it('only changes since the last sync are sent', () => {
    const a = proj('a', 5);
    const b = proj('b', 5);
    const c = proj('c', 5);
    const ch = localChanges([a, { ...b, code: 'changed' }], baseOf(a, b, c));
    expect(ids(ch.upsert)).toEqual(['b']);
    expect(ch.remove).toEqual(['c']);
  });
});
