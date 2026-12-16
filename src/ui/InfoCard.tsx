import type { Board, Connection, Finding, PlacedPart } from '../engine';
import { functionLabels } from './labels';
import { PIN_COLORS } from './colors';
import { SeverityIcon } from './CheckPanel';
import type { Selection } from './selection';

interface Props {
  board: Board;
  selection: Selection;
  parts: PlacedPart[];
  wiring: Connection[];
  findings: Finding[];
  onSelect: (s: Selection) => void;
}

/** The description card under the board: explains whatever was tapped. */
export function InfoCard({ board, selection, parts, wiring, findings, onSelect }: Props) {
  const comps = board.model3d.components;

  if (!selection) {
    return (
      <div className="info-card empty">
        <h3>Tap any part of the board</h3>
        <p>
          Each number marks a part of the board: chip, USB port, buttons, LEDs and pin headers. Tap it, or tap a single pin, and its description appears here.
        </p>
        <div className="legend">
          <span><i style={{ background: PIN_COLORS.used }} /> used by your parts</span>
          <span><i style={{ background: PIN_COLORS.warning }} /> warning</span>
          <span><i style={{ background: PIN_COLORS.error }} /> problem</span>
          <span><i style={{ background: PIN_COLORS.selected }} /> selected</span>
        </div>
        <button className="primary" onClick={() => onSelect({ kind: 'component', id: comps[0].id })}>
          Start the tour →
        </button>
      </div>
    );
  }

  if (selection.kind === 'other') {
    const o = board.otherPins[selection.id];
    if (!o) return null;
    const header = comps.find((c) => c.slots?.includes(`~${selection.id}`));
    const eyebrow = { power: 'Power pin', control: 'Control pin', bus: 'Bus pin', other: 'Pin' }[o.kind];
    return (
      <div className="info-card">
        <div className="info-top">
          <span className="eyebrow">{eyebrow}</span>
          {header && (
            <button className="link small" onClick={() => onSelect({ kind: 'component', id: header.id })}>
              on {header.name}
            </button>
          )}
          <button className="icon" onClick={() => onSelect(null)} aria-label="Close">✕</button>
        </div>
        <h3>
          {selection.id} <span className="muted">{o.label}</span>
        </h3>
        <p className="lead">{o.description}</p>
        {o.tip && <p className="tip"><strong>Good to know:</strong> {o.tip}</p>}
        <p className="muted small">The wiring checker does not offer this pin for parts.</p>
      </div>
    );
  }

  if (selection.kind === 'component') {
    const i = comps.findIndex((c) => c.id === selection.id);
    const c = comps[i];
    if (!c) return null;
    const step = (d: number) => onSelect({ kind: 'component', id: comps[(i + d + comps.length) % comps.length].id });
    const pinIds = (c.slots ?? []).filter((s) => !s.startsWith('~'));
    return (
      <div className="info-card">
        <div className="info-top">
          <span className="eyebrow">Board part</span>
          <span className="counter">{String(i + 1).padStart(2, '0')} / {String(comps.length).padStart(2, '0')}</span>
          <button className="icon" onClick={() => onSelect(null)} aria-label="Close">✕</button>
        </div>
        <h3>{c.name}</h3>
        <p className="lead">{c.description}</p>
        {c.tip && <p className="tip"><strong>Good to know:</strong> {c.tip}</p>}
        {pinIds.length > 0 && (
          <div className="pin-chips">
            <span className="muted small">Pins here:</span>
            {pinIds.map((id) => (
              <button key={id} className="chip" onClick={() => onSelect({ kind: 'pin', id })}>{id}</button>
            ))}
          </div>
        )}
        <div className="info-nav">
          <button onClick={() => step(-1)} aria-label="Previous part">← Previous</button>
          <button onClick={() => step(1)} aria-label="Next part">Next →</button>
        </div>
      </div>
    );
  }

  const pin = board.pins.find((p) => p.id === selection.id);
  if (!pin) return null;
  const header = comps.find((c) => c.slots?.includes(pin.id));
  const isPower = pin.functions.includes('power');
  const isGnd = pin.functions.includes('gnd');
  const users = wiring.filter((w) => w.pin === pin.id).map((w) => {
    const part = parts.find((p) => p.uid === w.part);
    return `${w.part} (${part?.def.pins.find((pp) => pp.id === w.partPin)?.label ?? w.partPin})`;
  });
  const problems = findings.filter((f) => f.pin === pin.id && f.rule !== 'boot-pin');
  return (
    <div className="info-card">
      <div className="info-top">
        <span className="eyebrow">{isPower ? 'Power pin' : isGnd ? 'Ground pin' : 'Signal pin'}</span>
        {header && (
          <button className="link small" onClick={() => onSelect({ kind: 'component', id: header.id })}>
            on {header.name}
          </button>
        )}
        <button className="icon" onClick={() => onSelect(null)} aria-label="Close">✕</button>
      </div>
      <h3>
        {pin.id} <span className="muted">{pin.label === pin.id ? '' : pin.label.startsWith(pin.id) ? pin.label.slice(pin.id.length).trim() : pin.label}</span>
        {pin.unverified && <span className="badge warn">unverified</span>}
      </h3>
      <p className="lead">{pinSummary(board, pin.id)}</p>
      <div className="chips">
        {functionLabels(pin.functions).map((f) => (
          <span key={f} className="chip static">{f}</span>
        ))}
      </div>
      <dl className="facts">
        {isPower && (<><dt>Voltage</dt><dd>{pin.voltage} V</dd></>)}
        {!isPower && !isGnd && (<><dt>Signal level</dt><dd>{board.logicVoltage} V (never more than {pin.maxInputV ?? board.maxInputV} V)</dd></>)}
        {pin.maxCurrentMa !== undefined && (<><dt>{isPower ? 'Max load' : 'Max current'}</dt><dd>{pin.maxCurrentMa} mA</dd></>)}
        {pin.code && (<><dt>In code</dt><dd><code>{pin.code}</code></dd></>)}
        <dt>Used by</dt>
        <dd>{users.length ? users.join(', ') : 'nothing yet'}</dd>
      </dl>
      {pin.boot && (
        <p className={`note ${pin.boot.severity}`}><SeverityIcon severity={pin.boot.severity} /> {pin.boot.message}</p>
      )}
      {pin.notes.map((n) => (
        <p key={n} className="note">{n}</p>
      ))}
      {problems.map((f, i) => (
        <p key={i} className={`note ${f.severity}`}><SeverityIcon severity={f.severity} /> {f.message}</p>
      ))}
      <p className="small">
        <a href={pin.sourceUrl ?? board.sources[0]} target="_blank" rel="noreferrer">Datasheet / source ↗</a>
      </p>
    </div>
  );
}

/** One plain sentence about what a pin is good for. */
function pinSummary(board: Board, id: string): string {
  const pin = board.pins.find((p) => p.id === id)!;
  const f = pin.functions;
  if (f.includes('gnd')) return 'Ground, the 0 V return path. Every part you connect needs a wire to a GND pin.';
  if (f.includes('power')) return `Supplies ${pin.voltage} V to your parts. Never connect it straight to GND or to a signal pin.`;
  const uses: string[] = [];
  if (f.includes('input') && !f.includes('digital')) uses.push('read buttons and sensors (it cannot switch things on)');
  else uses.push('switch LEDs and relays on and off, or read buttons');
  if (f.includes('pwm')) uses.push('dim LEDs and drive servos');
  if (f.includes('adc')) uses.push('read knobs and analog sensors');
  if (f.some((x) => x.startsWith('i2c'))) uses.push('talk to I2C sensors');
  const last = uses.pop();
  return `Use it to ${uses.length ? `${uses.join(', ')} or ${last}` : last}.`;
}
