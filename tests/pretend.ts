// A pretend browser, login server and folder on the PC, for testing accounts, visitors and saving.
import type { DirHandleLike, FileHandleLike } from '../src/account/folder';

// ---------- the browser ----------

/** localStorage */
export const store = new Map<string, string>();
export const page = {
  origin: 'http://test',
  pathname: '/',
  search: '',
  hash: '',
  get href() {
    return `${this.origin}${this.pathname}${this.search}${this.hash}`;
  },
};
const on = { addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => true };
const win: Record<string, unknown> = { ...on, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) };
win.self = win.top = win;
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  window: win,
  document: { ...on, visibilityState: 'visible' },
  location: page,
  history: {
    state: null,
    replaceState: (_: unknown, __: string, url: string) => {
      const u = new URL(url);
      Object.assign(page, { search: u.search, hash: u.hash });
    },
  },
  fetch: async () => {
    throw new Error('Failed to fetch'); // no test talks to the real server
  },
});

// ---------- the login server (Supabase) ----------

export interface Row {
  owner: string;
  id: string;
  name: string;
  data: unknown;
}
const AUTH = 'diodebench-auth';
type Person = { user: { id: string } };
const person = (id: string) => ({ user: { id, email: `${id}@example.test`, user_metadata: {}, app_metadata: { provider: 'email' } } });
/** The database stores JSON with its own key order. */
export const asStored = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(asStored) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => b.localeCompare(a)).map(([k, x]) => [k, asStored(x)])) : v;

export const server = {
  rows: new Map<string, Row>(),
  /** Names of the rows that were deleted. */
  deletes: [] as string[],
  offline: false,
  /** The login is old and has to be renewed, which needs internet. */
  expired: false,
  /** Who logs in next. */
  next: 'me',
  /** One-time keys of the login links that were sent and not used yet. */
  links: new Set<string>(),
  say: (() => undefined) as (event: string, session: unknown) => void,
  put(p: { id: string; name: string }, owner = 'me') {
    this.rows.set(`${owner}/${p.id}`, { owner, id: p.id, name: p.name, data: asStored(JSON.parse(JSON.stringify(p))) });
  },
  row(id: string, owner = 'me') {
    return this.rows.get(`${owner}/${id}`);
  },
  /** Names of someone's projects. */
  names(owner = 'me') {
    return [...this.rows.values()].filter((r) => r.owner === owner && r.id !== '_progress').map((r) => r.name).sort();
  },
  /** The login ends by itself (for example: not used for a long time). */
  endLogin() {
    store.delete(AUTH);
    this.say('SIGNED_OUT', null);
  },
  /** The internet is back and the library renewed the old login. */
  renewLogin() {
    Object.assign(this, { offline: false, expired: false });
    this.say('TOKEN_REFRESHED', loggedIn());
  },
  /** A login finished in another tab of this browser. */
  loggedInElsewhere() {
    store.set(AUTH, JSON.stringify(person(this.next)));
    this.say('SIGNED_IN', person(this.next));
  },
  reset() {
    this.rows.clear();
    this.links.clear();
    Object.assign(this, { deletes: [], offline: false, expired: false, next: 'me' });
    store.clear();
    Object.assign(page, { search: '', hash: '' });
  },
};
const loggedIn = () => JSON.parse(store.get(AUTH) ?? 'null') as Person | null;
/** Who the server sees: nobody, when the login could not be renewed. */
const who = () => (server.offline && server.expired ? null : loggedIn());
const answer = <T>(data: T) => Promise.resolve(server.offline ? { data: null, error: { message: 'Failed to fetch' } } : { data, error: null });

export const makeClient = () => ({
  auth: {
    onAuthStateChange: (cb: typeof server.say) => {
      server.say = cb;
      setTimeout(() => cb('INITIAL_SESSION', who()), 0);
    },
    signInWithOtp: async () => ({ error: null }),
    signInWithOAuth: async () => ({ error: null }),
    verifyOtp: async (p: { token_hash?: string }) => {
      if (p.token_hash) await new Promise((done) => setTimeout(done, 300)); // the server is not next door
      if (server.offline) return { error: { message: 'Failed to fetch' } };
      if (p.token_hash && !server.links.delete(p.token_hash)) return { error: { message: 'Email link is invalid or has expired', code: 'otp_expired' } };
      server.loggedInElsewhere();
      return { error: null };
    },
    signOut: async () => (server.endLogin(), { error: null }),
    getSession: async () => ({ data: { session: who() } }),
  },
  from: () => ({
    // everyone sees only their own rows; nobody sees none
    select: () => ({ limit: () => answer([...server.rows.values()].filter((r) => r.owner === who()?.user.id).map(({ id, data }) => ({ id, data }))) }),
    upsert: (list: Row[]) => {
      if (!server.offline) for (const r of list) server.rows.set(`${r.owner}/${r.id}`, { ...r, data: asStored(JSON.parse(JSON.stringify(r.data))) });
      return answer(null);
    },
    delete: () => ({
      eq: (_: string, owner: string) => ({
        in: (__: string, ids: string[]) => {
          if (!server.offline) for (const id of ids) server.deletes.push(server.row(id, owner)?.name ?? id), server.rows.delete(`${owner}/${id}`);
          return answer(null);
        },
      }),
    }),
  }),
});

// ---------- a folder in memory, with the parts of the File System Access API the app uses ----------

let clock = 1_000;
/** The time a file gets when it is saved now. */
export const tick = () => ++clock;
export class FakeFile implements FileHandleLike {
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
        this.time = tick();
      },
    };
  }
  /** Changed in another program, like the Arduino IDE. */
  edit(data: string) {
    this.data = data;
    this.time = tick();
  }
}
export class FakeDir implements DirHandleLike {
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
/** The browser can use folders: `pick()` answers the "choose a folder" window. The choice is remembered (IndexedDB). */
export function withFolders(pick: () => DirHandleLike) {
  const kept = new Map<string, unknown>();
  const later = <T>(result: T) => {
    const r = { result, onsuccess: null as null | (() => void) };
    void Promise.resolve().then(() => r.onsuccess?.());
    return r;
  };
  const handles = { get: (k: string) => later(kept.get(k)), put: (v: unknown, k: string) => later(void kept.set(k, v)), delete: (k: string) => later(void kept.delete(k)) };
  Object.assign(globalThis, { indexedDB: { open: () => later({ transaction: () => ({ objectStore: () => handles }), close: () => undefined }) } });
  win.showDirectoryPicker = async () => pick();
}
