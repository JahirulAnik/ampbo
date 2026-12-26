import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Home } from './ui/views/Home';
import { SearchBox } from './ui/SearchBox';
import { ideaProject } from './circuit/fromParts';
import { boards } from './data';
import { Stage } from './ui/Stage';
import { InfoCard } from './ui/InfoCard';
import { GuideDialog, GuideStrip } from './ui/HowTo';
import { BoardPicker, boardInShort } from './ui/BoardPicker';
import { PartsList } from './ui/PartsList';
import { BoardGuide } from './ui/BoardGuide';
import { useRoute, type View } from './ui/router';
import { AccountButton, AccountDialog } from './ui/Account';
import { startAccount } from './account/account';
import { openInWorkbench } from './account/guest';
import { hasLegalNotice } from './site';
import { getItem, setItem, useStorageProblem } from './storage';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { ThemeButton } from './ui/ThemeButton';
import { Icon } from './ui/icons';
import { startFolder } from './account/folder';
import type { Selection } from './ui/selection';

// Pages load when first opened, so the home page appears quickly.
const Studio = lazy(() => import('./ui/views/Studio').then((m) => ({ default: m.Studio })));
const Projects = lazy(() => import('./ui/views/Projects').then((m) => ({ default: m.Projects })));
const About = lazy(() => import('./ui/views/About').then((m) => ({ default: m.About })));
const Parts = lazy(() => import('./ui/views/Parts').then((m) => ({ default: m.Parts })));
const Learn = lazy(() => import('./ui/views/Learn').then((m) => ({ default: m.Learn })));
const Compare = lazy(() => import('./ui/views/Compare').then((m) => ({ default: m.Compare })));
const AccountPage = lazy(() => import('./ui/views/AccountPage').then((m) => ({ default: m.AccountPage })));

const STORAGE_KEY = 'board-explorer:v1';
const GUIDE_KEY = 'board-explorer:guide-hidden';

/** The board you looked at last. */
function lastBoard(): string {
  try {
    const { boardId } = JSON.parse(getItem(STORAGE_KEY) ?? '{}') as { boardId?: string };
    if (boards.some((b) => b.id === boardId)) return boardId!;
  } catch {
    // a broken entry: start with the Uno
  }
  return 'arduino-uno-r3';
}

const NAV: { view: View; label: string }[] = [
  { view: 'boards', label: 'Boards' },
  { view: 'parts', label: 'Parts' },
  { view: 'projects', label: 'Projects' },
  { view: 'workbench', label: 'Workbench' },
  { view: 'learn', label: 'Learn' },
  { view: 'compare', label: 'Compare' },
];

