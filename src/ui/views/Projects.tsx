import { useEffect, useMemo, useState } from 'react';
import { boards } from '../../data';
import type { Board } from '../../engine';
import { CATEGORIES, DIFFICULTIES, EXAMPLES, exampleById, type Example } from '../../circuit/examples';
import { compDef } from '../../circuit/library';
import { MISSIONS } from '../../circuit/missions';
import { StudioEngine } from '../../circuit/engine';
import { ConfirmButton } from '../ConfirmButton';
import { EMPTY_SKETCH, PROJECTS_CHANGED, encodeProject, isUntouchedStarter, loadProjects, newProject, problemText, saveProjects, selectProject, unreadableProjects, type StudioProject, type UnreadableProject } from '../../circuit/project';
import { PROJECT_FILE_TYPES, readProjectFile, saveJsonToComputer, saveProjectToComputer } from '../../circuit/files';
import { openAccount, useAccount } from '../../account/account';
import { forMembers, openInWorkbench, useGuest, withRoom } from '../../account/guest';
import { FolderControls } from '../FolderControls';
import { Stage } from '../Stage';

const arduinoBoards = boards.filter((b) => b.language !== 'python');

/** Part names and counts in a project, for cards and lists. */
function partSummary(p: StudioProject): { name: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const x of p.parts) counts.set(compDef(x.type).name, (counts.get(compDef(x.type).name) ?? 0) + 1);
  return [...counts].map(([name, n]) => ({ name, n }));
}

interface Props {
  sub?: string;
  boardId: string;
  go: (sub?: string) => void;
  openWorkbench: () => void;
}

/** Example projects to study and copy, and the learner's own projects. */
export function Projects({ sub, boardId, go, openWorkbench }: Props) {
  const example = sub?.startsWith('ex-') ? exampleById(sub.slice(3)) : undefined;
  const tab = sub === 'mine' ? 'mine' : 'examples';
  const startBoard = arduinoBoards.find((b) => b.id === boardId) ?? arduinoBoards.find((b) => b.id === 'arduino-uno-r3')!;
  const mineCount = loadProjects().length;
  const guest = useGuest();

  return (
    <div className="projects-page">
      <div className="seg proj-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'examples' && !example} className={tab === 'examples' ? 'on' : ''} onClick={() => go()}>
          📚 Example projects ({EXAMPLES.length})
        </button>
        <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => go('mine')}>
          ⭐ My projects{guest ? '' : ` (${mineCount})`}
        </button>
      </div>
      {example ? (
        <ExampleDetail key={example.id} ex={example} startBoard={startBoard} onBack={() => go()} openWorkbench={openWorkbench} />
      ) : tab === 'mine' ? (
        <MyProjects openWorkbench={openWorkbench} onBrowse={() => go()} startBoard={startBoard} />
      ) : (
        <Gallery onOpen={(id) => go(`ex-${id}`)} />
      )}
    </div>
  );
}

// ---------- gallery ----------

