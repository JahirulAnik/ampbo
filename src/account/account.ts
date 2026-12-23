import { useSyncExternalStore } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { SITE } from '../site';
import {
  forgetMade,
  isUntouched,
  isUntouchedStarter,
  loadProjects,
  onProjectsSaved,
  readProject,
  rememberMade,
  replaceProjects,
  selectedProject,
  unreadableProjects,
  type StudioProject,
  type UnreadableProject,
} from '../circuit/project';
import { NO_PROGRESS, getProgress, joinProgress, onProgress, readProgress, replaceProgress, sameProgress, type Progress } from '../progress';
import { getItem, getJson, removeItem, setItem } from '../storage';
import { fingerprint, localChanges, planSync } from './sync';
import type { Client } from './client';
// The account: logging in (email link or GitHub) and keeping the projects and lesson progress of this browser and the account in step.
// The browser stays the working copy, so everything works offline too; the account gets each change a moment later.
// What people can do without an account is in guest.ts.

const AUTH_KEY = 'diodebench-auth';
// The app was called CircuitNest before: people logged in then stay logged in.
const OLD_AUTH_KEY = 'circuitnest-auth';
const oldLogin = getItem(OLD_AUTH_KEY);
if (oldLogin && !getItem(AUTH_KEY)) {
  setItem(AUTH_KEY, oldLogin);
  removeItem(OLD_AUTH_KEY);
}
const BASE_KEY = 'board-explorer:sync-base';
const RETURN_KEY = 'board-explorer:login-return';
/** As long as a login link works. */
const HOUR = 3_600_000;
/** A project bigger than this is not saved online (the database allows 500 kB). */
const MAX_BYTES = 450_000;
/** The row next to the projects that holds the finished lessons and missions. */
const PROGRESS_ID = '_progress';

export type SyncState = 'idle' | 'saving' | 'saved' | 'offline' | 'error';
export interface Note {
  kind: 'ok' | 'error' | 'info';
  text: string;
}
/** Why the login window opened, when it was not the "Log in" button. */
export interface LoginReason {
  title: string;
  text: string;
  /** What they were about to open: it is waiting for them when they come back logged in. */
  project?: StudioProject;
  /** What they can do instead, without an account. */
  instead?: { text: string; label: string; run: () => void };
}
export interface AccountState {
  /** off: accounts are not set up for this copy of the site. starting: a login is stored, and is being checked. */
  status: 'off' | 'guest' | 'starting' | 'in';
  userId?: string;
  email?: string;
  /** Name and username from GitHub (empty for email logins). */
  name?: string;
  username?: string;
  /** How they logged in: 'github' or 'email'. */
  provider?: string;
  sync: SyncState;
  syncedAt?: number;
  syncError?: string;
  /** A message for the account window: a login problem, or what happened on logging out. */
  note?: Note;
  /** The login window is open. */
  open: boolean;
  /** A login link was opened in a browser that did not ask for it: the window asks before it logs in here. */
  link?: boolean;
  why?: LoginReason;
  /** A short message at the bottom of the page (after logging out, for example). */
  toast?: string;
}

