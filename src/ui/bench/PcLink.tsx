import { useEffect, useRef, useState } from 'react';
import { DEFAULT_URL, comPortsSupported, connectSerial, connectSocket, disconnectPc, usePcLink, type LinkState } from '../../sim/pcLink';

const ECHO_SKETCH = `// Try the PC link: the board answers every line your PC sends.
void setup() {
  Serial.begin(9600);
  Serial.println("Hello PC, the board is running");
}

void loop() {
  if (Serial.available()) {
    String text = Serial.readStringUntil('\\n');
    Serial.print("Got from PC: ");
    Serial.println(text);
  }
}
`;

function statusText(l: LinkState): string {
  if (l.status === 'on') return l.kind === 'serial' ? `Connected to ${l.port ?? 'the COM port'}` : `Connected to ${l.url}`;
  if (l.status === 'connecting') return 'Connecting…';
  if (l.status === 'waiting') return `Waiting for your PC program at ${l.url}…`;
  return 'Not connected';
}

/** The toolbar button: "PC link", with a light when connected. */
export function PcLinkButton({ onClick }: { onClick: () => void }) {
  const l = usePcLink();
  const cls = l.status === 'on' ? 'on' : l.status === 'off' ? '' : 'wait';
  return (
    <button className={`pc-link-btn ${cls}`} onClick={onClick} title={`Connect this board to your PC, like a real board on a USB cable. ${statusText(l)}.`}>
      <i className="pl-dot" aria-hidden /> 🔌 PC link
    </button>
  );
}

/** A short line for the Serial Monitor and the status chip. */
export function PcLinkLine({ onOpen }: { onOpen: () => void }) {
  const l = usePcLink();
  if (l.status === 'off')
    return (
      <button className="link small" onClick={onOpen}>
        🔌 Connect to your PC
      </button>
    );
  return (
    <button className={`link small pl-line ${l.status === 'on' ? 'on' : 'wait'}`} onClick={onOpen}>
      🔌 {l.status === 'on' ? 'Linked to your PC' : 'Waiting for your PC…'}
    </button>
  );
}

/** The window to connect the board to the PC. */
export function PcLinkDialog({ open, onClose, running }: { open: boolean; onClose: () => void; running: boolean }) {
  const l = usePcLink();
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState(l.kind);
  const [url, setUrl] = useState(l.url || DEFAULT_URL);
  const [baud, setBaud] = useState(l.baud || 9600);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  const copy = (what: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(''), 1500);
    });
  };
  const connected = l.status !== 'off';

  return (
    <dialog ref={ref} className="guide pc-link" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="pc-link-title">
      <div className="guide-body">
        <div className="row-between">
          <h2 id="pc-link-title">🔌 Connect this board to your PC</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p>
          Like a real board on a USB cable: a program on your PC gets everything the sketch prints with <code>Serial.print()</code>, and what the program sends arrives in{' '}
          <code>Serial.read()</code>. Write the program yourself, in Python or any language.
        </p>

        {connected ? (
          <div className={`pl-status ${l.status === 'on' ? 'on' : 'wait'}`} role="status">
            <div className="pl-status-head">
              <i className="pl-dot" aria-hidden />
              <strong>{statusText(l)}</strong>
              <span className="spacer" />
              <button className="small-btn" onClick={disconnectPc}>
                Disconnect
              </button>
            </div>
            {l.status === 'on' && (
              <p className="small">
                Sent to your PC: {l.toPc} {l.kind === 'serial' ? 'characters' : l.toPc === 1 ? 'line' : 'lines'} · From your PC: {l.fromPc}
                {l.lastFromPc ? ` · last: “${l.lastFromPc}”` : ''}
              </p>
            )}
            {l.error && <p className="small">{l.error}</p>}
            {l.dropped > 0 && (
              <p className="small warn-text">
                {l.dropped === 1 ? 'One message' : `${l.dropped} messages`} from your PC arrived while the board was off and {l.dropped === 1 ? 'was' : 'were'} lost, as on a real
                board. Press ▶ Run first.
              </p>
            )}
            {l.status === 'on' && !running && <p className="small muted">Press ▶ Run: the board talks to your PC while it runs.</p>}
          </div>
        ) : (
          <>
            <div className="seg pl-kind" role="tablist" aria-label="How to connect">
              <button role="tab" aria-selected={kind === 'socket'} className={kind === 'socket' ? 'on' : ''} onClick={() => setKind('socket')}>
                A program on your PC
              </button>
              <button role="tab" aria-selected={kind === 'serial'} className={kind === 'serial' ? 'on' : ''} onClick={() => setKind('serial')}>
                A COM port
              </button>
            </div>
            {kind === 'socket' ? (
              <form
                className="pl-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  connectSocket(url);
                }}
              >
                <label className="small" htmlFor="pl-url">
                  Address of your program
                </label>
                <span className="row-gap">
                  <input id="pl-url" value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} placeholder={DEFAULT_URL} />
                  <button className="primary" type="submit">
                    Connect
                  </button>
                </span>
              </form>
            ) : comPortsSupported() ? (
              <div className="pl-form">
                <p className="small">
                  For a USB-serial adapter, or a virtual COM port pair (for example com0com): then programs like the Arduino IDE Serial Monitor see this board as a COM port.
                </p>
                <span className="row-gap">
                  <label className="small">
                    Speed{' '}
                    <select value={baud} onChange={(e) => setBaud(Number(e.target.value))}>
                      {[9600, 19200, 38400, 57600, 115200].map((b) => (
                        <option key={b} value={b}>
                          {b} baud
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="primary" onClick={() => void connectSerial(baud)}>
                    Choose COM port
                  </button>
                </span>
              </div>
            ) : (
              <p className="small muted">This browser cannot use COM ports. Use Chrome or Edge on a computer, or connect a program on your PC instead.</p>
            )}
            {l.error && (
              <p className="acc-note error" role="alert">
                {l.error}
              </p>
            )}
          </>
        )}

        <details className="pl-help" open={!connected}>
          <summary>How to make your PC program (Python)</summary>
          <ol>
            <li>
              Install Python 3, then in a terminal: <code>pip install websockets</code>
            </li>
            <li>
              Download the example program and start it: <code>python circuitnest_pc_link.py</code>
            </li>
            <li>Press Connect here, then ▶ Run. The example sends “Hello from my PC” every 2 seconds and prints every line the board sends.</li>
            <li>Change the example: it is your connector. End each message with \n, so the sketch can read it with Serial.readStringUntil('\n').</li>
          </ol>
          <div className="row-gap">
            <a className="small-btn btn" href="circuitnest_pc_link.py" download>
              ⬇ Example program (.py)
            </a>
            <button className="small-btn" onClick={() => copy('sketch', ECHO_SKETCH)}>
              {copied === 'sketch' ? '✓ Copied' : 'Copy a test sketch'}
            </button>
          </div>
          <p className="muted small">
            Your program runs a small WebSocket server; CircuitNest connects to it (a web page cannot open a COM port by itself). Any language works. If the browser asks
            whether CircuitNest may connect to devices on your network, allow it.
          </p>
        </details>
      </div>
    </dialog>
  );
}
