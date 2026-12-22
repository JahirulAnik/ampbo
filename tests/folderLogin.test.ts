// The folder on the PC belongs to one login: it rests while they are logged out, and nobody else gets the projects.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/circuit/project';
import { FakeDir, makeClient, server, withFolders } from './pretend';

vi.mock('../src/account/client', () => ({ makeClient: () => makeClient() }));

let P: typeof import('../src/circuit/project');
let A: typeof import('../src/account/account');
let F: typeof import('../src/account/folder');
let disk: FakeDir;

/** The app the way it starts when the page is loaded. */
async function load() {
  vi.useRealTimers();
  vi.resetModules();
  P = await import('../src/circuit/project');
  A = await import('../src/account/account');
  F = await import('../src/account/folder');
  vi.useFakeTimers();
  A.startAccount();
  F.startFolder();
  await wait();
}
const wait = (ms = 3000) => vi.advanceTimersByTimeAsync(ms);
const logIn = async (who = 'me') => {
  server.next = who;
  await A.verifyCode(`${who}@example.test`, '123456');
  await wait();
  expect(A.getAccount()).toMatchObject({ status: 'in', userId: who, sync: 'saved' });
};
const proj = (name: string): StudioProject => P.newProject('arduino-uno-r3', name);
const change = (code: string) => P.saveProjects(P.loadProjects().map((p) => ({ ...p, code, updated: p.updated + 1 })));
const here = () => P.loadProjects().map((p) => p.name).sort();
const ROBOT = ['My_robot/My_robot.diodebench', 'My_robot/My_robot.ino'];
const ino = () => disk.at('My_robot/My_robot.ino')!;

beforeEach(async () => {
  server.reset();
  disk = new FakeDir('My projects');
  withFolders(() => disk);
  await load();
  P.saveProjects([proj('My robot')]);
  await logIn();
  await F.connectFolder();
  await wait();
  expect(disk.tree()).toEqual(ROBOT);
});

describe('the folder and the login', () => {
  it('a change right before logging out still reaches the files, and code edited meanwhile arrives at the next login', async () => {
    change('// second version');
    await A.logOut();
    await wait();
    expect(here()).toEqual([]);
    expect(ino().data).toBe('// second version');
    ino().edit('// from the Arduino IDE');
    await logIn();
    await wait();
    expect(P.loadProjects()[0].code).toBe('// from the Arduino IDE');
    expect(ino().data).toBe('// from the Arduino IDE');
    expect(server.row(P.loadProjects()[0].id)!.data).toMatchObject({ code: '// from the Arduino IDE' });
  });

  it('logged out it rests: a guest saves nothing there', async () => {
    await A.logOut();
    P.saveProjects([proj('A visitor was here')]);
    await wait();
    expect(disk.tree()).toEqual(ROBOT);
    await load();
    P.saveProjects([...P.loadProjects(), proj('Next day')]);
    await wait();
    expect(disk.tree()).toEqual(ROBOT);
  });

  it('someone else who logs in here gets nothing from it, and saves nothing there', async () => {
    await A.logOut();
    await logIn('other');
    P.saveProjects([proj('Their clock')]);
    await wait();
    await F.checkFolder();
    expect(here()).toEqual(['Their clock']);
    expect(server.names('other')).toEqual(['Their clock']);
    expect(disk.tree()).toEqual(ROBOT);
    await A.logOut();
    await logIn();
    change('// back again');
    await wait();
    expect(ino().data).toBe('// back again');
  });

  it('a project deleted on another computer does not come back from its file', async () => {
    server.rows.delete(`me/${P.loadProjects()[0].id}`);
    await load();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'in', sync: 'saved' });
    expect(here()).toEqual([]);
    expect(server.names()).toEqual([]);
    expect(disk.tree()).toEqual(ROBOT); // the files stay on the PC
  });

  it('works without internet: the projects are all in this browser', async () => {
    server.offline = server.expired = true;
    await load();
    expect(A.getAccount()).toMatchObject({ status: 'in', sync: 'offline' });
    change('// on the train');
    await wait();
    expect(ino().data).toBe('// on the train');
  });

  it('waits for the projects when they did not arrive after logging in', () => {
    const inn = { status: 'in', userId: 'me' };
    expect(F.folderAccess({ ...inn, sync: 'error' }, 'me', false)).toBe('wait');
    expect(F.folderAccess({ ...inn, sync: 'saving' }, 'me', true)).toBe('wait');
    expect(F.folderAccess({ ...inn, sync: 'saved' }, 'me', true)).toBe('use');
    expect(F.folderAccess({ ...inn, sync: 'saved' }, null, true)).toBe('use'); // chosen before the owner was remembered
    expect(F.folderAccess({ ...inn, sync: 'saved' }, 'other', true)).toBe('none');
    expect(F.folderAccess({ status: 'guest', sync: 'idle' }, null, true)).toBe('none');
    expect(F.folderAccess({ status: 'off', sync: 'idle' }, null, false)).toBe('use');
  });
});
