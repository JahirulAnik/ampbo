// The whole account flow against a pretend Supabase: log in, sync, change, delete, log out.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/circuit/project';
import { asStored, makeClient, page, server, store } from './pretend';

vi.mock('../src/account/client', () => ({ makeClient: () => makeClient() }));

let P: typeof import('../src/circuit/project');
let A: typeof import('../src/account/account');
let G: typeof import('../src/progress');
/** The app the way it starts when the page is loaded: only what this browser stored is left. */
async function load() {
  vi.resetModules();
  P = await import('../src/circuit/project');
  A = await import('../src/account/account');
  G = await import('../src/progress');
}

const proj = (name: string, extra: object = {}): StudioProject => ({ ...P.newProject('arduino-uno-r3', name), ...extra });
const led = { id: 'LED1', type: 'led', x: 0, y: 0, rot: 0 as const, props: {} };
const here = () => P.loadProjects().map((p) => p.name).sort();
const wait = (ms = 2000) => vi.advanceTimersByTimeAsync(ms);
const logIn = async () => {
  await A.verifyCode('me@example.test', '123456');
  await wait();
  expect(A.getAccount()).toMatchObject({ status: 'in', sync: 'saved' });
};

beforeEach(async () => {
  vi.useRealTimers();
  server.reset();
  await load();
  vi.useFakeTimers();
  A.startAccount();
});

describe('projects in the account', () => {
  const newer = (name: string) => proj(name, { parts: [{ id: 'X1', type: 'future-part', x: 0, y: 0, rot: 0, props: {} }] });

  it('logging in brings both sides together, and leaves what this version cannot read alone', async () => {
    const future = newer('Made with a newer version');
    server.put(future);
    server.put(proj('Clock from another computer'));
    store.set('board-explorer:projects', JSON.stringify([{ id: 'broken', name: 'Broken', parts: [null] }, proj('My robot')]));
    await logIn();
    expect(server.names()).toEqual(['Clock from another computer', 'Made with a newer version', 'My robot']);
    expect(server.row(future.id)!.data).toEqual(asStored(future));
    expect(here()).toEqual(['Clock from another computer', 'My robot']);
    expect(P.unreadableProjects().map((u) => u.name)).toEqual(['Broken']);
    expect(server.deletes).toEqual([]);
  });

  it('on a new computer the project they changed last comes first', async () => {
    const at = (name: string, updated: number) => proj(name, { created: 1, updated });
    for (const p of [at('Clock', 200), at('Robot', 900), at('Lamp', 500)]) server.put(p);
    await logIn();
    expect(P.loadProjects().map((p) => p.name)).toEqual(['Robot', 'Lamp', 'Clock']);
  });

  it('a project that gets damaged here deletes nothing online, and comes back from the account', async () => {
    P.saveProjects([proj('My robot'), proj('My clock')]);
    await logIn();
    expect(server.names()).toEqual(['My clock', 'My robot']);
    // this used to empty the list and then delete everything online
    const [robot, clock] = JSON.parse(store.get('board-explorer:projects')!);
    store.set('board-explorer:projects', JSON.stringify([{ ...robot, parts: [null] }, clock]));
    P.saveProjects(P.loadProjects());
    await wait();
    expect(server.names()).toEqual(['My clock', 'My robot']);
    await A.syncNow();
    await wait();
    expect(server.deletes).toEqual([]);
    expect(here()).toEqual(['My clock', 'My robot']);
    expect(P.unreadableProjects()).toEqual([]);
  });

  it('changes and real deletions still reach the account', async () => {
    P.saveProjects([proj('My robot'), proj('My clock')]);
    await logIn();
    const list = P.loadProjects().map((p) => (p.name === 'My clock' ? { ...p, name: 'My better clock', updated: Date.now() + 1 } : p));
    P.saveProjectsSoon(list);
    await wait(2500);
    expect(server.names()).toEqual(['My better clock', 'My robot']);
    P.saveProjects(P.loadProjects().filter((p) => p.name !== 'My robot'));
    await wait();
    expect(server.names()).toEqual(['My better clock']);
    expect(server.deletes).toEqual(['My robot']);
  });

  it('a project deleted on another computer goes away here too', async () => {
    const robot = proj('My robot');
    P.saveProjects([robot, proj('My clock')]);
    await logIn();
    server.rows.delete(`me/${robot.id}`);
    await A.syncNow();
    expect(here()).toEqual(['My clock']);
  });

  it('offline changes wait here and are saved later', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    server.offline = true;
    P.saveProjects([...P.loadProjects(), proj('Made on the train')]);
    await wait();
    expect(A.getAccount().sync).toBe('offline');
    expect(server.names()).toEqual(['My robot']);
    server.offline = false;
    await wait(61_000);
    expect(server.names()).toEqual(['Made on the train', 'My robot']);
  });

  it('logging out clears this browser, but keeps what never reached the account', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    store.set('board-explorer:projects', JSON.stringify([...JSON.parse(store.get('board-explorer:projects')!), { id: 'broken', name: 'Broken', parts: [null] }]));
    await A.logOut();
    await wait();
    expect(here()).toEqual([]);
    expect(P.unreadableProjects().map((u) => u.name)).toEqual(['Broken']);
    expect(server.names()).toEqual(['My robot']);
    expect(A.getAccount().status).toBe('guest');
  });

  it('logging out with an example nobody touched does not say that something could not be saved', async () => {
    P.saveProjects([proj('Blinking LED', { starter: true }), proj('My robot')]);
    await logIn();
    expect(server.names()).toEqual(['My robot']);
    await A.logOut();
    await wait();
    expect(here()).toEqual([]);
    expect(A.getAccount().toast).toMatch(/^Logged out\. Your projects are safe/);
  });
});

