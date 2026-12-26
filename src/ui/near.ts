import { useEffect, useRef, useState, type RefObject } from 'react';

const waiting = new Map<Element, () => void>();
let watcher: IntersectionObserver | undefined;

function watch(el: Element, seen: () => void): () => void {
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) waiting.get(e.target)?.();
    },
    { rootMargin: '500px' },
  );
  const stop = () => {
    waiting.delete(el);
    watcher!.unobserve(el);
  };
  waiting.set(el, () => {
    stop();
    seen();
  });
  watcher.observe(el);
  return stop;
}

/** True once the element is on the screen or close to it: a page with many pictures draws only the ones you get to. */
export function useNear<T extends Element>(): [RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => (near || !ref.current ? undefined : watch(ref.current, () => setNear(true))), [near]);
  return [ref, near];
}
