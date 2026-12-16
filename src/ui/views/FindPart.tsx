import { useEffect, useMemo, useRef, useState } from 'react';
import type { Board } from '../../engine';
import { rng } from '../../learn/quiz';
import type { Selection } from '../selection';

const ROUNDS = 8;
const BEST_KEY = 'board-explorer:find-best';

/** The board part a tap belongs to: a pin or hole counts as its header. */
export function partOfSelection(board: Board, s: Selection): string | null {
  if (!s) return null;
  if (s.kind === 'component') return s.id;
  const slot = s.kind === 'pin' ? s.id : `~${s.id}`;
  return board.model3d.components.find((c) => c.slots?.includes(slot))?.id ?? null;
}

type Result = 'first' | 'hint' | 'retry' | 'shown';
const POINTS: Record<Result, number> = { first: 3, hint: 1, retry: 1, shown: 0 };

/** "Find the part": the game names a part, the player taps it on the 3D board. */
export function FindPart({ board, selection, onSelect }: { board: Board; selection: Selection; onSelect: (s: Selection) => void }) {
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const rounds = useMemo(() => {
    const r = rng(seed);
    const list = [...board.model3d.components];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list.slice(0, Math.min(ROUNDS, list.length));
  }, [board, seed]);
  const [i, setI] = useState(0);
  const [hint, setHint] = useState(0);
  const [misses, setMisses] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}'));
  const handled = useRef<Selection>(null);

  useEffect(() => {
    setI(0);
    setHint(0);
    setMisses([]);
    setResult(null);
    setScore(0);
    onSelect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.id, seed]);

  const target = rounds[i];
  const finished = i >= rounds.length;
  const maxScore = rounds.length * POINTS.first;

  const finish = (r: Result) => {
    setResult(r);
    setScore((s) => s + POINTS[r]);
  };

  // React to taps on the 3D board.
  useEffect(() => {
    if (!target || result || !selection || selection === handled.current) return;
    handled.current = selection;
    const part = partOfSelection(board, selection);
    if (!part) return;
    if (part === target.id) finish(hint > 0 ? 'hint' : misses.length ? 'retry' : 'first');
    else if (!misses.includes(part)) setMisses([...misses, part]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  useEffect(() => {
    if (!finished) return;
    if ((best[board.id] ?? 0) < score) {
      const next = { ...best, [board.id]: score };
      setBest(next);
      localStorage.setItem(BEST_KEY, JSON.stringify(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const next = () => {
    setHint(0);
    setMisses([]);
    setResult(null);
    onSelect(null);
    setI(i + 1);
  };

  if (finished) {
    return (
      <div className="quiz-end">
        <p className="eyebrow">Find the part · {board.name}</p>
        <h2>
          {score} / {maxScore}
        </h2>
        <p className="lead">{score === maxScore ? 'Every part on the first try. You know this board inside out.' : 'Play again to beat your score: first-try finds give 3 points.'}</p>
        <p className="muted small">Best on this board: {Math.max(best[board.id] ?? 0, score)} / {maxScore}</p>
        <button className="primary" onClick={() => setSeed(seed + 1)}>
          Play again
        </button>
      </div>
    );
  }

  const missedNames = misses.map((m) => board.model3d.components.find((c) => c.id === m)?.name).filter(Boolean);
  const firstSentence = target.description?.split(/(?<=\.)\s/)[0] ?? '';

  return (
    <>
      <div className="row-between">
        <p className="eyebrow">
          Part {i + 1} of {rounds.length}
        </p>
        <span className="score">Score {score}</span>
      </div>
      <div className="progress" aria-hidden>
        <span style={{ width: `${(i / rounds.length) * 100}%` }} />
      </div>
      <p className="muted">Tap it on the 3D board. You can turn the board to look around.</p>
      <h3 className="q">Find the {target.name}</h3>
      {hint > 0 && !result && <p className="tip"><strong>Hint:</strong> {firstSentence}</p>}
      {missedNames.length > 0 && !result && (
        <p className="note warning">
          Not that one: you tapped the {missedNames[missedNames.length - 1]}. Try again.
        </p>
      )}
      {result ? (
        <div className={`explain ${result === 'shown' ? 'bad' : 'ok'}`}>
          <strong>{result === 'shown' ? 'Here it is.' : result === 'first' ? 'Found it on the first try! +3' : 'Found it! +1'}</strong> {target.description}
          <div>
            <button className="primary" onClick={next}>
              {i < rounds.length - 1 ? 'Next part →' : 'See my score'}
            </button>
          </div>
        </div>
      ) : (
        <div className="row-gap">
          <button onClick={() => setHint(1)} disabled={hint > 0}>
            💡 Hint
          </button>
          <button
            onClick={() => {
              handled.current = { kind: 'component', id: target.id };
              onSelect(handled.current);
              finish('shown');
            }}
          >
            Show me
          </button>
          <button className="ghost" onClick={next}>
            Skip
          </button>
        </div>
      )}
    </>
  );
}
