import { createFocusPass } from './focus-pass.ts';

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

/** The longest time between the events of one return, in milliseconds. */
const returnEventsMs = 1000;

/**
 * Hears each return to the window one time. A browser sends the visibility
 * event, the focus event, or both for one return.
 */
export function onWindowReturn(listener: () => void): () => void {
  const pass = createFocusPass(returnEventsMs);
  const onEvent = (): void => {
    if (document.visibilityState === 'visible' && pass.ask(Date.now()))
      listener();
  };
  window.addEventListener('focus', onEvent);
  document.addEventListener('visibilitychange', onEvent);
  return () => {
    window.removeEventListener('focus', onEvent);
    document.removeEventListener('visibilitychange', onEvent);
  };
}
