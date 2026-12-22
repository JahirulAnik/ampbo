import { useSyncExternalStore } from 'react';
import type { Session } from '@supabase/supabase-js';
import { SITE } from '../site';
import { loadProjects, onProjectsSaved, replaceProjects, unreadableProjects, type StudioProject, type UnreadableProject } from '../circuit/project';
import { getItem, getJson, removeItem, setItem } from '../storage';
import { fingerprint, localChanges, planSync } from './sync';
import type { Client } from './client';
// The account: logging in (email link or GitHub) and keeping the projects of this browser and the account in step.
// The browser stays the working copy, so everything works offline and without an account; the account gets each change a moment later.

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
/** A project bigger than this is not saved online (the database allows 500 kB). */
const MAX_BYTES = 450_000;

export type SyncState = 'idle' | 'saving' | 'saved' | 'offline' | 'error';
export interface Note {
  kind: 'ok' | 'error' | 'info';
  text: string;
}
export interface AccountState {
  /** off: accounts are not set up for this copy of the site. */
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
  /** A short message at the bottom of the page (after logging out, for example). */
  toast?: string;
}

const configured = () => Boolean(SITE.supabase.url && SITE.supabase.key);
const LOGGED_OUT = { status: 'guest', userId: undefined, email: undefined, name: undefined, username: undefined, provider: undefined, sync: 'idle', syncError: undefined } as const;
let state: AccountState = { status: configured() ? 'guest' : 'off', sync: 'idle', open: false };
const listeners = new Set<() => void>();
function set(patch: Partial<AccountState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const getAccount = () => state;
export function useAccount(): AccountState {
  return useSyncExternalStore(subscribe, getAccount);
}

export const openAccount = () => set({ open: true });
export const closeAccount = () => set({ open: false, note: undefined });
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
  const error = search.get('error_description') ?? hash.get('error_description') ?? search.get('error') ?? hash.get('error');
  return { code: search.get('code'), error, errorCode: search.get('error_code') ?? hash.get('error_code') };
}

function cleanUrl() {
  const url = new URL(location.href);
  for (const k of ['code', 'error', 'error_code', 'error_description', 'sb']) url.searchParams.delete(k);
  if (url.hash && !url.hash.startsWith('#/')) url.hash = '';
  history.replaceState(history.state, '', url.toString());
}

/** Goes back to the page they were on when they started logging in. */
function restorePage() {
  const saved = getJson<{ hash?: string; at?: number } | null>(RETURN_KEY, null);
  removeItem(RETURN_KEY);
  if (!saved?.hash?.startsWith('#/') || Date.now() - (saved.at ?? 0) > 3_600_000) return;
  if (!location.hash || location.hash === '#/' || location.hash === '#/home') location.hash = saved.hash;
}
const rememberPage = () => setItem(RETURN_KEY, JSON.stringify({ hash: location.hash, at: Date.now() }));
const redirectTo = () => `${location.origin}${location.pathname}`;

export function friendlyError(message: string, code?: string | null): string {
  const m = `${message} ${code ?? ''}`;
  if (/otp_expired|expired|invalid.*link|link.*invalid/i.test(m)) return 'That login link has expired or was already used. Ask for a new one.';
  if (/rate limit|too many|429/i.test(m)) return 'Too many login emails were sent just now. Wait a few minutes, then try again.';
  if (/provider is not enabled|unsupported provider/i.test(m)) return 'Logging in with GitHub is not switched on yet. Use the email link for now.';
  if (/signups? not allowed/i.test(m)) return 'New accounts cannot be made right now.';
  if (/valid email|invalid email|email address.*invalid|unable to validate email/i.test(m)) return 'Please check the email address.';
  if (/access_denied/i.test(m)) return 'The login was cancelled.';
  if (/failed to fetch|networkerror|network request failed|load failed/i.test(m)) return 'Cannot reach the server. Check your internet connection and try again.';
  return message;
}

// ---------- start ----------

let started = false;
let lastFull = 0;
let pushTimer = 0;
let retryTimer = 0;

/** Called once when the app starts. Loads the login code only when needed. */
export function startAccount() {
  if (started || state.status === 'off') return;
  started = true;
  onProjectsSaved(schedulePush);
  window.addEventListener('online', () => state.status === 'in' && void run('full'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.status === 'in' && Date.now() - lastFull > 60_000) void run('full');
  });
  const { code, error, errorCode } = urlInfo();
  if (error) {
    cleanUrl();
    set({ note: { kind: 'error', text: friendlyError(error, errorCode) }, open: true });
  }
  if (code || getItem(AUTH_KEY)) {
    set({ status: 'starting' });
    void boot(Boolean(code));
  }
}

async function boot(fromLink: boolean) {
  try {
    const c = await getClient();
    const { data } = await c.auth.getSession(); // also finishes a login that just came back
    if (fromLink) {
      cleanUrl();
      if (!data.session) set({ note: { kind: 'error', text: 'That login link could not be used here. Open it in the same browser where you asked for it, or ask for a new one.' }, open: true });
    }
    applySession(data.session);
  } catch {
    set({ ...LOGGED_OUT, note: { kind: 'error', text: friendlyError('Failed to fetch') } });
  }
}

