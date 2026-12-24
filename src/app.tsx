import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { check, type Connection, type PartProps, type PlacedPart } from './engine';
import { Home } from './ui/views/Home';
import { SearchBox } from './ui/SearchBox';
import { projectFromParts } from './circuit/fromParts';
import { boards, partDefs } from './data';
import { Stage } from './ui/Stage';
import { InfoCard } from './ui/InfoCard';
import { GuideDialog, GuideStrip } from './ui/HowTo';
import { BoardPicker } from './ui/BoardPicker';
import { PartsList, SpecList } from './ui/PartsList';
import { BoardGuide } from './ui/BoardGuide';
import { useRoute, type View } from './ui/router';
import { AccountButton, AccountDialog } from './ui/Account';
import { startAccount } from './account/account';
import { openInWorkbench } from './account/guest';
import { hasLegalNotice } from './site';
import { getItem, setItem, useStorageProblem } from './storage';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { ThemeButton } from './ui/ThemeButton';
import { startFolder } from './account/folder';
import type { PinStatus, Selection } from './ui/selection';

// Pages load when first opened, so the home page appears quickly.
const Studio = lazy(() => import('./ui/views/Studio').then((m) => ({ default: m.Studio })));
const Projects = lazy(() => import('./ui/views/Projects').then((m) => ({ default: m.Projects })));
const About = lazy(() => import('./ui/views/About').then((m) => ({ default: m.About })));
const Parts = lazy(() => import('./ui/views/Parts').then((m) => ({ default: m.Parts })));
const Learn = lazy(() => import('./ui/views/Learn').then((m) => ({ default: m.Learn })));
const Compare = lazy(() => import('./ui/views/Compare').then((m) => ({ default: m.Compare })));
const AccountPage = lazy(() => import('./ui/views/AccountPage').then((m) => ({ default: m.AccountPage })));

interface Saved {
  boardId: string;
  parts: { uid: string; partId: string; props: PartProps }[];
  wiring: Connection[];
}

const STORAGE_KEY = 'board-explorer:v1';
const GUIDE_KEY = 'board-explorer:guide-hidden';

function load(): { boardId: string; parts: PlacedPart[]; wiring: Connection[] } {
  const fallback = { boardId: boards.find((b) => b.id === 'arduino-uno-r3')?.id ?? boards[0].id, parts: [], wiring: [] };
  try {
    const raw = getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const s: Saved = JSON.parse(raw);
    if (!boards.some((b) => b.id === s.boardId)) return fallback;
    const parts = s.parts.flatMap((p) => {
      const def = partDefs.find((d) => d.id === p.partId);
      return def ? [{ uid: p.uid, def, props: p.props }] : [];
    });
    const uids = new Set(parts.map((p) => p.uid));
    return { boardId: s.boardId, parts, wiring: s.wiring.filter((c) => uids.has(c.part)) };
  } catch {
    return fallback;
  }
}

/** A new placed part with a free id and sensible default settings. */
function newPart(partId: string, existing: PlacedPart[]): PlacedPart {
  const def = partDefs.find((d) => d.id === partId)!;
  let n = 1;
  while (existing.some((p) => p.uid === `${def.prefix}${n}`)) n++;
  const props: PartProps = {};
  if (def.resistor) props.resistorOhms = def.resistor.default;
  if (def.i2c) {
    const taken = new Set(existing.filter((p) => p.def.id === def.id).map((p) => p.props.i2cAddress));
    props.i2cAddress = def.i2c.addresses.find((a) => !taken.has(a)) ?? def.i2c.addresses[0];
  }
  return { uid: `${def.prefix}${n}`, def, props };
}

const NAV: { view: View; label: string }[] = [
  { view: 'boards', label: 'Boards' },
  { view: 'parts', label: 'Parts' },
  { view: 'projects', label: 'Projects' },
  { view: 'workbench', label: 'Workbench' },
  { view: 'learn', label: 'Learn' },
  { view: 'compare', label: 'Compare' },
];

const HEADS: Record<View, { title: (name: string) => string; text: string } | null> = {
  home: null,
  boards: { title: (n) => n, text: 'Turn the board, then tap a numbered marker or any pin. Its description appears under the board.' },
  parts: { title: () => 'Parts', text: 'Every component you can use: what it does, how to wire it and example code. Search with everyday words.' },
  projects: { title: () => 'Projects', text: 'Example projects to study, run and copy, and every project you made yourself.' },
  workbench: null,
  learn: { title: () => 'Learn the basics', text: 'Short lessons that use your board. Tap any pin in a lesson to see it on the 3D board.' },
  about: { title: () => 'About & legal', text: 'What Ampbo is, its licences and your privacy.' },
  compare: { title: () => 'Compare boards', text: 'Every board side by side, to help you choose the right one for your project.' },
  account: { title: () => 'Account, folder and data', text: 'Where your projects are saved: this browser, your account and a folder on this PC. Download or delete your data.' },
};

