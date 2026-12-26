import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { onPageEnd } from './page-hidden.ts';

type PageEvent = { readonly persisted: boolean; readonly detail?: PageEvent };
type Listener = (event: PageEvent) => void;

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const pageScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(([, script]) => script ?? '')
  .find((script) => script.includes('notesapp:page-end'));

/**
 * A window with the listener of the database library, which closes the
 * connection. WebKit and Firefox run the listeners that capture first, and
 * Chromium keeps the order of the registration.
 */
function openPage({
  captureFirst,
  hasScript,
}: {
  readonly captureFirst: boolean;
  readonly hasScript: boolean;
}) {
  const log: string[] = [];
  let held: { type: string; listener: Listener; capture: boolean }[] = [];
  const send = (type: string, event: PageEvent): void => {
    const found = held.filter((one) => one.type === type);
    const [first, last] = captureFirst
      ? [
          found.filter((one) => one.capture),
          found.filter((one) => !one.capture),
        ]
      : [found, []];
    for (const { listener } of [...first, ...last]) listener(event);
  };
  const page = {
    addEventListener: (
      type: string,
      listener: Listener,
      { capture } = { capture: false },
    ) => void held.push({ type, listener, capture }),
    removeEventListener: (
      type: string,
      listener: Listener,
      { capture } = { capture: false },
    ) => {
      held = held.filter(
        (one) =>
          one.type !== type ||
          one.listener !== listener ||
          one.capture !== capture,
      );
    },
  };
  if (hasScript) {
    assert.ok(pageScript);
    runInNewContext(pageScript, {
      window: {
        ...page,
        dispatchEvent: ({
          type,
          detail,
        }: {
          type: string;
          detail: PageEvent;
        }) => send(type, { persisted: false, detail }),
      },
      CustomEvent: class {
        type: string;
        detail: PageEvent;
        constructor(type: string, { detail }: { detail: PageEvent }) {
          this.type = type;
          this.detail = detail;
        }
      },
    });
  }
  page.addEventListener('pagehide', () => log.push('close'));
  const stop = onPageEnd(
    (isCached) => log.push(`end ${isCached}`),
    () => log.push('return'),
    page,
  );
  return {
    log,
    stop,
    leave: (persisted: boolean) => send('pagehide', { persisted }),
    show: (persisted: boolean) => send('pageshow', { persisted }),
  };
}

await test('the last write of a page runs one time, before the database closes', () => {
  for (const captureFirst of [true, false]) {
    const { log, leave, show } = openPage({ captureFirst, hasScript: true });
    leave(true);
    show(true);
    leave(true);
    assert.deepEqual(log, ['end true', 'close', 'return', 'end true', 'close']);
  }
});

await test('a page with an older index.html still runs its last write', () => {
  for (const captureFirst of [true, false]) {
    const { log, leave } = openPage({ captureFirst, hasScript: false });
    leave(true);
    assert.deepEqual(
      log,
      captureFirst ? ['end true', 'close'] : ['close', 'end true'],
    );
  }
});

await test('a page that loads is not a return, and a removed listener hears nothing', () => {
  const { log, stop, leave, show } = openPage({
    captureFirst: true,
    hasScript: true,
  });
  show(false);
  leave(false);
  stop();
  leave(true);
  show(true);
  assert.deepEqual(log, ['end false', 'close', 'close']);
});
