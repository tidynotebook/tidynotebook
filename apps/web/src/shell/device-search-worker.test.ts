import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalSearchFile } from '@tidynotebook/sync';
import type {
  DeviceSearchOutput,
  DeviceSearchReply,
} from './device-search-protocol.ts';

const posted: DeviceSearchOutput[] = [];
Object.defineProperty(globalThis, 'self', {
  value: { postMessage: (output: DeviceSearchOutput) => posted.push(output) },
  configurable: true,
});
const { default: handle } = await import('./device-search-worker.ts');

function ask(id: number, query: string): DeviceSearchReply {
  const reply = handle({ type: 'query', id, query });
  assert.ok(reply?.type === 'hits');
  return reply;
}

const notes = (count: number, word: (index: number) => string) =>
  Array.from({ length: count }, (_, index): LocalSearchFile => ({
    fileId: `n${String(index)}`,
    path: `n-${String(index).padStart(5, '0')}.md`,
    revisionId: 'r1',
    text: `# Note\n\n${word(index)}\n`,
  }));

await test('an answer before the end of the warm up is partial and the warm up says so', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  posted.length = 0;
  handle({
    type: 'sync',
    reset: true,
    upserts: notes(400, (index) => (index === 399 ? 'cobalt' : 'plain')),
    removes: [],
  });
  const early = ask(1, 'cobalt');
  assert.equal(early.complete, false);
  t.mock.timers.runAll();
  assert.deepEqual(posted, [{ type: 'warmed' }]);
  const late = ask(2, 'cobalt');
  assert.equal(late.complete, true);
  assert.deepEqual(
    late.hits.map((hit) => hit.fileId),
    ['n399'],
  );
});

await test('a query that fails answers so and the next one works', (t) => {
  const fold = t.mock.method(String.prototype, 'normalize', () => {
    throw new RangeError('Maximum call stack size exceeded');
  });
  assert.deepEqual(handle({ type: 'query', id: 7, query: 'é' }), {
    type: 'failed',
    id: 7,
  });
  fold.mock.restore();
  const next = handle({ type: 'query', id: 8, query: 'cobalt' });
  assert.equal(next?.type, 'hits');
});

await test('a change of one note after the warm up keeps the answer complete', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  posted.length = 0;
  handle({
    type: 'sync',
    reset: false,
    upserts: [
      { fileId: 'n5', path: 'n-00005.md', revisionId: 'r1', text: 'zebra' },
    ],
    removes: [],
  });
  t.mock.timers.runAll();
  const answer = ask(3, 'zebra');
  assert.equal(answer.complete, true);
  assert.deepEqual(
    answer.hits.map((hit) => hit.fileId),
    ['n5'],
  );
  assert.deepEqual(posted, []);
});

await test('the tags before the end of the warm up are partial and the warm up says so', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  posted.length = 0;
  handle({
    type: 'sync',
    reset: true,
    upserts: notes(3, (index) => (index === 2 ? '#plan' : 'plain')),
    removes: [],
  });
  assert.deepEqual(handle({ type: 'tags', id: 20 }), {
    type: 'tags',
    id: 20,
    tags: [],
    complete: false,
  });
  t.mock.timers.runAll();
  assert.deepEqual(posted, [{ type: 'warmed' }]);
  assert.deepEqual(handle({ type: 'tags', id: 21 }), {
    type: 'tags',
    id: 21,
    tags: [{ key: 'plan', name: 'plan', fileIds: ['n2'] }],
    complete: true,
  });
});

await test('the list of the search page counts every note and says when it can lack one', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  posted.length = 0;
  handle({
    type: 'sync',
    reset: true,
    upserts: notes(400, () => 'cobalt'),
    removes: [],
  });
  const list = (id: number) => {
    const reply = handle({
      type: 'list',
      id,
      query: 'cobalt',
      sort: 'name',
      limit: 50,
    });
    assert.ok(reply?.type === 'list');
    return reply;
  };
  assert.equal(list(1).complete, false);
  t.mock.timers.runAll();
  assert.deepEqual(posted, [{ type: 'warmed' }]);
  const { complete, total, notes: listed } = list(2);
  assert.equal(complete, true);
  assert.equal(total, 400);
  assert.equal(listed.length, 50);
  assert.equal(listed[0]?.fileId, 'n0');
});
