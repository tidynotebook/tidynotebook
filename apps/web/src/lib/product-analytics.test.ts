import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnalyticsClient } from './analytics.ts';
import {
  browserRefusesTracking,
  connectAnalytics,
  openedDaily,
  track,
  viewChanged,
  viewOfPath,
} from './product-analytics.ts';

type Sent = { readonly name: string; readonly properties: unknown };

function fakeClient() {
  const sent: Sent[] = [];
  let stopped = false;
  const client: AnalyticsClient = {
    track: (name, properties) => {
      sent.push({ name, properties });
    },
    setAccountAllows: () => undefined,
    stop: () => {
      stopped = true;
    },
  };
  return { client, sent, stopped: () => stopped };
}

/** A wait that runs when the test says so. */
function manualWait() {
  let run: (() => void) | null = null;
  let cancelled = false;
  return {
    wait: (next: () => void) => {
      run = next;
      return () => {
        cancelled = true;
      };
    },
    fire: () => run?.(),
    cancelled: () => cancelled,
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

await test('an event before any connection is dropped', () => {
  track('daily_note.opened', {});
  const { client, sent } = fakeClient();
  const timer = manualWait();
  const disconnect = connectAnalytics(
    () => Promise.resolve(client),
    timer.wait,
  );
  disconnect();
  assert.deepEqual(sent, []);
});

await test('events wait for the client and then go once, in order', async () => {
  const { client, sent, stopped } = fakeClient();
  const timer = manualWait();
  const disconnect = connectAnalytics(
    () => Promise.resolve(client),
    timer.wait,
  );
  track('daily_note.opened', {});
  track('search.performed', { results: '2-10' });
  assert.deepEqual(sent, []);
  timer.fire();
  await settle();
  track('template.applied', {});
  assert.deepEqual(sent, [
    { name: 'daily_note.opened', properties: {} },
    { name: 'search.performed', properties: { results: '2-10' } },
    { name: 'template.applied', properties: {} },
  ]);
  disconnect();
  assert.equal(stopped(), true);
  track('template.applied', {});
  assert.equal(sent.length, 3);
});

await test('a disconnect before the client loads drops what waits and stops it', async () => {
  const { client, sent, stopped } = fakeClient();
  const timer = manualWait();
  const disconnect = connectAnalytics(
    () => Promise.resolve(client),
    timer.wait,
  );
  track('daily_note.opened', {});
  disconnect();
  assert.equal(timer.cancelled(), true);
  timer.fire();
  await settle();
  assert.equal(stopped(), true);
  assert.deepEqual(sent, []);
});

await test('a client that does not load drops what waits', async () => {
  const timer = manualWait();
  const disconnect = connectAnalytics(
    () => Promise.reject(new Error('offline')),
    timer.wait,
  );
  track('daily_note.opened', {});
  timer.fire();
  await settle();
  const { client, sent } = fakeClient();
  disconnect();
  const again = manualWait();
  const next = connectAnalytics(() => Promise.resolve(client), again.wait);
  again.fire();
  await settle();
  assert.deepEqual(sent, []);
  next();
});

await test('at most twenty events wait', async () => {
  const { client, sent } = fakeClient();
  const timer = manualWait();
  const disconnect = connectAnalytics(
    () => Promise.resolve(client),
    timer.wait,
  );
  for (let index = 0; index < 25; index += 1) track('template.applied', {});
  timer.fire();
  await settle();
  assert.equal(sent.length, 20);
  disconnect();
});

await test('each main view of the frame has one name', () => {
  assert.equal(viewOfPath('/w/ws'), 'notes');
  assert.equal(viewOfPath('/w/ws/'), 'notes');
  assert.equal(viewOfPath('/w/ws/folders/Projects/Plans'), 'notes');
  assert.equal(viewOfPath('/w/ws/notes/n1'), 'notes');
  assert.equal(viewOfPath('/w/ws/tasks/today'), 'tasks');
  assert.equal(viewOfPath('/w/ws/tasks/today/t1'), 'tasks');
  assert.equal(viewOfPath('/w/ws/trash'), 'trash');
  assert.equal(viewOfPath('/w/ws/settings/profile'), 'settings');
  for (const other of [
    '/login',
    '/w/ws/notes/n1/history',
    '/w/ws/published',
    '/w/ws/accounts',
    '/w/ws/attention',
  ])
    assert.equal(viewOfPath(other), null);
});

await test('a view change goes once, and a daily note shows as daily', async () => {
  const { client, sent } = fakeClient();
  const timer = manualWait();
  const disconnect = connectAnalytics(
    () => Promise.resolve(client),
    timer.wait,
  );
  timer.fire();
  await settle();
  viewChanged(viewOfPath('/w/ws/notes/n1'));
  viewChanged(viewOfPath('/w/ws/notes/n2'));
  viewChanged(null);
  viewChanged(viewOfPath('/w/ws/tasks/today'));
  openedDaily('d1', true);
  assert.equal(viewOfPath('/w/ws/notes/d1'), 'notes');
  openedDaily('d1', false);
  viewChanged(viewOfPath('/w/ws/notes/d1'));
  assert.deepEqual(sent, [
    { name: 'ui.view_changed', properties: { view: 'tasks' } },
    { name: 'daily_note.opened', properties: {} },
    { name: 'ui.view_changed', properties: { view: 'daily' } },
  ]);
  disconnect();
});

await test('Do Not Track and Global Privacy Control refuse tracking', () => {
  assert.equal(browserRefusesTracking({}), false);
  assert.equal(browserRefusesTracking({ doNotTrack: '0' }), false);
  assert.equal(browserRefusesTracking({ doNotTrack: '1' }), true);
  assert.equal(browserRefusesTracking({ globalPrivacyControl: true }), true);
});
