import { getJson, isTextList, setItem } from '../../storage';
import { useEffect, useState, type ReactNode } from 'react';
import type { Board } from '../../engine';
import { lessons, pinGroup, type Block } from '../../learn/lessons';
import type { Selection } from '../selection';

interface Props {
  board: Board;
  lessonId?: string;
  boardPane: ReactNode;
  onLesson: (id: string) => void;
  onSelect: (s: Selection) => void;
  onHighlight: (pins: string[]) => void;
  onBuild: (parts: string[]) => void;
}

const DONE_KEY = 'board-explorer:lessons-done';

/** Lessons, with the 3D board beside the text so every pin can be shown. */
export function Learn({ board, lessonId, boardPane, onLesson, onSelect, onHighlight, onBuild }: Props) {
  const index = Math.max(0, lessons.findIndex((l) => l.id === lessonId));
  const lesson = lessons[index];
  const [done, setDone] = useState<string[]>(() => getJson(DONE_KEY, [], isTextList));
  useEffect(() => void setItem(DONE_KEY, JSON.stringify(done)), [done]);
  useEffect(() => {
    onHighlight([]);
    onSelect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  const next = () => {
    if (!done.includes(lesson.id)) setDone([...done, lesson.id]);
    if (index < lessons.length - 1) onLesson(lessons[index + 1].id);
  };

  return (
    <div className="learn">
      <nav className="lesson-nav" aria-label="Lessons">
        {lessons.map((l, i) => (
          <button key={l.id} className={`lesson-pill${l.id === lesson.id ? ' on' : ''}${done.includes(l.id) ? ' done' : ''}`} onClick={() => onLesson(l.id)} aria-current={l.id === lesson.id ? 'page' : undefined}>
            <span className="lp-no">{done.includes(l.id) ? '✓' : i + 1}</span>
            {l.title}
          </button>
        ))}
      </nav>
      <div className="split">
        <article className="lesson panel">
          <p className="eyebrow">
            Lesson {index + 1} of {lessons.length} · {lesson.minutes} min
          </p>
          <h2>{lesson.title}</h2>
          <p className="lead muted">{lesson.summary}</p>
          {lesson.blocks.map((b, i) => (
            <LessonBlock key={`${lesson.id}-${i}`} block={b} board={board} onSelect={onSelect} onHighlight={onHighlight} onBuild={onBuild} />
          ))}
          <div className="lesson-foot">
            <button onClick={() => onLesson(lessons[Math.max(0, index - 1)].id)} disabled={index === 0}>
              ← Previous
            </button>
            <button className="primary" onClick={next}>
              {index < lessons.length - 1 ? 'Done, next lesson →' : done.includes(lesson.id) ? 'All lessons done ✓' : 'Mark as done ✓'}
            </button>
          </div>
        </article>
        <div className="split-board">{boardPane}</div>
      </div>
    </div>
  );
}

const text = (t: string | ((b: Board) => string), b: Board) => (typeof t === 'function' ? t(b) : t);

function LessonBlock({ block, board, onSelect, onHighlight, onBuild }: { block: Block; board: Board; onSelect: (s: Selection) => void; onHighlight: (p: string[]) => void; onBuild: (p: string[]) => void }) {
  const [copied, setCopied] = useState(false);
  switch (block.kind) {
    case 'p':
      return <p>{text(block.text, board)}</p>;
    case 'tip':
      return <p className="tip">{text(block.text, board)}</p>;
    case 'warn':
      return <p className="note warning">{text(block.text, board)}</p>;
    case 'pins': {
      const pins = pinGroup(board, block.group);
      return (
        <div className="lesson-pins">
          <div className="row-between">
            <h4>{block.title}</h4>
            {pins.length > 0 && (
              <button className="secondary small-btn" onClick={() => onHighlight(pins.map((p) => p.id))}>
                Show all on the board
              </button>
            )}
          </div>
          {pins.length ? (
            <div className="chips">
              {pins.map((p) => (
                <button key={p.id} className="chip" onClick={() => onSelect({ kind: 'pin', id: p.id })}>
                  {p.id}
                </button>
              ))}
            </div>
          ) : (
            <p className="muted small">None on the {board.name}.</p>
          )}
        </div>
      );
    }
    case 'parts': {
      const comps = board.model3d.components.filter((c) => block.kinds.includes(c.kind));
      return (
        <div className="lesson-pins">
          <h4>{block.title}</h4>
          <div className="chips">
            {comps.map((c) => (
              <button key={c.id} className="chip" onClick={() => onSelect({ kind: 'component', id: c.id })}>
                {c.name}
              </button>
            ))}
          </div>
        </div>
      );
    }
    case 'code': {
      const code = block.code(board);
      return (
        <div className="lesson-code">
          <div className="row-between">
            <h4>{block.title}</h4>
            <button
              className="small-btn"
              onClick={async () => {
                await navigator.clipboard.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Copied ✓' : 'Copy'}
            </button>
          </div>
          <pre className="code">{code}</pre>
        </div>
      );
    }
    case 'build':
      return (
        <button className="try" onClick={() => onBuild(block.parts)}>
          {block.label} →
        </button>
      );
  }
}