function Gallery({ onOpen }: { onOpen: (id: string) => void }) {
  const [cat, setCat] = useState<string>('All');
  const [level, setLevel] = useState<string>('All');
  const [q, setQ] = useState('');
  const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
  const parts = useMemo(() => new Map(EXAMPLES.map((e) => [e.id, partSummary(e.build(uno))])), [uno]);
  const list = EXAMPLES.filter(
    (e) =>
      (cat === 'All' || e.category === cat) &&
      (level === 'All' || e.difficulty === level) &&
      (!q || `${e.title} ${e.summary} ${e.category} ${(parts.get(e.id) ?? []).map((p) => p.name).join(' ')}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      <p className="lead">Finished projects to look at, learn from and run. Like one? Open it and change it any way you like: the original always stays here.</p>
      <div className="filters">
        <input className="pal-search" placeholder="Search projects or parts…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
        <div className="chips" role="group" aria-label="Category">
          {['All', ...CATEGORIES].map((c) => (
            <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
        <div className="chips" role="group" aria-label="Difficulty">
          {['All', ...DIFFICULTIES].map((d) => (
            <button key={d} className={`chip${level === d ? ' on' : ''}`} onClick={() => setLevel(d)}>
              {d === 'All' ? 'Any level' : d}
            </button>
          ))}
        </div>
      </div>
      {!list.length && <p className="muted">No project matches. Try another word or category.</p>}
      <div className="ex-grid">
        {list.map((e) => (
          <button key={e.id} className="ex-card" onClick={() => onOpen(e.id)}>
            <span className="ex-icon" aria-hidden>
              {e.icon}
            </span>
            <span className="ex-badges">
              <span className={`badge lvl-${e.difficulty.toLowerCase()}`}>{e.difficulty}</span>
              <span className="muted small">⏱ {e.minutes} min · {e.category}</span>
            </span>
            <strong>{e.title}</strong>
            <span className="ex-sum">{e.summary}</span>
            <span className="ex-parts">
              {(parts.get(e.id) ?? []).map((p) => (
                <span key={p.name} className="part-chip">
                  {p.n > 1 ? `${p.n}× ` : ''}
                  {p.name}
                </span>
              ))}
              {!(parts.get(e.id) ?? []).length && <span className="part-chip">Just the board</span>}
            </span>
            <span className="ex-cta">View project →</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ---------- one example ----------

function ExampleDetail({ ex, startBoard, onBack, openWorkbench }: { ex: Example; startBoard: Board; onBack: () => void; openWorkbench: () => void }) {
  const [boardId, setBoardId] = useState(startBoard.id);
  const board = arduinoBoards.find((b) => b.id === boardId)!;
  const project = useMemo(() => ex.build(board), [ex, board]);
  const result = useMemo(() => new StudioEngine(project, board).result, [project, board]);
  const [copied, setCopied] = useState(false);
  const guest = useGuest();
  const parts = partSummary(project);

  const copy = (): StudioProject => ({ ...project, ...newProject(board.id, ex.title), parts: project.parts, wires: project.wires, code: project.code, description: project.description, from: ex.id });
  const openCopy = () => openInWorkbench(copy(), openWorkbench);

  return (
    <div className="ex-detail">
      <button className="link" onClick={onBack}>
        ← All example projects
      </button>
      <div className="ex-head">
        <span className="ex-icon big" aria-hidden>
          {ex.icon}
        </span>
        <div>
          <h2>{ex.title}</h2>
          <p className="lead">{ex.summary}</p>
          <p className="ex-badges">
            <span className={`badge lvl-${ex.difficulty.toLowerCase()}`}>{ex.difficulty}</span>
            <span className="muted small">
              ⏱ about {ex.minutes} min · {ex.category}
            </span>
          </p>
        </div>
      </div>
      <div className="ex-cols">
        <div className="ex-preview">
          <Stage board={board} selection={null} pinStatus={{}} highlightPins={new Set()} onSelect={() => undefined} compact bench={{ project, result, pressed: new Set(), angles: {}, oleds: {}, onPress: () => undefined }} />
          <div className="ex-actions">
            <button className="primary big-btn" onClick={openCopy}>
              {guest ? '▶ Try it in the Workbench' : '✏️ Make my copy and open it'}
            </button>
            {guest && (
              <button className="big-btn" onClick={() => forMembers('copy', openCopy, copy())}>
                🔒 Make my own copy
              </button>
            )}
            <label className="small">
              for the{' '}
              <select value={boardId} onChange={(e) => setBoardId(e.target.value)} aria-label="Board">
                {arduinoBoards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="muted small">
            {guest
              ? 'Try it and change anything: this example stays as it is. Log in to keep your own copy in ⭐ My projects.'
              : 'Your copy goes to ⭐ My projects. Change anything; this example stays as it is.'}
          </p>
        </div>
        <div className="ex-info">
          <section>
            <h3>You need</h3>
            <ul className="need">
              <li>
                <strong>1×</strong> {board.name}
              </li>
              {parts.map((p) => (
                <li key={p.name}>
                  <strong>{p.n}×</strong> {p.name}
                </li>
              ))}
              {project.wires.length > 0 && (
                <li>
                  <strong>{project.wires.length}×</strong> jumper wire
                </li>
              )}
            </ul>
          </section>
          <section>
            <h3>What you learn</h3>
            <ul className="ticks">
              {ex.learn.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </section>
          <section>
            <h3>How it works</h3>
            <ol className="how">
              {ex.how.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ol>
          </section>
          <section>
            <h3>Wiring</h3>
            <ul className="mlist">
              {project.wires.map((w) => (
                <li key={w.id}>
                  <i className="wire-swatch" style={{ background: w.color }} />
                  {[w.a, w.b].map((r, i) => (
                    <span key={i}>
                      {i === 1 && ' → '}
                      {'pin' in r ? <strong className="pin-chip">{r.pin}</strong> : `${r.part} · ${r.term.toUpperCase()}`}
                    </span>
                  ))}
                </li>
              ))}
              {!project.wires.length && <li className="muted">No wires: it uses the LED on the board.</li>}
            </ul>
          </section>
          <section>
            <div className="row-between">
              <h3>The code</h3>
              <button
                className="small-btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(project.code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? '✓ Copied' : 'Copy code'}
              </button>
            </div>
            <pre className="code-view">{project.code}</pre>
          </section>
          <section>
            <h3>Make it yours: ideas</h3>
            <ul className="dashes">
              {ex.ideas.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

// ---------- my projects ----------

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString();
};

function origin(p: StudioProject): { label: string; kind: string } {
  const ex = exampleById(p.from);
  if (ex) return { label: `Copy of “${ex.title}”`, kind: 'copy' };
  const m = MISSIONS.find((x) => x.id === p.mission);
  if (m) return { label: `Mission: ${m.title}`, kind: 'mission' };
  return { label: 'Your own project', kind: 'own' };
}

/** Stored projects this version cannot open. Nothing happens to them unless the learner decides it. */
function Unreadable({ items, onDelete }: { items: UnreadableProject[]; onDelete: (u: UnreadableProject) => void }) {
  return (
    <section className="unreadable" aria-label="Projects that cannot be opened">
      <strong>
        {items.length === 1 ? 'One project cannot be opened right now.' : `${items.length} projects cannot be opened right now.`} {items.length === 1 ? 'It is' : 'They are'} kept safe.
      </strong>
      <ul>
        {items.map((u, i) => (
          <li key={u.id ?? i}>
            <span>
              “{u.name}”:{' '}
              {u.problem === 'newer' ? 'uses a part or board this version does not know yet. Reload the page to get the newest version.' : 'is damaged. Save a copy if you want to keep what is left.'}
            </span>
            <span className="row-gap">
              {u.problem === 'newer' && (
                <button className="small-btn" onClick={() => location.reload()}>
                  Reload the page
                </button>
              )}
              <button className="small-btn" onClick={() => void saveJsonToComputer('project-copy.json', u.raw)}>
                💾 Save a copy
              </button>
              <ConfirmButton label={`Delete ${u.name}`} confirmText={`Delete “${u.name}”?`} onConfirm={() => onDelete(u)}>
                🗑 Delete
              </ConfirmButton>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** My projects for someone who is not logged in: what the account is for, and what works without it. */
function GuestPanel({ openWorkbench, onBrowse }: { openWorkbench: () => void; onBrowse: () => void }) {
  return (
    <section className="panel guest-panel">
      <span className="gp-icon" aria-hidden>
        ☁️
      </span>
      <div className="gp-text">
        <h2>Log in to see your projects</h2>
        <p>
          Everything you make is saved in your account and opens on any computer. Without an account you can look at all boards, parts, lessons and examples, and build and
          run one project at a time in the Workbench.
        </p>
        <div className="row-gap">
          <button className="primary" onClick={openAccount}>
            Log in
          </button>
          <button onClick={openWorkbench}>🔧 Open the Workbench</button>
          <button onClick={onBrowse}>📚 Look at the examples</button>
        </div>
      </div>
    </section>
  );
}

function MyProjects({ openWorkbench, onBrowse, startBoard }: { openWorkbench: () => void; onBrowse: () => void; startBoard: Board }) {
  const [list, setList] = useState<StudioProject[]>(() => loadProjects());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'own' | 'copy' | 'mission'>('all');
  const [toast, setToast] = useState<string | null>(null);
  // the last delete, kept so it can be undone
  const [undo, setUndo] = useState<{ items: StudioProject[]; text: string } | null>(null);
  // projects this version cannot open: kept safe, never saved over
  const [unreadable, setUnreadable] = useState<UnreadableProject[]>(() => unreadableProjects());
  useEffect(() => saveProjects(list), [list]);
  // projects changed in another tab or came from the account
  useEffect(() => {
    const on = (e: Event) => {
      if (e instanceof StorageEvent && e.key !== 'board-explorer:projects') return;
      setList(loadProjects());
      setUnreadable(unreadableProjects());
    };
    window.addEventListener('storage', on);
    window.addEventListener(PROJECTS_CHANGED, on);
    return () => {
      window.removeEventListener('storage', on);
      window.removeEventListener(PROJECTS_CHANGED, on);
    };
  }, []);
  const account = useAccount();
  const guest = account.status === 'guest';
  const remove = (gone: StudioProject[], text: string) => {
    const ids = new Set(gone.map((x) => x.id));
    setList((l) => l.filter((x) => !ids.has(x.id)));
    setUndo({ items: gone, text });
    setToast(null);
  };
  const isEmpty = (p: StudioProject) => !p.parts.length && !p.wires.length && p.code.trim() === EMPTY_SKETCH.trim();
  const empties = list.filter(isEmpty);

  // a guest sees what they built; the starter example nobody touched is not theirs
  const shown = guest ? list.filter((p) => !isUntouchedStarter(p)) : list;
  const sorted = [...shown].sort((a, b) => b.updated - a.updated).filter((p) => guest || filter === 'all' || origin(p).kind === filter);
  const rename = (id: string, value: string) => {
    const name = value.trim();
    if (name) setList((l) => l.map((x) => (x.id === id ? { ...x, name, updated: Date.now() } : x)));
    setRenaming(null);
  };
  const open = (id: string) => {
    selectProject(id);
    openWorkbench();
  };
  const exportOne = (p: StudioProject) =>
    forMembers('file', () => {
      void saveProjectToComputer(p).then((r) => r !== 'cancelled' && setToast(r === 'saved' ? `Saved “${p.name}” on your computer.` : `Downloaded “${p.name}”. Find it in your Downloads folder.`));
    });
  const openFile = (file: File) => {
    void readProjectFile(file).then(({ project: p, problem }) => {
      if (!p) return setToast(problemText(problem, 'That file'));
      withRoom(p, list, (gone) => {
        setList((l) => [p, ...l.filter((x) => !gone.has(x.id))]);
        setToast(`Opened “${p.name}” from your computer. It is in your projects now.`);
      });
    });
  };
  const share = async (p: StudioProject) => {
    const url = `${location.origin}${location.pathname}#/workbench/${await encodeProject(p)}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast(`Link to “${p.name}” copied. Whoever opens it gets their own copy.`);
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  return (
    <>
      {guest && <GuestPanel openWorkbench={openWorkbench} onBrowse={onBrowse} />}
      {guest && shown.length > 0 && (
        <div className="mine-guest-head">
          <h2 className="sec-title">{shown.length === 1 ? 'Your project in this browser' : `Your ${shown.length} projects in this browser`}</h2>
          <p className="muted small">
            {shown.length === 1 ? 'It stays here until you delete it or clear your browser data. When you log in, it moves into your account.' : 'They stay here until you delete them or clear your browser data. When you log in, they move into your account.'}
          </p>
        </div>
      )}
      {!guest && (
        <div className="row-between mine-head">
          <p className="lead">
            Everything you made: your own ideas, copies of examples and your mission builds.{' '}
            {account.status === 'in' ? <span className="saved-where">☁️ Saved in your account, so they open on any computer where you log in.</span> : 'Saved in this browser.'}
          </p>
          <div className="row-gap">
            <button className="primary" onClick={() => openInWorkbench(newProject(startBoard.id, 'My new idea'), openWorkbench)}>
              ＋ New blank project
            </button>
            <button onClick={onBrowse}>📚 Start from an example</button>
            <label className="file-btn btn-like" title="Open a .diodebench file saved on your computer">
              📂 Open from computer
              <input type="file" accept={PROJECT_FILE_TYPES} onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) openFile(f);
                }} hidden />
            </label>
          </div>
        </div>
      )}
      <FolderControls variant="bar" />
      {!guest && (
        <div className="chips" role="group" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['own', 'My own ideas'],
              ['copy', 'Copies of examples'],
              ['mission', 'Mission builds'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button className="icon" onClick={() => setToast(null)} aria-label="Close">✕</button>
        </div>
      )}
      {undo && (
        <div className="toast" role="status">
          {undo.text}
          <span className="row-gap">
            <button
              className="small-btn"
              onClick={() => {
                setList((l) => [...undo.items, ...l.filter((x) => !undo.items.some((u) => u.id === x.id))]);
                setUndo(null);
              }}
            >
              Undo
            </button>
            <button className="icon" onClick={() => setUndo(null)} aria-label="Close">✕</button>
          </span>
        </div>
      )}
      {empties.length > 1 && (
        <div className="cleanup">
          <span className="muted small">
            {empties.length} projects are empty (no parts, wires or code).
          </span>
          <ConfirmButton
            label={`Delete ${empties.length} empty projects`}
            confirmText={`Delete all ${empties.length} empty projects?`}
            onConfirm={() => remove(empties, `Deleted ${empties.length} empty projects.`)}
          >
            🧹 Delete empty projects
          </ConfirmButton>
        </div>
      )}
      {unreadable.length > 0 && (
        <Unreadable
          items={unreadable}
          onDelete={(u) => {
            saveProjects(list, (x) => JSON.stringify(x.raw) === JSON.stringify(u.raw));
            setUnreadable(unreadableProjects());
          }}
        />
      )}
      {!guest && !sorted.length && (
        <div className="empty">
          <p>Nothing here yet.</p>
          <button onClick={onBrowse}>Browse example projects</button>
        </div>
      )}
      <div className="mine-grid">
        {sorted.map((p) => {
          const o = origin(p);
          const b = boards.find((x) => x.id === p.boardId);
          return (
            <article key={p.id} className="mine-card">
              <span className={`origin ${o.kind}`}>{o.label}</span>
              {renaming === p.id ? (
                <input
                  className="rename"
                  autoFocus
                  defaultValue={p.name}
                  onBlur={(e) => rename(p.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') rename(p.id, (e.target as HTMLInputElement).value);
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  aria-label="Project name"
                />
              ) : (
                <h3>{p.name}</h3>
              )}
              <p className="muted small">
                {b?.name} · {p.parts.length} parts · {p.wires.length} wires · changed {ago(p.updated)}
              </p>
              {p.description && <p className="small mine-desc">{p.description}</p>}
              <div className="row-gap">
                <button className="primary small-btn" onClick={() => open(p.id)}>
                  Open
                </button>
                <button className="small-btn" onClick={() => setRenaming(p.id)}>
                  Rename
                </button>
                {!guest && (
                  <button className="small-btn" onClick={() => setList((l) => [{ ...p, id: newProject(p.boardId).id, name: `${p.name} (copy)`, created: Date.now(), updated: Date.now() }, ...l])}>
                    Duplicate
                  </button>
                )}
                <button className="small-btn" onClick={() => forMembers('share', () => void share(p))}>
                  {guest ? '🔒 ' : ''}Share link
                </button>
                <button className="small-btn" onClick={() => exportOne(p)} title={guest ? 'Log in to save it on your computer' : 'Save as a .diodebench file'}>
                  {guest ? '🔒' : '💾'} Save to computer
                </button>
                <ConfirmButton label={`Delete ${p.name}`} confirmText={`Delete “${p.name}”?`} onConfirm={() => remove([p], `Deleted “${p.name}”.`)}>
                  🗑 Delete
                </ConfirmButton>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
