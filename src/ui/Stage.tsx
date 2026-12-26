import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Board } from '../engine';
import { BoardView } from './BoardView';
import { Icon } from './icons';
import type { Selection, ViewName } from './selection';

const Board3D = lazy(() => import('./three/Board3D'));
export interface LiveState {
  pins: Record<string, number>;
  leds: Record<string, number>;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}
const WEBGL = hasWebGL();

const VIEWS: { view: ViewName; label: string }[] = [
  { view: 'angle', label: 'Angled' },
  { view: 'top', label: 'Top' },
  { view: 'front', label: 'Front' },
];

interface Props {
  board: Board;
  selection: Selection;
  highlightPins: Set<string>;
  onSelect: (s: Selection) => void;
  /** Smaller canvas, for pages where the board sits beside other content. */
  compact?: boolean;
  /** Live pin and LED states while a sketch runs. */
  live?: LiveState | null;
  /** Workbench project shown around the board in 3D. */
  bench?: import('./three/BenchParts').BenchState | null;
  /** Dragging slides the view (instead of turning it). */
  panMode?: boolean;
  /** More buttons for the toolbar. */
  tools?: ReactNode;
}

/** The board area: 3D (or flat) view with a toolbar for views, rotation and labels. */
export function Stage({ board, selection, highlightPins, onSelect, compact = false, live = null, bench = null, panMode = false, tools }: Props) {
  const [mode, setMode] = useState<'3d' | 'flat'>(WEBGL ? '3d' : 'flat');
  const [view, setView] = useState<ViewName>('angle');
  const [nonce, setNonce] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [labels, setLabels] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  // A new board starts in the default angled view.
  useEffect(() => {
    setView('angle');
    setNonce(0);
    setAutoRotate(false);
    setFlipped(false);
  }, [board.id]);
  const [zoomHint, setZoomHint] = useState(false);

  // Plain mouse-wheel scrolls the page; Ctrl/Cmd + wheel (and trackpad pinch) zooms the board.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let timer = 0;
    const onWheel = (e: WheelEvent) => {
      // on the Workbench the wheel zooms, as in the 2D view
      if (e.ctrlKey || e.metaKey || bench) return;
      e.stopPropagation();
      setZoomHint(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setZoomHint(false), 1400);
    };
    el.addEventListener('wheel', onWheel, { capture: true });
    return () => {
      el.removeEventListener('wheel', onWheel, { capture: true });
      window.clearTimeout(timer);
    };
  }, [mode, bench]);

  const go = (v: ViewName) => {
    setView(v);
    setNonce((n) => n + 1);
    setAutoRotate(false);
  };

  return (
    <div className={`stage${compact ? ' compact' : ''}`}>
      <div className="stage-canvas" ref={canvasRef}>
        {mode === '3d' ? (
          <Suspense fallback={<div className="stage-loading">Loading the 3D board…</div>}>
            <Board3D
              board={board}
              selection={selection}
              highlightPins={highlightPins}
              showLabels={labels}
              flipped={flipped}
              live={live}
              bench={bench}
              panMode={panMode}
              autoRotate={autoRotate}
              view={view}
              viewNonce={nonce}
              onSelect={onSelect}
            />
          </Suspense>
        ) : (
          <BoardView board={board} selection={selection} highlightPins={highlightPins} numbers={labels} onSelect={onSelect} />
        )}
        {mode === '3d' && !bench && (
          <p className="stage-hint">
            Drag to turn, hold Ctrl and scroll to zoom
            {board.model3d.glb && <span>{board.model3d.glb.credit}</span>}
          </p>
        )}
        {zoomHint && mode === '3d' && <div className="zoom-hint">Hold Ctrl (⌘ on a Mac) and scroll to zoom</div>}
      </div>

      <div className="toolbar" role="toolbar" aria-label="Board view">
        {mode === '3d' && tools}
        {mode === '3d' && (
          <>
            <div className="seg" role="group" aria-label="Look from">
              {VIEWS.map((v) => (
                <button key={v.view} className={view === v.view ? 'on' : ''} aria-pressed={view === v.view} onClick={() => go(v.view)}>
                  {v.label}
                </button>
              ))}
            </div>
            <button className="quiet" onClick={() => setFlipped((f) => !f)} aria-pressed={flipped} aria-label="Flip over" title="Turn the board over to see the other side">
              <Icon name="flip" />
              <span>Flip over</span>
            </button>
            <button className="quiet" onClick={() => setAutoRotate((r) => !r)} aria-pressed={autoRotate} aria-label="Rotate" title="Let the board turn slowly">
              <Icon name="turn" />
              <span>Rotate</span>
            </button>
          </>
        )}
        <button className="quiet" onClick={() => setLabels((l) => !l)} aria-pressed={labels} aria-label={bench ? 'Names' : 'Numbers'} title={bench ? 'Show or hide the names of the parts' : 'Show or hide the numbers on the board'}>
          <Icon name="label" />
          <span>{bench ? 'Names' : 'Numbers'}</span>
        </button>
        {WEBGL && !bench && (
          <button className="quiet flat-btn" onClick={() => setMode(mode === '3d' ? 'flat' : '3d')} aria-label={mode === '3d' ? '2D view' : '3D view'} title={mode === '3d' ? 'The board from above' : 'Turn the board in 3D'}>
            {mode === '3d' ? '2D' : '3D'}
            <span>view</span>
          </button>
        )}
      </div>
    </div>
  );
}
