import { useEffect, useRef } from 'react';
import type { Board } from '../engine';
import { boardSvg } from '../data';
import { PIN_COLORS } from './colors';
import type { PinStatus } from './selection';

interface Props {
  board: Board;
  selectedPin: string | null;
  pinStatus: Record<string, PinStatus>;
  highlightPins: Set<string>;
  onPinClick: (pinId: string) => void;
}

/** Flat 2D view: the generated SVG, for devices without WebGL or for people who prefer it. */
export function BoardView({ board, selectedPin, pinStatus, highlightPins, onPinClick }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const svg = boardSvg(board.id);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handler = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
      const g = (e.target as Element).closest('[data-pin]');
      if (g) {
        e.preventDefault();
        onPinClick(g.getAttribute('data-pin')!);
      }
    };
    el.addEventListener('click', handler);
    el.addEventListener('keydown', handler);
    return () => {
      el.removeEventListener('click', handler);
      el.removeEventListener('keydown', handler);
    };
  }, [onPinClick]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    for (const g of el.querySelectorAll<SVGGElement>('[data-pin]')) {
      const id = g.getAttribute('data-pin')!;
      const dot = g.querySelector<SVGCircleElement>('.pin-dot');
      const color = id === selectedPin ? PIN_COLORS.selected : highlightPins.has(id) ? PIN_COLORS.highlight : pinStatus[id] ? PIN_COLORS[pinStatus[id]] : '';
      if (dot) dot.style.fill = color;
      g.classList.toggle('marked', Boolean(color));
    }
  }, [board, selectedPin, pinStatus, highlightPins, svg]);

  return <div className="flat-view" ref={ref} dangerouslySetInnerHTML={{ __html: svg }} />;
}
