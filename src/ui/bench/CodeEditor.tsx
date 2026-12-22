import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';

const LINE_H = 20;

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** Line with an error (1-based), highlighted red. */
  errorLine?: number | null;
  /** Line the running sketch is on, marked with an arrow. */
  activeLine?: number | null;
  label: string;
}

/** Where a cursor at `at` belongs after the text changed around it. */
export function keepCursor(before: string, after: string, at: number): number {
  const max = Math.min(before.length, after.length);
  let head = 0;
  while (head < max && before[head] === after[head]) head++;
  if (at <= head) return at;
  let tail = 0;
  while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return at >= before.length - tail ? at + after.length - before.length : Math.min(at, after.length - tail);
}

/** A plain code editor: line numbers, Tab indents, error and current-line markers. */
export function CodeEditor({ value, onChange, errorLine, activeLine, label }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = value.split('\n').length;

  // The code can change from outside (Undo, an AI assistant): the browser would put the cursor at the end.
  const typed = useRef(value);
  const cursor = [area.current?.selectionStart ?? 0, area.current?.selectionEnd ?? 0];
  useLayoutEffect(() => {
    const before = typed.current;
    typed.current = value;
    const a = area.current;
    if (!a || before === value) return;
    const top = a.scrollTop;
    a.setSelectionRange(keepCursor(before, value, cursor[0]), keepCursor(before, value, cursor[1]));
    a.scrollTop = top;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cursor as it was before this change
  }, [value]);

  const sync = () => {
    if (gutter.current && area.current) gutter.current.scrollTop = area.current.scrollTop;
  };

  // Scroll an error into view.
  useEffect(() => {
    const a = area.current;
    if (!a || !errorLine) return;
    const top = (errorLine - 1) * LINE_H;
    if (top < a.scrollTop || top > a.scrollTop + a.clientHeight - LINE_H * 2) a.scrollTop = Math.max(0, top - a.clientHeight / 3);
    sync();
  }, [errorLine]);

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const a = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: t } = a;
      onChange(value.slice(0, s) + '  ' + value.slice(t));
      requestAnimationFrame(() => a.setSelectionRange(s + 2, s + 2));
    } else if (e.key === 'Enter') {
      // keep the indentation of the current line
      const s = a.selectionStart;
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const indent = /^\s*/.exec(value.slice(lineStart, s))![0] + (value[s - 1] === '{' ? '  ' : '');
      e.preventDefault();
      onChange(value.slice(0, s) + '\n' + indent + value.slice(a.selectionEnd));
      requestAnimationFrame(() => a.setSelectionRange(s + 1 + indent.length, s + 1 + indent.length));
    }
  };

  return (
    <div className="editor">
      <div className="gutter" ref={gutter} aria-hidden>
        <div style={{ height: lines * LINE_H + 24 }}>
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} className={`ln${errorLine === i + 1 ? ' err' : ''}${activeLine === i + 1 ? ' act' : ''}`}>
              {activeLine === i + 1 ? '▶' : i + 1}
            </div>
          ))}
        </div>
      </div>
      <div className="editor-main">
        {errorLine ? <div className="err-band" style={{ top: (errorLine - 1) * LINE_H + 12 - (area.current?.scrollTop ?? 0) }} aria-hidden /> : null}
        <textarea
          ref={area}
          value={value}
          onChange={(e) => {
            typed.current = e.target.value;
            onChange(e.target.value);
          }}
          onScroll={sync}
          onKeyDown={onKey}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={label}
        />
      </div>
    </div>
  );
}
