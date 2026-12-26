import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { boards } from '../../data';
import { CATEGORIES, LIBRARY, compDef, defaultProps } from '../../circuit/library';
import { checkCircuit } from '../../circuit/checks';
import { StudioEngine } from '../../circuit/engine';
import { projectEeprom } from '../../circuit/eepromStore';
import { PROJECTS_CHANGED, encodeProject, flushProjects, isUntouchedStarter, loadProjects, problemText, readShared, sameRef, saveProjectsSoon, selectProject, selectedProject, type StudioProject, type TermRef } from '../../circuit/project';
import { getItem, setItem } from '../../storage';
import { getHost, whatChanged } from '../../host';
import { markDone, useProgress } from '../../progress';
import { readProjectFile, saveCodeToComputer, saveProjectToComputer, PROJECT_FILE_TYPES } from '../../circuit/files';
import { openAccount, useAccount } from '../../account/account';
import { forMembers, isGuest, withRoom } from '../../account/guest';
import { attachBoard, detachBoard, usePcLink } from '../../sim/pcLink';
import { PcLinkButton, PcLinkDialog, PcLinkLine } from '../bench/PcLink';
import { hasAnalog, TEMPLATES } from '../../circuit/templates';
import { switchBoard } from '../../circuit/switchBoard';
import { compileSketch } from '../../sim/compile';
import { simProfile, SimError } from '../../sim';
import { CodeEditor } from '../bench/CodeEditor';
import { SerialMonitor } from '../bench/SerialMonitor';
import { Sound } from '../bench/sound';
import { Icon, SeverityIcon } from '../icons';
import { ConfirmButton } from '../ConfirmButton';
import { autoBreadboard } from '../../circuit/autoBreadboard';
import { aiQuestion } from '../../circuit/describe';
import { AskAI } from '../studio/AskAI';
import { Canvas, clearOfBoard, fitView, freeWidth, removePart, rotatePart, snap, type StudioSelection, type View } from '../studio/Canvas';
import { PART_3D, spreadParts } from '../../circuit/arrange';
import { autoColor, freeSpot, nextId } from '../../circuit/place';
import { magnet, partsOn } from '../../circuit/breadboard';
import type { BenchEdit } from '../three/BenchParts';
import { Inspector } from '../studio/Inspector';
import { autoWirePart, canAutoWire } from '../../circuit/autowire';
import { Stage } from '../Stage';
import { simProfile as profileOf } from '../../sim';
import { PartPicture } from '../PartPicture';
import { ProjectPicture, useBuilt } from '../pictures';
import { MissionPanel, hasWire } from '../studio/MissionPanel';
import { LEVELS, MISSIONS, Observer, missionById, type Mission } from '../../circuit/missions';
import { newProject } from '../../circuit/project';

/** The starter projects: a blinking LED, and a button that lights an LED (Arduino Uno). A guest has room for one. */
export function beginnerProjects(): StudioProject[] {
  const led = TEMPLATES.find((t) => t.id === 'led')!.build(uno);
  const button = TEMPLATES.find((t) => t.id === 'button')!.build(uno);
  return [
    { ...led, starter: true, updated: led.created },
    { ...button, id: `${button.id}b`, created: led.created + 1, updated: led.created + 1, starter: true },
  ].slice(0, isGuest() ? 1 : 2);
}
/** Inside VS Code: the one project of the file. */
const hostProjects = () => {
  const host = getHost();
  return host && [host.project()];
};
/** The projects to open the Workbench with. A guest does not need starters next to their own project, and one starter is enough. */
function openingProjects(): StudioProject[] {
  const list = loadProjects();
  if (!list.length) return beginnerProjects();
  if (!isGuest()) return list;
  const own = list.filter((p) => !isUntouchedStarter(p));
  return own.length ? own : [list.find((p) => p.id === selectedProject()) ?? list[0]];
}
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

function CloseCard({ onClick, label = 'Close' }: { onClick: () => void; label?: string }) {
  return (
    <button className="icon small-btn card-close" onClick={onClick} aria-label={label} title={label}>
      <Icon name="close" />
    </button>
  );
}

const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;

/** A mission in the strip under the work area: a picture of what you build. */
function MissionCard({ mission: m, open, done, onClick }: { mission: Mission; open: boolean; done: boolean; onClick: () => void }) {
  const project = useBuilt(m.build, uno);
  return (
    <button className={`mission-card${open ? ' on' : ''}`} onClick={onClick} title={m.summary} aria-current={open || undefined}>
      <ProjectPicture project={project} board={uno} shape={1.5} />
      <span>
        <strong>{m.title}</strong>
        <span>
          {m.level}, {m.minutes} min
        </span>
      </span>
      <i className={`pad${done ? ' on' : ''}`} role="img" aria-label={done ? 'Done' : 'Not done yet'} />
    </button>
  );
}

/** Share links already imported in this page visit. */
const importedLinks = new Set<string>();

