import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { configureClient } from '@tidynotebook/api-client';
import { webLogger } from '../../logging.ts';
import { useWorkspacePeople } from './use-workspace-people.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const membersFrom = (accountId: string, nextAfterAccountId: string | null) => ({
  members: [{ accountId, name: accountId, email: '', role: 'editor' }],
  memberCount: 3,
  collaborationEnabled: true,
  seats: null,
  nextAfterAccountId,
});

await test('a list of people that did not load is not an empty list, and loads again', async (t) => {
  // The logger reads the build mode, which only the bundler sets.
  t.mock.method(webLogger, 'emit', () => {});
  configureClient('https://notes.example.test', undefined);
  let membersLoad = false;
  let invitesLoad = false;
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    const invites = request.url.includes('/invitations');
    if (!(invites ? invitesLoad : membersLoad))
      return Promise.reject(new TypeError());
    return Promise.resolve(
      Response.json(
        invites
          ? { invitations: [] }
          : {
              members: [],
              memberCount: 3,
              collaborationEnabled: true,
              seats: null,
              nextAfterAccountId: null,
            },
      ),
    );
  });
  const held: { now?: ReturnType<typeof useWorkspacePeople> } = {};
  /** A call, so that the types do not keep an earlier state. */
  const now = () => held.now;
  function Probe() {
    held.now = useWorkspacePeople('97bce8a4-be0a-445c-9827-02b442e63d85', true);
    return null;
  }
  const readAgain = () =>
    act(async () => {
      held.now?.refresh();
      await settle();
    });
  const root = createRoot(document.createElement('div'));
  await act(async () => {
    root.render(createElement(Probe));
    await settle();
  });
  assert.equal(now()?.people, null);
  assert.equal(now()?.invites, null);
  assert.notEqual(now()?.load.message, '');

  membersLoad = true;
  await readAgain();
  assert.equal(now()?.people?.count, 3);
  assert.equal(now()?.invites, null);
  assert.notEqual(now()?.load.message, '');

  invitesLoad = true;
  await readAgain();
  assert.deepEqual(now()?.invites, []);
  assert.equal(now()?.load.message, '');
  act(() => root.unmount());
});

await test('a page of members clears only its own problem, and an old page is dropped', async (t) => {
  t.mock.method(webLogger, 'emit', () => {});
  configureClient('https://notes.example.test', undefined);
  let next = Promise.withResolvers<Response>();
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    if (request.url.includes('/invitations'))
      return Promise.resolve(Response.json({ invitations: [] }));
    if (request.url.includes('afterAccountId')) return next.promise;
    return Promise.resolve(Response.json(membersFrom('a', 'a')));
  });
  const held: { now?: ReturnType<typeof useWorkspacePeople> } = {};
  const now = () => held.now;
  function Probe() {
    held.now = useWorkspacePeople('97bce8a4-be0a-445c-9827-02b442e63d85', true);
    return null;
  }
  const shown = () => now()?.people?.members.map(({ accountId }) => accountId);
  const run = (work: () => void) =>
    act(async () => {
      work();
      await settle();
    });
  const root = createRoot(document.createElement('div'));
  t.after(() => act(() => root.unmount()));
  await run(() => root.render(createElement(Probe)));

  await run(() => {
    void now()?.loadMore();
    next.reject(new TypeError());
  });
  assert.notEqual(now()?.load.message, '');
  assert.deepEqual(shown(), ['a']);

  next = Promise.withResolvers();
  await run(() => {
    void now()?.loadMore();
    next.resolve(Response.json(membersFrom('b', 'b')));
  });
  assert.equal(now()?.load.message, '');
  assert.deepEqual(shown(), ['a', 'b']);

  next = Promise.withResolvers();
  await run(() => void now()?.loadMore());
  await run(() => now()?.refresh());
  await run(() => next.resolve(Response.json(membersFrom('old', null))));
  assert.deepEqual(shown(), ['a']);
  assert.equal(now()?.people?.after, 'a');
});
