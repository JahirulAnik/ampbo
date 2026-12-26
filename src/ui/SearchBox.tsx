import { useEffect, useRef, useState } from 'react';
import { boards } from '../data';
import { exampleBoard, exampleById } from '../circuit/examples';
import { missionById } from '../circuit/missions';
import { search, type Item } from '../search';
import { BoardPicture } from './BoardArt';
import { Icon } from './icons';
import { PartPic } from './PartPic';
import { ProjectPicture, useBuilt } from './pictures';

const uno = boards.find((b) => b.id === 'arduino-uno-r3')!;

function CircuitOf({ item }: { item: Item }) {
  const example = item.kind === 'example' ? exampleById(item.id)! : null;
  const board = example ? exampleBoard(example) : uno;
  const project = useBuilt((example ?? missionById(item.id)!).build, board);
  return <ProjectPicture project={project} board={board} shape={4 / 3} still />;
}

/** What was found, as a small picture. */
function ItemPicture({ item }: { item: Item }) {
  if (item.kind === 'part') return <PartPic type={item.id} />;
  if (item.kind === 'board') return <BoardPicture board={boards.find((b) => b.id === item.id)!} />;
  if (item.kind === 'lesson') return <Icon name="lessons" size={20} />;
  if (item.kind === 'page') return <Icon name="right" size={20} />;
  return <CircuitOf item={item} />;
}

/** Search box in the top bar: finds parts, boards, projects, missions, lessons and pages. Ctrl+K or / opens it. */
export function SearchBox() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results: Item[] = q.trim() ? search(q, undefined, 9) : [];

  // close the list when the page changes
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (item: Item) => {
    window.location.hash = item.href;
    window.scrollTo({ top: 0 });
    setOpen(false);
    setQ('');
    input.current?.blur();
  };

  return (
    <div className="searchbox find" role="search">
      <Icon name="search" />
      <input
        ref={input}
        value={q}
        placeholder="Search"
        aria-label="Search parts, boards, projects and lessons"
        aria-expanded={open && results.length > 0}
        aria-controls="search-results"
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(results.length - 1, a + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === 'Enter' && results[active]) go(results[active]);
          else if (e.key === 'Escape') {
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      <kbd aria-hidden>Ctrl K</kbd>
      {open && q.trim() && (
        <div className="sb-results" id="search-results" role="listbox">
          {!results.length && <p className="muted sb-empty">Nothing found for “{q}”. Try a simpler word, like “led” or “motor”.</p>}
          {results.map((r, i) => (
            <button
              key={`${r.kind}:${r.id}`}
              role="option"
              aria-selected={i === active}
              className={`sb-item${i === active ? ' on' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(r)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="sb-pic" aria-hidden>
                <ItemPicture item={r} />
              </span>
              <span>
                <strong>{r.title}</strong>
                <span className="small">{r.subtitle}</span>
              </span>
            </button>
          ))}
          {results.some((r) => r.kind === 'part') && (
            <a className="sb-more small" href="#/parts" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)}>
              See all parts
            </a>
          )}
        </div>
      )}
    </div>
  );
}
