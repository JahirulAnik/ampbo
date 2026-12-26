import { useEffect, useState } from 'react';

export const VIEWS = ['home', 'boards', 'parts', 'projects', 'workbench', 'learn', 'compare', 'about', 'account'] as const;
export type View = (typeof VIEWS)[number];
export interface Route {
  view: View;
  /** Optional sub-page, such as a lesson id, a mission (m-id) or a shared project. */
  sub?: string;
}

/** Old page names still work in saved links. */
const ALIASES: Record<string, View> = { quiz: 'home', explore: 'boards', build: 'workbench', bench: 'workbench', studio: 'workbench' };

export function parseHash(hash: string): Route {
  const [raw, ...rest] = hash.replace(/^#\/?/, '').split('/');
  const sub = rest.join('/') || undefined;
  const view = ALIASES[raw] ?? raw;
  if ((VIEWS as readonly string[]).includes(view)) return { view: view as View, sub: raw === 'build' || raw === 'bench' ? undefined : sub };
  return { view: 'home' };
}

export const href = (r: Route) => `#/${r.view}${r.sub ? `/${r.sub}` : ''}`;

/** The current page, kept in the URL hash so the back button and shared links work. */
export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    // a link to another page starts at its top; going back keeps the place where you were
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.('a[href^="#/"]');
      if (link && !e.ctrlKey && !e.metaKey && !e.shiftKey) setTimeout(() => window.scrollTo({ top: 0 }));
    };
    window.addEventListener('hashchange', on);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('hashchange', on);
      window.removeEventListener('click', onClick);
    };
  }, []);
  const go = (r: Route) => {
    const next = href(r);
    if (window.location.hash !== next) window.location.hash = next;
    window.scrollTo({ top: 0 });
  };
  return [route, go];
}