export function Studio({ defaultBoardId, sub, onConsumedSub }: { defaultBoardId: string; sub?: string; onConsumedSub: () => void }) {
  const shared = sub && !sub.startsWith('m-') && sub !== 'new' ? sub : undefined;
  const onConsumedShare = onConsumedSub;
  const host = getHost();
  const [projects, setProjects] = useState<StudioProject[]>(() => hostProjects() ?? openingProjects());
  const [currentId, setCurrentId] = useState<string>(selectedProject);
  const account = useAccount();
  const guest = !host && account.status === 'guest';
  const pcLink = usePcLink();
  const [linkOpen, setLinkOpen] = useState(false);
  const project = projects.find((p) => p.id === currentId) ?? projects[0];
  const board = boards.find((b) => b.id === project.boardId) ?? boards[0];

  const [selection, setSelection] = useState<StudioSelection>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const placingNow = useRef<string | null>(null);
  placingNow.current = placing;
  // the "Start building" card: closed for good once the user closes it
  const [showStart, setShowStart] = useState(() => getItem('board-explorer:hide-quickstart') !== '1');
  useEffect(() => {
    if (!showStart) setItem('board-explorer:hide-quickstart', '1');
  }, [showStart]);
  const [mode, setMode] = useState<'edit' | 'use'>('edit');
  const [showPalette, setShowPalette] = useState(() => getItem('board-explorer:hide-palette') !== '1');
  // the bottom panel: parts to add, or the missions
  const [dockTab, setDockTab] = useState<'parts' | 'missions'>(() => (['missions', 'lessons'].includes(getItem('board-explorer:dock-tab') ?? '') ? 'missions' : 'parts'));
  const missions = !host && dockTab === 'missions';
  useEffect(() => void setItem('board-explorer:dock-tab', dockTab), [dockTab]);
  useEffect(() => void setItem('board-explorer:hide-palette', showPalette ? '0' : '1'), [showPalette]);
  // Full screen: the Workbench covers the whole window (works everywhere), and also asks the browser
  // for real full screen when it allows it (some embedded browsers refuse).
  const [full, setFull] = useState(false);
  const studioRef = useRef<HTMLDivElement>(null);
  const toggleFull = () => setFull((f) => !f);
  useEffect(() => {
    document.body.classList.toggle('studio-is-full', full);
    if (full) {
      void Promise.resolve(document.documentElement.requestFullscreen?.()).catch(() => undefined);
    } else if (document.fullscreenElement) {
      void Promise.resolve(document.exitFullscreen()).catch(() => undefined);
    }
    return () => document.body.classList.remove('studio-is-full');
  }, [full]);
  useEffect(() => {
    // leaving real full screen with the browser's own key (Esc) also leaves ours
    const on = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === 'Escape' && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);
  const [view3d, setView3d] = useState(() => getItem('board-explorer:bench-3d') === '1');
  // refit the canvas when the work area changes size
  useEffect(() => {
    const t = setTimeout(() => setView(fitView(project, board, desk())), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPalette, full, view3d]);
  // and when the window changes size (rotating a tablet, resizing the browser)
  const refitLatest = useRef<() => void>(() => undefined);
  refitLatest.current = () => setView(fitView(project, board, desk()));
  useEffect(() => {
    let t = 0;
    const on = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => refitLatest.current(), 200);
    };
    window.addEventListener('resize', on);
    return () => {
      window.removeEventListener('resize', on);
      window.clearTimeout(t);
    };
  }, []);
  useEffect(() => void setItem('board-explorer:bench-3d', view3d ? '1' : '0'), [view3d]);
  // the part card opens when a part is clicked (not while it is dragged, or just after it is added)
  const [cardOpen, setCardOpen] = useState(false);
  // the small cards that float over the work area (the part card shows whenever a part or wire is selected)
  const [card, setCard] = useState<'steps' | 'checks' | 'help' | null>(() => (project.mission && !host ? 'steps' : null));
  // Two pages: Build (big work area, parts below it) and Code (big editor, live circuit beside it).
  const [page, setPage] = useState<'build' | 'code'>(() => (getItem('board-explorer:wb-page') === 'code' ? 'code' : 'build'));
  useEffect(() => void setItem('board-explorer:wb-page', page), [page]);
  const [palCat, setPalCat] = useState<string>('all');
  // 3D: does dragging the desk turn the view, or move (slide) it?
  const [pan3d, setPan3d] = useState(false);
  const doneMissions = useProgress().missions;
  const observer = useRef(new Observer());
  const [view, setView] = useState<View>({ x: 40, y: 40, k: 0.8 });
  const [running, setRunning] = useState(false);
  const [, setTick] = useState(0);
  const [runError, setRunError] = useState<{ line: number; message: string } | null>(null);
  const [compileErr, setCompileErr] = useState<{ line: number; message: string } | null>(null);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [menu, setMenu] = useState<'file' | 'projects' | 'new' | 'missions' | null>(null);
  // the menu closes with a click beside it, or with Esc
  const menuWrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuWrap.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 12_000);
    return () => clearTimeout(t);
  }, [toast]);
  const [search, setSearch] = useState('');
  const [serialFrom, setSerialFrom] = useState(0);
  const canvasWrap = useRef<HTMLDivElement>(null);
  /** The drawing of the 2D work area. */
  const desk = () => canvasWrap.current?.querySelector('.studio-canvas > svg') ?? null;
  // the circuit is drawn in a different-sized box on each page: fit it again
  useEffect(() => {
    const t = setTimeout(() => setView(fitView(project, board, desk())), 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  const sound = useRef(new Sound());
  const raf = useRef(0);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  // Save projects (debounced) and remember the open one.
  const latest = useRef(projects);
  latest.current = projects;
  useEffect(() => (host ? host.changed(projects[0]) : saveProjectsSoon(projects)), [host, projects]);
  // The last change is saved when leaving the page; a page that opens before that saves it by itself (see loadProjects).
  useEffect(() => () => flushProjects(), []);
  // Another browser tab saved, or projects came from the account: take them, keeping the newer copy of each, so nothing erases newer work.
  useEffect(() => {
    if (host) return;
    const on = (e: Event) => {
      if (e instanceof StorageEvent && (e.key !== 'board-explorer:projects' || !e.newValue)) return;
      const theirs = loadProjects();
      setProjects((mine) => {
        const byId = new Map(mine.map((p) => [p.id, p]));
        const merged = theirs.map((t) => {
          const m = byId.get(t.id);
          return m && (m.updated ?? 0) > (t.updated ?? 0) ? m : t;
        });
        // keep projects made here that the other tab has not seen yet (newer than its save)
        const fresh = mine.filter((m) => !theirs.some((t) => t.id === m.id) && (m.created ?? m.updated ?? 0) > Date.now() - 2000);
        const next = [...fresh, ...merged];
        return next.length ? next : beginnerProjects();
      });
      const open = e instanceof CustomEvent ? (e.detail as { open?: string } | null)?.open : undefined;
      if (open) setCurrentId(open);
    };
    window.addEventListener('storage', on);
    window.addEventListener(PROJECTS_CHANGED, on);
    return () => {
      window.removeEventListener('storage', on);
      window.removeEventListener(PROJECTS_CHANGED, on);
    };
  }, [host]);
  useEffect(() => {
    if (!host) selectProject(project.id);
  }, [host, project.id]);

  /** Puts a new project into the list, in place of the ones that go, and opens it. */
  const put = useCallback((p: StudioProject, gone: Set<string>) => {
    // recorded at once, so a second call before the next render (double click, dev mode) sees it
    latest.current = [p, ...latest.current.filter((x) => !gone.has(x.id))];
    setProjects((list) => [p, ...list.filter((x) => x.id !== p.id && !gone.has(x.id))]);
    setCurrentId(p.id);
  }, []);

  // Open a shared project from a link.
  useEffect(() => {
    if (!shared) importedLinks.clear(); // done: the same link can be opened again
    if (!shared || importedLinks.has(shared)) return;
    importedLinks.add(shared); // effects can run twice; import each link once
    void readShared(shared).then(({ project: p, problem }) => {
      if (p) {
        p.name = `${p.name} (shared)`;
        withRoom(p, latest.current, (gone) => {
          put(p, gone);
          setToast(isGuest() ? 'Opened the shared project. Log in if you want to keep it.' : 'Opened the shared project. It is saved in your projects.');
        });
      } else setToast(problemText(problem, 'That link'));
      onConsumedShare();
    });
  }, [shared, onConsumedShare, put]);

  // The engine runs the code and the circuit.
  const engine = useRef<StudioEngine | null>(null);
  if (!engine.current || engine.current.board !== board) {
    engine.current?.stop();
    engine.current = new StudioEngine(project, board);
  }
  const eng = engine.current;
  eng.project = project;

  // Undo / redo history per project. Quick successive changes (dragging a part) count as one step.
  const history = useRef(new Map<string, { past: StudioProject[]; future: StudioProject[]; last: number }>());
  const hist = (id: string) => {
    let h = history.current.get(id);
    if (!h) history.current.set(id, (h = { past: [], future: [], last: 0 }));
    return h;
  };
  const update = useCallback(
    (fn: (p: StudioProject) => StudioProject) => {
      setProjects((list) =>
        list.map((p) => {
          if (p.id !== project.id) return p;
          const next = fn(p);
          if (next === p) return p;
          const h = hist(p.id);
          const now = Date.now();
          if (now - h.last > 500) {
            h.past.push(p);
            if (h.past.length > 100) h.past.shift();
          }
          h.last = now;
          h.future = [];
          return { ...next, updated: now };
        }),
      );
    },
    [project.id],
  );
  // Parts are bigger in 3D: when it opens, parts that would lie on each other move apart (Undo puts them back).
  useEffect(() => {
    if (!view3d) return;
    const apart = spreadParts(project, board);
    if (apart === project) return;
    const h = hist(project.id);
    h.past.push(project);
    h.last = 0;
    h.future = [];
    setProjects((list) => list.map((p) => (p.id === project.id ? { ...p, parts: apart.parts } : p)));
    setToast('Some parts were too close together for 3D, so they moved apart a little. Press Undo to put them back.');
    // only when 3D opens or another project does, never while parts are being moved
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3d, project.id, board.id]);
  const undo = useCallback(() => {
    if (host) return host.undo();
    const h = hist(project.id);
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(project);
    h.last = 0;
    setProjects((list) => list.map((p) => (p.id === project.id ? prev : p)));
  }, [host, project]);
  const redo = useCallback(() => {
    if (host) return host.redo();
    const h = hist(project.id);
    const next = h.future.pop();
    if (!next) return;
    h.past.push(project);
    h.last = 0;
    setProjects((list) => list.map((p) => (p.id === project.id ? next : p)));
  }, [host, project]);
  useEffect(() => {
    if (host) return; // VS Code has these keys itself
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return; // text fields have their own undo
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [host, undo, redo]);

  // ---------- Editing in 3D: drag parts, click two terminals for a wire ----------
  const [wire3d, setWire3d] = useState<TermRef | null>(null);
  const [dragging3d, setDragging3d] = useState(false);
  const drag3d = useRef<{ id: string; ox: number; oy: number; attach: { id: string; x: number; y: number }[] } | null>(null);
  const terminal3d = (r: TermRef) => {
    if (!wire3d) {
      setWire3d(r);
      return;
    }
    if (sameRef(wire3d, r)) {
      setWire3d(null);
      return;
    }
    const a = wire3d;
    update((p) => {
      if (p.wires.some((w) => (sameRef(w.a, a) && sameRef(w.b, r)) || (sameRef(w.a, r) && sameRef(w.b, a)))) return p;
      return { ...p, wires: [...p.wires, { id: `w${Date.now().toString(36)}${p.wires.length}`, a, b: r, color: autoColor(p, board, a, r) }] };
    });
    setWire3d(null);
  };
  /** Adds a part at a canvas point (never on the board; a leg near a breadboard hole clicks into it) and selects it. */
  const addPartAt = (type: string, wx: number, wy: number) => {
    const def = compDef(type);
    const id = nextId(project, def.prefix);
    [wx, wy] = clearOfBoard(board, type, wx, wy);
    let x = snap(wx);
    let y = snap(wy);
    const m = magnet(project, { type, x, y, rot: 0 });
    if (m) {
      x += m.dx;
      y += m.dy;
    }
    update((p) => ({ ...p, parts: [...p.parts, { id, type, x, y, rot: 0, props: defaultProps(type) }] }));
    setPlacing(null);
    setSelection({ kind: 'part', id });
    setCardOpen(false);
  };
  /** After adding a part in 2D: if it is not fully on screen, zoom out to show everything. */
  const keepInView = (id: string) =>
    setTimeout(() => {
      const p = latest.current.find((x) => x.id === project.id);
      const part = p?.parts.find((q) => q.id === id);
      const el = desk();
      if (!p || !part || !el) return;
      const d = compDef(part.type);
      const W = freeWidth(el);
      const H = el.clientHeight;
      setView((v) => {
        const x0 = (part.x - d.w / 2) * v.k + v.x;
        const y0 = (part.y - d.h / 2) * v.k + v.y;
        const x1 = (part.x + d.w / 2) * v.k + v.x;
        const y1 = (part.y + d.h / 2) * v.k + v.y;
        return x0 > 8 && y0 > 50 && x1 < W - 8 && y1 < H - 8 ? v : fitView(p, board, el);
      });
    }, 60);
  // 3D: turns a screen point into a point on the desk (set by the 3D view)
  const picker3d = useRef<((cx: number, cy: number) => [number, number] | null) | null>(null);
  const setPicker3d = useCallback((fn: ((cx: number, cy: number) => [number, number] | null) | null) => {
    picker3d.current = fn;
  }, []);
  // choosing a part to place while in Use mode switches to Edit mode, where placing works
  useEffect(() => {
    if (view3d && placing && mode === 'use') setMode('edit');
  }, [view3d, placing, mode]);
  const edit3d: BenchEdit | null =
    mode === 'edit'
      ? {
          placing,
          onPlace: (x, y) => {
            // one click adds one part, even if two parts of the scene report it
            const type = placingNow.current;
            if (!type) return;
            placingNow.current = null;
            addPartAt(type, x, y);
          },
          selected: selection?.kind === 'part' ? selection.id : null,
          wireFrom: wire3d,
          onSelect: (id) => setSelection(id ? { kind: 'part', id } : null),
          // in 3D a click only selects: the toolbar above the part opens its card
          onClickPart: () => setCardOpen(false),
          onDetails: (id) => {
            setSelection({ kind: 'part', id });
            setCardOpen(true);
          },
          onRotate: (id) => update((p) => rotatePart(p, id)),
          onRemove: (id) => {
            update((p) => removePart(p, id));
            setSelection(null);
            setCardOpen(false);
            setToast(`Removed ${id}. Press Undo (Ctrl+Z) to bring it back.`);
          },
          canAutoWire,
          onAutoWire: (id) => autoWire(id),
          onTerminal: terminal3d,
          onDrag: (id, x, y, phase) => {
            if (phase === 'start') {
              const part = project.parts.find((q) => q.id === id);
              if (!part) return;
              const attach = part.type === 'breadboard' ? partsOn(project, id).map((pid) => project.parts.find((q) => q.id === pid)!).map((q) => ({ id: q.id, x: q.x, y: q.y })) : [];
              drag3d.current = { id, ox: part.x, oy: part.y, attach };
              setDragging3d(true);
              setSelection({ kind: 'part', id });
              setCardOpen(false);
              return;
            }
            if (phase === 'end') {
              drag3d.current = null;
              setDragging3d(false);
              return;
            }
            const d = drag3d.current;
            if (!d) return;
            update((p) => {
              const moving = p.parts.find((q) => q.id === id);
              if (!moving) return p;
              let nx = snap(x);
              let ny = snap(y);
              const m = magnet(p, { type: moving.type, x: nx, y: ny, rot: moving.rot });
              if (m) {
                nx += m.dx;
                ny += m.dy;
              }
              if (nx === moving.x && ny === moving.y) return p;
              const att = new Map(d.attach.map((a) => [a.id, a]));
              return {
                ...p,
                parts: p.parts.map((q) => {
                  if (q.id === id) return { ...q, x: nx, y: ny };
                  const a = att.get(q.id);
                  return a ? { ...q, x: a.x + (nx - d.ox), y: a.y + (ny - d.oy) } : q;
                }),
              };
            });
          },
        }
      : null;
  // In 3D: Delete removes the selected part, R turns it, Esc cancels a wire.
  useEffect(() => {
    if (!view3d) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return;
      if (e.key === 'Escape') {
        setWire3d(null);
        setSelection(null);
        setPlacing(null);
      }
      if (e.ctrlKey || e.metaKey || e.altKey || selection?.kind !== 'part') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        update((p) => removePart(p, selection.id));
        setSelection(null);
      }
      if (e.key === 'r' || e.key === 'R') update((p) => rotatePart(p, selection.id));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view3d, selection, update]);
  useEffect(() => setWire3d(null), [mode, view3d, project.id]);
  const termName = (r: TermRef) => ('pin' in r ? `pin ${r.pin}` : (() => {
    const part = project.parts.find((q) => q.id === r.part);
    if (part?.type === 'breadboard') return `${r.part} hole ${r.term}`;
    return `${r.part} ${(part && compDef(part.type).terminals.find((t) => t.id === r.term)?.label) ?? r.term}`;
  })());

  // Re-solve when the circuit changes (when not running; the run loop solves every frame).
  useEffect(() => {
    if (!running) {
      eng.result = eng.solve();
      setTick((t) => t + 1);
    }
  }, [project, eng, running]);

  // Live compile check of the code.
  useEffect(() => {
    if (board.language === 'python') return;
    const t = setTimeout(() => {
      try {
        compileSketch(project.code, simProfile(board));
        setCompileErr(null);
      } catch (e) {
        setCompileErr(e instanceof SimError ? { line: e.line, message: e.message } : { line: 0, message: String(e) });
      }
    }, 350);
    return () => clearTimeout(t);
  }, [project.code, board]);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    detachBoard();
    sound.current.stopAll();
    eng.stop();
    setRunning(false);
    setMode('edit');
    setTick((t) => t + 1);
  }, [eng]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => {
    stop();
    setSelection(null);
    setSerialFrom(0);
    // show the whole board and every part when a project opens
    const t = setTimeout(() => setView(fitView(project, board, desk())), 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);

  useEffect(() => {
    sound.current.muted = muted;
    if (muted) sound.current.stopAll();
  }, [muted]);

  const run = () => {
    setRunError(null);
    eng.eepromStore = projectEeprom(project);
    const err = eng.start(project.code);
    if (err) {
      setRunError(err);
      setPage('code');
      return;
    }
    setRunning(true);
    setMode('use');
    setSerialFrom(0);
    if (eng.sim) attachBoard(eng.sim.rt);
    observer.current.reset();
    let last = performance.now();
    let lastPaint = 0;
    const frame = (t: number) => {
      const dt = Math.min(100, t - last);
      last = t;
      eng.step(dt * speedRef.current);
      {
        const ang: Record<string, number | undefined> = {};
        let oledText = '';
        for (const part of eng.project.parts) {
          if (part.type === 'servo') ang[part.id] = eng.servoAngle(part.id);
          if (part.type === 'oled') oledText = (eng.oledScreen(part.id) ?? []).map((o) => (o.k === 'text' ? o.text : '')).join(' ');
        }
        observer.current.frame(eng.project, eng.result, { builtin: eng.builtinLevel(), serial: eng.sim?.rt.serialOut ?? '', angles: ang, pressed: eng.pressed, oledText });
      }
      for (const part of eng.project.parts) {
        if (part.type !== 'buzzer' && part.type !== 'buzzmod') continue;
        const on = eng.result.parts[part.id]?.on;
        sound.current.set(part.id, on ? eng.buzzerTone(part.id) || 2300 : 0);
      }
      if (t - lastPaint > 45) {
        lastPaint = t;
        setTick((x) => x + 1);
      }
      if (eng.sim?.status === 'running') raf.current = requestAnimationFrame(frame);
      else {
        detachBoard();
        setTick((x) => x + 1);
        if (eng.sim?.error) setRunError(eng.sim.error);
        sound.current.stopAll();
      }
    };
    raf.current = requestAnimationFrame(frame);
  };

  // The file changed outside the Workbench (Claude, ChatGPT, a text editor): show it at once. Code that was running starts again.
  const again = useRef(false);
  const runningNow = useRef(running);
  runningNow.current = running;
  useEffect(
    () =>
      host?.onFile((p, by) => {
        const before = latest.current[0];
        if (runningNow.current && (p.code !== before.code || p.boardId !== before.boardId || p.parts.length !== before.parts.length || p.wires.length !== before.wires.length)) again.current = true;
        latest.current = [p];
        setProjects([p]);
        const news = by === 'file' ? whatChanged(before, p) : '';
        setToast(news ? `The file changed: ${news}. Press Undo to go back.` : null);
        if (p.boardId !== before.boardId || p.parts.some((x) => !before.parts.some((q) => q.id === x.id))) setTimeout(() => refitLatest.current(), 80);
      }),
    [host],
  );
  useEffect(() => {
    if (!again.current) return;
    again.current = false;
    stop();
    try {
      if (board.language !== 'python') compileSketch(project.code, simProfile(board));
    } catch {
      return; // not finished yet: the message under the code says what is wrong
    }
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  // A quick click lasts until the running code has seen it (the engine keeps it down for a moment of sketch time).
  const press = (id: string, down: boolean) => {
    if (down) eng.press(id);
    else eng.release(id);
    if (!running) {
      eng.result = eng.solve();
      setTick((t) => t + 1);
    }
  };
  // Release buttons when the pointer is lifted anywhere.
  useEffect(() => {
    const up = () => {
      if (eng.pressed.size) {
        eng.releaseAll();
        if (!running) eng.result = eng.solve();
        setTick((t) => t + 1);
      }
    };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, [eng, running]);

  const findings = useMemo(() => checkCircuit(project, board, eng.result, eng.burnt, running), [project, board, eng.result, eng.burnt, running]);
  const problems = findings.filter((f) => f.severity !== 'info').length;
  const angles: Record<string, number | undefined> = {};
  const oleds: Record<string, ReturnType<typeof eng.oledScreen>> = {};
  const lcds: Record<string, ReturnType<typeof eng.lcdScreen>> = {};
  const pixels: Record<string, ReturnType<typeof eng.pixelColors>> = {};
  const bytes: Record<string, number[] | null> = {};
  for (const p of project.parts) {
    if (p.type === 'servo') angles[p.id] = eng.servoAngle(p.id);
    if (p.type === 'stepper') angles[p.id] = eng.stepperAngle(p.id);
    if (p.type === 'tm1637' || p.type === 'max7219') bytes[p.id] = eng.displayBytes(p.id);
    if (p.type === 'oled') oleds[p.id] = eng.oledScreen(p.id);
    if (p.type === 'lcd1602') lcds[p.id] = eng.lcdScreen(p.id);
    if (p.type === 'neopixel') pixels[p.id] = eng.pixelColors(p.id);
  }

  /** The project has something to click while it runs (buttons, switches, a keypad…). */
  const clickable = project.parts.some(
    (p) => ['button', 'btnmod', 'joystick', 'touch', 'encoder', 'keypad'].includes(p.type) || compDef(p.type).props.some((pd) => pd.live && pd.kind === 'choice' && pd.choices?.length === 2),
  );
  /** Pin levels and the built-in LED for the 3D board while running. */
  const live3d = () => {
    const pins: Record<string, number> = {};
    for (const [id, r] of Object.entries(eng.result.pins)) {
      const pin = board.pins.find((p) => p.id === id);
      if (pin && !pin.functions.includes('power') && r.v > board.logicVoltage / 2) pins[id] = 1;
    }
    const b = profileOf(board).builtin;
    return { pins, leds: b ? { [b.component]: eng.builtinLevel() ?? 0 } : {} };
  };

  // ---------- missions ----------
  const mission = host ? undefined : missionById(project.mission);
  const reference = useMemo(() => (mission && board.language !== 'python' ? mission.build(board) : null), [mission, board]);
  const achieved = Boolean(mission && eng.sim && mission.done(observer.current.o, project));
  useEffect(() => {
    if (mission && achieved) markDone('missions', mission.id);
  }, [achieved, mission]);

  /** Opens the mission's project, creating it (empty bench, starter code) the first time. */
  const startMission = useCallback(
    (m: Mission) => {
      setMenu(null);
      const existing = latest.current.find((p) => p.mission === m.id);
      const usable = board.language !== 'python' && (!m.available || m.available(board));
      const b = existing ? boards.find((x) => x.id === existing.boardId)! : boards.find((x) => x.id === (usable ? board.id : 'arduino-uno-r3'))!;
      const show = () => {
        setCard('steps');
        setTimeout(() => setView(fitView(m.build(b), b, desk())), 60);
      };
      if (existing) {
        setCurrentId(existing.id);
        return show();
      }
      const p: StudioProject = { ...newProject(b.id, m.title), mission: m.id, description: m.summary, code: m.build(b).code };
      withRoom(p, latest.current, (gone) => {
        put(p, gone);
        show();
      });
    },
    [board, put],
  );
  // "Build your own idea" (#/workbench/new): a fresh project with only the board, never the last one you had open.
  const startedNew = useRef(false);
  useEffect(() => {
    if (sub !== 'new') {
      startedNew.current = false;
      return;
    }
    if (startedNew.current) return; // effects can run twice
    startedNew.current = true;
    const cur = latest.current.find((p) => p.id === currentId);
    const emptyAlready = cur && !cur.mission && !cur.parts.length && !cur.wires.length && cur.code === newProject(cur.boardId).code;
    if (!emptyAlready) {
      const b = boards.find((x) => x.id === defaultBoardId && x.language !== 'python') ?? boards.find((x) => x.id === 'arduino-uno-r3')!;
      const p = newProject(b.id, 'My project');
      withRoom(p, latest.current, (gone) => put(p, gone));
    }
    onConsumedSub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sub]);

  // A link like #/workbench/m-blink-builtin opens that mission.
  useEffect(() => {
    if (!sub?.startsWith('m-')) return;
    const m = missionById(sub.slice(2));
    if (m) startMission(m);
    onConsumedSub();
  }, [sub, startMission, onConsumedSub]);

  // ---------- project actions ----------
  const addProject = (p: StudioProject, done?: () => void) => {
    setMenu(null);
    withRoom(p, latest.current, (gone) => {
      stop();
      put(p, gone);
      setTimeout(() => setView(fitView(p, boards.find((b) => b.id === p.boardId)!, desk())), 50);
      done?.();
    });
  };
  const changeBoard = (id: string) => {
    const nb = boards.find((b) => b.id === id)!;
    const r = switchBoard(project, board, nb);
    stop();
    update(() => r.project);
    setTimeout(() => setView(fitView(r.project, nb, desk())), 60);
    const parts = [
      `Moved to the ${nb.name}.`,
      r.moved.length ? `Wires moved to matching pins: ${r.moved.join(', ')} (the code was updated too).` : 'Every wire kept its pin.',
      r.dropped.length ? `No matching pin for ${r.dropped.join(', ')}: those wires were removed.` : '',
      'Press Ctrl+Z to undo.',
    ];
    setToast(parts.filter(Boolean).join(' '));
  };
  const exportFile = () =>
    forMembers('file', () => {
      setMenu(null); // the open menu would cover the message
      void saveProjectToComputer(project).then((r) => r !== 'cancelled' && setToast(r === 'saved' ? `Saved “${project.name}” on your computer.` : `Downloaded “${project.name}”. Find it in your Downloads folder.`));
    });
  const exportCode = () => forMembers('file', () => void saveCodeToComputer(project, board));
  const importFile = (file: File) => {
    setMenu(null);
    void readProjectFile(file).then(({ project: p, problem }) => {
      if (!p) return setToast(problemText(problem, 'That file'));
      addProject(p, () => setToast(`Opened “${p.name}” from your computer.`));
    });
  };
  const share = async () => {
    setMenu(null);
    const code = await encodeProject(project);
    const url = `${location.origin}${location.pathname}#/studio/${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setToast('Share link copied. Anyone who opens it gets their own copy of this project.');
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  const selPart = selection?.kind === 'part' ? project.parts.find((p) => p.id === selection.id) : undefined;
  // the card of a part opens on the side where it covers neither the part nor another card
  const [cardLeft, setCardLeft] = useState(false);
  useLayoutEffect(() => {
    if (!cardOpen || !selPart) return;
    const right = (selPart.x + compDef(selPart.type).w / 2) * view.k + view.x;
    setCardLeft(card !== null || (!view3d && right > (canvasWrap.current?.clientWidth ?? 0) - 370));
    // only when it opens: it stays there while the part is moved
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardOpen, selPart?.id, card, view3d]);
  const lib = LIBRARY.filter((d) => !search || `${d.name} ${d.category} ${d.description}`.toLowerCase().includes(search.toLowerCase()));
  const editorError = runError ?? compileErr;
  // "Ask AI": the question plus a full description of the project, as the user will paste it
  const [askOpen, setAskOpen] = useState(false);
  const buildAsk = useCallback(
    (question: string, includeCode: boolean) =>
      aiQuestion(project, board, question, {
        result: eng.result,
        running,
        findings,
        serial: (eng.sim?.rt.serialOut ?? '').slice(serialFrom),
        error: editorError,
        burnt: eng.burnt,
        includeCode,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, board, findings, running, editorError, serialFrom],
  );
  const notes = eng.sim?.rt.notes ?? [];

  const canvas2d = (
          <Canvas
            project={project}
            board={board}
            result={eng.result}
            pressed={eng.pressed}
            burnt={eng.burnt}
            angles={angles}
            oleds={oleds}
            lcds={lcds}
            pixels={pixels}
            bytes={bytes}
            builtin={eng.builtinLevel()}
            running={running}
            mode={mode}
            placing={placing}
            selection={selection}
            view={view}
            onView={setView}
            onSelect={(s) => {
              setSelection(s);
              setCardOpen(s?.kind === 'wire');
            }}
            onOpenPart={() => setCardOpen(true)}
            onProject={update}
            onPlaced={(id) => {
              setPlacing(null);
              if (id) {
                setSelection({ kind: 'part', id });
                setCardOpen(false);
                keepInView(id);
              }
            }}
            onPress={press}
          />
  );

  const missionCard = mission && reference ? (
    <MissionPanel
      mission={mission}
      project={project}
      board={board}
      reference={reference}
      codeOk={!compileErr}
      achieved={achieved}
      running={running}
      next={MISSIONS[MISSIONS.indexOf(mission) + 1]}
      onAddPart={(id) =>
        update((p) => {
          const rp = reference.parts.find((x) => x.id === id)!;
          const taken = p.parts.some((x) => x.id === id);
          return { ...p, parts: [...p.parts, { ...rp, id: taken ? nextId(p, compDef(rp.type).prefix) : id }] };
        })
      }
      onWireAll={() =>
        update((p) => ({
          ...p,
          wires: [...p.wires, ...reference.wires.filter((w) => !hasWire(p, board, w) && [w.a, w.b].every((r) => 'pin' in r || p.parts.some((x) => x.id === r.part)))],
        }))
      }
      onSetupAll={() => {
        stop();
        update((p) => ({ ...p, parts: reference.parts, wires: reference.wires, code: reference.code }));
        setTimeout(() => setView(fitView(reference, board, desk())), 60);
      }}
      onResetCode={() => update((p) => ({ ...p, code: reference.code }))}
      onRun={run}
      onNext={() => {
        stop();
        startMission(MISSIONS[MISSIONS.indexOf(mission) + 1]);
      }}
    />
  ) : null;
  const partCard = (
    <Inspector
      project={project}
      board={board}
      result={eng.result}
      selection={selection}
      burnt={eng.burnt}
      angle={selPart ? angles[selPart.id] : undefined}
      onProp={(id, key, value) => update((p) => ({ ...p, parts: p.parts.map((x) => (x.id === id ? { ...x, props: { ...x.props, [key]: value } } : x)) }))}
      onRotate={(id) => update((p) => rotatePart(p, id))}
      onDelete={() => {
        if (selection?.kind === 'part') update((p) => removePart(p, selection.id));
        else if (selection?.kind === 'wire') update((p) => ({ ...p, wires: p.wires.filter((w) => w.id !== selection.id) }));
        setSelection(null);
      }}
      onDuplicate={(id) =>
        update((p) => {
          const src = p.parts.find((x) => x.id === id)!;
          return { ...p, parts: [...p.parts, { ...src, id: nextId(p, compDef(src.type).prefix), x: src.x + 40, y: src.y + 40 }] };
        })
      }
      onWireColor={(id, color) => update((p) => ({ ...p, wires: p.wires.map((w) => (w.id === id ? { ...w, color } : w)) }))}
      canAutoWire={canAutoWire}
      onAutoWire={(id) => autoWire(id)}
    />
  );
  /** "Wire it for me": connects a part's pins to free board pins. */
  function autoWire(id: string) {
    const r = autoWirePart(project, board, id);
    update(() => r.project);
    setToast(
      r.made.length
        ? `Wired ${id}: ${r.made.join(', ')}.${r.left.length ? ` Connect ${r.left.join(', ')} yourself.` : ''}`
        : r.left.length
          ? `No free pin for ${r.left.join(', ')}: connect it yourself.`
          : `${id} is already wired.`,
    );
  }
  const putOnBreadboard = () => {
    const r = autoBreadboard(project, board);
    if (!r.placed.length) {
      setToast(r.beside.length ? `Nothing to move: ${r.beside.join('; ')}.` : 'Everything that fits is already on the breadboard.');
      return;
    }
    update(() => r.project);
    setToast(
      `${r.addedBoard ? 'Added a breadboard and put' : 'Put'} ${r.placed.length} part${r.placed.length > 1 ? 's' : ''} on it, with ground and power along the side rails.` +
        (r.beside.length ? ` Beside it: ${r.beside.join('; ')}.` : '') +
        ' Press Undo to go back.',
    );
    setTimeout(() => setView(fitView(r.project, board, desk())), 60);
  };
  const pickPart = (type: string) => {
    if (running) stop();
    if (view3d) {
      // in 3D a click puts the part straight onto a free spot of the desk (drag it for a particular spot)
      setPlacing(null);
      if (mode === 'use') setMode('edit');
      const [x, y] = freeSpot(project, board, type, PART_3D);
      addPartAt(type, x, y);
      return;
    }
    setPlacing(placing === type ? null : type);
  };
  const shownParts = lib.filter((d) => palCat === 'all' || d.category === palCat);
  const missionCount = `${MISSIONS.filter((m) => doneMissions.includes(m.id)).length}/${MISSIONS.length}`;
  const dockTabs = host ? (
    <strong className="dock-title">Add parts</strong>
  ) : (
    <div className="seg" role="tablist" aria-label="Bottom panel">
      <button role="tab" aria-selected={dockTab === 'parts'} className={dockTab === 'parts' ? 'on' : ''} onClick={() => setDockTab('parts')}>
        Add parts
      </button>
      <button role="tab" aria-selected={dockTab === 'missions'} className={dockTab === 'missions' ? 'on' : ''} onClick={() => setDockTab('missions')}>
        Missions
      </button>
    </div>
  );

  const hideDock = (
    <button className="quiet small-btn hide-dock" onClick={() => setShowPalette(false)} title="More room for the work area">
      Hide
    </button>
  );

  return (
    <div className={`studio${full ? ' full' : ''}`} ref={studioRef}>
      <div className="studio-bar">
        <div className="menu-wrap" ref={menuWrap}>
          <button className="proj-btn" onClick={() => setMenu(menu ? null : 'file')} aria-expanded={menu !== null} title="Your project: rename it, open another, start a new one, share it">
            <Icon name="menu" />
            <span className="proj-title">{project.name || 'Untitled'}</span>
            <Icon name="down" size={16} />
          </button>
          {menu === 'file' && (
            <div className="menu" role="menu">
              <label className="prop-row col">
                <span>Project name</span>
                <input value={project.name} onChange={(e) => update((p) => ({ ...p, name: e.target.value }))} />
              </label>
              {!host && (
                <div className="menu-list">
                  <button className="tmpl sub" onClick={() => setMenu('new')}>
                    <strong>New project</strong>
                    <Icon name="right" size={16} />
                    <span>Blank, from a template or from an example</span>
                  </button>
                  {(!guest || projects.length > 1) && (
                    <button className="tmpl sub" onClick={() => setMenu('projects')}>
                      <strong>My projects</strong>
                      <Icon name="right" size={16} />
                      <span>Open or delete one of {projects.length}</span>
                    </button>
                  )}
                  <button className="tmpl sub" onClick={() => setMenu('missions')}>
                    <strong>Missions</strong>
                    <Icon name="right" size={16} />
                    <span>Small projects that guide you step by step</span>
                  </button>
                </div>
              )}
              <label className="prop-row col">
                <span>Notes: what it does, how to use it</span>
                <textarea rows={3} value={project.description} onChange={(e) => update((p) => ({ ...p, description: e.target.value }))} />
              </label>
              {!host && (
                <div className="row-gap">
                  <button className="small-btn" onClick={() => forMembers('share', () => void share())} title={guest ? 'Log in to share your project' : 'Copy a link that opens a copy of this project'}>
                    Copy share link
                  </button>
                  <button className="small-btn" onClick={exportFile} title={guest ? 'Log in to save it on your computer' : 'Save this project as a .ampbo file'}>
                    Save to computer
                  </button>
                  <button className="small-btn" onClick={exportCode} title={guest ? 'Log in to save the code as a file' : 'Save the code as a file for the Arduino IDE'}>
                    Save the code file
                  </button>
                  <label className="btn small-btn">
                    Open from computer
                    <input
                      type="file"
                      accept={PROJECT_FILE_TYPES}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) importFile(f);
                      }}
                      hidden
                    />
                  </label>
                  {!guest && (
                    <button className="small-btn" onClick={() => addProject({ ...project, id: `p${Date.now().toString(36)}`, name: `${project.name} (copy)`, created: Date.now() })}>
                      Duplicate
                    </button>
                  )}
                </div>
              )}
              <p className="muted small">
                {count(project.parts.length, 'part')} and {count(project.wires.length, 'wire')},{' '}
                {host ? (
                  'saved in this file'
                ) : account.status === 'in' ? (
                  'saved in your account'
                ) : account.status === 'off' ? (
                  'saved in this browser'
                ) : (
                  <>
                    only in this browser.{' '}
                    <button className="link" onClick={openAccount}>
                      Log in
                    </button>{' '}
                    to keep it in your account.
                  </>
                )}
              </p>
            </div>
          )}
          {menu === 'missions' && (
            <div className="menu" role="menu">
              {LEVELS.map((lvl) => (
                <div key={lvl} className="menu-list">
                  <p className="menu-title">{lvl}</p>
                  {MISSIONS.filter((m) => m.level === lvl).map((m) => (
                    <button key={m.id} className={`tmpl padded${project.mission === m.id ? ' on' : ''}`} onClick={() => startMission(m)}>
                      <i className={`pad${doneMissions.includes(m.id) ? ' on' : ''}`} role="img" aria-label={doneMissions.includes(m.id) ? 'Done' : 'Not done yet'} />
                      <strong>{m.title}</strong>
                      <span>{m.summary}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
          {menu === 'projects' && (
            <div className="menu" role="menu">
              {projects.map((p) => (
                <div key={p.id} className={`menu-item${p.id === project.id ? ' on' : ''}`}>
                  <button className="tmpl" onClick={() => { setCurrentId(p.id); setMenu(null); }}>
                    <strong>{p.name}</strong>
                    <span>
                      {boards.find((b) => b.id === p.boardId)?.name}, {count(p.parts.length, 'part')}
                    </span>
                  </button>
                  <ConfirmButton
                    className="icon small-btn"
                    label={`Delete ${p.name}`}
                    yesText="Delete"
                    onConfirm={() => {
                      setProjects((list) => {
                        const left = list.filter((x) => x.id !== p.id);
                        // never leave the Workbench with no project: start a blank one on the same board
                        return left.length ? left : [newProject(p.boardId)];
                      });
                      setToast(`Deleted “${p.name}”.`);
                    }}
                  >
                    <Icon name="trash" />
                  </ConfirmButton>
                </div>
              ))}
            </div>
          )}
          {menu === 'new' && (
            <div className="menu" role="menu">
              <a className="tmpl" href="#/projects">
                <strong>Start from an example</strong>
                <span>See how each one works, then make your own copy</span>
              </a>
              <div className="menu-list">
                <p className="menu-title">Templates for the {board.name}</p>
                {TEMPLATES.filter((t) => t.id !== 'night' || hasAnalog(board)).map((t) => (
                  <button key={t.id} className="tmpl" onClick={() => addProject(t.build(board))}>
                    <strong>{t.name}</strong>
                    <span>{t.summary}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="seg" role="tablist" aria-label="Workbench page">
          <button role="tab" aria-selected={page === 'build'} className={page === 'build' ? 'on' : ''} onClick={() => setPage('build')} title="Build the circuit: add parts and wires">
            Build
          </button>
          <button role="tab" aria-selected={page === 'code'} className={page === 'code' ? 'on' : ''} onClick={() => setPage('code')} title={compileErr ? 'There is a mistake in the code' : 'Write the code that runs on the board'}>
            Code
            {compileErr && <Icon name="problem" size={16} />}
          </button>
        </div>
        {host ? (
          <div className="chat-switch" role="group" aria-label="Chat beside the Workbench">
            <button onClick={() => host.chat('claude')} title="Open Claude beside your circuit. It can change your project, and you see it at once.">
              <Icon name="ask" />
              Claude
            </button>
            <button onClick={() => host.chat('chatgpt')} title="Open ChatGPT (Codex) beside your circuit. It can change your project, and you see it at once.">
              ChatGPT
            </button>
          </div>
        ) : (
          <button onClick={() => setAskOpen(true)} title="Get help from Claude or ChatGPT with your own account">
            <Icon name="ask" />
            Ask AI
          </button>
        )}
        {!host && (
          <button
            className="missions-btn"
            onClick={() => {
              setShowPalette(true);
              setDockTab('missions');
            }}
            title="Small projects that guide you step by step and check themselves"
          >
            <Icon name="lessons" />
            Missions <span className="muted">{missionCount}</span>
          </button>
        )}
        <span className="spacer" />
        <select className="board-pick" value={board.id} onChange={(e) => changeBoard(e.target.value)} aria-label="Board" title="The board in your project">
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <button className="icon" onClick={undo} disabled={!host && !hist(project.id).past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
          <Icon name="undo" />
        </button>
        <button className="icon" onClick={redo} disabled={!host && !hist(project.id).future.length} title="Redo (Ctrl+Y)" aria-label="Redo">
          <Icon name="redo" />
        </button>
        <button className="icon" onClick={() => setMuted(!muted)} aria-label={muted ? 'Sound off' : 'Sound on'} title={muted ? 'Turn sound on' : 'Turn sound off'}>
          <Icon name={muted ? 'mute' : 'sound'} />
        </button>
        {!host && <PcLinkButton onClick={() => setLinkOpen(true)} />}
        <select className="speed-pick" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Speed" title="Simulation speed">
          <option value={0.25}>¼×</option>
          <option value={1}>1×</option>
          <option value={4}>4×</option>
        </select>
        {running ? (
          <button className="stop" onClick={stop}>
            <Icon name="stop" size={16} />
            Stop
          </button>
        ) : (
          <button className="run primary" onClick={run} disabled={Boolean(compileErr) || board.language === 'python'} title={board.language === 'python' ? 'The simulator runs Arduino code' : compileErr ? 'Fix the code error first (Code page)' : 'Power the board and run the code'}>
            <Icon name="run" size={16} />
            Run
          </button>
        )}
      </div>
      {askOpen && <AskAI build={buildAsk} onClose={() => setAskOpen(false)} />}
      <PcLinkDialog open={linkOpen} onClose={() => setLinkOpen(false)} running={running} code={project.code} />
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button className="icon small-btn" onClick={() => setToast(null)} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
      )}

      {page === 'build' ? (
      <div className="studio-grid">
        <div className="canvas-wrap" ref={canvasWrap}>
          <div className="seg view-toggle" role="group" aria-label="View">
            <button className={!view3d ? 'on' : ''} onClick={() => setView3d(false)} title="Flat view: place parts and draw wires">2D</button>
            <button className={view3d ? 'on' : ''} onClick={() => setView3d(true)} title="See and build your project on a 3D desk">3D</button>
          </div>
          {view3d ? (
            <div
              className="bench3d"
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('text/x-part')) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                }
              }}
              onDrop={(e) => {
                const type = e.dataTransfer.getData('text/x-part');
                if (!type) return;
                e.preventDefault();
                const at = picker3d.current?.(e.clientX, e.clientY);
                if (!at) {
                  setToast('Drop the part on the desk or on a breadboard.');
                  return;
                }
                if (running) stop();
                addPartAt(type, at[0], at[1]);
              }}
            >
              <Stage
                board={board}
                selection={wire3d && 'pin' in wire3d ? { kind: 'pin', id: wire3d.pin } : null}
                highlightPins={new Set()}
                onSelect={(s) => {
                  if (mode === 'edit' && !placing && s?.kind === 'pin') terminal3d({ pin: s.id });
                }}
                compact
                bench={{ project, result: eng.result, pressed: eng.pressed, burnt: eng.burnt, angles, oleds, lcds, pixels, bytes, onPress: press, edit: edit3d, dragging: dragging3d, setPicker: setPicker3d }}
                live={running ? live3d() : null}
                panMode={pan3d}
                tools={
                  <div className="drag-does">
                    <span className="muted small">Drag to</span>
                    <div className="seg" role="group" aria-label="Dragging the desk">
                      <button className={!pan3d ? 'on' : ''} aria-pressed={!pan3d} onClick={() => setPan3d(false)} title="Drag the desk to turn the view">
                        Turn
                      </button>
                      <button className={pan3d ? 'on' : ''} aria-pressed={pan3d} onClick={() => setPan3d(true)} title="Drag the desk to move the whole project around (Shift + drag works too)">
                        Move
                      </button>
                    </div>
                  </div>
                }
              />
              <p className={`work-hint${wire3d || placing ? ' now' : ''}`}>
                {placing
                  ? `Click on the desk or a breadboard to put the ${compDef(placing).name} there. Esc cancels.`
                  : wire3d
                    ? `Wire from ${termName(wire3d)}: click a pin, leg or breadboard hole to connect it. Esc cancels.`
                    : mode === 'edit'
                      ? 'Click a part to turn, wire or remove it. Click a pin, then another, to add a wire.'
                      : 'Press Stop to change the circuit.'}
              </p>
            </div>
          ) : (
            canvas2d
          )}
          <div className="float-tools">
            {problems > 0 && (
              <button className={`problems${card === 'checks' ? ' on' : ''}`} aria-expanded={card === 'checks'} onClick={() => setCard(card === 'checks' ? null : 'checks')} title="Problems found in the circuit">
                <Icon name="warning" />
                {count(problems, 'problem')}
              </button>
            )}
            {missionCard && (
              <button aria-expanded={card === 'steps'} onClick={() => setCard(card === 'steps' ? null : 'steps')}>
                Steps
              </button>
            )}
            <button aria-expanded={card === 'help'} onClick={() => setCard(card === 'help' ? null : 'help')}>
              <Icon name="help" />
              Help
            </button>
            {!host && (
              <button className="square" onClick={toggleFull} title={full ? 'Exit full screen' : 'Use the whole screen'} aria-label={full ? 'Exit full screen' : 'Full screen'}>
                <Icon name={full ? 'close' : 'full'} />
              </button>
            )}
          </div>
          {view3d && selPart && !cardOpen && !running && (() => {
            // 3D: a small card about the selected part (its toolbar on the desk has the actions)
            const d = compDef(selPart.type);
            const open = eng.unconnected().filter((u) => u.part === selPart.id).length;
            const total = d.terminals.length;
            return (
              <div className="float-card part-info" role="note" aria-label={`About ${selPart.id}`}>
                <CloseCard onClick={() => setSelection(null)} />
                <h3>
                  {selPart.id} <span className="muted">{d.name}</span>
                </h3>
                <p>{d.description}</p>
                {selPart.type !== 'breadboard' && (
                  <p className={open === 0 ? 'fine' : 'loose'}>{open === 0 ? `All ${total} pins connected` : open === total ? `Not connected yet: ${total} pins to wire` : `${total - open} of ${total} pins connected`}</p>
                )}
                <button className="small-btn" onClick={() => setCardOpen(true)}>
                  Settings and connections
                </button>
              </div>
            );
          })()}
          {selection && cardOpen && (
            <div className={`float-cards${cardLeft && selPart ? ' left' : ''}`}>
              <div className="float-card">
                <CloseCard onClick={() => setCardOpen(false)} />
                {partCard}
              </div>
            </div>
          )}
          <div className="float-cards">
            {card === 'steps' && missionCard && (
              <div className="float-card">
                <CloseCard onClick={() => setCard(null)} />
                {missionCard}
              </div>
            )}
            {card === 'checks' && (
              <div className="float-card">
                <CloseCard onClick={() => setCard(null)} />
                <h3>Safety checks</h3>
                {!findings.length && <p>{running ? 'No problems found.' : 'No problems found. Press Run to check the circuit with the board powered.'}</p>}
                <ul className="findings">
                  {findings.map((f, i) => (
                    <li key={i}>
                      <SeverityIcon severity={f.severity} />
                      <div>
                        <p>{f.message}</p>
                        {f.part && (
                          <button className="link" onClick={() => { setSelection({ kind: 'part', id: f.part! }); setCardOpen(true); setCard(null); }}>
                            Show {f.part}
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {eng.unconnected().length > 0 && (
                  <p className="muted small">Not connected yet: {eng.unconnected().map((u) => `${u.part} ${u.label}`).join(', ')}.</p>
                )}
              </div>
            )}
            {card === 'help' && (
              <div className="float-card">
                <CloseCard onClick={() => setCard(null)} />
                <h3>How to build</h3>
                <dl className="how-build">
                  <dt>Add a part</dt>
                  <dd>{view3d ? 'Click it in Add parts below and it goes onto the desk, or drag it to a spot.' : 'Drag it from Add parts below onto the work area, or click it and then click where it goes.'}</dd>
                  <dt>Wire it</dt>
                  <dd>
                    Click the part, then <strong>Wire it for me</strong>. Or click a dot on the part, then a pin on the board.
                  </dd>
                  <dt>Move it</dt>
                  <dd>
                    Drag it. <kbd>R</kbd> turns it, <kbd>Delete</kbd> removes it, <kbd>Ctrl</kbd> <kbd>Z</kbd> undoes.
                  </dd>
                  <dt>Run it</dt>
                  <dd>
                    Write the code on the <strong>Code</strong> page and press <strong>Run</strong>. While it runs, click buttons and switches to use them. Press <strong>Stop</strong> to change the
                    circuit again.
                  </dd>
                  <dt>Use a breadboard</dt>
                  <dd>
                    Drop parts onto its holes, or press <strong>Put on breadboard</strong> in Add parts.
                  </dd>
                </dl>
              </div>
            )}
          </div>
          {showStart && !project.parts.length && !project.wires.length && !project.mission && (
            <div className="float-card quickstart" role="note">
              <CloseCard label="Close and don't show again" onClick={() => setShowStart(false)} />
              <h3>Start in 3 steps</h3>
              <ol className="bullets">
                <li>Drag a part from Add parts below onto the {view3d ? 'desk' : 'work area'}.</li>
                <li>
                  Click it and press <strong>Wire it for me</strong>.
                </li>
                <li>
                  Write code on the <strong>Code</strong> page, then press <strong>Run</strong>.
                </li>
              </ol>
              {host ? (
                <p className="muted small">
                  Or press <strong>Claude</strong> above and say what you want to build.
                </p>
              ) : (
                <div className="row-gap">
                  <button className="small-btn" onClick={() => setMenu('missions')}>
                    Follow a mission
                  </button>
                  <a className="small-btn btn" href="#/projects">
                    Open an example
                  </a>
                </div>
              )}
            </div>
          )}
          <div className={`float-status${running ? ' on' : ''}`}>
            <i className="dot" />
            {running ? (
              <>
                <span>Running {((eng.sim?.rt.now ?? 0) / 1000).toFixed(1)} s</span>
                {pcLink.status === 'on' && <span>Linked to your PC</span>}
                {clickable && <span className="st-more">Click buttons to use them</span>}
              </>
            ) : (
              'Board off'
            )}
            {guest && !running && !eng.burnt.size && (
              <button className="link" onClick={openAccount} title="Without an account, this project is only in this browser, and there is room for one.">
                Log in to save
              </button>
            )}
            {eng.burnt.size > 0 && (
              <button className="small-btn" onClick={() => { eng.resetDamage(); setTick((t) => t + 1); }}>
                Repair burnt parts
              </button>
            )}
          </div>
          {!showPalette && (
            <button
              className="float-add primary"
              onClick={() => {
                setShowPalette(true);
                setDockTab('parts');
              }}
            >
              <Icon name="plus" />
              Add parts
            </button>
          )}
        </div>
        {showPalette && (
          <section className="parts-dock" aria-label={missions ? 'Missions' : 'Add parts'}>
            {missions ? (
              <>
                <div className="dock-head">
                  {dockTabs}
                  <span className="dock-hint">A mission gives you starter code and checks your work as you go.</span>
                  <span className="spacer" />
                  {hideDock}
                </div>
                <div className="dock-items">
                  {MISSIONS.map((m) => (
                    <MissionCard key={m.id} mission={m} open={project.mission === m.id} done={doneMissions.includes(m.id)} onClick={() => startMission(m)} />
                  ))}
                </div>
              </>
            ) : (
            <>
            <div className="dock-head">
              {dockTabs}
              <label className="find">
                <Icon name="search" />
                <input placeholder="Search parts" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search parts" />
              </label>
              <select value={palCat} onChange={(e) => setPalCat(e.target.value)} aria-label="Part group">
                <option value="all">All parts</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="dock-hint">{placing ? `Now click where the ${compDef(placing).name} goes. Esc cancels.` : view3d ? 'Click a part to put it on the desk, or drag it to a spot.' : 'Drag a part onto the work area, or click it and then click where it goes.'}</span>
              <span className="spacer" />
              <button className="quiet small-btn" disabled={running || !project.parts.some((p) => p.type !== 'breadboard')} title={running ? 'Stop the simulation first' : 'Move your parts onto a breadboard and wire them like on a real one. You can undo it.'} onClick={putOnBreadboard}>
                <Icon name="breadboard" />
                Put on breadboard
              </button>
              {hideDock}
            </div>
            <div className="dock-items">
              {shownParts.map((d) => (
                <button
                  key={d.type}
                  className={`pal-item${placing === d.type ? ' on' : ''}`}
                  onClick={() => pickPart(d.type)}
                  title={`${d.name}. ${d.description}`}
                  draggable
                  onDragStart={(e) => {
                    if (running) stop();
                    e.dataTransfer.setData('text/x-part', d.type);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                >
                  <PartPicture type={d.type} size={50} />
                  <span>{d.name}</span>
                </button>
              ))}
              {!shownParts.length && <p className="muted">No part matches “{search}”.</p>}
            </div>
            </>
            )}
          </section>
        )}
      </div>
      ) : (
        <div className="code-page">
          <div className="code-main">
            <h2>Code for the {board.name}</h2>
                {board.language === 'python' && <p className="note warning"><SeverityIcon severity="warning" /> <span>The {board.name} runs Python, which the simulator cannot run yet. The circuit still works with batteries.</span></p>}
                <CodeEditor value={project.code} onChange={(code) => update((p) => ({ ...p, code }))} errorLine={editorError?.line || null} activeLine={running ? (eng.sim?.rt.line ?? null) : null} label="Project code" />
                {editorError && (
                  <p className="note error" role="status">
                    <SeverityIcon severity="error" />
                    <span>
                      {editorError.line ? `Line ${editorError.line}: ` : ''}
                      {editorError.message}
                    </span>
                  </p>
                )}
                {notes.map((n, i) => (
                  <p key={i} className="note warning">
                    <SeverityIcon severity="warning" />
                    <span>
                      Line {n.line}: {n.message}
                    </span>
                  </p>
                ))}
          </div>
          <div className="code-side">
            <div className="canvas-wrap code-preview" ref={canvasWrap}>
              {canvas2d}
              <button className="small-btn code-open-build" onClick={() => setPage('build')}>
                Edit the circuit
              </button>
            </div>
                <SerialMonitor text={(eng.sim?.rt.serialOut ?? '').slice(serialFrom)} baud={eng.sim?.rt.baud ?? 0} running={running} onSend={(t) => eng.sim && [...t, '\n'].forEach((c) => eng.sim!.rt.serialIn.push(c.charCodeAt(0)))} onClear={() => setSerialFrom(eng.sim?.rt.serialOut.length ?? 0)} extra={host ? null : <PcLinkLine onOpen={() => setLinkOpen(true)} />} />
          </div>
        </div>
      )}
    </div>
  );
}