const configured = () => Boolean(SITE.supabase.url && SITE.supabase.key);
const LOGGED_OUT = { status: 'guest', userId: undefined, email: undefined, name: undefined, username: undefined, provider: undefined, sync: 'idle', syncError: undefined } as const;
/** The login kept in this browser. Without internet nobody can confirm it, but it still counts. */
const storedUser = (): User | null => getJson<{ user?: User } | null>(AUTH_KEY, null)?.user ?? null;
const loginComing = () => {
  const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  return q.has('code') || (q.has('token_hash') && askedHere());
};
// known from the first moment, so no page takes someone who is logged in for a guest
let state: AccountState = { status: !configured() ? 'off' : storedUser() || loginComing() ? 'starting' : 'guest', sync: 'idle', open: false };
const listeners = new Set<() => void>();
function set(patch: Partial<AccountState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
/** Calls fn after every change of the account state. Returns a function that stops it. */
export const onAccountChange = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getAccount = () => state;
export function useAccount(): AccountState {
  return useSyncExternalStore(onAccountChange, getAccount);
}

export const openAccount = () => set({ open: true, why: undefined });
/** Opens the login window and says what logging in is needed for. */
export function askLogin(why: LoginReason) {
  set({ open: true, why, note: undefined });
  if (getItem(RETURN_KEY)) rememberPage(); // a login email is already on its way: it leads to what they want now
}
export function closeAccount() {
  waiting = undefined;
  linkKey = null;
  set({ open: false, note: undefined, why: undefined, link: undefined });
}
let toastTimer = 0;
export function showToast(text: string) {
  clearTimeout(toastTimer);
  set({ toast: text });
  toastTimer = window.setTimeout(() => set({ toast: undefined }), 6000);
}
export const hideToast = () => set({ toast: undefined });

// ---------- the Supabase client (loaded on demand) ----------

let client: Client | null = null;
let loading: Promise<Client> | null = null;
function getClient(): Promise<Client> {
  if (client) return Promise.resolve(client);
  loading ??= import('./client')
    .then((m) => {
      const c = m.makeClient(AUTH_KEY);
      // the callback must not wait for other client calls, so the work runs right after it
      c.auth.onAuthStateChange((_event, session) => setTimeout(() => applySession(session), 0));
      client = c;
      return c;
    })
    .catch((e) => {
      loading = null;
      throw e;
    });
  return loading;
}

// ---------- the login link coming back ----------

function urlInfo() {
  const search = new URLSearchParams(location.search);
  // pages use #/…; anything else in the hash came from the login server
  const hash = location.hash && !location.hash.startsWith('#/') ? new URLSearchParams(location.hash.slice(1)) : new URLSearchParams();
  const get = (k: string) => search.get(k) ?? hash.get(k);
  const kind = get('error');
  // GitHub comes back with ?code=…, the link in the login email with ?token_hash=… (see supabase/login-email.html)
  return { code: search.get('code'), key: get('token_hash'), error: get('error_description') ?? kind, errorCode: `${get('error_code') ?? ''} ${kind ?? ''}` };
}

function cleanUrl() {
  const url = new URL(location.href);
  for (const k of ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description', 'sb']) url.searchParams.delete(k);
  if (url.hash && !url.hash.startsWith('#/')) url.hash = '';
  history.replaceState(history.state, '', url.toString());
}

/** Where they started logging in, and what they were about to open there. */
interface Return {
  hash?: string;
  at?: number;
  project?: unknown;
  /** They asked for a login email here. */
  mail?: boolean;
}
function askedHere(): boolean {
  const r = getJson<Return | null>(RETURN_KEY, null);
  return Boolean(r?.mail) && Date.now() - (r?.at ?? 0) <= HOUR;
}
/** What they were about to open when a login did not work: still there for the next try. */
let waiting: unknown;
/** The one-time key of a login link that was opened here and not used yet. */
let linkKey: string | null = null;
const rememberPage = (mail = askedHere()) => setItem(RETURN_KEY, JSON.stringify({ hash: location.hash, at: Date.now(), project: state.why?.project ?? waiting, mail } satisfies Return));
/** The page and project from up to an hour ago, once. */
function takeReturn(): Return | null {
  const r = getJson<Return | null>(RETURN_KEY, null);
  removeItem(RETURN_KEY);
  return r && Date.now() - (r.at ?? 0) <= HOUR ? r : null;
}
/** Back to the page they were on when they started logging in. */
function restorePage(r: Return | null) {
  if (r?.hash?.startsWith('#/') && (!location.hash || location.hash === '#/' || location.hash === '#/home')) location.hash = r.hash;
}
/** Logged in: opens the project they wanted, or goes back to their page. */
function goOn(r: Return) {
  const wanted = r.project ? readProject(r.project).project : undefined;
  if (!wanted) return restorePage(r);
  // an example or lesson they only looked at makes room for it; what they built stays
  const others = loadProjects().filter((p) => p.id !== wanted.id && !isUntouched(p));
  rememberMade(wanted);
  replaceProjects([wanted, ...others], undefined, wanted.id);
  location.hash = '#/workbench';
}
/** The login did not work: they are back on their page, and what they wanted waits for the next try. */
function loginFailed(text: string) {
  const r = takeReturn();
  waiting = r?.project;
  restorePage(r);
  set({ note: { kind: 'error', text }, open: true });
}
const redirectTo = () => `${location.origin}${location.pathname}`;

const NO_INTERNET = 'Cannot reach the server. Check your internet connection and try again.';
const NOT_FINISHED = 'The login could not be finished. Please try again.';
export function friendlyError(message: string, code?: string | null): string {
  const m = `${message} ${code ?? ''}`;
  if (/oauth.?state|flow.?state|code.?verifier/i.test(m)) return NOT_FINISHED; // GitHub: took too long, or began in another browser
  if (/otp_expired|expired|invalid.*link|link.*invalid/i.test(m)) return 'That login link has expired or was already used. Ask for a new one.';
  const wait = /after (\d+) seconds?/i.exec(m);
  if (wait) return `We sent you an email just now. Wait ${wait[1]} seconds, then you can ask for a new one.`;
  if (/email.?rate.?limit|email_send_rate_limit/i.test(m)) return 'Too many login emails were sent just now. Try again later, or use GitHub.';
  if (/rate.?limit|too many|429/i.test(m)) return 'That was too often. Wait a few minutes, then try again.';
  if (/error sending/i.test(m)) return 'The login email could not be sent. Try again later, or use GitHub.';
  if (/provider is not enabled|unsupported provider/i.test(m)) return 'Logging in with GitHub is not switched on yet. Use the email link for now.';
  if (/not.?authorized/i.test(m)) return 'Login by email is not open to everyone yet. Use GitHub for now.';
  if (/signups? not allowed/i.test(m)) return 'New accounts cannot be made right now.';
  if (/valid email|invalid email|email address.*invalid|unable to validate email/i.test(m)) return 'Please check the email address.';
  if (/access_denied/i.test(m)) return 'The login was cancelled.';
  if (/failed to fetch|networkerror|network request failed|load failed|imported module|importing a module/i.test(m)) return NO_INTERNET;
  return message;
}

// ---------- start ----------

let started = false;
/** This tab finished the login itself (other open tabs only hear about it). */
let loginHere = false;
/** The link from the email is being checked: until then the library reports that nobody is logged in, which is no answer yet. */
let checkingLink = false;
let lastFull = 0;
let pushTimer = 0;
let pushKind: 'full' | 'push' = 'push';
let retryTimer = 0;

/** Called once when the app starts. Loads the login code only when needed. */
export function startAccount() {
  if (started || state.status === 'off') return;
  started = true;
  onProjectsSaved(() => schedule('push'));
  onProgress(() => schedule('full')); // joined with what was finished on other computers
  window.addEventListener('online', () => state.status === 'in' && void run('full'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.status === 'in' && Date.now() - lastFull > 60_000) void run('full');
  });
  const { code, key, error, errorCode } = urlInfo();
  if (error) {
    cleanUrl();
    loginFailed(friendlyError(error, errorCode));
  }
  if (key) {
    cleanUrl(); // it works once: loading the page again must not try it again
    if (storedUser()) showToast('You are already logged in here.');
    else {
      linkKey = key;
      // Asked for in this browser: log in. Anywhere else a click comes first, so a mail program that looks at every link does not
      // use it up, and nobody lands in someone else's account by opening a link.
      if (askedHere()) void loginWithLink();
      else set({ link: true, open: true });
      return;
    }
  }
  if (code || getItem(AUTH_KEY)) {
    set({ status: 'starting' });
    if (!code && storedUser()) applySession(null); // logged in before: no need to wait for the server
    void boot(Boolean(code));
  }
}

async function boot(fromLink: boolean) {
  try {
    const c = await getClient();
    loginHere = fromLink;
    const { data } = await c.auth.getSession(); // also finishes a login that just came back
    if (fromLink) cleanUrl();
    applySession(data.session);
    if (fromLink && !data.session) {
      loginHere = false;
      loginFailed(NOT_FINISHED);
    }
  } catch {
    if (storedUser()) applySession(null);
    else set({ ...LOGGED_OUT, note: { kind: 'error', text: friendlyError('Failed to fetch') }, open: fromLink });
  }
}

function applySession(session: Session | null) {
  // Without internet an old login cannot be renewed, and the session comes back empty. The login itself is still stored:
  // they stay logged in, and changes wait until the internet is back. A login that really ended is no longer stored.
  const u = session?.user ?? storedUser();
  if (!u) {
    if (state.status !== 'guest' && !checkingLink) set({ ...LOGGED_OUT });
    return;
  }
  const m = (u.user_metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const fresh = state.userId !== u.id;
  set({
    status: 'in',
    userId: u.id,
    email: u.email || str(m.email),
    name: str(m.full_name) ?? str(m.name),
    username: str(m.user_name) ?? str(m.preferred_username),
    provider: str(u.app_metadata?.provider),
    open: false,
    note: undefined,
    why: undefined,
    link: undefined,
  });
  if (!fresh) {
    if (session && (state.sync === 'offline' || state.sync === 'error')) void run('full'); // the login is renewed: save what waited
    return;
  }
  const here = loginHere;
  loginHere = false;
  const back = here ? takeReturn() : null;
  if (back) goOn(back);
  const theirs = otherAccountBase(u.id); // someone else's projects, if they are still in this browser
  const moved = loadProjects().filter((p) => !isUntouchedStarter(p) && !(theirs && p.id in theirs));
  void run('full').then(() => {
    if (state.sync !== 'saved') return;
    forgetMade();
    if (!here) return;
    showToast(
      moved.length > 1
        ? `Logged in. Your ${moved.length} projects are saved in your account.`
        : moved.length
          ? `Logged in. “${moved[0].name}” is saved in your account.`
          : 'Logged in. What you build is saved in your account.',
    );
  });
}

// ---------- login and logout ----------

/** Sends the login email. Returns a problem to show, or null when sent. */
export async function sendEmailLink(email: string): Promise<string | null> {
  try {
    const c = await getClient();
    rememberPage(true);
    const { error } = await c.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirectTo() } });
    return error ? friendlyError(error.message, error.code) : null;
  } catch (e) {
    return friendlyError(String(e));
  }
}

