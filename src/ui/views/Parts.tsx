import { useMemo, useState } from 'react';
import { boards } from '../../data';
import { CATEGORIES, LIBRARY, compDef, defaultProps } from '../../circuit/library';
import { EXAMPLES } from '../../circuit/examples';
import { MISSIONS } from '../../circuit/missions';
import { PART_CODE, PART_WIRING, wireHint } from '../../circuit/partDocs';
import { switchBoard } from '../../circuit/switchBoard';
import { autoColor } from '../../circuit/place';
import { openInWorkbench } from '../../account/guest';
import { newProject, type StudioProject } from '../../circuit/project';
import { frame } from '../../circuit/templates';
import { search } from '../../search';
import { PartGraphic } from '../studio/PartGraphics';

function Picture({ type, size = 64 }: { type: string; size?: number }) {
  const d = compDef(type);
  const span = Math.max(d.w, d.h) + 50;
  return (
    <svg viewBox={`${-span / 2} ${-span / 2} ${span} ${span}`} width={size} height={size} aria-hidden>
      <defs>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
      </defs>
      <PartGraphic part={{ id: '', type, x: 0, y: 0, rot: 0, props: defaultProps(type) }} live={{ burnt: false, pressed: false, running: false }} />
    </svg>
  );
}

/** Every component: what it does, how to wire it, example code, and where it is used. */
export function Parts({ sub, boardId, go, openWorkbench }: { sub?: string; boardId: string; go: (sub?: string) => void; openWorkbench: () => void }) {
  const def = sub ? LIBRARY.find((d) => d.type === sub) : undefined;
  if (def) return <PartDetail type={def.type} boardId={boardId} onBack={() => go()} openWorkbench={openWorkbench} />;
  return <PartList onOpen={(t) => go(t)} />;
}

function PartList({ onOpen }: { onOpen: (type: string) => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All');
  const found = q.trim() ? search(q, ['part'], 100).map((i) => compDef(i.id)) : LIBRARY;
  const list = found.filter((d) => cat === 'All' || d.category === cat);
  return (
    <div className="parts-page">
      <div className="filters">
        <input className="pal-search big-search" autoFocus placeholder="Search parts: try “light”, “distance”, “screen”, “motor”…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search parts" />
        <div className="chips" role="group" aria-label="Category">
          {['All', ...CATEGORIES].map((c) => (
            <button key={c} className={`chip${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>
              {c} {c !== 'All' && <span className="muted">({LIBRARY.filter((d) => d.category === c).length})</span>}
            </button>
          ))}
        </div>
      </div>
      <p className="muted small">
        {list.length} of {LIBRARY.length} parts. Every one works in the Workbench simulator.
      </p>
      {!list.length && <p className="muted">No part matches “{q}”. Try a simpler word, like “sensor” or “led”.</p>}
      <div className="part-cards">
        {list.map((d) => (
          <button key={d.type} className="part-card" onClick={() => onOpen(d.type)}>
            <Picture type={d.type} />
            <span className="part-card-text">
              <strong>{d.name}</strong>
              <span className="muted small">{d.category}</span>
              <span className="small">{d.description.split(/(?<=\.)\s/)[0]}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function PartDetail({ type, boardId, onBack, openWorkbench }: { type: string; boardId: string; onBack: () => void; openWorkbench: () => void }) {
  const d = compDef(type);
  const code = PART_CODE[type];
  const [copied, setCopied] = useState(false);
  const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;
  const usedIn = useMemo(() => EXAMPLES.filter((e) => e.build(uno).parts.some((p) => p.type === type)), [type, uno]);
  const missions = MISSIONS.filter((m) => m.needs.includes(type));
  const related = useMemo(() => LIBRARY.filter((x) => x.category === d.category && x.type !== type).slice(0, 6), [d, type]);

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
        ? `${d.name}, wired and ready: press ▶ Run.`
        : `Connect ${d.name} as its Parts page shows, then press ▶ Run.`;
    openInWorkbench(p, openWorkbench);
  };

  return (
    <div className="part-detail">
      <button className="link" onClick={onBack}>
        ← All parts
      </button>
      <div className="pd-head">
        <div className="pd-pic">
          <Picture type={type} size={150} />
        </div>
        <div>
          <span className="badge">{d.category}</span>
          <h2>{d.name}</h2>
          <p className="lead">{d.description}</p>
          {d.tip && <p className="tip">💡 {d.tip}</p>}
          <button className="primary big-btn" onClick={tryIt}>
            ▶ Try it in the Workbench
          </button>
          {PART_WIRING[type] && <span className="muted small">Opens a new project with it already wired and the example code loaded.</span>}
        </div>
      </div>
      <div className="pd-cols">
        <section className="panel">
          <h3>How to wire it</h3>
          {type === 'breadboard' ? (
            <ul className="how">
              <li>Place it on the Workbench, then drag parts onto it: each leg that sits on a hole is connected.</li>
              <li>The five holes of a column half (a to e, or f to j) are joined. The middle gap keeps the two halves apart.</li>
              <li>Each long rail is joined end to end. Use the top rail for 5 V or 3.3 V and the other for GND.</li>
              <li>Run a wire from a board pin to any hole or rail: click the pin, then the hole.</li>
            </ul>
          ) : (
          <table className="pin-table">
            <thead>
              <tr>
                <th>Pin</th>
                <th>Connect to</th>
              </tr>
            </thead>
            <tbody>
              {d.terminals.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.label}</strong>
                  </td>
                  <td>{wireHint(type, t.id) || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
          {d.props.some((p) => p.live) && (
            <p className="muted small">
              In the simulator you can change {d.props.filter((p) => p.live).map((p) => p.label.toLowerCase()).join(' and ')} while it runs: click the part to open its settings.
            </p>
          )}
        </section>
        <section className="panel">
          <div className="row-between">
            <h3>Example code</h3>
            {code && (
              <button
                className="small-btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(code);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? '✓ Copied' : 'Copy'}
              </button>
            )}
          </div>
          {code ? <pre className="code-view">{code}</pre> : <p className="muted">This part needs no code of its own: it works with the parts around it.</p>}
        </section>
      </div>
      {(usedIn.length > 0 || missions.length > 0) && (
        <section className="panel">
          <h3>Used in</h3>
          <div className="used-in">
            {missions.map((m) => (
              <a key={m.id} className="chip" href={`#/workbench/m-${m.id}`}>
                🎯 {m.title}
              </a>
            ))}
            {usedIn.map((e) => (
              <a key={e.id} className="chip" href={`#/projects/ex-${e.id}`}>
                {e.icon} {e.title}
              </a>
            ))}
          </div>
        </section>
      )}
      {related.length > 0 && (
        <section>
          <h3 className="sec-title">More {d.category.toLowerCase()}</h3>
          <div className="part-cards">
            {related.map((r) => (
              <a key={r.type} className="part-card" href={`#/parts/${r.type}`}>
                <Picture type={r.type} />
                <span className="part-card-text">
                  <strong>{r.name}</strong>
                  <span className="small">{r.description.split(/(?<=\.)\s/)[0]}</span>
                </span>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
