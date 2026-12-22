import type { Board } from '../../engine';
import { compDef } from '../../circuit/library';
import type { Mission } from '../../circuit/missions';
import type { StudioProject, StudioWire, TermRef } from '../../circuit/project';

/** A wire end with all GND pins counted as one, so any GND pin is fine. */
function norm(board: Board, r: TermRef): string {
  if ('pin' in r) return board.pins.find((p) => p.id === r.pin)?.functions.includes('gnd') ? 'GND' : `pin:${r.pin}`;
  return `${r.part}.${r.term}`;
}

export function hasWire(project: StudioProject, board: Board, w: StudioWire): boolean {
  const a = norm(board, w.a);
  const b = norm(board, w.b);
  return project.wires.some((x) => {
    const xa = norm(board, x.a);
    const xb = norm(board, x.b);
    return (xa === a && xb === b) || (xa === b && xb === a);
  });
}

const endLabel = (project: StudioProject, r: TermRef) => {
  if ('pin' in r) return <strong className="pin-chip">{r.pin}</strong>;
  const part = project.parts.find((p) => p.id === r.part);
  const t = part && compDef(part.type).terminals.find((x) => x.id === r.term);
  return (
    <span>
      {r.part} · <strong>{t ? t.id.toUpperCase() : r.term}</strong>
    </span>
  );
};

interface Props {
  mission: Mission;
  project: StudioProject;
  board: Board;
  reference: StudioProject;
  codeOk: boolean;
  achieved: boolean;
  running: boolean;
  next?: Mission;
  onAddPart: (id: string) => void;
  onWireAll: () => void;
  onSetupAll: () => void;
  onResetCode: () => void;
  onRun: () => void;
  onNext: () => void;
}

/** Step-by-step guide for a mission, ticking itself off as you build. */
export function MissionPanel(p: Props) {
  const { mission: m, project, board, reference: ref } = p;
  const partsOk = ref.parts.map((rp) => project.parts.some((x) => x.id === rp.id && x.type === rp.type));
  const wiresOk = ref.wires.map((w) => hasWire(project, board, w));
  const allParts = partsOk.every(Boolean);
  const allWires = wiresOk.every(Boolean);
  const steps = [allParts, allWires, p.codeOk, p.achieved];
  const current = steps.indexOf(false);

  return (
    <div className="mission">
      <div className="mission-head">
        <span className="badge">{m.level}</span>
        <span className="muted small">about {m.minutes} min</span>
      </div>
      <h3>{m.title}</h3>
      <p>{m.summary}</p>
      {!p.achieved && (ref.parts.length > 0 || ref.wires.length > 0) && (!allParts || !allWires) && (
        <button className="ghost small-btn" onClick={p.onSetupAll} title="Places and wires everything, and loads the starter code">
          ⚡ Set it all up for me
        </button>
      )}

      <ol className="msteps">
        <li className={allParts ? 'ok' : current === 0 ? 'now' : ''}>
          <span className="ms-dot">{allParts ? '✓' : 1}</span>
          <div>
            <strong>Place the parts</strong>
            {ref.parts.length === 0 ? (
              <span className="muted small">Nothing to place: the LED is already on the board.</span>
            ) : (
              <ul className="mlist">
                {ref.parts.map((rp, i) => (
                  <li key={rp.id}>
                    <span>{partsOk[i] ? '✓' : '○'}</span> {rp.id} · {compDef(rp.type).name}
                    {!partsOk[i] && (
                      <button className="link small" onClick={() => p.onAddPart(rp.id)}>
                        Add
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </li>
        <li className={allWires ? 'ok' : current === 1 ? 'now' : ''}>
          <span className="ms-dot">{allWires ? '✓' : 2}</span>
          <div>
            <strong>Connect the wires</strong>
            {ref.wires.length === 0 ? (
              <span className="muted small">No wires needed.</span>
            ) : (
              <>
                <span className="muted small">Click a dot, then the dot it connects to.</span>
                <ul className="mlist">
                  {ref.wires.map((w, i) => (
                    <li key={w.id}>
                      <span>{wiresOk[i] ? '✓' : '○'}</span>
                      <i className="wire-swatch" style={{ background: w.color }} />
                      {endLabel(ref, w.a)} → {endLabel(ref, w.b)}
                    </li>
                  ))}
                </ul>
                {!allWires && allParts && (
                  <button className="link small" onClick={p.onWireAll}>
                    Wire it for me
                  </button>
                )}
              </>
            )}
          </div>
        </li>
        <li className={p.codeOk ? 'ok' : current === 2 ? 'now' : ''}>
          <span className="ms-dot">{p.codeOk ? '✓' : 3}</span>
          <div>
            <strong>Read the code</strong>
            <span className="muted small">The starter code is on the 💻 Code page. Read its comments; you can change it any time.</span>
            <button className="link small" onClick={p.onResetCode}>
              Reset to the starter code
            </button>
          </div>
        </li>
        <li className={p.achieved ? 'ok' : current === 3 ? 'now' : ''}>
          <span className="ms-dot">{p.achieved ? '✓' : 4}</span>
          <div>
            <strong>Run it and test</strong>
            <span className="small">{m.goal}</span>
            {!p.running && !p.achieved && (
              <button className="run small-btn" onClick={p.onRun} disabled={!p.codeOk}>
                ▶ Run
              </button>
            )}
          </div>
        </li>
      </ol>

      {p.achieved && (
        <div className="mission-done" role="status">
          <strong>🎉 Mission complete!</strong>
          <span>Try this next: {m.extra}</span>
          {p.next && (
            <button className="primary small-btn" onClick={p.onNext}>
              Next: {p.next.title} →
            </button>
          )}
        </div>
      )}

      <details className="mlearn" open={current <= 0}>
        <summary>What you learn</summary>
        <ul>
          {m.learn.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
