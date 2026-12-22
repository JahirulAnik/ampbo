import { useEffect, useRef, useState } from 'react';
import { DEFAULT_URL, comPortsSupported, connectSerial, connectSocket, disconnectPc, helperReady, helperSupported, linkMyPc, setWants, startHelper, usePcLink, type LinkState } from '../../sim/pcLink';
import { infoLines, readsPcLines, WANTS, type Want } from '../../sim/pcInfo';
import { downloadHelper, HELPER_NAME } from '../../pc-link/helperFile';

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

/** For "Link my PC": the song on a display. */
export const SONG_SKETCH = `// Shows the song that plays on your PC on an LCD (16x2, I2C).
// Wires: GND to GND, VCC to 5V, SDA to A4, SCL to A5.
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);

void show(int row, String text) {
  while (text.length() < 16) text += " ";  // clears the old text
  lcd.setCursor(0, row);
  lcd.print(text.substring(0, 16));
}

void setup() {
  Serial.begin(9600);
  lcd.init();
  lcd.backlight();
  show(0, "Waiting for PC");
}

void loop() {
  if (Serial.available()) {
    String line = Serial.readStringUntil('\\n');
    if (line.startsWith("SONG=")) show(0, line.substring(5));
    if (line.startsWith("ARTIST=")) show(1, line.substring(7));
  }
}
`;

const WANT_TEXT: Record<Want, { name: string; line: string }> = {
  song: { name: 'The song that plays', line: 'SONG=…, ARTIST=…, PLAYING=1 or 0' },
  time: { name: 'The time', line: 'TIME=17:05' },
  load: { name: 'How busy the PC is', line: 'LOAD=23 (percent)' },
};

