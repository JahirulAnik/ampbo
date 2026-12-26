import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Output of Serial.print(), plus a line to send text to the sketch. */
export function SerialMonitor({ text, baud, running, onSend, onClear, extra }: { text: string; baud: number; running: boolean; onSend: (t: string) => void; onClear: () => void; extra?: ReactNode }) {
  const box = useRef<HTMLPreElement>(null);
  const [input, setInput] = useState('');
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    const b = box.current;
    if (b && follow) b.scrollTop = b.scrollHeight;
  }, [text, follow]);
  return (
    <section className="panel serial" aria-label="Serial Monitor">
      <div className="serial-head">
        <h2>Serial Monitor</h2>
        <span className="muted small">{baud ? `${baud} baud` : running ? 'waiting for Serial.begin()' : 'not running'}</span>
        <span className="spacer" />
        {extra}
      </div>
      <pre
        ref={box}
        className="serial-out"
        onScroll={(e) => {
          const b = e.currentTarget;
          setFollow(b.scrollTop + b.clientHeight >= b.scrollHeight - 8);
        }}
        aria-live="polite"
      >
        {text || <span className="serial-empty">What the sketch prints with Serial.print() appears here.</span>}
      </pre>
      <form
        className="serial-send"
        onSubmit={(e) => {
          e.preventDefault();
          if (!input) return;
          onSend(input);
          setInput('');
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Send text to the sketch (Serial.read)" disabled={!running} aria-label="Text to send" />
        <button type="submit" disabled={!running || !input}>
          Send
        </button>
        <button type="button" className="quiet" onClick={onClear}>
          Clear
        </button>
      </form>
    </section>
  );
}
