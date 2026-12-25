// The Workbench as the editor of a .ampbo file in VS Code. It gets the project from the extension and sends
// every change back; the extension writes it into the file.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StudioProject } from '../../src/circuit/project';
import { setHost } from '../../src/host';
import { ErrorBoundary } from '../../src/ui/ErrorBoundary';
import { Studio } from '../../src/ui/views/Studio';
import '../../src/styles.css';
import './page.css';
import type { FromPage, ToPage } from '../messages';
import { followVsCode } from './theme';

declare function acquireVsCodeApi(): { postMessage(m: FromPage): void };
const vscode = acquireVsCodeApi();
const say = (m: FromPage) => vscode.postMessage(m);

/** A change is sent when nothing else changed for this long, so dragging a part is one step for Undo. */
const SEND_MS = 180;
/** While an assistant writes the file it can be unfinished for a moment: that is not worth a message. */
const PATIENCE_MS = 1500;

let rev = 0;
let current: StudioProject | null = null;
let waiting: { project: StudioProject; timer: number } | null = null;
let broken: { line: number; message: string } | null = null;
const onFile = new Set<(p: StudioProject, by: 'file' | 'undo') => void>();
const onState = new Set<() => void>();

function send() {
  if (!waiting) return;
  clearTimeout(waiting.timer);
  say({ type: 'change', rev, project: waiting.project });
  waiting = null;
}

setHost({
  project: () => current!,
  changed(p) {
    if (p === current || broken) return;
    current = p;
    if (waiting) clearTimeout(waiting.timer);
    waiting = { project: p, timer: window.setTimeout(send, SEND_MS) };
  },
  onFile(fn) {
    onFile.add(fn);
    return () => onFile.delete(fn);
  },
  undo() {
    send();
    say({ type: 'undo' });
  },
  redo() {
    send();
    say({ type: 'redo' });
  },
  chat(ai) {
    send();
    say({ type: 'chat', ai });
  },
});

window.addEventListener('message', (e: MessageEvent<ToPage>) => {
  const m = e.data;
  if (m?.type !== 'project' && m?.type !== 'broken') return;
  rev = m.rev;
  // the file has moved on: what was not sent yet belongs to the state before
  if (waiting) clearTimeout(waiting.timer);
  waiting = null;
  if (m.type === 'broken') broken = { line: m.line, message: m.message };
  else {
    broken = null;
    // the Workbench knows a project by its id, and this page always shows the same one
    const p = current ? { ...m.project, id: current.id } : m.project;
    current = p;
    if (m.by !== 'open') for (const fn of onFile) fn(p, m.by);
  }
  for (const fn of onState) fn();
});
// the last change goes out before the page is closed or the file is saved
window.addEventListener('pagehide', send);
window.addEventListener('keydown', (e) => (e.ctrlKey || e.metaKey) && ['s', 'z', 'y'].includes(e.key.toLowerCase()) && send(), true);

/** What is wrong with the file, over the last circuit that worked. */
function Broken({ line, message }: { line: number; message: string }) {
  const [show, setShow] = useState(!current);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), PATIENCE_MS);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className="file-broken">
      <section className="panel" role="alert">
        <h2>The project file has a mistake</h2>
        <p>
          <strong>Line {line}:</strong> {message}
        </p>
        <p className="muted">{current ? 'Behind this message is the last circuit that worked.' : 'The circuit shows as soon as the file is right.'}</p>
        <div className="row-gap">
          {current && (
            <button className="primary" onClick={() => say({ type: 'undo' })}>
              ↶ Undo the last change
            </button>
          )}
          <button onClick={() => say({ type: 'text', line })}>Show the line</button>
          <button onClick={() => say({ type: 'chat', ai: 'claude', fix: true })}>💬 Ask Claude to repair it</button>
        </div>
      </section>
    </div>
  );
}

const nothing = () => undefined;

function Page() {
  const [, draw] = useState(0);
  useEffect(() => {
    const on = () => draw((n) => n + 1);
    onState.add(on);
    say({ type: 'ready' });
    return () => void onState.delete(on);
  }, []);
  return (
    <>
      {current ? (
        <main className="in-vscode" {...(broken ? { inert: '' } : {})}>
          <Studio defaultBoardId={current.boardId} onConsumedSub={nothing} />
        </main>
      ) : (
        !broken && <p className="page-loading">Loading…</p>
      )}
      {broken && <Broken line={broken.line} message={broken.message} />}
    </>
  );
}

followVsCode();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Page />
    </ErrorBoundary>
  </StrictMode>,
);