function statusText(l: LinkState): string {
  if (l.kind === 'helper' && l.status !== 'off') return l.status === 'on' ? 'Linked with your PC' : l.setup ? 'Waiting for the helper…' : 'Linking with your PC…';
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

/** The first time: get the helper and open it. The link is made as soon as it runs. */
function HelperSetup() {
  const [failed, setFailed] = useState('');
  return (
    <div className="pl-setup">
      <p className="small">Only the first time, your PC needs a small helper. A web page alone may not see what your PC plays.</p>
      <ol>
        <li>
          <button className="primary small-btn" onClick={() => void downloadHelper().then(() => setFailed(''), (e: Error) => setFailed(e.message))}>
            ⬇ Download the helper
          </button>{' '}
          <span className="small muted">If your browser asks, choose Keep.</span>
          {failed && <p className="small warn-text">The download did not work: {failed}</p>}
        </li>
        <li>
          Open <strong>{HELPER_NAME}</strong> from your downloads. Windows asks because the file has no paid signature: choose <strong>Run</strong>.
        </li>
        <li>
          Press <strong>Yes</strong>. This window then links by itself.
        </li>
      </ol>
      <p className="small muted">
        The helper answers only this page, and tells it only what you tick below. It has an icon next to the clock, where you can also remove it.{' '}
        <button className="link small" onClick={startHelper}>
          I have it already: start it
        </button>
      </p>
    </div>
  );
}

/** What the board gets from the PC now. */
function HelperNews({ l }: { l: LinkState }) {
  const lines = infoLines({}, l.info, l.wants);
  if (!lines.length) return <p className="small muted">{l.wants.length ? 'Waiting for the first news…' : 'Tick below what your PC tells the board.'}</p>;
  return (
    <pre className="pl-news" aria-label="What the board gets from your PC">
      {lines.join('\n')}
    </pre>
  );
}

/** The window to connect the board to the PC. */
export function PcLinkDialog({ open, onClose, running, code }: { open: boolean; onClose: () => void; running: boolean; code: string }) {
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
  // linked before: one click on the toolbar button is enough
  useEffect(() => {
    if (open && kind === 'helper' && l.status === 'off' && helperReady()) linkMyPc();
    // only when the window opens
  }, [open]);

  return (
    <dialog ref={ref} className="guide pc-link" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="pc-link-title">
      <div className="guide-body">
        <div className="row-between">
          <h2 id="pc-link-title">🔌 Connect this board to your PC</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {(connected ? l.kind : kind) === 'helper' ? (
          <p>
            Your PC tells your board what it knows, for example the song that plays. The board gets it in <code>Serial</code>, like from a USB cable.
          </p>
        ) : (
          <p>
            Like a real board on a USB cable: a program on your PC gets everything the sketch prints with <code>Serial.print()</code>, and what the program sends arrives in{' '}
            <code>Serial.read()</code>. Write the program yourself, in Python or any language.
          </p>
        )}

        {connected ? (
          <div className={`pl-status ${l.status === 'on' ? 'on' : 'wait'}`} role="status">
            <div className="pl-status-head">
              <i className="pl-dot" aria-hidden />
              <strong>{statusText(l)}</strong>
              <span className="spacer" />
              <button className="small-btn" onClick={disconnectPc}>
                {l.status === 'on' ? 'Disconnect' : 'Cancel'}
              </button>
            </div>
            {l.status === 'on' && l.kind === 'helper' && <HelperNews l={l} />}
            {l.status === 'on' && l.kind === 'helper' && !readsPcLines(code) && (
              <p className="small warn-text">
                <strong>The code of this project does not read these lines yet</strong>, so the board does nothing with them. It must look for <code>SONG=</code> and so on: see the example code
                below, or ask Claude to change your code.
              </p>
            )}
            {l.status === 'on' && l.kind !== 'helper' && (
              <p className="small">
                Sent to your PC: {l.toPc} {l.kind === 'serial' ? 'characters' : l.toPc === 1 ? 'line' : 'lines'} · From your PC: {l.fromPc}
                {l.lastFromPc ? ` · last: “${l.lastFromPc}”` : ''}
              </p>
            )}
            {l.error && <p className="small">{l.error}</p>}
            {l.kind === 'helper' && l.setup && <HelperSetup />}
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
              <button role="tab" aria-selected={kind === 'helper'} className={kind === 'helper' ? 'on' : ''} onClick={() => setKind('helper')}>
                My PC
              </button>
              <button role="tab" aria-selected={kind === 'socket'} className={kind === 'socket' ? 'on' : ''} onClick={() => setKind('socket')}>
                My own program
              </button>
              <button role="tab" aria-selected={kind === 'serial'} className={kind === 'serial' ? 'on' : ''} onClick={() => setKind('serial')}>
                A COM port
              </button>
            </div>
            {kind === 'helper' ? (
              helperSupported() ? (
                <button className="primary pl-link" onClick={linkMyPc}>
                  🔗 Link my PC
                </button>
              ) : (
                <p className="small muted">This works on a Windows PC. On other computers, choose “My own program”.</p>
              )
            ) : kind === 'socket' ? (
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

        {(connected ? l.kind : kind) === 'helper' && helperSupported() && (
          <>
            <fieldset className="pl-wants">
              <legend>What your PC tells the board</legend>
              {WANTS.map((w) => (
                <label key={w}>
                  <input type="checkbox" checked={l.wants.includes(w)} onChange={(e) => setWants(e.target.checked ? [...l.wants, w] : l.wants.filter((x) => x !== w))} />
                  <span>{WANT_TEXT[w].name}</span>
                  <code>{WANT_TEXT[w].line}</code>
                </label>
              ))}
            </fieldset>
            <div className="row-gap">
              <button className="small-btn" onClick={() => copy('song', SONG_SKETCH)}>
                {copied === 'song' ? '✓ Copied' : 'Copy example code (song on an LCD)'}
              </button>
            </div>
            <p className="muted small">
              Each line arrives when something changes, and all of them when the board starts. Displays know only plain letters: é arrives as e, other alphabets as “?”.
            </p>
          </>
        )}

        {(connected ? l.kind : kind) !== 'helper' && <details className="pl-help" open={!connected}>
          <summary>How to make your PC program (Python)</summary>
          <ol>
            <li>
              Install Python 3, then in a terminal: <code>pip install websockets</code>
            </li>
            <li>
              Download the example program and start it: <code>python diodebench_pc_link.py</code>
            </li>
            <li>Press Connect here, then ▶ Run. The example sends “Hello from my PC” every 2 seconds and prints every line the board sends.</li>
            <li>Change the example: it is your connector. End each message with \n, so the sketch can read it with Serial.readStringUntil('\n').</li>
          </ol>
          <div className="row-gap">
            <a className="small-btn btn" href="diodebench_pc_link.py" download>
              ⬇ Example program (.py)
            </a>
            <button className="small-btn" onClick={() => copy('sketch', ECHO_SKETCH)}>
              {copied === 'sketch' ? '✓ Copied' : 'Copy a test sketch'}
            </button>
          </div>
          <p className="muted small">
            Your program runs a small WebSocket server; Diodebench connects to it (a web page cannot open a COM port by itself). Any language works. If the browser asks
            whether Diodebench may connect to devices on your network, allow it.
          </p>
        </details>}
      </div>
    </dialog>
  );
}
