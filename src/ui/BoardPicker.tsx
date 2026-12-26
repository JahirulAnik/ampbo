import { useEffect, useRef } from 'react';
import type { Board } from '../engine';
import { boards } from '../data';
import { BoardPicture } from './BoardArt';

/** The boards by family. A board that fits no family goes with the last one. */
const FAMILIES: { name: string; has: RegExp }[] = [
  { name: 'Arduino', has: /^arduino/ },
  { name: 'ESP32 and ESP8266', has: /esp|wemos/ },
  { name: 'Raspberry Pi', has: /^raspberry/ },
  { name: 'STM32', has: /./ },
];
const SHELF = FAMILIES.map((f) => ({ name: f.name, boards: boards.filter((b) => FAMILIES.find((x) => x.has.test(b.id)) === f) }));

/** The name under the picture: the family is written above it. */
const shortName = (b: Board) => b.name.replace(/^(Arduino|Raspberry Pi|Seeed|STM32|Wemos) /, '').replace(/ \(.*\)$/, '');

/** "5 V, no wireless": what matters first when you choose a board. */
export function boardInShort(b: Board): string {
  const w = b.specs.wireless;
  return `${b.logicVoltage} V, ${w.startsWith('None') ? 'no wireless' : /Bluetooth/.test(w) && !/no Bluetooth/.test(w) ? 'WiFi and Bluetooth' : 'WiFi'}`;
}

/** Every board in its real size on one line. The pad marks the board in use. */
export function BoardPicker({ boardId, onChange }: { boardId: string; onChange: (id: string) => void }) {
  const line = useRef<HTMLElement>(null);
  // on a small screen the line scrolls: the board in use is in view
  useEffect(() => {
    const on = line.current?.querySelector<HTMLElement>('.on');
    if (on) line.current!.scrollLeft = on.offsetLeft - (line.current!.clientWidth - on.offsetWidth) / 2;
  }, [boardId]);
  return (
    <nav className="picker" aria-label="Choose a board" ref={line}>
      {SHELF.map((f) => (
        <section key={f.name}>
          <h2>{f.name}</h2>
          <div>
            {f.boards.map((b) => (
              <button key={b.id} className={b.id === boardId ? 'on' : ''} onClick={() => onChange(b.id)} aria-pressed={b.id === boardId} aria-label={b.name} title={`${b.name}: ${boardInShort(b)}`}>
                <span>
                  <BoardPicture board={b} real />
                </span>
                {shortName(b)}
              </button>
            ))}
          </div>
        </section>
      ))}
    </nav>
  );
}
