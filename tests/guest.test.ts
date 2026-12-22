// Without an account: look at everything, build one project at a time, and never lose work without being asked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/circuit/project';
import { makeClient, server } from './pretend';

vi.mock('../src/account/client', () => ({ makeClient: () => makeClient() }));

let P: typeof import('../src/circuit/project');
let A: typeof import('../src/account/account');
let V: typeof import('../src/account/guest');

beforeEach(async () => {
  server.reset();
  vi.resetModules();
  P = await import('../src/circuit/project');
  A = await import('../src/account/account');
  V = await import('../src/account/guest');
});

const proj = (name: string, extra: object = {}): StudioProject => ({ ...P.newProject('arduino-uno-r3', name), ...extra });
/** Someone built something in it. */
const work = (p: StudioProject): StudioProject => ({ ...p, code: '// my idea', updated: p.updated + 1 });
const names = () => P.loadProjects().map((p) => p.name);
const why = () => A.getAccount().why;
/** Opens a project from another page. True when the Workbench opened right away. */
function open(p: StudioProject) {
  let went = false;
  V.openInWorkbench(p, () => (went = true));
  return went;
}

describe('without an account there is room for one project', () => {
  it('what nobody changed makes room by itself: the starter, and what the app opened', () => {
    P.saveProjects([proj('Blinking LED', { starter: true })]);
    expect(open(proj('LCD test'))).toBe(true);
    expect(names()).toEqual(['LCD test']);
    expect(open(proj('Servo test'))).toBe(true);
    expect(names()).toEqual(['Servo test']);
    expect(P.selectedProject()).toBe(P.loadProjects()[0].id);
    expect(A.getAccount().open).toBe(false);
  });

  it('for their own work the login window asks first, and says what is deleted', () => {
    open(proj('My robot'));
    P.saveProjects(P.loadProjects().map(work));
    const next = proj('LCD test');
    expect(open(next)).toBe(false);
    expect(names()).toEqual(['My robot']);
    expect(A.getAccount().open).toBe(true);
    expect(why()).toMatchObject({ title: 'Log in to keep both projects', project: next, instead: { label: 'Delete “My robot” and go on' } });
    expect(why()!.instead!.text).toContain('“LCD test” takes the place of “My robot”, which is deleted');
    // closing the window changes nothing
    const { run } = why()!.instead!;
    A.closeAccount();
    expect(names()).toEqual(['My robot']);
    run();
    expect(names()).toEqual(['LCD test']);
  });

  it('a changed starter counts as their work too', () => {
    P.saveProjects([work(proj('Blinking LED', { starter: true }))]);
    expect(open(proj('LCD test'))).toBe(false);
    expect(names()).toEqual(['Blinking LED']);
  });

  it('several projects from before stay: only logging in is offered', () => {
    P.saveProjects([proj('My robot'), proj('My clock')]);
    expect(open(proj('LCD test'))).toBe(false);
    expect(why()).toMatchObject({ title: 'Log in to add another project' });
    expect(why()!.instead).toBeUndefined();
    expect(names()).toEqual(['My robot', 'My clock']);
  });

  it('a project this version cannot open is never touched', () => {
    localStorage.setItem('board-explorer:projects', JSON.stringify([{ id: 'broken', name: 'Broken', parts: [null] }]));
    expect(open(proj('LCD test'))).toBe(true);
    expect(names()).toEqual(['LCD test']);
    expect(P.unreadableProjects().map((u) => u.name)).toEqual(['Broken']);
  });

  it('from lesson to lesson it asks once', () => {
    const lesson = (n: number) => proj(`Lesson ${n}`, { mission: `m${n}` });
    expect(open(lesson(1))).toBe(true);
    P.saveProjects(P.loadProjects().map(work));
    expect(open(lesson(2))).toBe(false);
    expect(why()).toMatchObject({ title: 'Log in to keep what you built', instead: { label: 'Go on to the next lesson' } });
    why()!.instead!.run();
    expect(names()).toEqual(['Lesson 2']);
    P.saveProjects(P.loadProjects().map(work));
    expect(open(lesson(3))).toBe(true);
    expect(names()).toEqual(['Lesson 3']);
    // their own idea is still asked about
    P.saveProjects([work(proj('My robot'))]);
    expect(open(lesson(4))).toBe(false);
    expect(names()).toEqual(['My robot']);
  });
});

describe('what needs an account', () => {
  it('asks a guest to log in and keeps what they wanted', () => {
    const run = vi.fn();
    const copy = proj('Traffic light');
    V.forMembers('copy', run, copy);
    expect(run).not.toHaveBeenCalled();
    expect(why()).toMatchObject({ title: 'Log in to make your own copy', project: copy });
    for (const what of ['share', 'file', 'folder'] as const) {
      V.forMembers(what, run);
      expect(why()!.title).toMatch(/^Log in to /);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('saving to a file is open to everyone when the browser cannot store anything', async () => {
    const { setStorageProblem } = await import('../src/storage');
    setStorageProblem(true);
    const run = vi.fn();
    V.forMembers('file', run);
    expect(run).toHaveBeenCalledOnce();
    V.forMembers('share', run);
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('with an account', () => {
  it('nothing is limited, also while the login is still being checked', async () => {
    P.saveProjects([work(proj('My robot'))]);
    localStorage.setItem('diodebench-auth', JSON.stringify({ user: { id: 'me' } }));
    vi.resetModules();
    P = await import('../src/circuit/project');
    A = await import('../src/account/account');
    V = await import('../src/account/guest');
    expect(A.getAccount().status).toBe('starting');
    expect(open(proj('LCD test'))).toBe(true);
    expect(names()).toEqual(['LCD test', 'My robot']);
    const run = vi.fn();
    V.forMembers('share', run);
    expect(run).toHaveBeenCalledOnce();
  });

  it('nothing is limited in a copy of the site without accounts', async () => {
    vi.resetModules();
    const { SITE } = await import('../src/site');
    SITE.supabase.url = '';
    P = await import('../src/circuit/project');
    A = await import('../src/account/account');
    V = await import('../src/account/guest');
    expect(A.getAccount().status).toBe('off');
    P.saveProjects([work(proj('My robot'))]);
    expect(open(proj('LCD test'))).toBe(true);
    expect(names()).toEqual(['LCD test', 'My robot']);
  });
});
