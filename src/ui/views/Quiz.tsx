import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Board } from '../../engine';
import { makeQuiz } from '../../learn/quiz';
import type { Selection } from '../selection';
import { FindPart } from './FindPart';
import { AssembleGame } from './AssembleGame';

interface Props {
  board: Board;
  boardPane: ReactNode;
  mode: 'questions' | 'find' | 'assemble';
  selection: Selection;
  onMode: (m: 'questions' | 'find' | 'assemble') => void;
  onSelect: (s: Selection) => void;
}

/** Quiz page: multiple-choice questions, or the "Find the part" game on the 3D board. */
export function Quiz({ board, boardPane, mode, selection, onMode, onSelect }: Props) {
  const tabs = (
    <div className="seg mode-switch" role="tablist" aria-label="Quiz type">
      {(
        [
          ['questions', 'Questions'],
          ['find', 'Find the part'],
          ['assemble', 'Assemble it'],
        ] as const
      ).map(([m, label]) => (
        <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => onMode(m)}>
          {label}
        </button>
      ))}
    </div>
  );
  if (mode === 'assemble') return <AssembleGame board={board} header={tabs} />;
  return (
    <div className="split">
      <section className="panel quiz" aria-live="polite">
        {tabs}
        {mode === 'find' ? <FindPart board={board} selection={selection} onSelect={onSelect} /> : <Questions board={board} onSelect={onSelect} />}
      </section>
      <div className="split-board">{boardPane}</div>
    </div>
  );
}

const BEST_KEY = 'board-explorer:quiz-best';

/** Eight questions about the chosen board; each answer is shown on the 3D board. */
function Questions({ board, onSelect }: { board: Board; onSelect: (s: Selection) => void }) {
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const questions = useMemo(() => makeQuiz(board, seed), [board, seed]);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}'));

  useEffect(() => {
    setI(0);
    setPicked(null);
    setScore(0);
    onSelect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id, seed]);

  const finished = i >= questions.length;
  useEffect(() => {
    if (!finished) return;
    if ((best[board.id] ?? 0) < score) {
      const next = { ...best, [board.id]: score };
      setBest(next);
      localStorage.setItem(BEST_KEY, JSON.stringify(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const q = questions[i];
  const answer = (k: number) => {
    if (picked !== null) return;
    setPicked(k);
    if (k === q.answer) setScore((s) => s + 1);
    if (q.show) onSelect(q.show);
  };
  const nextQ = () => {
    setPicked(null);
    onSelect(null);
    setI(i + 1);
  };

  return (
    <>
        {finished ? (
          <div className="quiz-end">
            <p className="eyebrow">{board.name} quiz</p>
            <h2>
              {score} / {questions.length}
            </h2>
            <p className="lead">{score === questions.length ? 'Perfect! You know this board.' : score >= questions.length * 0.6 ? 'Well done. Try again for a perfect score.' : 'Keep going: the lessons explain every question.'}</p>
            <p className="muted small">Best on this board: {Math.max(best[board.id] ?? 0, score)} / {questions.length}</p>
            <button className="primary" onClick={() => setSeed(seed + 1)}>
              New quiz
            </button>
          </div>
        ) : (
          <>
            <div className="row-between">
              <p className="eyebrow">
                Question {i + 1} of {questions.length}
              </p>
              <span className="score">Score {score}</span>
            </div>
            <div className="progress" aria-hidden>
              <span style={{ width: `${(i / questions.length) * 100}%` }} />
            </div>
            <h3 className="q">{q.prompt}</h3>
            <div className="options">
              {q.options.map((o, k) => {
                const state = picked === null ? '' : k === q.answer ? ' right' : k === picked ? ' wrong' : ' dim';
                return (
                  <button key={o} className={`option${state}`} onClick={() => answer(k)} disabled={picked !== null && k !== picked && k !== q.answer}>
                    <span className="opt-key">{String.fromCharCode(65 + k)}</span>
                    {o}
                  </button>
                );
              })}
            </div>
            {picked !== null && (
              <div className={`explain ${picked === q.answer ? 'ok' : 'bad'}`}>
                <strong>{picked === q.answer ? 'Correct.' : 'Not quite.'}</strong> {q.explain}
                {q.show && <span className="muted small"> The board now shows it.</span>}
                <div>
                  <button className="primary" onClick={nextQ}>
                    {i < questions.length - 1 ? 'Next question →' : 'See my score'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
    </>
  );
}