export function App() {
  const initial = useMemo(load, []);
  const [route, go] = useRoute();
  const [boardId, setBoardId] = useState(initial.boardId);
  // Parts now live in Workbench projects; the Boards and Learn pages show the bare board.
  const parts = useMemo<PlacedPart[]>(() => [], []);
  const wiring = useMemo<Connection[]>(() => [], []);
  const [selection, setSelection] = useState<Selection>(null);
  const hoverPart: string | null = null;
  const [lessonPins, setLessonPins] = useState<string[]>([]);
  const [strip, setStrip] = useState(() => getItem(GUIDE_KEY) !== '1');
  const [guideOpen, setGuideOpen] = useState(false);
  const storageProblem = useStorageProblem();

  const board = boards.find((b) => b.id === boardId)!;
  const findings = useMemo(() => check(board, parts, wiring), [board, parts, wiring]);

  useEffect(() => {
    const s: Saved = { boardId, parts: parts.map((p) => ({ uid: p.uid, partId: p.def.id, props: p.props })), wiring };
    setItem(STORAGE_KEY, JSON.stringify(s));
  }, [boardId, parts, wiring]);

  // Logged in before, or coming back from a login link: load the account.
  useEffect(() => {
    startAccount();
    startFolder();
  }, []);

  // A new page starts with nothing selected or highlighted.
  useEffect(() => {
    setLessonPins([]);
    if (route.view !== 'boards') setSelection(null);
  }, [route.view]);

  const pinStatus = useMemo(() => {
    const out: Record<string, PinStatus> = {};
    for (const w of wiring) out[w.pin] = 'used';
    for (const f of findings) {
      if (!f.pin || f.severity === 'info') continue;
      if (f.severity === 'error' || out[f.pin] !== 'error') out[f.pin] = f.severity;
    }
    return out;
  }, [wiring, findings]);

  const highlightPins = useMemo(
    () => new Set([...lessonPins, ...(hoverPart ? wiring.filter((w) => w.part === hoverPart).map((w) => w.pin) : [])]),
    [hoverPart, wiring, lessonPins],
  );

  const select = useCallback((s: Selection) => {
    setSelection(s);
    if (s) setLessonPins([]);
  }, []);

  const changeBoard = (id: string) => {
    if (id === boardId) return;
    setBoardId(id);
    setSelection(null);
    setLessonPins([]);
  };
  // A link like #/boards/esp32-devkit-v1 (from search) opens that board.
  useEffect(() => {
    if (route.view !== 'boards' || !route.sub) return;
    if (boards.some((b) => b.id === route.sub)) changeBoard(route.sub);
    history.replaceState(null, '', '#/boards');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.view, route.sub]);


  /** From a lesson or project idea: open a Workbench project with these parts, wired to safe pins. */
  const buildWith = (ids: string[], name = 'My idea') => {
    let next: PlacedPart[] = [];
    for (const id of ids) next = [...next, newPart(id, next)];
    openInWorkbench(projectFromParts(board, next, name), () => go({ view: 'workbench' }));
  };

  const consumeSub = useCallback(() => {
    if (window.location.hash === '#/workbench') return;
    history.replaceState(null, '', '#/workbench');
    window.dispatchEvent(new HashChangeEvent('hashchange')); // the page knows it too, so the same link can be opened again
  }, []);

  const hideStrip = () => {
    setStrip(false);
    setItem(GUIDE_KEY, '1');
  };

  const boardPane = (compact: boolean, hideNames = false) => (
    <div className="board-pane">
      <Stage board={board} selection={selection} pinStatus={pinStatus} highlightPins={highlightPins} onSelect={select} compact={compact} hideNames={hideNames} />
      <InfoCard board={board} selection={selection} parts={parts} wiring={wiring} findings={findings} onSelect={select} />
    </div>
  );

  const head = HEADS[route.view];

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/home" aria-label="Ampbo, start page">
          <span className="logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="22" height="22"><rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" /><rect x="9" y="9" width="6" height="6" rx="1" style={{ fill: 'var(--logo-in)' }} />{[7, 12, 17].map((p) => (<g key={p} fill="currentColor"><rect x={p - 0.75} y="1" width="1.5" height="3" /><rect x={p - 0.75} y="20" width="1.5" height="3" /><rect x="1" y={p - 0.75} width="3" height="1.5" /><rect x="20" y={p - 0.75} width="3" height="1.5" /></g>))}</svg>
          </span>
          <span className="brand-name">Ampbo</span>
        </a>
        <nav className="tabs" aria-label="Pages">
          {NAV.map((n) => (
            <a key={n.view} href={`#/${n.view}`} className={route.view === n.view ? 'on' : ''} aria-current={route.view === n.view ? 'page' : undefined}>
              {n.label}
            </a>
          ))}
        </nav>
        <SearchBox />
        <div className="top-actions">
          <ThemeButton />
          <button className="ghost help" onClick={() => setGuideOpen(true)}>
            Help
          </button>
          <AccountButton />
        </div>
      </header>

      <main className={`page${route.view === 'workbench' ? ' wide' : ''}`}>
        {head && (
          <div className="view-head">
            <div>
              <h1>{head.title(board.name)}</h1>
              <p>{head.text}</p>
            </div>
          </div>
        )}

        {['boards', 'learn'].includes(route.view) && <BoardPicker boardId={boardId} onChange={changeBoard} />}

        {storageProblem && (
          <div className="storage-full" role="alert">
            <span>
              <strong>Your browser could not store the last changes:</strong> its storage is full or blocked. They are only kept until you close this tab. Save your projects to
              your computer, or delete projects you no longer need.
            </span>
            <a className="btn" href="#/projects/mine">
              My projects
            </a>
          </div>
        )}
        <ErrorBoundary resetKey={`${route.view}/${route.sub ?? ''}`}>
        <Suspense fallback={<p className="page-loading">Loading…</p>}>

        {route.view === 'home' && (
          <Home
            onBoard={(id) => {
              changeBoard(id);
              go({ view: 'boards' });
            }}
          />
        )}

        {route.view === 'parts' && <Parts sub={route.sub} boardId={boardId} go={(sub) => go({ view: 'parts', sub })} openWorkbench={() => go({ view: 'workbench' })} />}

        {route.view === 'projects' && <Projects sub={route.sub} boardId={boardId} go={(sub) => go({ view: 'projects', sub })} openWorkbench={() => go({ view: 'workbench' })} />}

        {route.view === 'workbench' && <Studio defaultBoardId={boardId} sub={route.sub} onConsumedSub={consumeSub} />}

        {route.view === 'boards' && (
          <>
            {strip && <GuideStrip onOpen={() => setGuideOpen(true)} onClose={hideStrip} />}
            <div className="explore-grid">
              {boardPane(false)}
              <aside className="side">
                <PartsList board={board} selection={selection} onSelect={select} />
                <SpecList board={board} />
              </aside>
            </div>
            <BoardGuide board={board} onBuild={(ids) => buildWith(ids, 'Project idea')} />
          </>
        )}

        {route.view === 'learn' && (
          <Learn
            board={board}
            lessonId={route.sub}
            boardPane={boardPane(true)}
            onLesson={(id) => go({ view: 'learn', sub: id })}
            onSelect={select}
            onHighlight={(pins) => {
              setSelection(null);
              setLessonPins(pins);
            }}
            onBuild={buildWith}
          />
        )}


        {route.view === 'about' && <About section={route.sub} />}

        {route.view === 'account' && <AccountPage />}

        {route.view === 'compare' && (
          <Compare
            boardId={boardId}
            onExplore={(id) => {
              changeBoard(id);
              go({ view: 'boards' });
            }}
          />
        )}
        </Suspense>
        </ErrorBoundary>
      </main>

      <footer className="footer">
        <p>
          © 2026 Ampbo. Free to use; all rights reserved. Arduino® is a trademark of Arduino S.r.l. Ampbo is not affiliated with Arduino, Espressif or
          Raspberry Pi.
        </p>
        <nav className="footer-links" aria-label="About">
          <a href="#/about">About</a>
          <a href="#/about/claude">Use in Claude</a>
          <a href="#/about/privacy">Privacy</a>
          {hasLegalNotice() && <a href="#/about/imprint">Legal notice</a>}
        </nav>
      </footer>

      <GuideDialog open={guideOpen} onClose={() => setGuideOpen(false)} />
      <AccountDialog />
    </div>
  );
}
