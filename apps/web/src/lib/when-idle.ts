/**
 * Runs work that can wait until the page is idle, and after 10 seconds at the
 * latest. Safari has no idle callback, so the work waits 3 seconds there. The
 * answer cancels work that did not start.
 */
export function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const request = requestIdleCallback(work, { timeout: 10_000 });
    return () => cancelIdleCallback(request);
  }
  const timer = setTimeout(work, 3_000);
  return () => clearTimeout(timer);
}