/** Logs in with the link from the email. It works in every browser, also in one that did not ask for it. */
export async function loginWithLink(): Promise<void> {
  const key = linkKey;
  if (!key) return;
  linkKey = null;
  checkingLink = true;
  set({ status: 'starting', link: undefined, note: undefined });
  let problem: string | null;
  try {
    const c = await getClient();
    loginHere = true;
    const { error } = await c.auth.verifyOtp({ token_hash: key, type: 'email' });
    problem = error && friendlyError(error.message, error.code);
  } catch (e) {
    problem = friendlyError(String(e));
  }
  checkingLink = false;
  if (!problem) return;
  loginHere = false;
  set({ ...LOGGED_OUT });
  if (problem !== NO_INTERNET) return loginFailed(problem);
  // no internet: the link is still good
  linkKey = key;
  set({ link: true, open: true, note: { kind: 'error', text: problem } });
}

/** Logs in with the code from the email (for people who read it on another device). */
export async function verifyCode(email: string, code: string): Promise<string | null> {
  try {
    const c = await getClient();
    if (state.why?.project) rememberPage();
    loginHere = true;
    const { error } = await c.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' });
    if (!error) return null;
    loginHere = false;
    return /expired|invalid/i.test(error.message) ? 'That code is wrong or too old. Check it, or ask for a new email.' : friendlyError(error.message, error.code);
  } catch (e) {
    return friendlyError(String(e));
  }
}

