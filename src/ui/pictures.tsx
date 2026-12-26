// Pictures of projects for lists. The drawing code loads when the first picture is needed.
import { Suspense, lazy, useMemo, useState } from 'react';
import type { Board } from '../engine';
import type { StudioProject } from '../circuit/project';
import { useNear } from './near';

const Circuit = lazy(() => import('./CircuitPicture'));

/** A project as a picture: its real circuit. */
export function ProjectPicture({ project, board, ...how }: { project: StudioProject; board: Board; shape?: number; whole?: boolean; play?: boolean; still?: boolean }) {
  const [ref, near] = useNear<HTMLSpanElement>();
  return (
    <span className="pic" ref={ref}>
      <Suspense fallback={null}>
        {near && <Circuit project={project} board={board} {...how} />}
      </Suspense>
    </span>
  );
}

const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** For a card with a picture: `play` is true while the mouse or the keyboard focus is on the card. */
export function usePlay() {
  const [play, setPlay] = useState(false);
  const on = () => !calm() && setPlay(true);
  const off = () => setPlay(false);
  return [play, { onPointerEnter: on, onPointerLeave: off, onFocus: on, onBlur: off }] as const;
}

/** A project made by a function (an example, a mission), made once. */
export function useBuilt(build: (b: Board) => StudioProject, board: Board): StudioProject {
  return useMemo(() => ({ ...build(board), boardId: board.id }), [build, board]);
}
