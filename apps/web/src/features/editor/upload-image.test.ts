import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { webLogger } from '../../logging.ts';
import { uploadImage } from './upload-image.ts';

const mine = { accountId: 'me', workspaceId: 'area' };
const store = { deviceId: 'device' };
const file = new File(['a'], 'a.png', { type: 'image/png' });

/** A server that names the accounts of `cookies`, one for each question. */
function server(t: TestContext, ...cookies: readonly (string | null)[]) {
  const writes: string[] = [];
  let asked = 0;
  configureClient('https://notes.example.test', undefined);
  t.mock.method(globalThis, 'fetch', (request: Request) => {
    if (request.method !== 'GET') {
      writes.push(request.url.replace('https://notes.example.test', ''));
      return Promise.resolve(
        Response.json({ objectId: 'o', digest: 'd' }, { status: 201 }),
      );
    }
    const accountId = cookies[asked] ?? null;
    asked += 1;
    return Promise.resolve(
      accountId === null
        ? Response.json({}, { status: 401 })
        : Response.json({ accountId }),
    );
  });
  return writes;
}

const other = {
  problem:
    'Another account is signed in now. Sign in with your account, then try again.',
  canRetry: true,
};
const upload = '/api/workspaces/area/attachments';

await test('an image goes up as the work of its account', async (t) => {
  const writes = server(t, 'me', 'me');
  const answer = await uploadImage(store, mine, file);
  assert.ok('path' in answer);
  assert.equal(writes.length, 2);
  assert.equal(writes[0], upload);
});

await test('an image does not go up with the session of another account', async (t) => {
  const writes = server(t, 'other');
  assert.deepEqual(await uploadImage(store, mine, file), other);
  assert.deepEqual(writes, []);
});

await test('an account that changes during the upload gets no image', async (t) => {
  const writes = server(t, 'me', 'other');
  assert.deepEqual(await uploadImage(store, mine, file), other);
  assert.deepEqual(writes, [upload]);
});

await test('an image waits when nobody is signed in', async (t) => {
  t.mock.method(webLogger, 'emit', () => {});
  const writes = server(t, null);
  assert.deepEqual(await uploadImage(store, mine, file), {
    problem: 'The session ended. Sign in again.',
    canRetry: true,
  });
  assert.deepEqual(writes, []);
});
