/**
 * Hears each return to the page: the page becomes visible, or the connection
 * comes back. Answers the function that stops it.
 *
 * A phone can suspend a hidden page and end its connections without an error,
 * so a request from before the return may never answer.
 */
export function onPageReturn(listener: () => void): () => void {
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') listener();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', listener);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', listener);
  };
}
