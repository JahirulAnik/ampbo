import type { Board } from '../../engine';
import { compDef, ohms, type PropDef } from '../../circuit/library';
import { sameRef, WIRE_COLORS, type StudioProject, type TermRef } from '../../circuit/project';
import type { SolveResult } from '../../circuit/solver';
import type { StudioSelection } from './Canvas';
import { partsOn, withBreadboards } from '../../circuit/breadboard';

const fmtA = (a?: number) => (a === undefined ? '–' : Math.abs(a) < 0.0001 ? '0 mA' : Math.abs(a) < 0.01 ? `${(a * 1000).toFixed(2)} mA` : `${(a * 1000).toFixed(0)} mA`);
const fmtV = (v?: number) => (v === undefined ? '–' : `${v.toFixed(2)} V`);

export function refLabel(project: StudioProject, _board: Board, r: TermRef): string {
  if ('pin' in r) return `${r.pin} (board)`;
  const part = project.parts.find((p) => p.id === r.part);
  const t = part && compDef(part.type).terminals.find((x) => x.id === r.term);
  return `${r.part} · ${t?.label ?? r.term}`;
}

interface Props {
  project: StudioProject;
  board: Board;
  result: SolveResult;
  selection: StudioSelection;
  burnt: Set<string>;
  angle?: number;
  onProp: (partId: string, key: string, value: number | string) => void;
  onRotate: (id: string) => void;
  onDelete: () => void;
  onDuplicate: (id: string) => void;
  canAutoWire: (type: string) => boolean;
  onAutoWire: (id: string) => void;
  onWireColor: (id: string, color: string) => void;
}

