import { useMemo, useState } from 'react';
import { generateSketch, wiringList, type Board, type Connection, type Finding, type PlacedPart, type Severity } from '../engine';

export function SeverityIcon({ severity }: { severity: Severity }) {
  const label = severity === 'error' ? 'Problem' : severity === 'warning' ? 'Warning' : 'Note';
  return <span className={`sev ${severity}`} role="img" aria-label={label}>{severity === 'error' ? '✕' : severity === 'warning' ? '!' : 'i'}</span>;
}

interface Props {
  board: Board;
  parts: PlacedPart[];
  wiring: Connection[];
  findings: Finding[];
  onShowPin: (pin: string) => void;
}

/** Steps 3 and 4: the wiring check, then the code. */
export function CheckPanel({ board, parts, wiring, findings, onShowPin }: Props) {
  const [tab, setTab] = useState<'code' | 'wiring'>('code');
  const py = board.language === 'python';
  const [copied, setCopied] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const problems = findings.filter((f) => f.severity !== 'info');
  const notes = findings.filter((f) => f.severity === 'info');
  const errors = findings.filter((f) => f.severity === 'error').length;
  const text = useMemo(() => (tab === 'code' ? generateSketch(board, parts, wiring) : wiringList(board, parts, wiring)), [tab, board, parts, wiring]);

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = tab === 'code' ? (py ? 'main.py' : 'sketch.ino') : 'wiring.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <section className="step">
        <h3><span className="step-no">3</span> Check the wiring</h3>
        {parts.length === 0 ? (
          <p className="muted">Add a part first. The check runs automatically as you connect pins.</p>
        ) : problems.length === 0 ? (
          <p className="status ok">✓ No problems found. Your wiring is safe to build.</p>
        ) : (
          <>
            <p className={`status ${errors ? 'error' : 'warning'}`}>
              {errors ? `${errors} problem${errors > 1 ? 's' : ''} to fix before you power the board` : `${problems.length} warning${problems.length > 1 ? 's' : ''} to look at`}
            </p>
            <ul className="findings">
              {problems.map((f, i) => (
                <li key={i} className={f.severity}>
                  <SeverityIcon severity={f.severity} />
                  <div>
                    <div>{f.message}</div>
                    <div className="small muted">
                      {f.pin && (<><button className="link" onClick={() => onShowPin(f.pin!)}>Show {f.pin} on the board</button> · </>)}
                      <a href={f.sourceUrl} target="_blank" rel="noreferrer">Why? ↗</a>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {notes.length > 0 && (
          <div className="notes">
            <button className="link small" onClick={() => setShowNotes((s) => !s)}>
              {showNotes ? 'Hide' : 'Show'} {notes.length} tip{notes.length > 1 ? 's' : ''}
            </button>
            {showNotes && notes.map((f, i) => (
              <p key={i} className="note info"><SeverityIcon severity="info" /> {f.message}</p>
            ))}
          </div>
        )}
      </section>

      <section className="step">
        <div className="row-between">
          <h3><span className="step-no">4</span> Get the code</h3>
          <div className="seg small">
            <button className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>{py ? 'Python code' : 'Arduino code'}</button>
            <button className={tab === 'wiring' ? 'on' : ''} onClick={() => setTab('wiring')}>Wiring list</button>
          </div>
        </div>
        <p className="muted small">
          {tab === 'code' ? (py ? 'Save this as main.py on the Raspberry Pi and run it with python3 main.py.' : 'Paste this into the Arduino IDE, choose your board and press Upload.') : 'Use this list while you place the jumper wires.'}
        </p>
        <pre className="code"><code>{text}</code></pre>
        <div className="row-gap">
          <button className="primary" onClick={copy}>{copied ? 'Copied ✓' : 'Copy'}</button>
          <button className="secondary" onClick={download}>Download</button>
        </div>
      </section>
    </>
  );
}
