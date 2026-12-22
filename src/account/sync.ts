import { isUntouched, isUntouchedStarter, readProject, type StudioProject, type UnreadableProject } from '../circuit/project';
// Merging the projects in this browser with the ones saved in the account.
// "base" remembers each project as it was at the last successful sync (by a fingerprint), so a project missing on one side
// can be told apart: deleted there (remove it here too) or new here (save it there).

/** JSON with the keys of every object sorted: the database stores objects with its own key order. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** A short fingerprint of a project's full content (FNV-1a, 2 × 32 bits). */
export function fingerprint(p: StudioProject): string {
  const s = stableStringify(p);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** What a project contains, without its id and dates: two projects with the same key are the same work. */
const contentKey = (p: StudioProject) => stableStringify({ ...p, id: '', created: 0, updated: 0 });

export interface MergeResult {
  /** The projects to keep in this browser. */
  local: StudioProject[];
  /** Projects to save in the account. */
  upsert: StudioProject[];
  /** Ids of projects to delete from the account. */
  remove: string[];
  /** The new base: fingerprint of every project both sides will have. */
  base: Record<string, string>;
  /** Projects of this browser that the account already has: their id, and the id of the one to use instead. */
  twins: Record<string, string>;
  /** True when the browser's list changed. */
  changed: boolean;
}

export function merge(local: StudioProject[], remote: StudioProject[], base: Record<string, string>): MergeResult {
  const L = new Map(local.map((p) => [p.id, p]));
  const R = new Map(remote.map((p) => [p.id, p]));
  const out = new Map<string, StudioProject>();
  const upsert: StudioProject[] = [];
  const remove: string[] = [];
  const next: Record<string, string> = {};
  let changed = false;
  // projects made in this browser that the account already has under another id (the starter projects on a new computer),
  // or a lesson that was only opened here, and is started in the account
  const others = remote.filter((r) => !L.has(r.id));
  const sameContent = new Map(others.map((r) => [contentKey(r), r.id]));
  const sameLesson = new Map(others.filter((r) => r.mission).map((r) => [r.mission!, r.id]));
  const twins: Record<string, string> = {};
  const twin = (l: StudioProject) => sameContent.get(contentKey(l)) ?? (l.mission && isUntouched(l) ? sameLesson.get(l.mission) : undefined);

  for (const l of local) {
    const r = R.get(l.id);
    const hl = fingerprint(l);
    if (r) {
      const hr = fingerprint(r);
      if (hl === hr) {
        out.set(l.id, l);
        next[l.id] = hl;
      } else if ((r.updated ?? 0) > (l.updated ?? 0)) {
        out.set(l.id, r); // changed on another computer more recently
        next[l.id] = hr;
        changed = true;
      } else {
        out.set(l.id, l);
        upsert.push(l);
        next[l.id] = hl;
      }
    } else if (base[l.id]) {
      // it was in the account and is gone: deleted on another computer, unless it was changed here since
      if (hl === base[l.id]) changed = true;
      else {
        out.set(l.id, l);
        upsert.push(l);
        next[l.id] = hl;
      }
    } else if (isUntouchedStarter(l)) {
      // the account has the learner's own projects: the starters are not needed; otherwise they stay here only
      if (remote.length) changed = true;
      else out.set(l.id, l);
    } else if (twin(l)) {
      twins[l.id] = twin(l)!; // the same project is already in the account
      changed = true;
    } else {
      out.set(l.id, l);
      upsert.push(l);
      next[l.id] = hl;
    }
  }

  const added: StudioProject[] = [];
  for (const r of remote) {
    if (L.has(r.id)) continue;
    const hr = fingerprint(r);
    if (base[r.id] && base[r.id] === hr) {
      remove.push(r.id); // deleted in this browser since the last sync
      continue;
    }
    // new on another computer, or deleted here but changed there since: keep it
    added.push(r);
    next[r.id] = hr;
    changed = true;
  }
  added.sort((a, b) => b.updated - a.updated); // on a new computer the Workbench opens the first: what they changed last

  return { local: [...added, ...local.flatMap((l) => (out.has(l.id) ? [out.get(l.id)!] : []))], upsert, remove, base: next, twins, changed };
}

export interface SyncPlan {
  merged: MergeResult;
  /** What the last sync knew, without the projects that are left alone. */
  base: Record<string, string>;
  /** Projects left alone, here and in the account: this version cannot read one of the two copies. */
  untouched: Record<string, string>;
  /** Damaged copies in this browser that the account's good copy replaces. */
  repaired: Set<string>;
}

/**
 * Plans a full sync from what is stored here and the rows of the account.
 * A project this version cannot read (damaged, or made with a newer version) is never changed or deleted on either side.
 */
export function planSync(local: StudioProject[], unreadable: UnreadableProject[], rows: { id: string; data: unknown }[], lastBase: Record<string, string>): SyncPlan {
  const alone = new Set<string>();
  const repaired = new Set<string>();
  const remote: StudioProject[] = [];
  for (const r of rows) {
    const read = readProject({ ...(r.data as object), id: r.id });
    if (read.project) remote.push(read.project);
    else alone.add(r.id);
  }
  for (const u of unreadable) {
    if (u.id === null) continue;
    const online = remote.find((p) => p.id === u.id);
    if (online && (online.updated ?? 0) >= u.updated) repaired.add(u.id);
    else alone.add(u.id);
  }
  const split = Object.entries(lastBase);
  const base = Object.fromEntries(split.filter(([id]) => !alone.has(id) && !repaired.has(id)));
  const merged = merge(
    local.filter((p) => !alone.has(p.id)),
    remote.filter((p) => !alone.has(p.id)),
    base,
  );
  return {
    merged: { ...merged, local: [...merged.local, ...local.filter((p) => alone.has(p.id))] },
    base,
    untouched: Object.fromEntries(split.filter(([id]) => alone.has(id))),
    repaired,
  };
}

/** Changes made in this browser since the last sync, to send without downloading everything first. */
export function localChanges(local: StudioProject[], base: Record<string, string>, unreadable: Set<string> = new Set()): { upsert: StudioProject[]; remove: string[]; fingerprints: Record<string, string> } {
  const fingerprints: Record<string, string> = {};
  const upsert: StudioProject[] = [];
  for (const p of local) {
    const h = fingerprint(p);
    fingerprints[p.id] = h;
    if (base[p.id] !== h && !(base[p.id] === undefined && isUntouchedStarter(p))) upsert.push(p);
  }
  const ids = new Set(local.map((p) => p.id));
  // a project this version cannot open is still here: it was not deleted
  return { upsert, remove: Object.keys(base).filter((id) => !ids.has(id) && !unreadable.has(id)), fingerprints };
}
