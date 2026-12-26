// "Ask AI": builds a full question about the project (board, parts, connections, code, what the simulator saw),
// copies it, and opens Claude or ChatGPT in a new tab. Nothing is sent from Ampbo: the user pastes it into
// their own AI chat, so it runs on their own account.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../icons';

const QUICK = [
  'Why doesn’t my project work?',
  'Explain how my circuit works.',
  'Explain my code line by line.',
  'Is my wiring safe for the board?',
  'Help me add something new to it.',
];

const AIS = [
  { id: 'claude', label: 'Claude', url: 'https://claude.ai/new' },
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
] as const;

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // older browsers, or no permission: copy through a hidden text box
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

export function AskAI({ build, onClose }: { build: (question: string, includeCode: boolean) => string; onClose: () => void }) {
  const [question, setQuestion] = useState('');
  const [includeCode, setIncludeCode] = useState(true);
  const [show, setShow] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const text = useMemo(() => build(question, includeCode), [build, question, includeCode]);
  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const go = async (ai?: (typeof AIS)[number]) => {
    // open the tab first, while the click still counts as the user's (pop-up blockers)
    const tab = ai ? window.open(ai.url, '_blank') : null;
    if (tab) tab.opener = null;
    const ok = await copy(text);
    if (!ok) {
      setShow(true);
      setDone('Copying was blocked by the browser. Select the text below and copy it (Ctrl+C).');
      return;
    }
    setDone(ai ? `Copied. In the ${ai.label} tab, click the message box and paste (Ctrl+V), then send.${tab ? '' : ' (If no tab opened, open ' + ai.url + ' yourself.)'}` : 'Copied. Paste it (Ctrl+V) into any AI chat.');
  };

  return (
    <div className="modal-back" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ask-ai" role="dialog" aria-modal="true" aria-labelledby="ask-ai-title">
        <button className="icon card-close" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
        <h2 id="ask-ai-title">Ask AI about your project</h2>
        <label className="prop-row col">
          <span>Your question</span>
          <textarea ref={box} rows={3} value={question} placeholder="For example: my LED doesn’t light up, what is wrong?" onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <div className="row-gap" role="group" aria-label="Quick questions">
          {QUICK.map((q) => (
            <button key={q} className="small-btn" aria-pressed={question === q} onClick={() => setQuestion(q)}>
              {q}
            </button>
          ))}
        </div>
        <label className="check-row">
          <input type="checkbox" checked={includeCode} onChange={(e) => setIncludeCode(e.target.checked)} /> Include my code
        </label>
        <div className="row-gap">
          {AIS.map((ai, i) => (
            <button key={ai.id} className={i === 0 ? 'primary' : ''} onClick={() => void go(ai)}>
              Copy and open {ai.label}
            </button>
          ))}
          <button className="quiet" onClick={() => void go()}>
            Copy only
          </button>
        </div>
        {done && (
          <p className="note ok" role="status">
            <Icon name="check" />
            <span>{done}</span>
          </p>
        )}
        <p className="muted small">
          Ampbo adds a description of your project: board, parts, connections, code and what the simulator saw.{' '}
          <button className="link" onClick={() => setShow(!show)} aria-expanded={show}>
            {show ? 'Hide' : 'Show'} what will be copied
          </button>
        </p>
        {show && <textarea className="ask-preview" readOnly value={text} rows={10} onFocus={(e) => e.target.select()} aria-label="Text that will be copied" />}
        <p className="muted small">
          Nothing is sent from Ampbo. You paste the text into the AI yourself, so it uses your own Claude or ChatGPT account. Don’t paste passwords or Wi-Fi keys from your code.
        </p>
      </div>
    </div>
  );
}