describe('a login from when the app had another name', () => {
  it('still counts, and moves to the new name', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    for (const old of ['diodebench-auth', 'circuitnest-auth']) {
      store.set(old, store.get('ampbo-auth')!);
      store.delete('ampbo-auth');
      await load();
      expect(A.getAccount().status).toBe('starting');
      A.startAccount();
      await wait();
      expect(A.getAccount()).toMatchObject({ status: 'in', userId: 'me', sync: 'saved' });
      expect(store.has(old)).toBe(false);
      expect(here()).toEqual(['My robot']);
    }
  });

  it('does not take the place of a newer one', async () => {
    store.set('diodebench-auth', JSON.stringify({ user: { id: 'somebody else' } }));
    store.set('ampbo-auth', JSON.stringify({ user: { id: 'me' } }));
    await load();
    expect(JSON.parse(store.get('ampbo-auth')!).user.id).toBe('me');
    expect(store.has('diodebench-auth')).toBe(false);
  });
});

describe('an old login without internet', () => {
  it('still counts: they stay logged in, nothing gets lost, and it is saved when the internet is back', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    // the next day, on the train
    server.offline = server.expired = true;
    await load();
    expect(A.getAccount().status).toBe('starting'); // known before anything is asked
    A.startAccount();
    expect(A.getAccount()).toMatchObject({ status: 'in', userId: 'me' });
    await wait(100);
    expect(A.getAccount()).toMatchObject({ status: 'in', userId: 'me', sync: 'offline' });
    P.saveProjects([...P.loadProjects(), proj('Made on the train')]);
    await wait();
    expect(here()).toEqual(['Made on the train', 'My robot']);
    expect(server.names()).toEqual(['My robot']);
    server.renewLogin();
    await wait(100); // right away, not at the next try
    expect(A.getAccount().sync).toBe('saved');
    expect(server.names()).toEqual(['Made on the train', 'My robot']);
  });

  it('an answer given to nobody never looks like an empty account', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    store.delete('ampbo-auth'); // the server sees nobody, and would answer with an empty list
    await A.syncNow();
    expect(A.getAccount().sync).toBe('offline');
    expect(here()).toEqual(['My robot']);
    expect(server.deletes).toEqual([]);
  });

  it('a login that ended by itself makes them a guest, with their projects still in this browser', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    server.endLogin();
    await wait(10);
    expect(A.getAccount().status).toBe('guest');
    expect(here()).toEqual(['My robot']);
    expect(server.names()).toEqual(['My robot']);
  });
});

