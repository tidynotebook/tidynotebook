import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteForGood } from './delete-for-good.ts';

type Answer = Awaited<ReturnType<Parameters<typeof deleteForGood>[2]>>;

/** Deletes `fileIds`, and logs each call to the device and to the server. */
async function run(
  fileIds: readonly string[],
  answer: (fileIds: readonly string[]) => Answer | Promise<Answer>,
  { fails = false, live = [] }: { fails?: boolean; live?: string[] } = {},
) {
  const log: [string, ...string[]][] = [];
  const marked = new Set<string>();
  const result = deleteForGood(
    {
      accountId: 'me',
      workspaceId: 'area',
      store: {
        setDeletedHere: async (_account, _area, ids, isDeleted) => {
          log.push([isDeleted ? 'mark' : 'unmark', ...ids]);
          if (fails) throw new Error('The device is full.');
          const taken = ids.filter((id) => !live.includes(id));
          for (const id of taken)
            if (isDeleted) marked.add(id);
            else marked.delete(id);
          return taken;
        },
        forgetPurgedFiles: async (_account, _area, ids) => {
          log.push(['forget', ...ids]);
          if (fails) throw new Error('The device is full.');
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
    localFailure: false,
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

await test('a device that takes no write still deletes on the server', async () => {
  const { result } = await run(['one'], deletesAll, { fails: true });
  assert.deepEqual(result, {
    deletedIds: new Set(['one']),
    refusal: null,
    localFailure: true,
  });
});
