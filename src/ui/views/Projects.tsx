import { useEffect, useMemo, useState } from 'react';
import { boards } from '../../data';
import type { Board } from '../../engine';
import { CATEGORIES, DIFFICULTIES, EXAMPLES, exampleBoard, exampleById, type Example } from '../../circuit/examples';
import { compDef } from '../../circuit/library';
import { MISSIONS } from '../../circuit/missions';
import { StudioEngine } from '../../circuit/engine';
import { ConfirmButton } from '../ConfirmButton';
import { EMPTY_SKETCH, PROJECTS_CHANGED, encodeProject, isUntouchedStarter, loadProjects, newProject, problemText, saveProjects, selectProject, unreadableProjects, type StudioProject, type TermRef, type UnreadableProject } from '../../circuit/project';
import { PROJECT_FILE_TYPES, readProjectFile, saveJsonToComputer, saveProjectToComputer } from '../../circuit/files';
import { openAccount, useAccount } from '../../account/account';
import { forMembers, openInWorkbench, useGuest, withRoom } from '../../account/guest';
import { ago } from '../agoText';
import { BoardPicture } from '../BoardArt';
import { CopyButton } from '../CopyButton';
import { FolderControls } from '../FolderControls';
import { Icon } from '../icons';
import { PartPicture } from '../PartPicture';
import { ProjectCard, needs, partCounts, usesBoard } from '../ProjectCard';
import { Stage } from '../Stage';

const arduinoBoards = boards.filter((b) => b.language !== 'python');
const uno = arduinoBoards.find((b) => b.id === 'arduino-uno-r3')!;

interface Props {
  sub?: string;
  boardId: string;
  go: (sub?: string) => void;
  openWorkbench: () => void;
}

/** Example projects to study and copy, and the learner's own projects. */
export function Projects({ sub, boardId, go, openWorkbench }: Props) {
  const example = sub?.startsWith('ex-') ? exampleById(sub.slice(3)) : undefined;
  const mine = sub === 'mine';
  const startBoard = arduinoBoards.find((b) => b.id === boardId) ?? uno;
  if (example) return <ExampleDetail key={example.id} ex={example} openWorkbench={openWorkbench} />;
  return (
    <>
      <h1>Projects</h1>
      <div className="tabline" role="tablist">
        <button role="tab" aria-selected={!mine} className={mine ? '' : 'on'} onClick={() => go()}>
          Examples
        </button>
        <button role="tab" aria-selected={mine} className={mine ? 'on' : ''} onClick={() => go('mine')}>
          My projects
        </button>
      </div>
      {mine ? <MyProjects openWorkbench={openWorkbench} onBrowse={() => go()} startBoard={startBoard} /> : <Gallery />}
    </>
  );
}

// ---------- gallery ----------

function Gallery() {
  const [cat, setCat] = useState('All');
  const [level, setLevel] = useState('All');
  const [q, setQ] = useState('');
  const all = useMemo(
    () =>
      EXAMPLES.map((ex) => {
        const board = exampleBoard(ex);
        const project = ex.build(board);
        return { ex, board, project, need: needs(project, board) };
      }),
    [],
  );
  const list = all.filter(
    ({ ex, need }) =>
      (cat === 'All' || ex.category === cat) &&
      (level === 'All' || ex.difficulty === level) &&
      (!q || `${ex.title} ${ex.summary} ${ex.category} ${need}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <>
      <div className="filters">
        <label className="find">
          <Icon name="search" />
          <input placeholder="Name, part or board" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects by name, part or board" />
        </label>
        <div className="opts" role="group" aria-label="Category">
          {['All', ...CATEGORIES].map((c) => (
            <button key={c} className={cat === c ? 'on' : ''} aria-pressed={cat === c} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Level">
          <option value="All">Any level</option>
          {DIFFICULTIES.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </div>
      {!list.length && <p className="muted">No project matches. Try another word or category.</p>}
      <div className="cards">
        {list.map(({ ex, board, project, need }) => (
          <ProjectCard key={ex.id} project={project} board={board} title={ex.title} heading="h2" href={`#/projects/ex-${ex.id}`}>
            <p>{ex.summary}</p>
            <p className="meta">
              <span>{ex.difficulty}</span>
              <span>{ex.minutes} min</span>
            </p>
            <p className="small">{need}</p>
          </ProjectCard>
        ))}
      </div>
    </>
  );
}

// ---------- one example ----------

