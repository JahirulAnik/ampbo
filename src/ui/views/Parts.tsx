import { useMemo, useState } from 'react';
import { boards } from '../../data';
import { CATEGORIES, LIBRARY, compDef, defaultProps, type CompDef } from '../../circuit/library';
import { EXAMPLES, exampleBoard } from '../../circuit/examples';
import { MISSIONS } from '../../circuit/missions';
import { PART_CODE, PART_WIRING, wireHint } from '../../circuit/partDocs';
import { switchBoard } from '../../circuit/switchBoard';
import { autoColor } from '../../circuit/place';
import { openInWorkbench } from '../../account/guest';
import { newProject, type StudioProject } from '../../circuit/project';
import { frame } from '../../circuit/templates';
import type { Board } from '../../engine';
import { search } from '../../search';
import { CopyButton } from '../CopyButton';
import { Icon } from '../icons';
import { PartPicture } from '../PartPicture';
import { ProjectCard } from '../ProjectCard';
import { useBuilt } from '../pictures';

const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;

/** Every component: what it does, how to wire it, example code, and where it is used. */
export function Parts({ sub, boardId, openWorkbench }: { sub?: string; boardId: string; openWorkbench: () => void }) {
  const def = sub ? LIBRARY.find((d) => d.type === sub) : undefined;
  return def ? <PartDetail key={def.type} d={def} boardId={boardId} openWorkbench={openWorkbench} /> : <PartList />;
}

/** The first sentence says what the part is. */
const inShort = (d: CompDef) => /^.*?\.(?=\s|$)/.exec(d.description)?.[0] ?? d.description;

const Tiles = ({ parts }: { parts: CompDef[] }) => (
  <div className="part-tiles">
    {parts.map((d) => (
      <a key={d.type} href={`#/parts/${d.type}`}>
        <span className="pic">
          <PartPicture type={d.type} />
        </span>
        <strong>{d.name}</strong>
        <span>{inShort(d)}</span>
      </a>
    ))}
  </div>
);