export function App() {
  const [route, go] = useRoute();
  const [boardId, setBoardId] = useState(lastBoard);
  const [selection, setSelection] = useState<Selection>(null);
  const [lessonPins, setLessonPins] = useState<string[]>([]);
  const [strip, setStrip] = useState(() => getItem(GUIDE_KEY) !== '1');
  const [guideOpen, setGuideOpen] = useState(false);
  /** The page links on a small screen. */
  const [menuOpen, setMenuOpen] = useState(false);
  const storageProblem = useStorageProblem();

  const board = boards.find((b) => b.id === boardId)!;
  useEffect(() => void setItem(STORAGE_KEY, JSON.stringify({ boardId })), [boardId]);

  // Logged in before, or coming back from a login link: load the account.
  useEffect(() => {
    startAccount();
    startFolder();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest?.('.topbar')) setMenuOpen(false);
    };
    window.addEventListener('keydown', close);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', close);
      window.removeEventListener('pointerdown', close);
    };
  }, [menuOpen]);

  // A new page starts with nothing selected or highlighted.
  useEffect(() => {
    setMenuOpen(false);
    setLessonPins([]);
    if (route.view !== 'boards') setSelection(null);
  }, [route.view]);

  const highlightPins = useMemo(() => new Set(lessonPins), [lessonPins]);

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
  const buildWith = (ids: string[], name: string) => openInWorkbench(ideaProject(board, ids, name), () => go({ view: 'workbench' }));

  const consumeSub = useCallback(() => {
    if (window.location.hash === '#/workbench') return;
    history.replaceState(null, '', '#/workbench');
    window.dispatchEvent(new HashChangeEvent('hashchange')); // the page knows it too, so the same link can be opened again
  }, []);

  const hideStrip = () => {
    setStrip(false);
    setItem(GUIDE_KEY, '1');
  };

  const stage = (compact: boolean) => <Stage board={board} selection={selection} highlightPins={highlightPins} onSelect={select} compact={compact} />;
  const card = <InfoCard board={board} selection={selection} onSelect={select} />;

  // The list and the card take turns beside the board: a keyboard user stays at that place.
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) side.current?.focus({ preventScroll: true });
  }, [selection]);

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/home" aria-label="Ampbo, start page">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
            <rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" />
            <rect className="brand-in" x="9" y="9" width="6" height="6" rx="1" />
            {[7, 12, 17].map((p) => (
              <g key={p} fill="currentColor">
                <rect x={p - 0.75} y="1" width="1.5" height="3" />
                <rect x={p - 0.75} y="20" width="1.5" height="3" />
                <rect x="1" y={p - 0.75} width="3" height="1.5" />
                <rect x="20" y={p - 0.75} width="3" height="1.5" />
              </g>
            ))}
          </svg>
          <span className="brand-name">Ampbo</span>
        </a>
        <nav className={`tabs${menuOpen ? ' open' : ''}`} aria-label="Pages" id="pages">
          {NAV.map((n) => (
            <a key={n.view} href={`#/${n.view}`} className={route.view === n.view ? 'on' : ''} aria-current={route.view === n.view ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
              {n.label}
            </a>
          ))}
          <a
            className="only-menu"
            href="#help"
            onClick={(e) => {
              e.preventDefault();
              setMenuOpen(false);
              setGuideOpen(true);
            }}
          >
            Help
          </a>
        </nav>
        <SearchBox />
        <div className="top-actions">
          <ThemeButton />
          <button className="help-btn" onClick={() => setGuideOpen(true)}>
            Help
          </button>
          <AccountButton />
          <button className="icon menu-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="Pages" aria-expanded={menuOpen} aria-controls="pages">
            <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
          </button>
        </div>
      </header>

      <main className={`page${route.view === 'workbench' ? ' wide' : route.view === 'home' ? ' home-page' : ''}`}>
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

        {route.view === 'parts' && <Parts sub={route.sub} boardId={boardId} openWorkbench={() => go({ view: 'workbench' })} />}

        {route.view === 'projects' && <Projects sub={route.sub} boardId={boardId} go={(sub) => go({ view: 'projects', sub })} openWorkbench={() => go({ view: 'workbench' })} />}

        {route.view === 'workbench' && <Studio defaultBoardId={boardId} sub={route.sub} onConsumedSub={consumeSub} />}

        {route.view === 'boards' && (
          <>
            <BoardPicker boardId={boardId} onChange={changeBoard} />
            <div className="view-head">
              <h1>
                {board.name} <span>{boardInShort(board)}</span>
              </h1>
              {strip && <GuideStrip onOpen={() => setGuideOpen(true)} onClose={hideStrip} />}
            </div>
            <div className="explore">
              {stage(false)}
              <aside ref={side} tabIndex={-1}>
                {selection ? card : <PartsList board={board} onSelect={select} />}
              </aside>
            </div>
            <BoardGuide board={board} onBuild={buildWith} />
          </>
        )}

        {route.view === 'learn' && (
          <Learn
            board={board}
            lessonId={route.sub}
            stage={stage(true)}
            card={card}
            onBoard={changeBoard}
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
          © 2026 Ampbo. Free to use, all rights reserved.
          <br />
          Arduino® is a trademark of Arduino S.r.l. Ampbo is not affiliated with Arduino, Espressif or Raspberry Pi.
        </p>
        <nav aria-label="About">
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
