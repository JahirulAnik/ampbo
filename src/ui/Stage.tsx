import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { Board } from '../engine';
import { BoardView } from './BoardView';
import type { PinStatus, Selection, ViewName } from './selection';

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

interface Props {
  board: Board;
  selection: Selection;
  pinStatus: Record<string, PinStatus>;
  highlightPins: Set<string>;
  onSelect: (s: Selection) => void;
  /** Smaller canvas, for pages where the board sits beside other content. */
  compact?: boolean;
  /** Hide part names on hover (for the "Find the part" game). */
  hideNames?: boolean;
  /** Live pin and LED states while a sketch runs. */
  live?: LiveState | null;
  /** Workbench project shown around the board in 3D. */
  bench?: import('./three/BenchParts').BenchState | null;
  /** "Assemble it" game state. */
  assembly?: import('./three/Board3D').AssemblyState | null;
  /** Dragging slides the view (instead of turning it). */
  panMode?: boolean;
}

/** The board area: 3D (or flat) view with a toolbar for views, rotation and labels. */
export function Stage({ board, selection, pinStatus, highlightPins, onSelect, compact = false, hideNames = false, live = null, assembly = null, bench = null, panMode = false }: Props) {
  const [mode, setMode] = useState<'3d' | 'flat'>(WEBGL ? '3d' : 'flat');
  const [view, setView] = useState<ViewName>('angle');
  const [nonce, setNonce] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [labels, setLabels] = useState(true);
  const [flipped, setFlipped] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  // A new board starts in the default 3/4 view.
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
      <div className="stage-head">
        <span className="stage-chip">
          <strong>{board.name}</strong> · {board.logicVoltage} V
        </span>
        {!board.verified && (
          <span className="badge warn" title="Pin data has not yet been checked against the datasheet by two reviewers.">
            Data not yet reviewed
          </span>
        )}
      </div>

      <div className="stage-canvas" ref={canvasRef}>
        {mode === '3d' ? (
          <Suspense fallback={<div className="stage-loading">Loading the 3D board…</div>}>
            <Board3D
              board={board}
              selection={selection}
              pinStatus={pinStatus}
              highlightPins={highlightPins}
              showLabels={labels}
              hideNames={hideNames}
              flipped={flipped}
              live={live}
              assembly={assembly}
              bench={bench}
              panMode={panMode}
              autoRotate={autoRotate}
              view={view}
              viewNonce={nonce}
              onSelect={onSelect}
            />
          </Suspense>
        ) : (
          <BoardView
            board={board}
            selectedPin={selection?.kind === 'pin' ? selection.id : null}
            pinStatus={pinStatus}
            highlightPins={highlightPins}
            onPinClick={(id) => onSelect({ kind: 'pin', id })}
          />
        )}
        {mode === '3d' && board.model3d.glb && <span className="credit">{board.model3d.glb.credit}</span>}
        {!bench && (
        <p className="stage-hint">
          {mode === '3d' ? 'Drag to turn · Ctrl + scroll or pinch to zoom · Tap a number or a pin' : 'Tap a pin to learn about it'}
        </p>
        )}
        {zoomHint && mode === '3d' && <div className="zoom-hint">Hold Ctrl (⌘ on Mac) and scroll to zoom</div>}
      </div>

      <div className="toolbar" role="toolbar" aria-label="Board view">
        {mode === '3d' && (
          <>
            <div className="seg">
              <button className={view === 'angle' ? 'on' : ''} onClick={() => go('angle')}>3/4</button>
              <button className={view === 'top' ? 'on' : ''} onClick={() => go('top')}>Top</button>
              <button className={view === 'front' ? 'on' : ''} onClick={() => go('front')}>Front</button>
            </div>
            <button className={`tool${flipped ? ' on' : ''}`} onClick={() => setFlipped((f) => !f)} aria-pressed={flipped} title="Turn the board over to see the underside">
              ⇅ {flipped ? 'Top side' : 'Flip over'}
            </button>
            <button className={`tool${autoRotate ? ' on' : ''}`} onClick={() => setAutoRotate((r) => !r)}>
              ⟳ Rotate
            </button>
            <button className={`tool${labels ? ' on' : ''}`} onClick={() => setLabels((l) => !l)}>
              ① Labels
            </button>
          </>
        )}
        {WEBGL && (
          <button className="tool" onClick={() => setMode(mode === '3d' ? 'flat' : '3d')}>
            {mode === '3d' ? 'Flat view' : '3D view'}
          </button>
        )}
      </div>
    </div>
  );
}
