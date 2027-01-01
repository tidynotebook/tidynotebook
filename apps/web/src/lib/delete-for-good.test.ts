import assert from 'node:assert/strict';
import test from 'node:test';
import { showAccount } from '../app/shown-account.ts';
import { deleteForGood, localProblemMessage } from './delete-for-good.ts';

const show = (accountId: string) =>
  showAccount({ accountId, confirmed: true, recheck: () => undefined });
show('me');

type Answer = Awaited<ReturnType<Parameters<typeof deleteForGood>[2]>>;

/** Deletes `fileIds`, and logs each call to the device and to the server. */
async function run(
  fileIds: readonly string[],
  answer: (fileIds: readonly string[]) => Answer | Promise<Answer>,
  {
    unreadable = false,
    keepsRows = false,
    live = [],
    hasStore = true,
    holdsNotes = false,
  }: {
    unreadable?: boolean;
    keepsRows?: boolean;
    live?: string[];
    hasStore?: boolean;
    holdsNotes?: boolean;
  } = {},
) {
  const log: [string, ...string[]][] = [];
  const marked = new Set<string>();
  const result = deleteForGood(
    {
      accountId: 'me',
      workspaceId: 'area',
      holdsNotes: () => Promise.resolve(holdsNotes),
      store: !hasStore
        ? null
        : {
            setDeletedHere: async (_account, _area, ids, isDeleted) => {
              log.push([isDeleted ? 'mark' : 'unmark', ...ids]);
              if (unreadable) throw new Error('No read.');
              const taken = ids.filter((id) => !live.includes(id));
              for (const id of taken)
                if (isDeleted) marked.add(id);
                else marked.delete(id);
              return taken;
            },
            forgetPurgedFiles: async (_account, _area, ids) => {
              log.push(['forget', ...ids]);
              if (keepsRows) throw new Error('The device is full.');
            },
          },
    },
    fileIds,
    async (body) => {
      log.push(['request', ...body.fileIds]);
      return answer(body.fileIds);
    },
  );
  return { result: await result.catch(() => null), log, marked };
}

const deletesAll = (fileIds: readonly string[]): Answer => ({
  data: { purgedFileIds: fileIds },
});

await test('the device notes the choice before the request', async () => {
  const { result, log } = await run(['one', 'two'], deletesAll);
  assert.deepEqual(log, [
    ['mark', 'one', 'two'],
    ['request', 'one', 'two'],
    ['forget', 'one', 'two'],
  ]);
  assert.deepEqual(result, {
    deletedIds: new Set(['one', 'two']),
    refusal: null,
    localProblem: null,
  });
});

await test('a note that the server did not delete loses the choice', async () => {
  const { result, log, marked } = await run(['one', 'two'], () => ({
    data: { purgedFileIds: ['two'] },
  }));
  assert.deepEqual([...marked], ['two']);
  assert.deepEqual(log.at(-1), ['forget', 'two']);
  assert.deepEqual(result?.deletedIds, new Set(['two']));
});

for (const [name, answer, stays] of [
  ['refuses', () => ({ error: { status: 403 } }), false],
  ['fails', () => ({ error: { status: 503 } }), true],
  ['gives no answer', () => ({ error: new TypeError('No network.') }), true],
  ['answers with an exception', () => Promise.reject(new Error('No.')), true],
] as const)
  await test(`the choice ${stays ? 'stays' : 'ends'} when the server ${name}`, async () => {
    const { log, marked } = await run(['one'], answer);
    assert.equal(marked.has('one'), stays);
    assert.ok(!log.some(([call]) => call === 'forget'));
  });

await test('a refusal of a later part keeps the result of the first', async () => {
  const fileIds = Array.from({ length: 2500 }, (_, index) => `note ${index}`);
  let requests = 0;
  const { result, marked } = await run(fileIds, (part) => {
    requests += 1;
    return requests === 1 ? deletesAll(part) : { error: { status: 409 } };
  });
  assert.equal(requests, 2);
  assert.equal(result?.deletedIds.size, 1000);
  assert.deepEqual(result?.refusal, { error: { status: 409 } });
  assert.equal(marked.size, 1000);
});

await test('a note that is live on this device stays on the server', async () => {
  const { result, log } = await run(['one', 'two'], deletesAll, {
    live: ['one'],
  });
  assert.deepEqual(log, [
    ['mark', 'one', 'two'],
    ['request', 'two'],
    ['forget', 'two'],
  ]);
  assert.deepEqual(result?.deletedIds, new Set(['two']));
  const none = await run(['one'], deletesAll, { live: ['one'] });
  assert.deepEqual(none.log, [['mark', 'one']]);
});

await test('a device that does not forget the notes says so', async () => {
  const { result } = await run(['one'], deletesAll, { keepsRows: true });
  assert.deepEqual(result, {
    deletedIds: new Set(['one']),
    refusal: null,
    localProblem: 'forget',
  });
});

for (const [name, options] of [
  ['a store that it cannot read', { unreadable: true }],
  ['notes and no open store', { hasStore: false, holdsNotes: true }],
] as const)
  await test(`a device with ${name} deletes nothing`, async () => {
    const { result, log } = await run(['one'], deletesAll, options);
    assert.ok(!log.some(([call]) => call === 'request'));
    assert.deepEqual(result, {
      deletedIds: new Set(),
      refusal: null,
      localProblem: 'read',
    });
  });

await test('a browser that keeps no notes deletes on the server', async () => {
  const { result, log } = await run(['one'], deletesAll, { hasStore: false });
  assert.deepEqual(log, [['request', 'one']]);
  assert.deepEqual(result, {
    deletedIds: new Set(['one']),
    refusal: null,
    localProblem: null,
  });
});

for (const [localProblem, deleted, words] of [
  [null, ['one'], null],
  ['forget', ['one'], /^The server deleted the note\./],
  ['forget', ['one', 'two'], /^The server deleted the notes\./],
  ['read', [], /^No note was deleted, /],
  ['read', ['one'], /^Some notes were not deleted, /],
] as const)
  await test(`the message for ${String(localProblem)} after ${deleted.length} deleted notes`, () => {
    const message = localProblemMessage({
      localProblem,
      deletedIds: new Set(deleted),
    });
    if (words === null) assert.equal(message, null);
    else assert.match(message ?? '', words);
  });

await test('the next group stays when the account leaves the page', async (t) => {
  t.after(() => show('me'));
  const ids = Array.from({ length: 1001 }, (_, at) => String(at));
  const { result, log, marked } = await run(ids, (fileIds) => {
    show('other');
    return deletesAll(fileIds);
  });
  assert.equal(log.filter(([call]) => call === 'request').length, 1);
  assert.equal(result?.deletedIds.size, 1000);
  assert.ok(!marked.has('1000'));
});
