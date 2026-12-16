import type { Board } from '../engine';
import { boardSvg, boards } from '../data';

/** Small picture of a board, from its generated SVG. */
export function BoardThumb({ board }: { board: Board }) {
  return <span className="thumb" aria-hidden dangerouslySetInnerHTML={{ __html: boardSvg(board.id) }} />;
}

/** Strip of board pictures: the board in use is highlighted. Scrolls sideways on small screens. */
export function BoardPicker({ boardId, onChange }: { boardId: string; onChange: (id: string) => void }) {
  return (
    <nav className="picker" aria-label="Choose a board">
      {boards.map((b) => (
        <button key={b.id} className={`pick${b.id === boardId ? ' on' : ''}`} onClick={() => onChange(b.id)} aria-pressed={b.id === boardId}>
          <BoardThumb board={b} />
          <span className="pick-text">
            <span className="pick-name">{b.name}</span>
            <span className="pick-meta">{b.logicVoltage} V · {b.specs.wireless.startsWith('None') ? 'no wireless' : /Bluetooth/.test(b.specs.wireless) && !/no Bluetooth/.test(b.specs.wireless) ? 'WiFi + Bluetooth' : 'WiFi'}</span>
          </span>
        </button>
      ))}
    </nav>
  );
}