function ExampleDetail({ ex, openWorkbench }: { ex: Example; openWorkbench: () => void }) {
  const [boardId, setBoardId] = useState(ex.board);
  const board = arduinoBoards.find((b) => b.id === boardId)!;
  const project = useMemo(() => ex.build(board), [ex, board]);
  const result = useMemo(() => new StudioEngine(project, board).result, [project, board]);
  const guest = useGuest();

  const copy = (): StudioProject => ({ ...project, ...newProject(board.id, ex.title), parts: project.parts, wires: project.wires, code: project.code, description: project.description, from: ex.id });
  const openCopy = () => openInWorkbench(copy(), openWorkbench);
  /** One end of a wire: a pin of the board, or a part and its pin. */
  const end = (r: TermRef) => {
    if ('pin' in r) return <span className="pin-tag">{r.pin}</span>;
    const def = compDef(project.parts.find((p) => p.id === r.part)!.type);
    return (
      <>
        {r.part} <span className="muted">{def.terminals.find((t) => t.id === r.term)?.label ?? r.term}</span>
      </>
    );
  };

  return (
    <>
      <nav className="crumbs" aria-label="Where you are">
        <a href="#/projects">All examples</a>
      </nav>
      <div>
        <h1>{ex.title}</h1>
        <p className="lead">{ex.summary}</p>
        <p className="meta">
          <span>{ex.difficulty}</span>
          <span>{ex.minutes} min</span>
          <span>{ex.category}</span>
        </p>
      </div>
      <div className="ex-top">
        <Stage board={board} selection={null} highlightPins={new Set()} onSelect={() => undefined} compact bench={{ project, result, pressed: new Set(), angles: {}, oleds: {}, onPress: () => undefined }} />
        <aside className="panel">
          <h2>You need</h2>
          <ul className="needs">
            {usesBoard(project) && (
              <li className="which">
                <BoardPicture board={board} />
                <div>
                  <select value={boardId} onChange={(e) => setBoardId(e.target.value)} aria-label="Board">
                    {arduinoBoards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <small>You have another board? Choose it here.</small>
                </div>
              </li>
            )}
            {partCounts(project).map((p) => (
              <li key={p.type}>
                <PartPicture type={p.type} size={44} />
                {p.n > 1 ? `${p.n} × ${p.name}` : p.name}
              </li>
            ))}
            {project.wires.length > 0 && (
              <li>
                <svg viewBox="0 0 44 44" width="44" height="44" fill="none" strokeWidth="3" strokeLinecap="round" aria-hidden>
                  <path d="M8 30C12 12 30 12 36 27" stroke={project.wires[0].color} />
                </svg>
                {project.wires.length} jumper wire{project.wires.length > 1 && 's'}
              </li>
            )}
          </ul>
          <button className="primary" onClick={openCopy}>
            {guest ? 'Try it in the Workbench' : 'Make my copy and open it'}
          </button>
          {guest && <button onClick={() => forMembers('copy', openCopy, copy())}>Make my own copy</button>}
          <p className="muted small">
            {guest ? 'Change anything you like: this example stays as it is. To keep your own copy, log in.' : 'Your copy goes to My projects. Change anything: this example stays as it is.'}
          </p>
        </aside>
      </div>
      <div className="ex-more">
        <div>
          <section>
            <h2>What you learn</h2>
            <ul className="checks">
              {ex.learn.map((l) => (
                <li key={l}>
                  <Icon name="check" />
                  {l}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>How it works</h2>
            <ol className="bullets">
              {ex.how.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ol>
          </section>
          <section>
            <h2>Wiring</h2>
            {project.wires.length ? (
              <table className="rows">
                <thead>
                  <tr>
                    <th scope="col">From</th>
                    <th scope="col">To</th>
                  </tr>
                </thead>
                <tbody>
                  {project.wires.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <i className="wire-swatch" style={{ background: w.color }} /> {end(w.a)}
                      </td>
                      <td>{end(w.b)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>No wires: it uses the LED on the board.</p>
            )}
          </section>
        </div>
        <div>
          <section>
            <div className="row-between">
              <h2>The code</h2>
              <CopyButton text={project.code} />
            </div>
            <pre className="code-view">{project.code}</pre>
          </section>
          <section>
            <h2>Make it yours</h2>
            <ul className="bullets">
              {ex.ideas.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

// ---------- my projects ----------

/** Where a project comes from. An own idea needs no words. */
function origin(p: StudioProject): { label?: string; kind: 'copy' | 'mission' | 'own' } {
  const ex = exampleById(p.from);
  if (ex) return { label: `Copy of the example “${ex.title}”`, kind: 'copy' };
  const m = MISSIONS.find((x) => x.id === p.mission);
  if (m) return { label: `Mission “${m.title}”`, kind: 'mission' };
  return { kind: 'own' };
}

/** Stored projects this version cannot open. Nothing happens to them unless the learner decides it. */
function Unreadable({ items, onDelete }: { items: UnreadableProject[]; onDelete: (u: UnreadableProject) => void }) {
  const one = items.length === 1;
  return (
    <section className="note warning unreadable" aria-label="Projects that cannot be opened">
      <Icon name="warning" />
      <div>
        <strong>
          {one ? 'One project cannot be opened right now. It is' : `${items.length} projects cannot be opened right now. They are`} kept safe.
        </strong>
        <ul>
          {items.map((u, i) => (
            <li key={u.id ?? i}>
              <span>
                “{u.name}”{' '}
                {u.problem === 'newer' ? 'uses a part or board this version does not know yet. Reload the page to get the newest version.' : 'is damaged. Save a copy if you want to keep what is left.'}
              </span>
              <span className="row-gap">
                {u.problem === 'newer' && (
                  <button className="small-btn" onClick={() => location.reload()}>
                    Reload the page
                  </button>
                )}
                <button className="small-btn" onClick={() => void saveJsonToComputer('project-copy.json', u.raw)}>
                  Save a copy
                </button>
                <ConfirmButton label={`Delete ${u.name}`} confirmText={`Delete “${u.name}”?`} onConfirm={() => onDelete(u)}>
                  Delete
                </ConfirmButton>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** My projects for someone who is not logged in: what the account is for, and what works without it. */
function GuestPanel({ openWorkbench, onBrowse }: { openWorkbench: () => void; onBrowse: () => void }) {
  return (
    <section className="panel guest-panel">
      <h2>Log in to see your projects</h2>
      <p>
        Everything you make is saved in your account and opens on any computer. Without an account you can look at all boards, parts, lessons and examples, and build and run
        one project at a time in the Workbench.
      </p>
      <div className="row-gap">
        <button className="primary" onClick={openAccount}>
          Log in
        </button>
        <button onClick={openWorkbench}>Open the Workbench</button>
        <button onClick={onBrowse}>Look at the examples</button>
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
        <div>
          <h2>{shown.length === 1 ? 'Your project in this browser' : `Your ${shown.length} projects in this browser`}</h2>
          <p className="muted">
            {shown.length === 1 ? 'It stays here until you delete it or clear your browser data. When you log in, it moves into your account.' : 'They stay here until you delete them or clear your browser data. When you log in, they move into your account.'}
          </p>
        </div>
      )}
      {!guest && (
        <div className="row-between">
          <p className="muted">{account.status === 'in' ? 'Saved in your account: they open on any computer where you log in.' : 'Saved in this browser.'}</p>
          <div className="row-gap">
            <label className="btn" title="Open a .ampbo file saved on your computer">
              Open from computer
              <input
                type="file"
                accept={PROJECT_FILE_TYPES}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) openFile(f);
                }}
                hidden
              />
            </label>
            <button onClick={onBrowse}>Start from an example</button>
            <button className="primary" onClick={() => openInWorkbench(newProject(startBoard.id, 'My new idea'), openWorkbench)}>
              New project
            </button>
          </div>
        </div>
      )}
      <FolderControls variant="bar" />
      {!guest && (
        <div className="opts" role="group" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['own', 'My own ideas'],
              ['copy', 'Copies of examples'],
              ['mission', 'Mission builds'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button className="icon small-btn" onClick={() => setToast(null)} aria-label="Close">
            <Icon name="close" />
          </button>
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
            <button className="icon small-btn" onClick={() => setUndo(null)} aria-label="Close">
              <Icon name="close" />
            </button>
          </span>
        </div>
      )}
      {empties.length > 1 && (
        <div className="toast">
          {empties.length} projects are empty (no parts, wires or code).
          <ConfirmButton
            label={`Delete ${empties.length} empty projects`}
            confirmText={`Delete all ${empties.length} empty projects?`}
            onConfirm={() => remove(empties, `Deleted ${empties.length} empty projects.`)}
          >
            Delete empty projects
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
        <div className="nothing">
          <p>{list.length ? 'No project of this kind.' : 'No projects yet. Start with a new one, or copy an example.'}</p>
          <button onClick={onBrowse}>Look at the examples</button>
        </div>
      )}
      <div className="cards">
        {sorted.map((p) => {
          const b = boards.find((x) => x.id === p.boardId);
          return (
            b && (
              <ProjectCard key={p.id} project={p} board={b} title={p.name} heading={guest ? 'h3' : 'h2'} onOpen={() => open(p.id)}>
                <p className="small">
                  {b.name}, changed {ago(p.updated)}
                </p>
                {origin(p).label && <p className="small">{origin(p).label}</p>}
                {p.description && <p className="mine-text">{p.description}</p>}
                {renaming === p.id ? (
                  <input
                    className="rename"
                    autoFocus
                    defaultValue={p.name}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => rename(p.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') rename(p.id, (e.target as HTMLInputElement).value);
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                    aria-label="Project name"
                  />
                ) : (
                  <div className="card-tools">
                    <button className="quiet small-btn" onClick={() => setRenaming(p.id)}>
                      Rename
                    </button>
                    {!guest && (
                      <button className="quiet small-btn" onClick={() => setList((l) => [{ ...p, id: newProject(p.boardId).id, name: `${p.name} (copy)`, created: Date.now(), updated: Date.now() }, ...l])}>
                        Duplicate
                      </button>
                    )}
                    <button className="quiet small-btn" onClick={() => forMembers('share', () => void share(p))} title={guest ? 'Log in to share it with a link' : 'Copy a link to this project'}>
                      Share link
                    </button>
                    <button className="quiet small-btn" onClick={() => exportOne(p)} title={guest ? 'Log in to save it on your computer' : 'Save as a .ampbo file'}>
                      Save to computer
                    </button>
                    <ConfirmButton className="quiet small-btn danger" label={`Delete ${p.name}`} confirmText={`Delete “${p.name}”?`} onConfirm={() => remove([p], `Deleted “${p.name}”.`)}>
                      Delete
                    </ConfirmButton>
                  </div>
                )}
              </ProjectCard>
            )
          );
        })}
      </div>
    </>
  );
}
