import type { ReactNode } from 'react';
import type { Board } from '../engine';
import type { StudioProject } from '../circuit/project';
import { compDef } from '../circuit/library';
import { ProjectPicture, usePlay } from './pictures';

/** Each kind of part in a project, and how many of it. */
export function partCounts(p: StudioProject): { type: string; name: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const x of p.parts) counts.set(x.type, (counts.get(x.type) ?? 0) + 1);
  return [...counts].map(([type, n]) => ({ type, name: compDef(type).name, n }));
}

/** False for a circuit that runs without its board, like a battery, a switch and an LED. */
export const usesBoard = (p: StudioProject) => !p.parts.length || p.wires.some((w) => 'pin' in w.a || 'pin' in w.b);

/** What you need for a project: "Raspberry Pi Pico, 3 × LED module" */
export const needs = (p: StudioProject, board: Board) => [...(usesBoard(p) ? [board.name] : []), ...partCounts(p).map((x) => (x.n > 1 ? `${x.n} × ${x.name}` : x.name))].join(', ');

interface Props {
  project: StudioProject;
  board: Board;
  title: string;
  /** The level of the title on its page. */
  heading?: 'h2' | 'h3';
  /** Where the card leads: a page, or something to do. */
  href?: string;
  onOpen?: () => void;
  children?: ReactNode;
}

/** A project in a list. Its circuit runs while the mouse or the focus is on the card, and all of the card opens it. */
export function ProjectCard({ project, board, title, heading: Title = 'h3', href, onOpen, children }: Props) {
  const [play, card] = usePlay();
  return (
    <article className="card" {...card}>
      <ProjectPicture project={project} board={board} whole play={play} />
      <Title className="card-title">
        {href ? (
          <a className="card-link" href={href}>
            {title}
          </a>
        ) : (
          <button className="card-link" onClick={onOpen}>
            {title}
          </button>
        )}
      </Title>
      {children}
    </article>
  );
}
