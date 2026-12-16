import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Board, BoardComponent } from '../../engine';
import { rng } from '../../learn/quiz';
import { Stage } from '../Stage';
import { slotPos } from '../three/slots';
import { throughHoles } from '../three/underside';
import type { AssemblyState } from '../three/Board3D';

const BEST_KEY = 'board-explorer:assemble-best';

/** Up to `max` joints spread evenly over a list. */
const spread = <T,>(list: T[], max: number): T[] => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]));

/** Where to solder a part: its leads for through-hole parts, its end pads otherwise. */
export function solderPoints(c: BoardComponent): { x: number; y: number; bottom: boolean }[] {
  if (c.slots) {
    const n = c.slots.length;
    // Female and top-mounted headers are soldered underneath; male and castellated pins on top.
    const under = c.kind === 'header-female' || c.kind === 'header-up';
    return spread(Array.from({ length: n }, (_, j) => slotPos(c, j)), 3).map(([x, y]) => ({ x, y, bottom: under }));
  }
  const th = throughHoles(c).filter((h) => !h.rect);
  if (th.length) return spread(th, 4).map((h) => ({ x: h.x, y: h.y, bottom: true }));
  const w = c.w ?? 1;
  const d = c.d ?? 1;
  if (w < 1 && d < 1) return [{ x: c.x + w / 2, y: c.y + d / 2, bottom: false }];
  return w >= d
    ? [
        { x: c.x - 0.4, y: c.y + d / 2, bottom: false },
        { x: c.x + w + 0.4, y: c.y + d / 2, bottom: false },
      ]
    : [
        { x: c.x + w / 2, y: c.y - 0.4, bottom: false },
        { x: c.x + w / 2, y: c.y + d + 0.4, bottom: false },
      ];
}

