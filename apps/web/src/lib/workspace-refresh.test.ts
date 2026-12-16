import assert from 'node:assert/strict';
import test from 'node:test';
import {
  startWorkspaceRefresh,
  workspaceRefreshMs,
} from './workspace-refresh.ts';

function createPage() {
  const page = {
    asked: 0,
    visible: true,
    online: true,
    now: 1_000_000,
    timers: 0,
  };
  let timer: { readonly at: number; readonly listener: () => void } | null =
    null;
  let onReturn: (() => void) | null = null;
  let onOnline: (() => void) | null = null;
  const stop = startWorkspaceRefresh({
    ask: () => {
      page.asked += 1;
    },
    visible: () => page.visible,
    online: () => page.online,
    now: () => page.now,
    onReturn: (listener) => {
      onReturn = listener;
      return () => {
        onReturn = null;
      };
    },
    onOnline: (listener) => {
      onOnline = listener;
      return () => {
        onOnline = null;
      };
    },
    after: (ms, listener) => {
      const own = { at: page.now + ms, listener };
      timer = own;
      page.timers += 1;
      return () => {
        if (timer === own) timer = null;
      };
    },
  });
  return {
    page,
    stop,
    waits: () => timer !== null,
    listens: () => onReturn !== null || onOnline !== null,
    pass: (ms: number) => {
      const end = page.now + ms;
      while (timer !== null && timer.at <= end) {
        const due = timer;
        timer = null;
        page.now = due.at;
        due.listener();
      }
      page.now = end;
    },
    hide: () => {
      page.visible = false;
    },
    show: () => {
      page.visible = true;
      onReturn?.();
    },
    connect: () => {
      page.online = true;
      onOnline?.();
    },
  };
}

await test('a visible page asks once for each interval', () => {
  const { page, pass } = createPage();
  pass(workspaceRefreshMs - 1);
  assert.equal(page.asked, 0);
  pass(1);
  assert.equal(page.asked, 1);
  pass(workspaceRefreshMs * 4);
  assert.equal(page.asked, 5);
});

await test('a hidden page asks for nothing and stops its timer', () => {
  const { page, pass, hide, waits } = createPage();
  hide();
  pass(workspaceRefreshMs * 10);
  assert.equal(page.asked, 0);
  assert.equal(page.timers, 1);
  assert.equal(waits(), false);
});

await test('a return asks at once when the list is older than the interval', () => {
  const { page, pass, hide, show } = createPage();
  hide();
  pass(workspaceRefreshMs * 10);
  show();
  assert.equal(page.asked, 1);
  pass(workspaceRefreshMs);
  assert.equal(page.asked, 2);
});

await test('a return asks at once when a suspended page ran no timer', () => {
  const { page, hide, show } = createPage();
  hide();
  page.now += workspaceRefreshMs;
  show();
  assert.equal(page.asked, 1);
});

await test('a short return waits for the interval', () => {
  const { page, pass, hide, show } = createPage();
  hide();
  pass(workspaceRefreshMs / 2);
  show();
  assert.equal(page.asked, 0);
  pass(workspaceRefreshMs / 2);
  assert.equal(page.asked, 1);
});

await test('a recovered connection asks at once', () => {
  const { page, pass, connect } = createPage();
  page.online = false;
  pass(workspaceRefreshMs * 3);
  assert.equal(page.asked, 0);
  connect();
  assert.equal(page.asked, 1);
});

await test('a connection that recovers on a hidden page asks on the return', () => {
  const { page, hide, show, connect } = createPage();
  page.online = false;
  hide();
  connect();
  assert.equal(page.asked, 0);
  show();
  assert.equal(page.asked, 1);
});

await test('a stop ends the timer and the listeners', () => {
  const { page, pass, stop, waits, listens } = createPage();
  stop();
  pass(workspaceRefreshMs * 3);
  assert.equal(page.asked, 0);
  assert.equal(waits(), false);
  assert.equal(listens(), false);
});