/** Goes to GitHub to log in; GitHub sends the browser back here. Returns a problem to show if it could not start. */
export async function loginWithGitHub(): Promise<string | null> {
  try {
    const c = await getClient();
    // GitHub not switched on yet would end on a bare error page of the login server: say so here instead
    const on = await fetch(`${SITE.supabase.url}/auth/v1/settings`, { headers: { apikey: SITE.supabase.key } })
      .then((r) => r.json() as Promise<{ external?: Record<string, boolean> }>)
      .then((s) => s.external?.github !== false)
      .catch(() => true);
    if (!on) return friendlyError('provider is not enabled');
    rememberPage(false);
    const { error } = await c.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: redirectTo() } });
    return error ? friendlyError(error.message, error.code) : null;
  } catch (e) {
    return friendlyError(String(e));
  }
}

/** Saves what is left, then logs out and removes the account's projects from this browser (they stay in the account). */
export async function logOut() {
  const uid = state.userId;
  if (!uid) return;
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  await settle();
  await run(progressSaved(uid) ? 'push' : 'full');
  const base = readBase(uid);
  // an example nobody touched is nothing to keep: the Workbench makes a new one
  const keep = loadProjects().filter((p) => !isUntouchedStarter(p) && base[p.id] !== fingerprint(p));
  if (progressSaved(uid)) replaceProgress(NO_PROGRESS);
  set({ ...LOGGED_OUT });
  // projects this version cannot open leave too, when they are safe in the account
  replaceProjects(keep, (u) => u.id !== null && u.id in base);
  removeItem(BASE_KEY);
  await client?.auth.signOut({ scope: 'local' }).catch(() => undefined);
  removeItem(AUTH_KEY); // also when the login code could not be loaded
  showToast(
    keep.length
      ? `Logged out. ${keep.length === 1 ? 'One project' : `${keep.length} projects`} could not be saved online yet, so ${keep.length === 1 ? 'it stays' : 'they stay'} in this browser.`
      : 'Logged out. Your projects are safe in your account and come back when you log in.',
  );
}

