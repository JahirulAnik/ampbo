import type { Board } from '../../engine';
import { boards } from '../../data';
import { boardStats } from '../../learn/boardStats';
import { BoardThumb } from '../BoardPicker';

interface Row {
  label: string;
  hint?: string;
  value: (b: Board) => string | number;
  /** Higher is better: the best board gets a mark. */
  more?: boolean;
  /** Short safety label shown under the value. */
  flag?: (b: Board) => string;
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
      { label: 'Logic voltage', hint: 'Signal level of the pins', value: (b) => `${b.logicVoltage} V`, flag: (b) => (b.maxInputV < 5 ? 'Not 5 V tolerant' : '5 V signals OK') },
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
  return (
    <section className="panel compare">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col" className="corner">
                <span className="muted small">Numbers come from each board's pin data. ★ marks the most.</span>
              </th>
              {boards.map((b) => (
                <th key={b.id} scope="col" className={b.id === boardId ? 'mine' : ''}>
                  <BoardThumb board={b} />
                  <span className="cmp-name">{b.name}</span>
                  {b.id === boardId && <span className="badge">your board</span>}
                  <button className="small-btn" onClick={() => onExplore(b.id)}>
                    Explore in 3D
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          {ROWS.map((g) => (
            <tbody key={g.group}>
              <tr className="group">
                <th colSpan={boards.length + 1} scope="colgroup">
                  {g.group}
                </th>
              </tr>
              {g.rows.map((r) => {
                const values = boards.map((b) => r.value(b));
                const top = r.more ? Math.max(...values.map(num)) : NaN;
                const distinct = new Set(values.map(String)).size > 1;
                return (
                  <tr key={r.label}>
                    <th scope="row">
                      {r.label}
                      {r.hint && <span className="row-hint">{r.hint}</span>}
                    </th>
                    {boards.map((b, i) => (
                      <td key={b.id} className={b.id === boardId ? 'mine' : ''}>
                        {values[i]}
                        {r.more && distinct && num(values[i]) === top && <span className="star" aria-label="most"> ★</span>}
                        {r.flag && <span className={`flag ${b.maxInputV < 5 ? 'risk' : 'ok'}`}>{r.flag(b)}</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          ))}
          <tbody>
            <tr className="group">
              <th colSpan={boards.length + 1} scope="colgroup">
                Choose it for
              </th>
            </tr>
            <tr>
              <th scope="row">
                Watch out
                <span className="row-hint">Mistakes that damage this board or stop it working</span>
              </th>
              {boards.map((b) => (
                <td key={b.id} className={b.id === boardId ? 'mine' : ''}>
                  <ul className="watch">
                    {b.guide.safety.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">Best for</th>
              {boards.map((b) => (
                <td key={b.id} className={b.id === boardId ? 'mine best' : 'best'}>
                  {b.specs.bestFor}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
