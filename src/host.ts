// The Workbench can also run inside another program: the Diodebench extension for VS Code shows it as the editor
// of one .diodebench file. That program then keeps the project, undoes changes and opens the AI chats beside it,
// and everything about more than one project (lists, lessons, accounts, share links) stays away.
import type { StudioProject } from './circuit/project';

export interface Host {
  /** The project in the file now. */
  project(): StudioProject;
  /** The learner changed it. */
  changed(p: StudioProject): void;
  /** Calls fn when the file was changed from outside: by an AI assistant, in a text editor, or by Undo. */
  onFile(fn: (p: StudioProject, by: 'file' | 'undo') => void): () => void;
  undo(): void;
  redo(): void;
  /** Opens the chat of an AI assistant beside the Workbench. */
  chat(ai: 'claude' | 'chatgpt'): void;
}

let host: Host | null = null;
/** Must be called before the Workbench is drawn. */
export function setHost(h: Host | null) {
  host = h;
}
export const getHost = () => host;

/** What is different, in a few words: "added BUZ1, 2 wires, new code". Empty when nothing a learner sees changed. */
export function whatChanged(before: StudioProject, after: StudioProject): string {
  const out: string[] = [];
  const ids = (p: StudioProject) => new Set(p.parts.map((x) => x.id));
  const [old, now] = [ids(before), ids(after)];
  const names = (list: string[]) => (list.length > 4 ? `${list.length} parts` : list.join(', '));
  const added = [...now].filter((x) => !old.has(x));
  const gone = [...old].filter((x) => !now.has(x));
  if (before.boardId !== after.boardId) out.push('another board');
  if (added.length) out.push(`added ${names(added)}`);
  if (gone.length) out.push(`removed ${names(gone)}`);
  const settings = after.parts.filter((x) => {
    const was = before.parts.find((q) => q.id === x.id);
    return was && (was.type !== x.type || JSON.stringify(was.props) !== JSON.stringify(x.props));
  });
  if (settings.length) out.push(`new settings for ${names(settings.map((x) => x.id))}`);
  const moved = after.parts.some((x) => before.parts.some((q) => q.id === x.id && (q.x !== x.x || q.y !== x.y || q.rot !== x.rot)));
  if (moved && !added.length && !gone.length) out.push('moved parts');
  const ends = (p: StudioProject) => new Set(p.wires.map((w) => [w.a, w.b].map((r) => ('pin' in r ? r.pin : `${r.part}.${r.term}`)).sort().join('-')));
  const [wiresBefore, wiresAfter] = [ends(before), ends(after)];
  const plus = [...wiresAfter].filter((w) => !wiresBefore.has(w)).length;
  const minus = [...wiresBefore].filter((w) => !wiresAfter.has(w)).length;
  if (plus) out.push(`${plus} new ${plus === 1 ? 'wire' : 'wires'}`);
  if (minus) out.push(`${minus} ${minus === 1 ? 'wire' : 'wires'} removed`);
  if (before.code !== after.code) out.push('new code');
  if (before.name !== after.name) out.push('new name');
  return out.join(', ');
}