/** Deletes the account and every project saved in it. The copies in this browser stay. */
export async function deleteAccount(): Promise<string | null> {
  if (!state.userId) return 'You are not logged in.';
  const c = await confirmedClient(state.userId).catch(() => null);
  if (!c) return friendlyError('Failed to fetch');
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  await settle();
  const { error } = await c.rpc('delete_my_account');
  if (error) return friendlyError(error.message, error.code);
  set({ ...LOGGED_OUT });
  removeItem(BASE_KEY);
  await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
  removeItem(AUTH_KEY);
  showToast('Your account and the projects saved in it are deleted. The copies in this browser stay here until you delete them.');
  return null;
}

// ---------- keeping projects in step ----------

type Base = { user: string; items: Record<string, string>; progress?: Progress };
const storedBase = () => getJson<Base | null>(BASE_KEY, null, (v) => typeof (v as Base).user === 'string' && typeof (v as Base).items === 'object' && (v as Base).items !== null);
function readBase(uid: string): Record<string, string> {
  const b = storedBase();
  return b && b.user === uid ? b.items : {};
}
function writeBase(uid: string, items: Record<string, string>, progress?: Progress) {
  const b = storedBase();
  setItem(BASE_KEY, JSON.stringify({ user: uid, items, progress: progress ?? (b?.user === uid ? b.progress : undefined) } satisfies Base));
}
/** Every finished lesson of this browser is in the account. */
function progressSaved(uid: string): boolean {
  const b = storedBase();
  return sameProgress(getProgress(), readProgress(b?.user === uid ? b.progress : undefined));
}
/** The projects of this browser and the account came together at least once since logging in. */
export const accountArrived = () => storedBase()?.user === state.userId;
/** The account that synced in this browser before, if it was someone else. */
function otherAccountBase(uid: string): Record<string, string> | null {
  const b = storedBase();
  return b && b.user !== uid ? b.items : null;
}

/** The client with a confirmed login. Without one the server's answer could look like an empty account. */
async function confirmedClient(uid: string): Promise<Client> {
  if (navigator.onLine === false) throw new Error('Failed to fetch'); // renewing a login would try for half a minute
  const c = await getClient();
  const { data } = await c.auth.getSession();
  if (data.session?.user.id !== uid) throw new Error('Failed to fetch'); // no internet, so the login could not be renewed
  return c;
}

let running: Promise<void> | null = null;
let queued: 'full' | 'push' | null = null;
function run(kind: 'full' | 'push'): Promise<void> {
  if (running) {
    if (queued !== 'full') queued = kind;
    return running;
  }
  running = (kind === 'full' ? syncAll() : pushChanges()).finally(() => {
    running = null;
    const k = queued;
    queued = null;
    if (k) void run(k);
  });
  return running;
}
async function settle() {
  while (running) await running;
}

function schedule(kind: 'full' | 'push') {
  if (state.status !== 'in') return;
  if (kind === 'full') pushKind = 'full';
  clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    const k = pushKind;
    pushKind = 'push';
    void run(k);
  }, 1500);
}

/** Saves projects in the account. Returns the names of projects too big to save. */
async function save(c: Client, uid: string, list: StudioProject[]): Promise<string[]> {
  const tooBig: string[] = [];
  const rows = list.flatMap((p) => {
    if (p.id.length > 64 || p.id === PROGRESS_ID) return [];
    if (JSON.stringify(p).length > MAX_BYTES) {
      tooBig.push(p.name);
      return [];
    }
    return [{ owner: uid, id: p.id, name: p.name.slice(0, 200), data: p, updated_at: new Date(p.updated || Date.now()).toISOString() }];
  });
  for (let i = 0; i < rows.length; i += 20) {
    const { error } = await c.from('projects').upsert(rows.slice(i, i + 20), { onConflict: 'owner,id' });
    if (error) throw error;
  }
  return tooBig;
}
async function saveProgress(c: Client, uid: string, p: Progress) {
  const { error } = await c.from('projects').upsert([{ owner: uid, id: PROGRESS_ID, name: 'Finished lessons', data: p, updated_at: new Date().toISOString() }], { onConflict: 'owner,id' });
  if (error) throw error;
}
async function del(c: Client, uid: string, ids: string[]) {
  for (let i = 0; i < ids.length; i += 50) {
    const { error } = await c.from('projects').delete().eq('owner', uid).in('id', ids.slice(i, i + 50));
    if (error) throw error;
  }
}

