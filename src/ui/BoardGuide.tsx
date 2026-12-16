import type { Board } from '../engine';
import { partDefs } from '../data';

/** Overview, strengths, trade-offs, safety notes, project ideas and official links for a board. */
export function BoardGuide({ board, onBuild }: { board: Board; onBuild: (parts: string[]) => void }) {
  const g = board.guide;
  const icon = (id: string) => partDefs.find((d) => d.id === id);
  return (
    <section className="guide-section" aria-label={`About the ${board.name}`}>
      <div className="panel guide-about">
        <p className="eyebrow">Board guide</p>
        <h2>About the {board.name}</h2>
        <p className="lead">{g.overview}</p>
        <div className="guide-cols">
          <div>
            <h4 className="good">Strengths</h4>
            <ul className="ticks">
              {g.strengths.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="meh">Trade-offs</h4>
            <ul className="dashes">
              {g.tradeoffs.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        </div>
        <div className="safety">
          <h4>⚠ Safety first</h4>
          <ul>
            {g.safety.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <div className="links">
          <span className="muted small">Official documentation:</span>
          {g.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="small">
              {l.label} ↗
            </a>
          ))}
        </div>
      </div>
      <div className="panel guide-projects">
        <p className="eyebrow">Project ideas</p>
        <h3>Things to build with it</h3>
        <div className="projects">
          {g.projects.map((pr) => (
            <article key={pr.title} className="project">
              <div className="project-icons" aria-hidden>
                {pr.parts.map((p, i) => (
                  <span key={i}>{icon(p)?.icon}</span>
                ))}
              </div>
              <h4>{pr.title}</h4>
              <p>{pr.text}</p>
              <p className="muted small">Parts: {pr.parts.map((p) => icon(p)?.shortName ?? p).join(', ')}</p>
              <button className="secondary small-btn" onClick={() => onBuild(pr.parts)}>
                Start this project →
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
