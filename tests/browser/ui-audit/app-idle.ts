import type { Page, Request } from 'playwright-core';

export function observeAppRequests(page: Page, origin: string) {
  const pending = new Set<Request>();
  const appOrigin = new URL(origin).origin;
  let onChange = () => {};
  let changedAt = Date.now();
  const update = () => {
    changedAt = Date.now();
    onChange();
  };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.origin === appOrigin &&
      url.pathname.startsWith('/api/') &&
      ['fetch', 'xhr'].includes(request.resourceType())
    ) {
      pending.add(request);
      update();
    }
  });
  const finish = (request: Request) => {
    if (pending.delete(request)) update();
  };
  page.on('requestfinished', finish);
  page.on('requestfailed', finish);
  return () =>
    new Promise<void>((resolve, reject) => {
      let quiet: ReturnType<typeof setTimeout> | undefined;
      function settle(error?: Error) {
        clearTimeout(quiet);
        clearTimeout(deadline);
        onChange = () => {};
        if (error) reject(error);
        else resolve();
      }
      const deadline = setTimeout(() => {
        const paths = [...pending].map(
          (request) => new URL(request.url()).pathname,
        );
        settle(new Error('App requests did not settle: ' + paths.join(', ')));
      }, 8000);
      onChange = () => {
        clearTimeout(quiet);
        if (pending.size === 0) {
          const remaining = 200 - (Date.now() - changedAt);
          if (remaining > 0) quiet = setTimeout(settle, remaining);
          else settle();
        }
      };
      onChange();
    });
}