function failed(e: unknown) {
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  const offline = !navigator.onLine || /failed to fetch|networkerror|load failed/i.test(msg);
  set({ sync: offline ? 'offline' : 'error', syncError: offline ? undefined : friendlyError(msg) });
  clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => state.status === 'in' && void run('full'), offline ? 60_000 : 30_000);
}
function done(tooBig: string[]) {
  if (tooBig.length) set({ sync: 'error', syncError: `Too big to save online: ${tooBig.join(', ')}. ${tooBig.length === 1 ? 'It stays' : 'They stay'} in this browser.` });
  else set({ sync: 'saved', syncedAt: Date.now(), syncError: undefined });
}

/** Downloads the account's projects and finished lessons and merges them with this browser's. */
async function syncAll() {
  const uid = state.userId;
  if (!uid) return;
  set({ sync: 'saving' });
  try {
    const c = await confirmedClient(uid);
    const { data, error } = await c.from('projects').select('id, data').limit(1000);
    if (error) throw error;
    if (state.userId !== uid) return;
    const rows = (data ?? []).filter((r) => r.id !== PROGRESS_ID);
    const online = readProgress((data ?? []).find((r) => r.id === PROGRESS_ID)?.data);
    let local = loadProjects();
    // someone else synced in this browser before: their projects are in their account, so they leave this browser
    const other = otherAccountBase(uid);
    if (other) local = local.filter((p) => !(p.id in other));
    const progress = other ? online : joinProgress(online, getProgress());
    replaceProgress(progress);
    const plan = planSync(local, unreadableProjects(), rows, readBase(uid));
    const { base, merged: m, repaired } = plan;
    const forget = (u: UnreadableProject) => u.id !== null && (repaired.has(u.id) || Boolean(other && u.id in other));
    if (m.changed || other || repaired.size) replaceProjects(m.local, forget, m.twins[selectedProject()]);
    const next = { ...plan.untouched, ...m.base };
    const undo = (id: string) => (base[id] === undefined ? delete next[id] : (next[id] = base[id]));
    let problem: unknown = null;
    let tooBig: string[] = [];
    try {
      tooBig = await save(c, uid, m.upsert);
    } catch (e) {
      problem = e;
      m.upsert.forEach((p) => undo(p.id));
    }
    try {
      await del(c, uid, m.remove);
    } catch (e) {
      problem = e;
      m.remove.forEach(undo);
    }
    tooBig.forEach((name) => m.upsert.filter((p) => p.name === name).forEach((p) => undo(p.id)));
    let progressOnline = online;
    try {
      if (!sameProgress(progress, online)) await saveProgress(c, uid, progress);
      progressOnline = progress;
    } catch (e) {
      problem = e;
    }
    writeBase(uid, next, progressOnline);
    lastFull = Date.now();
    if (problem) throw problem;
    done(tooBig);
  } catch (e) {
    failed(e);
  }
}

const unreadableIds = () => new Set(unreadableProjects().flatMap((u) => (u.id === null ? [] : [u.id])));

/** Sends only the projects that changed in this browser since the last sync. */
async function pushChanges() {
  const uid = state.userId;
  if (!uid) return;
  const base = readBase(uid);
  const ch = localChanges(loadProjects(), base, unreadableIds());
  if (!ch.upsert.length && !ch.remove.length) {
    if (state.sync === 'idle') set({ sync: 'saved', syncedAt: Date.now() });
    return;
  }
  set({ sync: 'saving' });
  const next = { ...base };
  let problem: unknown = null;
  let tooBig: string[] = [];
  let c: Client;
  try {
    c = await confirmedClient(uid);
  } catch (e) {
    return failed(e);
  }
  try {
    tooBig = await save(c, uid, ch.upsert);
    for (const p of ch.upsert) if (!tooBig.includes(p.name)) next[p.id] = ch.fingerprints[p.id];
  } catch (e) {
    problem = e;
  }
  try {
    await del(c, uid, ch.remove);
    for (const id of ch.remove) delete next[id];
  } catch (e) {
    problem = e;
  }
  if (state.userId === uid) writeBase(uid, next);
  if (problem) failed(problem);
  else done(tooBig);
}

/** Downloads and merges now (the "Save now" button). */
export const syncNow = () => run('full');
