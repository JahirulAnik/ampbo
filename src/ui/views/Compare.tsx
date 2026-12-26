import type { Board } from '../../engine';
import { boards } from '../../data';
import { boardStats } from '../../learn/boardStats';
import { BoardPicture } from '../BoardArt';

interface Row {
  label: string;
  hint?: string;
  value: (b: Board) => string | number;
  /** Higher is better: the best board gets a mark. */
  more?: boolean;
  /** Short safety label shown under the value. */
  note?: (b: Board) => string;
}

const mem = (kb: number) => (kb === 0 ? 'microSD card' : kb >= 1048576 ? `${kb / 1048576} GB` : kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`);

const ROWS: { group: string; rows: Row[] }[] = [
  {
    group: 'Brain',
    rows: [
      { label: 'Chip', value: (b) => b.specs.processor },
      { label: 'Speed', value: (b) => `${b.specs.clockMHz} MHz`, more: true },
      { label: 'Program memory', value: (b) => mem(b.specs.flashKB), more: true },
      { label: 'RAM', value: (b) => mem(b.specs.ramKB), more: true },
    ],
  },
  {
    group: 'Pins',
    rows: [
      { label: 'Logic voltage', hint: 'Signal level of the pins', value: (b) => `${b.logicVoltage} V`, note: (b) => (b.maxInputV < 5 ? 'A 5 V signal can damage it' : 'Takes 5 V signals') },
      { label: 'Signal pins', value: (b) => boardStats(b).signalPins, more: true },
      { label: 'Analog inputs', hint: 'Pins that read a voltage as a number', value: (b) => boardStats(b).analogIn, more: true },
      { label: 'PWM pins', hint: 'Pins that can dim LEDs and drive servos', value: (b) => boardStats(b).pwm, more: true },
      { label: 'Input-only pins', value: (b) => boardStats(b).inputOnly },
      { label: 'I2C buses', value: (b) => boardStats(b).i2cBuses, more: true },
      { label: 'Max current per pin', value: (b) => `${boardStats(b).maxPinMa} mA` },
      { label: 'Pins with a second job', hint: 'Serial or start-up pins to use with care', value: (b) => boardStats(b).carefulPins },
    ],
  },
  {
    group: 'Connections',
    rows: [
      { label: 'Wireless', value: (b) => b.specs.wireless },
      { label: 'USB', value: (b) => b.specs.usb },
      { label: 'Power input', value: (b) => b.specs.powerIn },
      { label: 'Size', value: (b) => `${b.specs.sizeMm} mm` },
    ],
  },
];

const num = (v: string | number) => {
  if (typeof v === 'number') return v;
  const n = parseFloat(v.replace(/[^\d.]/g, ''));
  return Number.isNaN(n) ? 0 : n * (/GB/.test(v) ? 1048576 : /MB/.test(v) ? 1024 : 1);
};

/** All boards side by side. */
export function Compare({ boardId, onExplore }: { boardId: string; onExplore: (id: string) => void }) {
  const mine = (b: Board) => (b.id === boardId ? 'mine' : undefined);
  const group = (name: string) => (
    <tr className="group">
      <th colSpan={boards.length + 1} scope="colgroup">
        <span>{name}</span>
      </th>
    </tr>
  );
  return (
    <>
      <h1>Compare boards</h1>
      <div className="compare" tabIndex={0} role="region" aria-label="Table of all boards">
        <table>
          <thead>
            <tr>
              <td />
              {boards.map((b) => (
                <th key={b.id} scope="col" className={mine(b)}>
                  {b.id === boardId && <span className="small">Your board</span>}
                  <BoardPicture board={b} real />
                  {b.name}
                  <button className="small-btn" onClick={() => onExplore(b.id)}>
                    Explore in 3D
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          {ROWS.map((g) => (
            <tbody key={g.group}>
              {group(g.group)}
              {g.rows.map((r) => {
                const values = boards.map((b) => r.value(b));
                const top = r.more ? Math.max(...values.map(num)) : NaN;
                const distinct = new Set(values.map(String)).size > 1;
                return (
                  <tr key={r.label}>
                    <th scope="row">
                      {r.label}
                      {r.hint && <span className="small">{r.hint}</span>}
                    </th>
                    {boards.map((b, i) => {
                      const most = r.more && distinct && num(values[i]) === top;
                      return (
                        <td key={b.id} className={mine(b)}>
                          {most ? <strong>{values[i]}</strong> : values[i]}
                          {most && <span className="small">the most</span>}
                          {r.note && <span className={`small ${b.maxInputV < 5 ? 'risk' : 'fine'}`}>{r.note(b)}</span>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          ))}
          <tbody>
            {group('Choosing')}
            <tr>
              <th scope="row">Best for</th>
              {boards.map((b) => (
                <td key={b.id} className={mine(b)}>
                  {b.specs.bestFor}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                Watch out
                <span className="small">Mistakes that damage this board or stop it working</span>
              </th>
              {boards.map((b) => (
                <td key={b.id} className={mine(b)}>
                  <ul className="bullets">
                    {b.guide.safety.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
