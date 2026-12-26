import { useMemo } from 'react';
import type { Board } from '../engine';
import { partDefs } from '../data';
import { ideaProject } from '../circuit/fromParts';
import { Icon } from './icons';
import { SpecList } from './PartsList';
import { ProjectPicture, usePlay } from './pictures';

/** "3 × LED, Servo" */
export function countNames(names: string[]): string {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].map(([name, k]) => (k > 1 ? `${k} × ${name}` : name)).join(', ');
}

/** Overview, strengths, trade-offs, safety notes, facts, official links and project ideas for a board. */
export function BoardGuide({ board, onBuild }: { board: Board; onBuild: (parts: string[], title: string) => void }) {
  const g = board.guide;
  return (
    <>
      <div className="board-guide">
        <section>
          <h2>About the {board.name}</h2>
          <p className="lead">{g.overview}</p>
          <div className="two">
            <div>
              <h3>Strengths</h3>
              <ul className="checks">
                {g.strengths.map((s) => (
                  <li key={s}>
                    <Icon name="check" />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Trade-offs</h3>
              <ul className="checks no">
                {g.tradeoffs.map((s) => (
                  <li key={s}>
                    <Icon name="minus" />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="note warning">
            <Icon name="warning" />
            <div>
              <h3>Safety</h3>
              <ul className="bullets">
                {g.safety.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="docs">
            Official documentation:
            {g.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
                {l.label}
              </a>
            ))}
          </p>
        </section>
        <SpecList board={board} />
      </div>
      <section className="ideas">
        <h2>Things to build with it</h2>
        <div className="cards">
          {g.projects.map((p) => (
            <Idea key={`${board.id}/${p.title}`} board={board} idea={p} onBuild={onBuild} />
          ))}
        </div>
      </section>
    </>
  );
}

function Idea({ board, idea, onBuild }: { board: Board; idea: Board['guide']['projects'][number]; onBuild: (parts: string[], title: string) => void }) {
  const project = useMemo(() => ideaProject(board, idea.parts, idea.title), [board, idea]);
  const [play, card] = usePlay();
  return (
    <article className="card" {...card}>
      <ProjectPicture project={project} board={board} whole play={play} />
      <h3 className="card-title">
        <button className="card-link" onClick={() => onBuild(idea.parts, idea.title)}>
          {idea.title}
        </button>
      </h3>
      <p>{idea.text}</p>
      <p className="small muted">{countNames(idea.parts.map((id) => partDefs.find((d) => d.id === id)?.shortName ?? id))}</p>
    </article>
  );
}