describe('going on after logging in', () => {
  const ask = (project: StudioProject) => A.askLogin({ title: 'Log in to keep both projects', text: '', project });

  it('what they wanted to open is waiting, next to what they built', async () => {
    P.saveProjects([proj('My robot', { parts: [led] })]);
    const next = proj('Traffic light');
    ask(next);
    await A.sendEmailLink('me@example.test');
    A.closeAccount(); // reading the email
    await logIn();
    expect(here()).toEqual(['My robot', 'Traffic light']);
    expect(server.names()).toEqual(['My robot', 'Traffic light']);
    expect(P.selectedProject()).toBe(next.id);
    expect(page.hash).toBe('#/workbench');
    expect(A.getAccount().toast).toBe('Logged in. Your 2 projects are saved in your account.');
  });

  it('an example nobody changed makes room for it', async () => {
    const looked = proj('Night light');
    P.rememberMade(looked);
    P.saveProjects([looked]);
    ask(proj('Traffic light'));
    await logIn();
    expect(here()).toEqual(['Traffic light']);
    expect(server.names()).toEqual(['Traffic light']);
  });

  it('with a login email on its way, the last thing they wanted counts', async () => {
    ask(proj('Traffic light'));
    await A.sendEmailLink('me@example.test');
    A.closeAccount();
    ask(proj('Night light'));
    A.closeAccount();
    await logIn();
    expect(here()).toEqual(['Night light']);
  });

  it('a lesson they already started in the account opens there, not a second time', async () => {
    const started = proj('Hello, LED', { mission: 'blink-builtin', parts: [led] });
    server.put(started);
    const again = proj('Hello, LED', { mission: 'blink-builtin' });
    ask(again);
    await logIn();
    expect(P.loadProjects()).toEqual([started]);
    expect(P.selectedProject()).toBe(started.id);
    // built on this one before logging in: both stay
    await A.logOut();
    P.saveProjects([{ ...again, parts: [led, { ...led, id: 'LED2' }], updated: again.updated + 1 }]);
    await logIn();
    expect(here()).toEqual(['Hello, LED', 'Hello, LED']);
  });

  it('another open tab only hears about the login: the tab they are in goes on', async () => {
    ask(proj('Traffic light'));
    await A.sendEmailLink('me@example.test');
    server.loggedInElsewhere();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'in', open: false });
    expect(A.getAccount().toast).toBeUndefined();
    expect(here()).toEqual([]);
    expect(store.has('board-explorer:login-return')).toBe(true);
  });

  it('a login cancelled at GitHub: back on their page, and what they wanted waits for the next try', async () => {
    page.hash = '#/parts/lcd';
    ask(proj('LCD test'));
    await A.loginWithGitHub();
    Object.assign(page, { search: '?error=access_denied&error_description=The+user+has+denied+your+application+access.', hash: '' });
    await load();
    A.startAccount();
    expect(A.getAccount()).toMatchObject({ status: 'guest', open: true, note: { kind: 'error', text: 'The login was cancelled.' } });
    expect(page).toMatchObject({ search: '', hash: '#/parts/lcd' });
    await A.sendEmailLink('me@example.test');
    await logIn();
    expect(here()).toEqual(['LCD test']);
  });
});

describe('the link in the login email', () => {
  const ask = (project: StudioProject) => A.askLogin({ title: 'Log in to keep both projects', text: '', project });
  /** The page the way the browser opens it after a click on the link. Returns every status it goes through. */
  const openLink = async (key = 'key') => {
    Object.assign(page, { search: `?token_hash=${key}&type=email`, hash: '' });
    await load();
    const seen = [A.getAccount().status];
    A.onAccountChange(() => seen.push(A.getAccount().status));
    A.startAccount();
    expect(page.search).toBe(''); // it works once: loading the page again does not try it again
    return seen;
  };
  beforeEach(() => void server.links.add('key'));

  it('logs in at once in the browser that asked for it, and goes on where they were', async () => {
    page.hash = '#/parts/lcd';
    ask(proj('LCD test'));
    await A.sendEmailLink('me@example.test');
    const seen = await openLink();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'in', open: false, sync: 'saved', toast: 'Logged in. “LCD test” is saved in your account.' });
    expect(seen).not.toContain('guest'); // no login window in between
    expect(here()).toEqual(['LCD test']);
    expect(page.hash).toBe('#/workbench');
  });

  it('asks first in any other browser: only the click uses the link', async () => {
    P.saveProjects([proj('My robot')]);
    await openLink();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'guest', open: true, link: true });
    expect(server.links.has('key')).toBe(true);
    // closed: they type the code on their computer instead
    A.closeAccount();
    await A.loginWithLink();
    expect(A.getAccount()).toMatchObject({ status: 'guest', open: false, link: undefined });
    expect(server.links.has('key')).toBe(true);
    const seen = await openLink();
    seen.length = 0;
    void A.loginWithLink();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'in', open: false, link: undefined, sync: 'saved' });
    expect(seen).not.toContain('guest');
    expect(server.names()).toEqual(['My robot']);
  });

  it('asks first too when they asked for it long ago, or went to GitHub instead', async () => {
    await A.sendEmailLink('me@example.test');
    vi.setSystemTime(Date.now() + 61 * 60_000);
    await openLink();
    expect(A.getAccount()).toMatchObject({ status: 'guest', link: true });
    A.closeAccount();
    await A.sendEmailLink('me@example.test');
    await A.loginWithGitHub();
    await openLink();
    expect(A.getAccount()).toMatchObject({ status: 'guest', link: true });
  });

  it('used or too old: says so, and what they wanted waits for the next try', async () => {
    page.hash = '#/parts/lcd';
    ask(proj('LCD test'));
    await A.sendEmailLink('me@example.test');
    await openLink('old');
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'guest', open: true, link: undefined, note: { kind: 'error', text: 'That login link has expired or was already used. Ask for a new one.' } });
    expect(page.hash).toBe('#/parts/lcd');
    await A.sendEmailLink('me@example.test');
    await logIn();
    expect(here()).toEqual(['LCD test']);
  });

  it('without internet it can be tried again', async () => {
    ask(proj('LCD test'));
    await A.sendEmailLink('me@example.test');
    server.offline = true;
    await openLink();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'guest', open: true, link: true, note: { kind: 'error', text: expect.stringMatching(/internet/) } });
    server.offline = false;
    void A.loginWithLink();
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'in', open: false, note: undefined });
    expect(here()).toEqual(['LCD test']);
  });

  it('changes nothing for someone who is logged in', async () => {
    P.saveProjects([proj('My robot')]);
    await logIn();
    server.next = 'other';
    await openLink();
    expect(A.getAccount().toast).toBe('You are already logged in here.');
    await wait();
    expect(A.getAccount()).toMatchObject({ status: 'in', userId: 'me', open: false, sync: 'saved' });
    expect(server.links.has('key')).toBe(true);
    expect(here()).toEqual(['My robot']);
  });
});

