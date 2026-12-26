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
