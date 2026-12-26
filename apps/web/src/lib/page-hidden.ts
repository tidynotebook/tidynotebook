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

type PageEvent = Pick<PageTransitionEvent, 'persisted'>;

declare global {
  interface WindowEventMap {
    'notesapp:page-end': CustomEvent<PageTransitionEvent>;
  }
}

/** The window members that tell of the page cache of the browser. */
type PageTarget = Record<
  'addEventListener' | 'removeEventListener',
  (
    type: 'pagehide' | 'pageshow' | typeof pageEndEvent,
    listener: (event: PageEvent & { readonly detail?: PageEvent }) => void,
    options?: { readonly capture: boolean },
  ) => void
>;

/** The event that an inline script of `index.html` sends in `pagehide`. */
const pageEndEvent = 'notesapp:page-end';

/**
 * Runs `ends` when the page ends, and `returns` when it comes back from the
 * page cache. `isCached` states that the page can come back.
 *
 * `ends` must run before the listener of Dexie, which closes the database of a
 * page that can come back, because the last write needs a connection. Chromium
 * runs the listeners of `window` in the order of their registration, also those
 * that capture. So an inline script of `index.html` registers one before each
 * module and passes the event on. `pagehide` itself is for a page whose
 * `index.html` is older than this code.
 */
export function onPageEnd(
  ends: (isCached: boolean) => void,
  returns: () => void,
  target: PageTarget = window,
): () => void {
  let handled: PageEvent | null = null;
  const end = (event: PageEvent): void => {
    if (event === handled) return;
    handled = event;
    ends(event.persisted);
  };
  const passedOn = ({ detail }: { readonly detail?: PageEvent }): void => {
    if (detail !== undefined) end(detail);
  };
  const show = ({ persisted }: PageEvent): void => {
    if (persisted) returns();
  };
  target.addEventListener(pageEndEvent, passedOn);
  target.addEventListener('pagehide', end, { capture: true });
  target.addEventListener('pageshow', show);
  return () => {
    target.removeEventListener(pageEndEvent, passedOn);
    target.removeEventListener('pagehide', end, { capture: true });
    target.removeEventListener('pageshow', show);
  };
}
