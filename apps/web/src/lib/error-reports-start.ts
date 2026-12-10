/**
 * The start of the browser error reports (record 0264).
 *
 * This module is part of the first screen, so it holds only a small buffer.
 * It keeps the first errors of the page until the reporter loads, and it
 * loads the reporter after the first paint, when the browser is idle. The
 * reporter asks the server whether the operator turned the reports on, so
 * an installation without a DSN loads nothing more.
 */

/** The errors that the buffer keeps before the reporter loads. */
const bufferLimit = 5;

const pending: unknown[] = [];
let capture: ((error: unknown) => void) | null = null;

function keep(error: unknown): void {
  if (capture !== null) capture(error);
  else if (pending.length < bufferLimit) pending.push(error);
}

const onError = (event: ErrorEvent): void => {
  keep(event.error ?? event.message);
};
const onRejection = (event: PromiseRejectionEvent): void => {
  keep(event.reason);
};

/** Reports an error that a route boundary of React held. */
export function reportCaughtError(error: unknown): void {
  keep(error);
}

/**
 * Hands the buffer to the reporter. The reporter catches the global errors
 * itself from then on, so the listeners of the buffer go.
 */
export function takeErrorBuffer(
  report: (error: unknown) => void,
): readonly unknown[] {
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);
  capture = report;
  return pending.splice(0);
}

/** Drops the buffer when the reports are off, so it holds nothing. */
export function dropErrorBuffer(): void {
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);
  capture = () => undefined;
  pending.length = 0;
}

/**
 * Starts the buffer now and loads the reporter after the first paint.
 * Automated browsers send nothing, so a test run or a crawler that runs
 * scripts never uses the quota.
 */
export function scheduleErrorReports(signedIn: Promise<boolean>): void {
  if (navigator.webdriver) return;
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  const load = (): void => {
    void signedIn
      .then(async (yes) => {
        if (!yes) {
          dropErrorBuffer();
          return;
        }
        const { startErrorReports } = await import('./error-reports.ts');
        await startErrorReports();
      })
      .catch(dropErrorBuffer);
  };
  if (typeof requestIdleCallback === 'function')
    requestIdleCallback(load, { timeout: 10_000 });
  else setTimeout(load, 3_000);
}
