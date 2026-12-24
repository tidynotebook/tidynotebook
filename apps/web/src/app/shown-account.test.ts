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
