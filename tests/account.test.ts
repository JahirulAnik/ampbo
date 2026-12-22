// The whole account flow against a pretend Supabase: log in, sync, change, delete, log out.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/circuit/project';

// ---------- a pretend browser and server ----------

const store = new Map<string, string>();
const on = { addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => true };
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  window: Object.assign({ setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) }, on),
  document: Object.assign({ visibilityState: 'visible' }, on),
  location: { hash: '#/projects/mine', origin: 'http://test', pathname: '/', search: '' },
});

type Row = { owner: string; id: string; name: string; data: unknown };
const rows = new Map<string, Row>();
let deletes: string[] = [];
let offline = false;
/** The database stores JSON with its own key order. */
const asStored = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(asStored) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => b.localeCompare(a)).map(([k, x]) => [k, asStored(x)])) : v;
const answer = <T>(data: T) => Promise.resolve(offline ? { data: null, error: { message: 'Failed to fetch' } } : { data, error: null });

let say: (event: string, session: unknown) => void = () => undefined;
const session = { user: { id: 'me', email: 'me@example.test', user_metadata: {}, app_metadata: { provider: 'email' } } };
vi.mock('../src/account/client', () => ({
  makeClient: () => ({
    auth: {
      onAuthStateChange: (cb: typeof say) => void (say = cb),
      verifyOtp: async () => (say('SIGNED_IN', session), { error: null }),
      signOut: async () => (say('SIGNED_OUT', null), { error: null }),
      getSession: async () => ({ data: { session: null } }),
    },
    from: () => ({
      select: () => ({ limit: () => answer([...rows.values()].map(({ id, data }) => ({ id, data }))) }),
      upsert: (list: Row[]) => {
        if (!offline) for (const r of list) rows.set(r.id, { ...r, data: asStored(JSON.parse(JSON.stringify(r.data))) });
        return answer(null);
      },
      delete: () => ({
        eq: () => ({
          in: (_: string, ids: string[]) => {
            if (!offline) for (const id of ids) deletes.push(rows.get(id)?.name ?? id), rows.delete(id);
            return answer(null);
          },
        }),
      }),
    }),
  }),
}));

let P: typeof import('../src/circuit/project');
let A: typeof import('../src/account/account');
beforeAll(async () => {
  P = await import('../src/circuit/project');
  A = await import('../src/account/account');
  A.startAccount();
});

const proj = (name: string, extra: object = {}): StudioProject => ({ ...P.newProject('arduino-uno-r3', name), ...extra });
const online = () => [...rows.values()].map((r) => r.name).sort();
const here = () => P.loadProjects().map((p) => p.name).sort();
const wait = (ms = 2000) => vi.advanceTimersByTimeAsync(ms);
const logIn = async () => {
  await A.verifyCode('me@example.test', '123456');
  await wait();
  expect(A.getAccount()).toMatchObject({ status: 'in', sync: 'saved' });
};

beforeEach(async () => {
  vi.useFakeTimers();
  offline = false;
  if (A.getAccount().status === 'in') await A.logOut();
  await wait(10);
  store.clear();
  rows.clear();
  deletes = [];
});

describe('projects in the account', () => {
  const newer = (name: string) => proj(name, { parts: [{ id: 'X1', type: 'future-part', x: 0, y: 0, rot: 0, props: {} }] });

  it('logging in brings both sides together, and leaves what this version cannot read alone', async () => {
    const future = newer('Made with a newer version');
    const clock = proj('Clock from another computer');
    for (const p of [future, clock]) rows.set(p.id, { owner: 'me', id: p.id, name: p.name, data: asStored(p) });
    store.set('board-explorer:projects', JSON.stringify([{ id: 'broken', name: 'Broken', parts: [null] }, proj('My robot')]));
    await logIn();
    expect(online()).toEqual(['Clock from another computer', 'Made with a newer version', 'My robot']);
    expect(rows.get(future.id)!.data).toEqual(asStored(future));
    expect(here()).toEqual(['Clock from another computer', 'My robot']);
    expect(P.unreadableProjects().map((u) => u.name)).toEqual(['Broken']);
    expect(deletes).toEqual([]);
  });

  it('a project that gets damaged here deletes nothing online, and comes back from the account', async () => {
    P.saveProjects([proj('My robot'), proj('My clock')]);
    await logIn();
    expect(online()).toEqual(['My clock', 'My robot']);
    // this used to empty the list and then delete everything online
    const [robot, clock] = JSON.parse(store.get('board-explorer:projects')!);
    store.set('board-explorer:projects', JSON.stringify([{ ...robot, parts: [null] }, clock]));
    P.saveProjects(P.loadProjects());
    await wait();
    expect(online()).toEqual(['My clock', 'My robot']);
    await A.syncNow();
    await wait();
    expect(deletes).toEqual([]);
    expect(here()).toEqual(['My clock', 'My robot']);
    expect(P.unreadableProjects()).toEqual([]);
  });

  it('changes and real deletions still reach the account', async () => {
    P.saveProjects([proj('My robot'), proj('My clock')]);
    await logIn();
    const list = P.loadProjects().map((p) => (p.name === 'My clock' ? { ...p, name: 'My better clock', updated: Date.now() + 1 } : p));
    P.saveProjectsSoon(list);
    await wait(2500);
    expect(online()).toEqual(['My better clock', 'My robot']);
    P.saveProjects(P.loadProjects().filter((p) => p.name !== 'My robot'));
    await wait();
    expect(online()).toEqual(['My better clock']);
    expect(deletes).toEqual(['My robot']);
  });

  it('a project deleted on another computer goes away here too', async () => {
    P.saveProjects([proj('My robot'), proj('My clock')]);
    await logIn();
    for (const r of [...rows.values()]) if (r.name === 'My robot') rows.delete(r.id);
    await A.syncNow();
    expect(here()).toEqual(['My clock']);
  });

  it('offline changes wait here and are saved later', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    offline = true;
    P.saveProjects([...P.loadProjects(), proj('Made on the train')]);
    await wait();
    expect(A.getAccount().sync).toBe('offline');
    expect(online()).toEqual(['My robot']);
    offline = false;
    await wait(61_000);
    expect(online()).toEqual(['Made on the train', 'My robot']);
  });

  it('logging out clears this browser, but keeps what never reached the account', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    store.set('board-explorer:projects', JSON.stringify([...JSON.parse(store.get('board-explorer:projects')!), { id: 'broken', name: 'Broken', parts: [null] }]));
    await A.logOut();
    await wait();
    expect(here()).toEqual([]);
    expect(P.unreadableProjects().map((u) => u.name)).toEqual(['Broken']);
    expect(online()).toEqual(['My robot']);
    expect(A.getAccount().status).toBe('guest');
  });
});
