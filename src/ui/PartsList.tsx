import type { Board } from '../engine';
import { sameSelection, type Selection } from './selection';

/** Numbered list of the board's parts, matching the markers on the 3D board. */
export function PartsList({ board, selection, onSelect }: { board: Board; selection: Selection; onSelect: (s: Selection) => void }) {
  const comps = board.model3d.components;
  return (
    <section className="panel parts-list" aria-label="Parts of this board">
      <div className="panel-head">
        <h3>Parts of this board</h3>
        <span className="muted small">{comps.length} parts · {board.pins.length} pins</span>
      </div>
      <ol>
        {comps.map((c, i) => {
          const sel: Selection = { kind: 'component', id: c.id };
          const on = sameSelection(selection, sel);
          return (
            <li key={c.id}>
              <button className={on ? 'on' : ''} onClick={() => onSelect(on ? null : sel)} aria-pressed={on}>
                <span className="num">{i + 1}</span>
                <span className="pl-name">{c.name}{c.bottom && <span className="muted small"> · underside</span>}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Key specs of the board in a compact list. */
export function SpecList({ board }: { board: Board }) {
  const s = board.specs;
  const mem = (kb: number) => (kb === 0 ? 'microSD card' : kb >= 1048576 ? `${kb / 1048576} GB` : kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`);
  return (
    <section className="panel" aria-label="Board facts">
      <div className="panel-head">
        <h3>Quick facts</h3>
      </div>
      <dl className="facts">
        <dt>Chip</dt>
        <dd>{s.processor}</dd>
        <dt>Speed</dt>
        <dd>{s.clockMHz} MHz</dd>
        <dt>Memory</dt>
        <dd>{s.flashKB === 0 ? `${mem(s.ramKB)} RAM; programs live on a microSD card` : `${mem(s.flashKB)} program, ${mem(s.ramKB)} RAM`}</dd>
        <dt>Logic</dt>
        <dd>{board.logicVoltage} V (inputs up to {board.maxInputV} V)</dd>
        <dt>Wireless</dt>
        <dd>{s.wireless}</dd>
        <dt>Power</dt>
        <dd>{s.powerIn}</dd>
        <dt>Size</dt>
        <dd>{s.sizeMm} mm</dd>
      </dl>
      <p className="small muted best-for">Best for: {s.bestFor}</p>
    </section>
  );
}
