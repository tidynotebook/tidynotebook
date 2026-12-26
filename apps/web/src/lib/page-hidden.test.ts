import assert from 'node:assert/strict';
import test from 'node:test';
import { onPageEnd } from './page-hidden.ts';

type Listener = (event: { readonly persisted: boolean }) => void;

/** A window that runs the listeners that capture first, as a browser does. */
function fakeWindow() {
  let held: { type: string; listener: Listener; capture: boolean }[] = [];
  return {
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
    send: (type: string, persisted: boolean) => {
      for (const isFirst of [true, false])
        for (const { listener, capture, ...one } of held)
          if (one.type === type && capture === isFirst) listener({ persisted });
    },
  };
}

await test('the last write of a page runs before an earlier listener closes the database', () => {
  const page = fakeWindow();
  const log: string[] = [];
  page.addEventListener('pagehide', () => log.push('close'));
  onPageEnd(
    (isCached) => log.push(`end ${isCached}`),
    () => log.push('return'),
    page,
  );
  page.send('pagehide', true);
  page.send('pageshow', true);
  assert.deepEqual(log, ['end true', 'close', 'return']);
});

await test('a page that loads is not a return, and a removed listener hears nothing', () => {
  const page = fakeWindow();
  const log: string[] = [];
  const stop = onPageEnd(
    (isCached) => log.push(`end ${isCached}`),
    () => log.push('return'),
    page,
  );
  page.send('pageshow', false);
  page.send('pagehide', false);
  stop();
  page.send('pagehide', true);
  page.send('pageshow', true);
  assert.deepEqual(log, ['end false']);
});
