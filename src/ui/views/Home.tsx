import { boards } from '../../data';
import { MISSIONS } from '../../circuit/missions';
import { BoardThumb } from '../BoardPicker';

const read = (key: string, fallback: unknown) => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') ?? fallback;
  } catch {
    return fallback;
  }
};

/** The start page: one clear path from "what is a board?" to building your own idea. */
export function Home({ onBoard }: { onBoard: (id: string) => void }) {
  const done: string[] = read('board-explorer:missions-done', []);
  const lessons: string[] = read('board-explorer:lessons-done', []);
  const nextMission = MISSIONS.find((m) => !done.includes(m.id)) ?? MISSIONS[0];
  const started = done.length > 0 || lessons.length > 0;

  const path = [
    { n: 1, icon: '🔍', title: 'Meet a board', text: 'Turn a real-looking 3D board and tap any part or pin to learn what it does.', href: '#/boards', cta: 'Explore boards' },
    { n: 2, icon: '📘', title: 'Learn the basics', text: 'Short lessons: digital pins, LEDs and resistors, analog, PWM, 5 V vs 3.3 V.', href: '#/learn', cta: lessons.length ? `${lessons.length} lessons done · continue` : 'Start learning' },
    { n: 3, icon: '🛠️', title: 'Build with missions', text: 'Wire parts on the Workbench, write code, press Run and watch it work.', href: `#/workbench/m-${nextMission.id}`, cta: done.length ? `${done.length}/${MISSIONS.length} done · next mission` : 'First mission' },
    { n: 4, icon: '🏆', title: 'Test yourself', text: 'Quizzes, "find the part" and a soldering game that builds a board piece by piece.', href: '#/quiz', cta: 'Play' },
  ];

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">Free · no account · works in your browser</p>
          <h1>Learn electronics by building.</h1>
          <p className="lead">Explore real boards in 3D, wire LEDs, buttons, sensors and motors, write Arduino code and run it on a virtual board, before you touch real hardware.</p>
          <div className="row-gap">
            <a className="btn primary big" href={`#/workbench/m-${nextMission.id}`}>
              ▶ {started ? `Continue: ${nextMission.title}` : 'Start your first mission'}
            </a>
            <a className="btn big" href="#/workbench">
              🧪 Build your own idea
            </a>
          </div>
          <p className="muted small">Takes 2 minutes. Your work is saved in this browser.</p>
        </div>
        <div className="hero-demo" aria-hidden>
          <svg viewBox="0 0 320 220">
            <rect x="20" y="40" width="170" height="120" rx="10" fill="#00818a" />
            {Array.from({ length: 12 }, (_, i) => (
              <circle key={i} cx={36 + i * 13} cy={54} r={3.5} fill="#e0b552" />
            ))}
            <rect x="70" y="95" width="80" height="22" rx="3" fill="#1d1d1f" />
            <text x="105" y="140" fill="#ffffff88" fontSize="12" fontWeight="700" textAnchor="middle">UNO</text>
            <path d="M101 54 C 130 0, 230 10, 250 98" stroke="#f59e0b" strokeWidth="4" fill="none" strokeLinecap="round" />
            <path d="M88 54 C 120 -20, 280 0, 270 98" stroke="#212121" strokeWidth="4" fill="none" strokeLinecap="round" />
            <rect x="236" y="98" width="48" height="40" rx="4" fill="#1e5aa8" />
            <circle className="demo-glow" cx="260" cy="112" r="20" fill="#ff3b30" opacity="0.35" />
            <circle className="demo-led" cx="260" cy="112" r="9" fill="#ff3b30" />
            <text x="260" y="160" fontSize="11" textAnchor="middle" fill="#5b5446">LED module</text>
          </svg>
        </div>
      </section>

      <section aria-label="Your path">
        <h2 className="sec-title">Your path</h2>
        <div className="path">
          {path.map((s) => (
            <a key={s.n} className="path-card" href={s.href}>
              <span className="path-n">{s.n}</span>
              <span className="path-icon" aria-hidden>{s.icon}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <span className="path-cta">{s.cta} →</span>
            </a>
          ))}
        </div>
      </section>

      <section aria-label="Missions">
        <h2 className="sec-title">Missions</h2>
        <div className="mcards">
          {MISSIONS.map((m) => (
            <a key={m.id} className={`mcard${done.includes(m.id) ? ' done' : ''}`} href={`#/workbench/m-${m.id}`}>
              <span className="badge">{m.level}</span>
              <strong>
                {done.includes(m.id) ? '✅ ' : ''}
                {m.title}
              </strong>
              <span className="muted small">{m.summary}</span>
              <span className="muted small">⏱ {m.minutes} min</span>
            </a>
          ))}
        </div>
      </section>

      <section aria-label="Boards">
        <h2 className="sec-title">8 boards to explore</h2>
        <div className="board-strip">
          {boards.map((b) => (
            <button key={b.id} className="strip-item" onClick={() => onBoard(b.id)}>
              <BoardThumb board={b} />
              <span>{b.name}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