/** "Assemble it": put each part on its footprint, then solder its joints. */
export function AssembleGame({ board, header }: { board: Board; header: ReactNode }) {
  const parts = useMemo(() => board.model3d.components.filter((c) => !c.bottom), [board]);
  const [seed, setSeed] = useState(() => Date.now() % 100000);
  const [challenge, setChallenge] = useState(false);
  // Guided: the kit is built like a real one, low parts first (they are easier to solder before the tall ones).
  // Challenge: the tray is shuffled and there is no step list, hints or auto-place.
  const tray = useMemo(() => {
    if (!challenge) return [...parts].sort((a, b) => (a.slots ? 1 : 0) - (b.slots ? 1 : 0) || a.h - b.h);
    const r = rng(seed);
    const list = [...parts];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }, [parts, seed, challenge]);
  const [placed, setPlaced] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);
  const [soldering, setSoldering] = useState<string | null>(null);
  const [joints, setJoints] = useState<AssemblyState['joints']>([]);
  const [mistakes, setMistakes] = useState(0);
  const [hints, setHints] = useState(0);
  const [hint, setHint] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>({ tone: 'info', text: 'Pick a part from the tray, then tap the spot on the bare board where it belongs.' });
  const [start, setStart] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [best, setBest] = useState<Record<string, number>>(() => JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}'));
  const tick = useRef(0);

  const finished = placed.size === parts.length && !soldering;
  const score = Math.max(0, parts.length * 10 - mistakes * 3 - hints * 5) + (challenge ? parts.length * 5 : 0);
  const maxScore = parts.length * (challenge ? 15 : 10);
  const soldered = [...placed].filter((id) => id !== soldering).length;

  useEffect(() => {
    setPlaced(new Set());
    setPicked(null);
    setSoldering(null);
    setJoints([]);
    setMistakes(0);
    setHints(0);
    setHint(null);
    setStart(Date.now());
    setMsg({ tone: 'info', text: 'Pick a part from the tray, then tap the spot on the bare board where it belongs.' });
  }, [board.id, seed, challenge]);

  useEffect(() => {
    if (finished) return;
    tick.current = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick.current);
  }, [finished]);

  useEffect(() => {
    if (!finished) return;
    setNow(Date.now());
    if ((best[board.id] ?? -1) < score) {
      const next = { ...best, [board.id]: score };
      setBest(next);
      localStorage.setItem(BEST_KEY, JSON.stringify(next));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const name = (id: string) => parts.find((c) => c.id === id)?.name ?? id;

  const pick = (id: string) => {
    if (soldering) {
      setMsg({ tone: 'bad', text: `Solder the ${name(soldering)} first: tap each orange ring.` });
      return;
    }
    const c = parts.find((x) => x.id === id)!;
    setPicked(picked === id ? null : id);
    setHint(null);
    setMsg({ tone: 'info', text: `Now tap where the ${c.name} goes on the board.` });
  };

  const assembly: AssemblyState = {
    placed,
    hint,
    joints,
    tray: parts.filter((c) => !placed.has(c.id)).map((c) => c.id),
    picked,
    onPick: pick,
    onFootprint: (id) => {
      if (soldering) {
        setMsg({ tone: 'bad', text: `Solder the ${name(soldering)} first: tap each orange ring.` });
        return;
      }
      if (!picked) {
        setMsg({ tone: 'info', text: 'First pick a part from the tray.' });
        return;
      }
      if (id !== picked) {
        setMistakes((m) => m + 1);
        setMsg({ tone: 'bad', text: `That spot is for a different part. Where does the ${name(picked)} go?` });
        return;
      }
      const c = parts.find((x) => x.id === id)!;
      setPlaced(new Set([...placed, id]));
      setPicked(null);
      setHint(null);
      const pts = solderPoints(c).map((p, i) => ({ id: `${id}:${i}`, ...p, done: false }));
      setJoints([...joints, ...pts]);
      setSoldering(id);
      const under = pts.some((x) => x.bottom);
      setMsg({ tone: 'ok', text: under ? `Placed! The ${c.name} has legs through the board, so it is soldered underneath: press ⇅ Flip over, then tap each of its ${pts.length} orange rings.` : `Placed! Now solder the ${c.name}: tap each of its ${pts.length} orange rings.` });
    },
    onJoint: (jid) => {
      const next = joints.map((j) => (j.id === jid ? { ...j, done: true } : j));
      setJoints(next);
      if (soldering && next.filter((j) => j.id.startsWith(`${soldering}:`)).every((j) => j.done)) {
        setMsg({ tone: 'ok', text: `${name(soldering)} soldered. ${placed.size < parts.length ? (next.some((j) => j.bottom) ? 'Turn the board back (⇅ Top side) and pick the next part.' : 'Pick the next part.') : ''}` });
        setSoldering(null);
      }
    },
  };

  const secs = Math.round((now - start) / 1000);
  const remaining = tray.filter((c) => !placed.has(c.id));
  const next = remaining[0];
  const stepNo = placed.size + (soldering ? 0 : 1);

  /** Places the next part and solders it (counts as a hint). */
  const autoPlace = () => {
    const c = next;
    if (!c || soldering) return;
    setHints((h) => h + 1);
    setPlaced(new Set([...placed, c.id]));
    setPicked(null);
    setHint(null);
    setJoints([...joints, ...solderPoints(c).map((pt, i) => ({ id: `${c.id}:${i}`, ...pt, done: true }))]);
    setMsg({ tone: 'ok', text: `The ${c.name} was placed and soldered for you.` });
  };

  return (
    <div className="split">
      <section className="panel quiz" aria-live="polite">
      {header}
      <div className="row-between">
        <p className="eyebrow">Assembly kit · {board.name}</p>
        <span className="score">
          {soldered} / {parts.length} soldered · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
        </span>
      </div>
      <div className="progress" aria-hidden>
        <span style={{ width: `${(placed.size / parts.length) * 100}%` }} />
      </div>
      {finished ? (
        <div className="quiz-end">
          <h2>Board complete!</h2>
          <p className="lead">
            Score {score} of {maxScore}{challenge ? ' (challenge)' : ''} · {mistakes} wrong spot{mistakes === 1 ? '' : 's'} · {hints} hint{hints === 1 ? '' : 's'} · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
          </p>
          <p className="muted small">Best on this board: {Math.max(best[board.id] ?? 0, score)}</p>
          <button className="primary" onClick={() => setSeed(seed + 1)}>
            Build another one
          </button>
        </div>
      ) : (
        <>
          {!challenge && next && !soldering && (
            <div className="kit-step">
              <span className="eyebrow">Step {stepNo} of {parts.length}</span>
              <strong>Pick the {next.name} from the tray.</strong>
            </div>
          )}
          {msg && <p className={`note ${msg.tone === 'bad' ? 'warning' : msg.tone === 'ok' ? 'info' : ''}`}>{msg.text}</p>}
          <p className="eyebrow">{challenge ? 'Tray (shuffled)' : 'Kit parts · low parts first'}</p>
          <div className={`tray${challenge ? '' : ' kit'}`} role="listbox" aria-label="Parts tray">
            {!challenge &&
              tray
                .filter((c) => placed.has(c.id))
                .map((c) => (
                  <span key={c.id} className="tray-item done">
                    ✓ {c.name}
                  </span>
                ))}
            {remaining.map((c) => (
              <button
                key={c.id}
                role="option"
                aria-selected={picked === c.id}
                className={`tray-item${picked === c.id ? ' on' : ''}${!challenge && c === next ? ' next' : ''}`}
                disabled={Boolean(soldering)}
                onClick={() => {
                  setPicked(picked === c.id ? null : c.id);
                  setHint(null);
                  setMsg({ tone: 'info', text: `Now tap where the ${c.name} goes.` });
                }}
              >
                {c.name}
              </button>
            ))}
          </div>
          <div className="row-gap">
            {!challenge && (
              <button className="primary" onClick={autoPlace} disabled={!next || Boolean(soldering)} title="Places and solders the next part (counts as a hint)">
                ⚡ Auto-place next
              </button>
            )}
            <button
              hidden={challenge}
              disabled={!picked}
              onClick={() => {
                setHints((h) => h + 1);
                setHint(picked);
                setMsg({ tone: 'info', text: `It goes in the glowing yellow spot. Hint: ${parts.find((c) => c.id === picked)?.description?.split(/(?<=\.)\s/)[0] ?? ''}` });
              }}
            >
              💡 Show me where
            </button>
            <button className="ghost" onClick={() => setSeed(seed + 1)}>
              Start over
            </button>
            <label className="challenge">
              <input type="checkbox" checked={challenge} onChange={(e) => setChallenge(e.target.checked)} /> Challenge
            </label>
          </div>
          {challenge && <p className="muted small">Challenge: shuffled tray, no step list, no hints. Each part is worth 15 points.</p>}
          <p className="muted small">The tiny resistors and capacitors are already placed, as a factory machine would do. Turn the board to see every spot.</p>
        </>
      )}
      </section>
      <div className="split-board">
        <Stage board={board} selection={null} pinStatus={{}} highlightPins={new Set()} onSelect={() => undefined} compact hideNames assembly={assembly} />
      </div>
    </div>
  );
}