/** Settings and live readings of the selected part or wire. */
export function Inspector(p: Props) {
  const { project, board, result, selection } = p;
  if (selection?.kind === 'wire') {
    const w = project.wires.find((x) => x.id === selection.id);
    if (!w) return null;
    const i = result.wires[w.id] ?? 0;
    return (
      <div className="insp">
        <p className="eyebrow">Wire</p>
        <h3>
          {refLabel(project, board, w.a)} → {refLabel(project, board, w.b)}
        </h3>
        <dl className="facts">
          <dt>Current</dt>
          <dd>{fmtA(Math.abs(i))}</dd>
          <dt>Voltage</dt>
          <dd>{fmtV(result.termV(w.a))}</dd>
        </dl>
        <div className="swatches" role="group" aria-label="Wire colour">
          {WIRE_COLORS.map((c) => (
            <button key={c} className={`swatch${w.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => p.onWireColor(w.id, c)} aria-label={`Colour ${c}`} />
          ))}
        </div>
        <p className="muted small">Red for +, black for GND and bright colours for signals make circuits easier to follow.</p>
        <button className="danger small-btn" onClick={p.onDelete}>
          Delete wire
        </button>
      </div>
    );
  }
  if (selection?.kind === 'part') {
    const part = project.parts.find((x) => x.id === selection.id);
    if (!part) return null;
    const def = compDef(part.type);
    const r = result.parts[part.id] ?? {};
    const readings: [string, string][] = [];
    if (r.v !== undefined) readings.push([part.type === 'pot' ? 'Wiper voltage' : 'Voltage across', fmtV(r.v)]);
    if (r.i !== undefined) readings.push([part.type === 'npn' || part.type === 'pnp' ? 'Collector current' : part.type === 'nmos' ? 'Drain current' : 'Current', fmtA(r.i)]);
    if (r.ib !== undefined) readings.push(['Base current', fmtA(r.ib)]);
    if (r.region) readings.push(['State', { off: 'off', active: 'half on (active)', saturated: 'fully on (saturated)', on: 'fully on' }[r.region]]);
    if (r.brightness !== undefined) readings.push(['Brightness', p.burnt.has(part.id) ? 'burnt out' : `${Math.round(r.brightness * 100)}%`]);
    if (r.speed !== undefined) readings.push(['Speed', `${Math.round(Math.abs(r.speed) * 100)}%${r.speed < -0.02 ? ' (reverse)' : ''}`]);
    if (r.on !== undefined) readings.push([part.type === 'relay' ? 'Contact' : 'Sound', part.type === 'relay' ? (r.on ? 'COM ↔ NO (on)' : 'COM ↔ NC (off)') : r.on ? 'beeping' : 'quiet']);
    if (r.power !== undefined && Math.abs(r.power) > 0.001) readings.push(['Heat', `${(Math.abs(r.power) * 1000).toFixed(0)} mW`]);
    if (r.powered !== undefined) readings.push(['Power', r.powered ? 'OK' : 'not powered']);
    if (part.type === 'servo') readings.push(['Angle', p.angle === undefined ? 'no signal' : `${p.angle}°`]);
    return (
      <div className="insp">
        <p className="eyebrow">{def.category}</p>
        <h3>
          {part.id} <span className="muted">{def.name}</span>
        </h3>
        <p className="small">{def.description}</p>
        {p.canAutoWire(part.type) && def.terminals.some((t) => !project.wires.some((w) => sameRef(w.a, { part: part.id, term: t.id }) || sameRef(w.b, { part: part.id, term: t.id }))) && (
          <button className="primary wire-me" onClick={() => p.onAutoWire(part.id)}>
            ⚡ Wire it for me
          </button>
        )}
        {def.tip && <p className="tip small">{def.tip}</p>}
        {def.props.map((pd) => (
          <PropEditor key={pd.key} def={pd} value={part.props[pd.key]} onChange={(v) => p.onProp(part.id, pd.key, v)} />
        ))}
        {readings.length > 0 && (
          <dl className="facts readings">
            {readings.map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <h4>Connections</h4>
        {part.type === 'breadboard' ? (
          <p className="small">
            {partsOn(project, part.id).length
              ? `Parts on it: ${partsOn(project, part.id).join(', ')}. `
              : 'Nothing is plugged in yet. '}
            Drag a part so its legs sit on the holes, or click a hole and then a board pin to run a wire. Holes in the same column half (a–e or f–j) are one connection; each long rail is one connection end to end.
          </p>
        ) : (
        <ul className="conn">
          {def.terminals.map((t) => {
            const ref = { part: part.id, term: t.id };
            const ends = withBreadboards(project).wires.filter((w) => sameRef(w.a, ref) || sameRef(w.b, ref)).map((w) => (sameRef(w.a, ref) ? w.b : w.a));
            return (
              <li key={t.id}>
                <span>{t.label}</span>
                <span className={ends.length ? '' : 'loose'}>{ends.length ? ends.map((e) => refLabel(project, board, e)).join(', ') : 'not connected'}</span>
              </li>
            );
          })}
        </ul>
        )}
        <div className="row-gap">
          <button className="small-btn" onClick={() => p.onRotate(part.id)}>⟳ Rotate (R)</button>
          <button className="small-btn" onClick={() => p.onDuplicate(part.id)}>Duplicate</button>
          <button className="danger small-btn" onClick={p.onDelete}>Delete</button>
        </div>
      </div>
    );
  }
  return (
    <div className="insp">
      <p className="eyebrow">How to build</p>
      <ol className="howbuild">
        <li><strong>Add parts:</strong> drag one up from the parts below, or click it and then click where it goes.</li>
        <li><strong>Wire:</strong> click a terminal (a small dot), then the dot it connects to. Board pins work the same.</li>
        <li><strong>Move:</strong> drag a part. <strong>R</strong> rotates the selected part, <strong>Delete</strong> removes it.</li>
        <li><strong>Run:</strong> press ▶ Run. Current flows along the wires, and hovering any dot shows its voltage.</li>
        <li><strong>Use:</strong> switch to 👆 Use mode to press buttons and flip switches.</li>
      </ol>
      <p className="muted small">Select a part to change its value and see its live readings.</p>
    </div>
  );
}

function PropEditor({ def, value, onChange }: { def: PropDef; value: number | string; onChange: (v: number | string) => void }) {
  if (def.kind === 'choice') {
    return (
      <label className="prop-row">
        <span>{def.label}</span>
        <select value={String(value)} onChange={(e) => onChange(typeof def.value === 'number' ? Number(e.target.value) : e.target.value)}>
          {def.choices!.map((c) => (
            <option key={String(c.value)} value={String(c.value)}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (def.kind === 'slider') {
    const pct = def.max === 1 && def.min === 0;
    return (
      <label className="prop-row slider">
        <span>
          {def.label}: <strong>{pct ? `${Math.round(Number(value) * 100)}%` : `${value}${def.unit ? ` ${def.unit}` : ''}`}</strong>
        </span>
        <input type="range" min={def.min} max={def.max} step={def.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
      </label>
    );
  }
  return (
    <label className="prop-row">
      <span>{def.label}</span>
      <input type="number" min={def.min} max={def.max} step={def.step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export { ohms };
