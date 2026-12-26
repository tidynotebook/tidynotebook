/**
 * Runs `leave` when the page can end: it hides, reloads or closes. Answers the
 * removal. A page that hides can come back, so `leave` can run many times.
 */
export function onPageHidden(leave: () => void): () => void {
  const hides = (): void => {
    if (document.visibilityState === 'hidden') leave();
  };
  document.addEventListener('visibilitychange', hides);
  window.addEventListener('pagehide', leave);
  return () => {
    document.removeEventListener('visibilitychange', hides);
    window.removeEventListener('pagehide', leave);
  };
}

/** The window members that tell of the page cache of the browser. */
type PageTarget = Record<
  'addEventListener' | 'removeEventListener',
  (
    type: 'pagehide' | 'pageshow',
    listener: (event: Pick<PageTransitionEvent, 'persisted'>) => void,
    options?: { readonly capture: boolean },
  ) => void
>;

/**
 * Runs `ends` when the page ends, and `returns` when it comes back from the
 * page cache. `isCached` states that the page can come back.
 *
 * `ends` captures, so it runs before the listener of Dexie, which closes the
 * database of a page that can come back. The last write needs a connection.
 */
export function onPageEnd(
  ends: (isCached: boolean) => void,
  returns: () => void,
  target: PageTarget = window,
): () => void {
  const hide = ({ persisted }: Pick<PageTransitionEvent, 'persisted'>): void =>
    ends(persisted);
  const show = ({
    persisted,
  }: Pick<PageTransitionEvent, 'persisted'>): void => {
    if (persisted) returns();
  };
  target.addEventListener('pagehide', hide, { capture: true });
  target.addEventListener('pageshow', show);
  return () => {
    target.removeEventListener('pagehide', hide, { capture: true });
    target.removeEventListener('pageshow', show);
  };
}