function PartList() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const found = q.trim() ? search(q, ['part'], 100).map((i) => compDef(i.id)).filter((d) => cat === 'All' || d.category === cat) : null;
  return (
    <>
      <div className="view-head">
        <div>
          <h1>Parts</h1>
          <p>{LIBRARY.length} parts, and every one works in the Workbench simulator.</p>
        </div>
        <label className="find">
          <Icon name="search" />
          <input autoFocus placeholder="Search, for example “light”" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parts" />
        </label>
      </div>
      <div className="opts" role="group" aria-label="Category">
        {['All', ...CATEGORIES].map((c) => (
          <button key={c} className={cat === c ? 'on' : ''} aria-pressed={cat === c} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      {found ? (
        <section>
          <p className="muted" role="status">
            {found.length ? `${found.length} of ${LIBRARY.length} parts` : `No part matches “${q}”. Try a simpler word, like “sensor” or “led”.`}
          </p>
          <Tiles parts={found} />
        </section>
      ) : (
        CATEGORIES.filter((c) => cat === 'All' || c === cat).map((c) => (
          <section key={c} className="part-group">
            <h2>{c}</h2>
            <Tiles parts={LIBRARY.filter((d) => d.category === c)} />
          </section>
        ))
      )}
    </>
  );
}

function PartDetail({ d, boardId, openWorkbench }: { d: CompDef; boardId: string; openWorkbench: () => void }) {
  const { type } = d;
  const code = PART_CODE[type];
  const usedIn = useMemo(
    () => [
      ...MISSIONS.filter((m) => m.needs.includes(type)).map((m) => ({ kind: 'Mission', title: m.title, href: `#/workbench/m-${m.id}`, build: m.build, board: uno })),
      ...EXAMPLES.filter((e) => e.build(uno).parts.some((p) => p.type === type)).map((e) => ({ kind: 'Example project', title: e.title, href: `#/projects/ex-${e.id}`, build: e.build, board: exampleBoard(e) })),
    ],
    [type],
  );
  const related = LIBRARY.filter((x) => x.category === d.category && x.type !== type).slice(0, 6);
  const live = d.props.filter((p) => p.live).map((p) => p.label.toLowerCase());

  /** Opens a new Workbench project with this part, wired like the example code (and moved to the user's board). */
  const tryIt = () => {
    const board = boards.find((b) => b.id === boardId && b.language !== 'python') ?? uno;
    const { x0, y0 } = frame(uno);
    const id = `${d.prefix}1`;
    let p: StudioProject = { ...newProject(uno.id, `Trying: ${d.name}`), parts: [{ id, type, x: x0 + 40, y: y0 + 40, rot: 0, props: defaultProps(type) }], code: code ?? newProject(uno.id).code };
    const wiring = PART_WIRING[type] ?? {};
    for (const [term, pin] of Object.entries(wiring)) {
      const a = { pin };
      const b = { part: id, term };
      p = { ...p, wires: [...p.wires, { id: `w${p.wires.length}`, a, b, color: autoColor(p, uno, a, b) }] };
    }
    let dropped: string[] = [];
    if (board.id !== uno.id) ({ project: p, dropped } = switchBoard(p, uno, board));
    p.description = dropped.length
      ? `The ${board.name} has no free pin for ${dropped.join(', ')}, so that wire is missing: connect it to another pin and change the code to match.`
      : Object.keys(wiring).length
        ? `${d.name}, wired and ready: press Run.`
        : `Connect ${d.name} as its Parts page shows, then press Run.`;
    openInWorkbench(p, openWorkbench);
  };

  return (
    <>
      <nav className="crumbs" aria-label="Where you are">
        <a href="#/parts">All parts</a>
      </nav>
      <div className="part-head">
        <span className="pic">
          <PartPicture type={type} />
        </span>
        <div>
          <h1>{d.name}</h1>
          <p className="lead">{d.description}</p>
          {d.tip && (
            <p className="note">
              <Icon name="info" />
              <span>{d.tip}</span>
            </p>
          )}
          <button className="primary big-btn" onClick={tryIt}>
            Try it in the Workbench
          </button>
          {PART_WIRING[type] && <p className="muted small">Opens a new project with it already wired and the example code loaded.</p>}
        </div>
      </div>
      <div className="part-cols">
        <section>
          <h2>How to wire it</h2>
          {type === 'breadboard' ? (
            <ul className="bullets">
              <li>Place it on the Workbench, then drag parts onto it: each leg that sits on a hole is connected.</li>
              <li>The five holes of a column half (a to e, or f to j) are joined. The middle gap keeps the two halves apart.</li>
              <li>Each long rail is joined end to end. Use the top rail for 5 V or 3.3 V and the other for GND.</li>
              <li>Run a wire from a board pin to any hole or rail: click the pin, then the hole.</li>
            </ul>
          ) : (
            <table className="rows">
              <thead>
                <tr>
                  <th scope="col">Pin</th>
                  <th scope="col">Connect to</th>
                </tr>
              </thead>
              <tbody>
                {d.terminals.map((t) => (
                  <tr key={t.id}>
                    <th scope="row">{t.label}</th>
                    <td>{wireHint(type, t.id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {live.length > 0 && <p className="muted small">In the simulator you can change {live.join(' and ')} while it runs: click the part to open its settings.</p>}
        </section>
        <section>
          <div className="row-between">
            <h2>Example code</h2>
            {code && <CopyButton text={code} />}
          </div>
          {code ? <pre className="code-view">{code}</pre> : <p className="muted">This part needs no code of its own: it works with the parts around it.</p>}
        </section>
      </div>
      {usedIn.length > 0 && (
        <section className="part-group">
          <h2>Used in</h2>
          <div className="cards small-cards">
            {usedIn.map((u) => (
              <UsedIn key={u.href} {...u} />
            ))}
          </div>
        </section>
      )}
      {related.length > 0 && (
        <section className="part-group">
          <h2>More {d.category.toLowerCase()}</h2>
          <Tiles parts={related} />
        </section>
      )}
    </>
  );
}

function UsedIn({ kind, title, href, build, board }: { kind: string; title: string; href: string; build: (b: Board) => StudioProject; board: Board }) {
  const project = useBuilt(build, board);
  return (
    <ProjectCard project={project} board={board} title={title} href={href}>
      <p className="small">{kind}</p>
    </ProjectCard>
  );
}
