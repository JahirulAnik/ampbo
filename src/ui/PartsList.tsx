import type { Board } from '../engine';
import type { Selection } from './selection';

/** Numbered list of the board's parts, matching the markers on the board. */
export function PartsList({ board, onSelect }: { board: Board; onSelect: (s: Selection) => void }) {
  const comps = board.model3d.components;
  return (
    <section className="panel parts-list" aria-label="Parts of this board">
      <h2>Parts of this board</h2>
      <p className="small muted">Tap a number or a pin to read what it does.</p>
      <ol>
        {comps.map((c, i) => (
          <li key={c.id}>
            <button className="quiet" onClick={() => onSelect({ kind: 'component', id: c.id })}>
              <span className="num">{i + 1}</span>
              <span>
                {c.name}
                {c.bottom && <span className="muted"> (underside)</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Key specs of the board in a compact list. */
export function SpecList({ board }: { board: Board }) {
  const s = board.specs;
  const mem = (kb: number) => (kb >= 1048576 ? `${kb / 1048576} GB` : kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`);
  return (
    <section className="panel" aria-label="Quick facts">
      <h2>Quick facts</h2>
      <dl className="facts">
        <dt>Best for</dt>
        <dd>{s.bestFor}</dd>
        <dt>Chip</dt>
        <dd>{s.processor}</dd>
        <dt>Speed</dt>
        <dd>{s.clockMHz} MHz</dd>
        <dt>Memory</dt>
        <dd>{s.flashKB === 0 ? `${mem(s.ramKB)} RAM, programs live on a microSD card` : `${mem(s.flashKB)} program, ${mem(s.ramKB)} RAM`}</dd>
        <dt>Pins</dt>
        <dd>{board.pins.length}</dd>
        <dt>Logic</dt>
        <dd>
          {board.logicVoltage} V, inputs up to {board.maxInputV} V
        </dd>
        <dt>Wireless</dt>
        <dd>{s.wireless}</dd>
        <dt>Power</dt>
        <dd>{s.powerIn}</dd>
        <dt>Size</dt>
        <dd>{s.sizeMm} mm</dd>
        {!board.verified && (
          <>
            <dt>Pin data</dt>
            <dd>Not yet checked against the datasheet by two reviewers</dd>
          </>
        )}
      </dl>
    </section>
  );
}
