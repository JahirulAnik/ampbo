import { useMemo, type KeyboardEvent } from 'react';
import type { Board } from '../engine';
import { PITCH, labelDir, slotPos } from '../circuit/slots';
import { BoardArt, artBox } from './BoardArt';
import { PIN_COLORS } from './colors';
import { pinTitle, sameSelection, silkLabel, type Selection } from './selection';

interface Props {
  board: Board;
  selection: Selection;
  highlightPins: Set<string>;
  /** The numbers of the board's parts, as on the 3D board. */
  numbers: boolean;
  onSelect: (s: Selection) => void;
}

/** Where a part's number goes: on the part, but beside a row of pins, so that every pin can be tapped. */
function markSpots(board: Board): Map<string, [number, number]> {
  const { pcb, components } = board.model3d;
  const box = artBox(board);
  const pins = components.filter((c) => !c.bottom).flatMap((c) => (c.slots ?? []).map((_, j) => slotPos(c, j)));
  const spots = new Map<string, [number, number]>();
  const taken: [number, number][] = [];
  const free = ([x, y]: [number, number]) => pins.every(([a, b]) => Math.hypot(a - x, b - y) > 2.7) && taken.every(([a, b]) => Math.hypot(a - x, b - y) > 3.3);
  for (const c of components) {
    if (c.bottom) continue;
    const [dx, dy] = c.callout ?? [0, 0];
    const [cx, cy] = [c.x + (c.w ?? 0) / 2 + dx, c.y + (c.d ?? 0) / 2 + dy];
    /** On the part, or as near to it as there is room. */
    const near = [0, 1.8, 2.8, 3.8, 4.8].flatMap((r) => Array.from({ length: r ? 12 : 1 }, (_, i): [number, number] => [cx + r * Math.cos((i * Math.PI) / 6), cy + r * Math.sin((i * Math.PI) / 6)]));
    let at = near.find(([x, y]) => x > box.x + 1.6 && y > box.y + 1.6 && x < box.x + box.w - 1.6 && y < box.y + box.h - 1.6 && free([x, y])) ?? near[0];
    if (c.slots) {
      const [a, z] = [slotPos(c, 0), slotPos(c, c.slots.length - 1)];
      const away = -labelDir(c, pcb.width, pcb.depth) * 2.8;
      const [mx, my] = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2];
      const tries: [number, number][] = c.vertical ? [[mx + away, my], [a[0], a[1] - 2.9], [z[0], z[1] + 2.9], [mx - away * 1.7, my]] : [[mx, my + away], [a[0] - 2.9, a[1]], [z[0] + 2.9, z[1]], [mx, my - away * 1.7]];
      at = tries.find(free) ?? [mx, my];
    }
    taken.push(at);
    spots.set(c.id, at);
  }
  return spots;
}

/** The board from above, for devices without WebGL or for people who prefer it. Pins and numbers can be tapped as in 3D. */
export function BoardView({ board, selection, highlightPins, numbers, onSelect }: Props) {
  const box = artBox(board);
  const { pcb, components } = board.model3d;
  const pins = new Map(board.pins.map((p) => [p.id, p]));
  const spots = useMemo(() => markSpots(board), [board]);
  // the numbers beside the outer rows of pins stand a little outside the board
  const out = [...spots.values()];
  const x0 = Math.min(box.x - 1, ...out.map(([x]) => x - 2));
  const y0 = Math.min(box.y - 1, ...out.map(([, y]) => y - 2));
  const x1 = Math.max(box.x + box.w + 1, ...out.map(([x]) => x + 2));
  const y1 = Math.max(box.y + box.h + 1, ...out.map(([, y]) => y + 2));
  const parts = components.map((c, i) => ({ c, no: i + 1 })).filter(({ c }) => !c.bottom);
  const button = (sel: Selection, name: string) => ({
    role: 'button',
    tabIndex: 0,
    'aria-label': name,
    'aria-pressed': sameSelection(selection, sel),
    onClick: () => onSelect(sel),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      onSelect(sel);
    },
  });
  return (
    <div className="flat-view">
      <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} role="group" aria-label={`${board.name} from above`}>
        <BoardArt board={board} />
        {parts.flatMap(({ c }) =>
          (c.slots ?? []).map((slot, j) => {
            const pin = pins.get(slot);
            const id = pin?.id ?? slot.slice(1);
            const sel: Selection = { kind: pin ? 'pin' : 'other', id };
            const [x, y] = slotPos(c, j);
            const side = labelDir(c, pcb.width, pcb.depth) * (PITCH / 2 + 1.15);
            const text = silkLabel(slot, pin);
            const name = pinTitle(id, (pin ?? board.otherPins[id])?.label);
            const color = sameSelection(selection, sel) ? PIN_COLORS.selected : highlightPins.has(id) ? PIN_COLORS.highlight : undefined;
            return (
              <g key={`${c.id}:${j}`} className="flat-pin" {...button(sel, name)}>
                <title>{name}</title>
                <rect x={x - PITCH / 2} y={y - PITCH / 2} width={PITCH} height={PITCH} rx={0.5} style={color ? { fill: color } : undefined} />
                <text x={c.vertical ? x + side : x} y={c.vertical ? y : y + side} fontSize={Math.min(1.25, 3.4 / text.length)} fill={pcb.silk}>
                  {text}
                </text>
              </g>
            );
          }),
        )}
        {numbers &&
          parts.map(({ c, no }) => (
            <g key={c.id} className="flat-mark" transform={`translate(${spots.get(c.id)!.join(' ')})`} {...button({ kind: 'component', id: c.id }, `${no}: ${c.name}`)}>
              <title>{c.name}</title>
              <circle r={1.6} />
              <text fontSize={1.7}>{no}</text>
            </g>
          ))}
      </svg>
    </div>
  );
}