function applySession(session: Session | null) {
  if (!session) {
    if (state.status !== 'guest') set({ ...LOGGED_OUT });
    return;
  }
  const u = session.user;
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
  });
  if (!fresh) return;
  void run('full');
  restorePage();
}

// ---------- login and logout ----------

/** Sends the login email. Returns a problem to show, or null when sent. */
export async function sendEmailLink(email: string): Promise<string | null> {
  try {
    const c = await getClient();
    rememberPage();
    const { error } = await c.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirectTo() } });
    return error ? friendlyError(error.message, error.code) : null;
  } catch (e) {
    return friendlyError(String(e));
  }
}

/** Logs in with the code from the email (for when the link opens in another browser, such as on a phone). */
export async function verifyCode(email: string, code: string): Promise<string | null> {
  try {
    const c = await getClient();
    const { error } = await c.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' });
    if (!error) return null;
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
    rememberPage();
    const { error } = await c.auth.signInWithOAuth({ provider: 'github', options: { redirectTo: redirectTo() } });
    return error ? friendlyError(error.message, error.code) : null;
  } catch (e) {
    return friendlyError(String(e));
  }
}

/** Saves what is left, then logs out and removes the account's projects from this browser (they stay in the account). */
export async function logOut() {
  const c = client;
  const uid = state.userId;
  if (!c || !uid) return;
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  await settle();
  await run('push');
  const base = readBase(uid);
  const keep = loadProjects().filter((p) => base[p.id] !== fingerprint(p));
  set({ ...LOGGED_OUT });
  // projects this version cannot open leave too, when they are safe in the account
  replaceProjects(keep, (u) => u.id !== null && u.id in base);
  removeItem(BASE_KEY);
  await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
  showToast(
    keep.length
      ? `Logged out. ${keep.length === 1 ? 'One project' : `${keep.length} projects`} could not be saved online yet, so ${keep.length === 1 ? 'it stays' : 'they stay'} in this browser.`
      : 'Logged out. Your projects are safe in your account and come back when you log in.',
  );
}

/** Deletes the account and every project saved in it. The copies in this browser stay. */
export async function deleteAccount(): Promise<string | null> {
  const c = client;
  if (!c || !state.userId) return 'You are not logged in.';
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  await settle();
  const { error } = await c.rpc('delete_my_account');
  if (error) return friendlyError(error.message, error.code);
  set({ ...LOGGED_OUT });
  removeItem(BASE_KEY);
  await c.auth.signOut({ scope: 'local' }).catch(() => undefined);
  showToast('Your account and the projects saved in it are deleted. The copies in this browser stay here until you delete them.');
  return null;
}

// ---------- keeping projects in step ----------

type Base = { user: string; items: Record<string, string> };
const storedBase = () => getJson<Base | null>(BASE_KEY, null, (v) => typeof (v as Base).user === 'string' && typeof (v as Base).items === 'object' && (v as Base).items !== null);
function readBase(uid: string): Record<string, string> {
  const b = storedBase();
  return b && b.user === uid ? b.items : {};
}
const writeBase = (uid: string, items: Record<string, string>) => setItem(BASE_KEY, JSON.stringify({ user: uid, items }));
/** The account that synced in this browser before, if it was someone else. */
function otherAccountBase(uid: string): Record<string, string> | null {
  const b = storedBase();
  return b && b.user !== uid ? b.items : null;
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

function schedulePush() {
  if (state.status !== 'in') return;
  clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => void run('push'), 1500);
}

/** Saves projects in the account. Returns the names of projects too big to save. */
async function save(c: Client, uid: string, list: StudioProject[]): Promise<string[]> {
  const tooBig: string[] = [];
  const rows = list.flatMap((p) => {
    if (p.id.length > 64) return [];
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

/** Downloads the account's projects and merges them with this browser's. */
async function syncAll() {
  const c = client;
  const uid = state.userId;
  if (!c || !uid) return;
  set({ sync: 'saving' });
  try {
    const { data, error } = await c.from('projects').select('id, data').limit(1000);
    if (error) throw error;
    if (state.userId !== uid) return;
    let local = loadProjects();
    // someone else synced in this browser before: their projects are in their account, so they leave this browser
    const other = otherAccountBase(uid);
    if (other) local = local.filter((p) => !(p.id in other));
    const plan = planSync(local, unreadableProjects(), data ?? [], readBase(uid));
    const { base, merged: m, repaired } = plan;
    const forget = (u: UnreadableProject) => u.id !== null && (repaired.has(u.id) || Boolean(other && u.id in other));
    if (m.changed || other || repaired.size) replaceProjects(m.local, forget);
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
    writeBase(uid, next);
    lastFull = Date.now();
    if (problem) throw problem;
    done(tooBig);
  } catch (e) {
    failed(e);
  }
}

const unreadableIds = () => new Set(unreadableProjects().flatMap((u) => (u.id === null ? [] : [u.id])));

/** Sends only what changed in this browser since the last sync. */
async function pushChanges() {
  const c = client;
  const uid = state.userId;
  if (!c || !uid) return;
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
