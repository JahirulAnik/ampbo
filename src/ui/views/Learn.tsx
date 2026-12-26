import { useEffect, type ReactNode } from 'react';
import { markDone, useProgress } from '../../progress';
import { boards } from '../../data';
import type { Board } from '../../engine';
import { lessons, pinGroup, type Block } from '../../learn/lessons';
import { CopyButton } from '../CopyButton';
import { SeverityIcon } from '../icons';
import type { Selection } from '../selection';

interface Props {
  board: Board;
  lessonId?: string;
  /** The board, and the card that explains what was tapped on it. */
  stage: ReactNode;
  card: ReactNode;
  onBoard: (id: string) => void;
  onLesson: (id: string) => void;
  onSelect: (s: Selection) => void;
  onHighlight: (pins: string[]) => void;
  onBuild: (parts: string[], name: string) => void;
}

/** Lessons, with the 3D board beside the text so every pin can be shown. */
export function Learn({ board, lessonId, stage, card, onBoard, onLesson, onSelect, onHighlight, onBuild }: Props) {
  const index = Math.max(0, lessons.findIndex((l) => l.id === lessonId));
  const lesson = lessons[index];
  const last = index === lessons.length - 1;
  const done = useProgress().lessons;
  useEffect(() => {
    onHighlight([]);
    onSelect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  const next = () => {
    markDone('lessons', lesson.id);
    if (!last) onLesson(lessons[index + 1].id);
  };

  return (
    <>
      <div className="view-head">
        <h1>Learn the basics</h1>
        <label>
          Your board
          <select value={board.id} onChange={(e) => onBoard(e.target.value)}>
            {boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="learn">
        <nav className="lesson-nav" aria-label="Lessons">
          <ol>
            {lessons.map((l) => (
              <li key={l.id}>
                <button className={`quiet${l.id === lesson.id ? ' on' : ''}`} onClick={() => onLesson(l.id)} aria-current={l.id === lesson.id ? 'page' : undefined}>
                  <i className={`pad${done.includes(l.id) ? ' on' : ''}`} role="img" aria-label={done.includes(l.id) ? 'Done' : 'Not done yet'} />
                  <span>
                    {l.title}
                    <span className="small">{l.minutes} min</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {/* the same list on a small screen */}
          <select value={lesson.id} onChange={(e) => onLesson(e.target.value)} aria-label="Lesson">
            {lessons.map((l, i) => (
              <option key={l.id} value={l.id}>
                {i + 1}. {l.title}
                {done.includes(l.id) ? ' (done)' : ''}
              </option>
            ))}
          </select>
        </nav>
        <article className="lesson">
          <h2>{lesson.title}</h2>
          <p className="lead">{lesson.summary}</p>
          {lesson.blocks.map((b, i) => (
            <LessonBlock key={`${lesson.id}-${i}`} block={b} board={board} onSelect={onSelect} onHighlight={onHighlight} onBuild={(parts) => onBuild(parts, lesson.title)} />
          ))}
          <div className="lesson-foot">
            <button onClick={() => onLesson(lessons[Math.max(0, index - 1)].id)} disabled={index === 0}>
              Previous
            </button>
            <button className="primary" onClick={next} disabled={last && done.includes(lesson.id)}>
              {!last ? 'Done, next lesson' : done.includes(lesson.id) ? 'Done' : 'Mark as done'}
            </button>
          </div>
        </article>
        <div className="learn-board">
          {stage}
          {card}
        </div>
      </div>
    </>
  );
}

const text = (t: string | ((b: Board) => string), b: Board) => (typeof t === 'function' ? t(b) : t);

function LessonBlock({ block, board, onSelect, onHighlight, onBuild }: { block: Block; board: Board; onSelect: (s: Selection) => void; onHighlight: (p: string[]) => void; onBuild: (p: string[]) => void }) {
  switch (block.kind) {
    case 'p':
      return <p>{text(block.text, board)}</p>;
    case 'tip':
      return (
        <p className="note">
          <SeverityIcon severity="info" />
          <span>{text(block.text, board)}</span>
        </p>
      );
    case 'warn':
      return (
        <p className="note warning">
          <SeverityIcon severity="warning" />
          <span>{text(block.text, board)}</span>
        </p>
      );
    case 'pins': {
      const pins = pinGroup(board, block.group);
      return (
        <div className="lesson-pins">
          <div className="row-between">
            <h3>{block.title}</h3>
            {pins.length > 0 && (
              <button className="small-btn" onClick={() => onHighlight(pins.map((p) => p.id))}>
                Show all on the board
              </button>
            )}
          </div>
          {pins.length ? (
            <div className="pins">
              {pins.map((p) => (
                <button key={p.id} className="pin-tag" onClick={() => onSelect({ kind: 'pin', id: p.id })}>
                  {p.id}
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">None on the {board.name}.</p>
          )}
        </div>
      );
    }
    case 'parts': {
      const comps = board.model3d.components.filter((c) => block.kinds.includes(c.kind));
      return (
        <div className="lesson-pins">
          <h3>{block.title}</h3>
          <div className="pins">
            {comps.map((c) => (
              <button key={c.id} className="small-btn" onClick={() => onSelect({ kind: 'component', id: c.id })}>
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
            <h3>{block.title}</h3>
            <CopyButton text={code} />
          </div>
          <pre className="code-view">{code}</pre>
        </div>
      );
    }
    case 'build':
      return (
        <button className="lesson-try" onClick={() => onBuild(block.parts)}>
          {block.label}
        </button>
      );
  }
}
