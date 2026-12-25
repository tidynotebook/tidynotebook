import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  createWorkspace,
  getAccount,
  updatePreferences,
} from '@tidynotebook/api-client';
import { webLogger } from '../logging.ts';
import { problemMessage } from './problem-message.ts';
import {
  changePreferences,
  holdsWrite,
  isConfirmedAccount,
  showAccount,
  startClient,
} from './shown-account.ts';

/** A page that shows account `a`, and the reads of the account it asked for. */
function pageOf(t: TestContext, confirmed: boolean) {
  let rechecks = 0;
  const recheck = (): void => {
    rechecks += 1;
  };
  t.after(() => showAccount(null));
  showAccount({ accountId: 'a', confirmed, recheck });
  return () => rechecks;
}

const heldPaths = [
  '/api/account/preferences',
  '/api/account/removal',
  '/api/account/keys',
  '/api/account/sessions/others',
  '/api/account/connected-apps/one',
  '/api/account/notification-channels/push',
  '/api/auth/update-user',
  '/api/auth/oauth2/consent',
  '/api/workspaces',
  '/api/workspaces/one/attachments',
  '/api/workspaces/one/publications',
  '/api/workspaces/one/files/two/restore',
  '/api/workspaces/tasks',
];

const freePaths = [
  '/api/auth/sign-in/email',
  '/api/auth/sign-out',
  '/api/registrations/open',
  '/api/workspaces/one/changesets',
  '/api/workspaces/one/sync/snapshots',
  '/api/workspaces/one/tasks',
  '/api/workspaces/one/tasks/two/completions',
  '/api/workspaces/one/favorites',
];

await test('a write waits until the server names the account', (t) => {
  const rechecks = pageOf(t, false);
  for (const path of heldPaths) assert.equal(holdsWrite(path), true, path);
  assert.equal(rechecks(), heldPaths.length);
  for (const path of freePaths) assert.equal(holdsWrite(path), false, path);
  assert.equal(rechecks(), heldPaths.length);
  assert.equal(isConfirmedAccount('a'), false);
});

await test('no write waits for a confirmed account or with no account', (t) => {
  pageOf(t, true);
  for (const path of heldPaths) assert.equal(holdsWrite(path), false, path);
  assert.equal(isConfirmedAccount('a'), true);
  assert.equal(isConfirmedAccount('b'), false);
  showAccount(null);
  for (const path of heldPaths) assert.equal(holdsWrite(path), false, path);
});

await test('a held write reaches no server and says what to do', async (t) => {
  // The logger reads the build mode, which only the bundler sets.
  t.mock.method(webLogger, 'emit', () => {});
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    sent.push(request.method);
    return Response.json({});
  });
  startClient('https://notes.example.test');
  pageOf(t, false);
  await getAccount();
  for (const answer of [
    await updatePreferences({ body: { spellCheck: true } }),
    await createWorkspace({ body: { name: 'New' } }),
  ])
    assert.match(problemMessage(answer.error), /Try again in a moment\.$/);
  assert.deepEqual(sent, ['GET']);
  pageOf(t, true);
  await updatePreferences({ body: { spellCheck: true } });
  assert.deepEqual(sent, ['GET', 'PUT']);
});

/** The account that this browser kept last, from any tab. */
function keep(t: TestContext, accountId: string): void {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (before === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', before);
  });
  const localStorage = { getItem: () => JSON.stringify({ accountId }) };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage },
    configurable: true,
  });
}

await test('a write waits after another tab signed in to another account', (t) => {
  const rechecks = pageOf(t, true);
  keep(t, 'a');
  for (const path of heldPaths) assert.equal(holdsWrite(path), false, path);
  keep(t, 'b');
  for (const path of heldPaths) assert.equal(holdsWrite(path), true, path);
  for (const path of freePaths) assert.equal(holdsWrite(path), false, path);
  assert.equal(rechecks(), heldPaths.length);
});

await test('a change of the settings names the account of the page', async (t) => {
  t.mock.method(webLogger, 'emit', () => {});
  let status = 200;
  const asked: (string | undefined)[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    asked.push(request.url.split('?')[1]);
    return Response.json({}, { status });
  });
  startClient('https://notes.example.test');
  const rechecks = pageOf(t, true);
  await changePreferences({ spellCheck: true });
  assert.deepEqual(asked, ['accountId=a']);
  assert.equal(rechecks(), 0);
  status = 403;
  const refused = await changePreferences({ spellCheck: true });
  assert.equal(refused.data, undefined);
  assert.equal(rechecks(), 1);
  showAccount(null);
  await changePreferences({ appearance: 'dark' });
  assert.deepEqual(asked, ['accountId=a', 'accountId=a', undefined]);
  assert.equal(rechecks(), 1);
});
