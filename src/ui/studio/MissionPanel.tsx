import type { ReactNode } from 'react';
import type { Board } from '../../engine';
import { compDef } from '../../circuit/library';
import type { Mission } from '../../circuit/missions';
import type { StudioProject, StudioWire, TermRef } from '../../circuit/project';
import { Icon } from '../icons';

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

/** One end of a wire: a pin of the board, or a part and its pin. */
const End = ({ project, at }: { project: StudioProject; at: TermRef }) => {
  if ('pin' in at) return <span className="pin-tag">{at.pin}</span>;
  const part = project.parts.find((p) => p.id === at.part);
  return (
    <>
      {at.part} {(part && compDef(part.type).terminals.find((x) => x.id === at.term)?.label) ?? at.term}
    </>
  );
};

/** A step of the mission on its trace: the pad turns gold when the step is done. */
function Step({ title, done, now, children }: { title: string; done: boolean; now: boolean; children: ReactNode }) {
  return (
    <li className={now ? 'now' : undefined} aria-current={now ? 'step' : undefined}>
      <i className={`pad${done ? ' on' : ''}`} role="img" aria-label={done ? 'Done' : 'To do'} />
      <div>
        <h4>{title}</h4>
        {children}
      </div>
    </li>
  );
}

/** A part or a wire of a step, with its own sign when it is there. */
const Item = ({ done, children }: { done: boolean; children: ReactNode }) => (
  <li className={done ? 'done' : undefined}>
    {done ? <Icon name="check" size={16} /> : <i className="todo" aria-hidden />}
    <span>{children}</span>
  </li>
);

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
      <h3>{m.title}</h3>
      <p>{m.summary}</p>
      <p className="muted small">
        {m.level}, about {m.minutes} min
      </p>
      {!p.achieved && (!allParts || !allWires) && (
        <button className="small-btn" onClick={p.onSetupAll} title="Places and wires everything, and loads the starter code">
          Set it all up for me
        </button>
      )}

      <ol className="guide-steps">
        <Step title="Place the parts" done={allParts} now={current === 0}>
          {ref.parts.length === 0 ? (
            <p>Nothing to place: the LED is already on the board.</p>
          ) : (
            <ul className="todo-list">
              {ref.parts.map((rp, i) => (
                <Item key={rp.id} done={partsOk[i]}>
                  {rp.id} {compDef(rp.type).name}
                  {!partsOk[i] && (
                    <>
                      {' '}
                      <button className="link" onClick={() => p.onAddPart(rp.id)}>
                        Add
                      </button>
                    </>
                  )}
                </Item>
              ))}
            </ul>
          )}
        </Step>
        <Step title="Connect the wires" done={allWires} now={current === 1}>
          {ref.wires.length === 0 ? (
            <p>No wires needed.</p>
          ) : (
            <>
              <p>Click a dot, then the dot it connects to.</p>
              <ul className="todo-list">
                {ref.wires.map((w, i) => (
                  <Item key={w.id} done={wiresOk[i]}>
                    <End project={ref} at={w.a} /> to <End project={ref} at={w.b} /> <i className="wire-swatch" style={{ background: w.color }} />
                  </Item>
                ))}
              </ul>
              {!allWires && allParts && (
                <button className="link" onClick={p.onWireAll}>
                  Wire it for me
                </button>
              )}
            </>
          )}
        </Step>
        <Step title="Read the code" done={p.codeOk} now={current === 2}>
          <p>The starter code is on the Code page. Read its comments. You can change it any time.</p>
          <button className="link" onClick={p.onResetCode}>
            Reset to the starter code
          </button>
        </Step>
        <Step title="Run it and test" done={p.achieved} now={current === 3}>
          <p>{m.goal}</p>
          {!p.running && !p.achieved && (
            <button className="primary small-btn" onClick={p.onRun} disabled={!p.codeOk}>
              <Icon name="run" size={16} />
              Run
            </button>
          )}
        </Step>
      </ol>

      {p.achieved && (
        <div className="mission-done" role="status">
          <h4>Mission complete</h4>
          <p>Try this next: {m.extra}</p>
          {p.next && (
            <button className="primary small-btn" onClick={p.onNext}>
              Next mission: {p.next.title}
            </button>
          )}
        </div>
      )}

      <details open={current <= 0}>
        <summary>What you learn</summary>
        <ul className="bullets">
          {m.learn.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
