import { useEffect, useRef, useState } from 'react';
import { search, type Item, type Kind } from '../search';

const KIND_LABEL: Record<Kind, string> = { part: 'Part', board: 'Board', example: 'Project', mission: 'Mission', lesson: 'Lesson', page: 'Page' };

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
    setOpen(false);
    setQ('');
    input.current?.blur();
  };

  return (
    <div className="searchbox" role="search">
      <span className="sb-icon" aria-hidden>
        🔍
      </span>
      <input
        ref={input}
        value={q}
        placeholder="Search parts, boards, projects…"
        aria-label="Search everything"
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
      <kbd className="sb-kbd" aria-hidden>
        Ctrl K
      </kbd>
      {open && q.trim() && (
        <div className="sb-results" id="search-results" role="listbox">
          {!results.length && <p className="muted small sb-empty">Nothing found for “{q}”. Try a simpler word like “led”, “sensor” or “motor”.</p>}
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
              <span className="sb-ico" aria-hidden>
                {r.icon}
              </span>
              <span className="sb-text">
                <strong>{r.title}</strong>
                <span className="muted small">{r.subtitle}</span>
              </span>
              <span className={`sb-kind k-${r.kind}`}>{KIND_LABEL[r.kind]}</span>
            </button>
          ))}
          {results.some((r) => r.kind === 'part') && (
            <a className="sb-more small" href="#/parts" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)}>
              See all parts →
            </a>
          )}
        </div>
      )}
    </div>
  );
}
