import type { Board } from '../engine';
import { Icon, SeverityIcon } from './icons';
import { functionLabels } from './labels';
import type { Selection } from './selection';

interface Props {
  board: Board;
  selection: Selection;
  onSelect: (s: Selection) => void;
}

/** Explains whatever was tapped on the board: a part or a pin. */
export function InfoCard({ board, selection, onSelect }: Props) {
  const comps = board.model3d.components;

  if (!selection) {
    return (
      <section className="panel info-card empty">
        <p>Tap a number or a pin to read what it does.</p>
        <button onClick={() => onSelect({ kind: 'component', id: comps[0].id })}>Start the tour</button>
      </section>
    );
  }

  const close = (
    <button className="icon" onClick={() => onSelect(null)} aria-label="Close" title="Close">
      <Icon name="close" />
    </button>
  );
  /** The header a pin belongs to. */
  const where = (slot: string) => {
    const header = comps.find((c) => c.slots?.includes(slot));
    return (
      header && (
        <>
          {' on '}
          <button className="link" onClick={() => onSelect({ kind: 'component', id: header.id })}>
            {header.name}
          </button>
        </>
      )
    );
  };

  if (selection.kind === 'other') {
    const o = board.otherPins[selection.id];
    if (!o) return null;
    return (
      <section className="panel info-card">
        <div className="info-top">
          <p>
            {{ power: 'Power pin', control: 'Control pin', bus: 'Bus pin', other: 'Pin' }[o.kind]}
            {where(`~${selection.id}`)}
          </p>
          {close}
        </div>
        <h2>
          {selection.id} <span className="muted">{o.label}</span>
        </h2>
        <p>{o.description}</p>
        {o.tip && <p className="note">{o.tip}</p>}
        <p className="muted small">The Workbench does not use this pin.</p>
      </section>
    );
  }

  if (selection.kind === 'component') {
    const i = comps.findIndex((c) => c.id === selection.id);
    const c = comps[i];
    if (!c) return null;
    const step = (d: number) => onSelect({ kind: 'component', id: comps[(i + d + comps.length) % comps.length].id });
    const pinIds = (c.slots ?? []).filter((s) => !s.startsWith('~'));
    return (
      <section className="panel info-card">
        <div className="info-top">
          <p>
            Part {i + 1} of {comps.length}
          </p>
          {close}
        </div>
        <h2>{c.name}</h2>
        <p>{c.description}</p>
        {c.tip && <p className="note">{c.tip}</p>}
        {pinIds.length > 0 && (
          <div className="pins" role="group" aria-label="Its pins">
            {pinIds.map((id) => (
              <button key={id} className="pin-tag" onClick={() => onSelect({ kind: 'pin', id })}>
                {id}
              </button>
            ))}
          </div>
        )}
        <div className="info-nav">
          <button onClick={() => step(-1)} aria-label="Previous part">
            Previous
          </button>
          <button onClick={() => step(1)} aria-label="Next part">
            Next
          </button>
        </div>
      </section>
    );
  }

  const pin = board.pins.find((p) => p.id === selection.id);
  if (!pin) return null;
  const isPower = pin.functions.includes('power');
  const isGnd = pin.functions.includes('gnd');
  const more = pin.label === pin.id ? '' : pin.label.startsWith(pin.id) ? pin.label.slice(pin.id.length).trim() : pin.label;
  const can = functionLabels(pin.functions);
  return (
    <section className="panel info-card">
      <div className="info-top">
        <p>
          {isPower ? 'Power pin' : isGnd ? 'Ground pin' : 'Signal pin'}
          {where(pin.id)}
        </p>
        {close}
      </div>
      <h2>
        {pin.id} {more && <span className="muted">{more}</span>}
      </h2>
      <p>{pinSummary(board, pin.id)}</p>
      <dl className="facts">
        {can.length > 0 && (
          <>
            <dt>It can do</dt>
            <dd>
              <ul>
                {can.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {isPower && (
          <>
            <dt>Voltage</dt>
            <dd>{pin.voltage} V</dd>
          </>
        )}
        {!isPower && !isGnd && (
          <>
            <dt>Signal level</dt>
            <dd>
              {board.logicVoltage} V, never more than {pin.maxInputV ?? board.maxInputV} V
            </dd>
          </>
        )}
        {pin.maxCurrentMa !== undefined && (
          <>
            <dt>{isPower ? 'Max load' : 'Max current'}</dt>
            <dd>{pin.maxCurrentMa} mA</dd>
          </>
        )}
        {pin.code && (
          <>
            <dt>In code</dt>
            <dd>
              <code>{pin.code}</code>
            </dd>
          </>
        )}
      </dl>
      {pin.boot && (
        <p className={`note ${pin.boot.severity}`}>
          <SeverityIcon severity={pin.boot.severity} /> <span>{pin.boot.message}</span>
        </p>
      )}
      {pin.notes.map((n) => (
        <p key={n} className="note">
          {n}
        </p>
      ))}
      <p className="small muted">
        <a href={pin.sourceUrl ?? board.sources[0]} target="_blank" rel="noreferrer">
          Datasheet or source
        </a>
        {pin.unverified && ', not yet checked for this pin'}
      </p>
    </section>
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