describe('messages of the login server in plain words', () => {
  it.each([
    ['For security purposes, you can only request this after 45 seconds.', 'over_email_send_rate_limit', 'We sent you an email just now. Wait 45 seconds, then you can ask for a new one.'],
    ['email rate limit exceeded', 'over_email_send_rate_limit', 'Too many login emails were sent just now. Try again later, or use GitHub.'],
    ['Request rate limit reached', 'over_request_rate_limit', 'That was too often. Wait a few minutes, then try again.'],
    ['Error sending magic link email', 'unexpected_failure', 'The login email could not be sent. Try again later, or use GitHub.'],
    ['Email address "a@example.com" cannot be used as it is not authorized', 'email_address_not_authorized', 'Login by email is not open to everyone yet. Use GitHub for now.'],
    ['Unable to validate email address: invalid format', 'validation_failed', 'Please check the email address.'],
    ['OAuth state has expired', 'bad_oauth_state', 'The login could not be finished. Please try again.'],
    ['Failed to fetch dynamically imported module: https://example.test/a.js', undefined, 'Cannot reach the server. Check your internet connection and try again.'],
  ])('%s', (message, code, text) => expect(A.friendlyError(message, code)).toBe(text));
});

describe('finished lessons', () => {
  const saved = (owner = 'me') => server.row('_progress', owner)?.data;

  it('go into the account, come together from every computer, and leave with the logout', async () => {
    G.markDone('missions', 'first-led');
    await logIn();
    expect(saved()).toEqual({ missions: ['first-led'], lessons: [] });
    // finished on another computer meanwhile
    server.rows.set('me/_progress', { owner: 'me', id: '_progress', name: '', data: { missions: ['first-led', 'dimmer'], lessons: [] } });
    G.markDone('lessons', 'voltage');
    await wait(2500);
    expect(saved()).toEqual({ missions: ['first-led', 'dimmer'], lessons: ['voltage'] });
    expect(G.getProgress()).toEqual({ missions: ['first-led', 'dimmer'], lessons: ['voltage'] });
    await A.logOut();
    expect(G.getProgress()).toEqual({ missions: [], lessons: [] });
    await logIn();
    expect(G.getProgress()).toEqual({ missions: ['first-led', 'dimmer'], lessons: ['voltage'] });
    expect(here()).toEqual([]);
    expect(server.deletes).toEqual([]);
  });

  it('stay here on logging out when they could not be saved', async () => {
    await logIn();
    server.offline = true;
    G.markDone('missions', 'first-led');
    await A.logOut();
    expect(G.getProgress().missions).toEqual(['first-led']);
  });

  it('something unreadable in the account counts as nothing', () => {
    for (const bad of [null, 'x', { missions: 'all', lessons: [1] }, []]) expect(G.readProgress(bad)).toEqual({ missions: [], lessons: [] });
  });
});

describe('someone else on this computer', () => {
  it('gets neither the projects nor the finished lessons of the person before', async () => {
    P.saveProjects([proj('My robot')]);
    G.markDone('missions', 'first-led');
    await logIn();
    server.endLogin(); // not logged out: the projects are still in this browser
    await wait(10);
    server.next = 'other';
    await logIn();
    expect(here()).toEqual([]);
    expect(G.getProgress()).toEqual({ missions: [], lessons: [] });
    expect(server.names('other')).toEqual([]);
    expect(server.names('me')).toEqual(['My robot']);
    expect(A.getAccount().toast).toBe('Logged in. What you build is saved in your account.');
  });
});
