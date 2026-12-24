import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalSearchFile } from '@tidynotebook/sync';
import type { DeviceSearchOutput } from './device-search-protocol.ts';

const posted: DeviceSearchOutput[] = [];
Object.defineProperty(globalThis, 'self', {
  value: { postMessage: (output: DeviceSearchOutput) => posted.push(output) },
  configurable: true,
});
const { default: handle } = await import('./device-search-worker.ts');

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
  const early = handle({ type: 'query', id: 1, query: 'cobalt' });
  assert.equal(early?.complete, false);
  t.mock.timers.runAll();
  assert.deepEqual(posted, [{ type: 'warmed' }]);
  const late = handle({ type: 'query', id: 2, query: 'cobalt' });
  assert.equal(late?.complete, true);
  assert.deepEqual(
    late?.hits.map((hit) => hit.fileId),
    ['n399'],
  );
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
  const answer = handle({ type: 'query', id: 3, query: 'zebra' });
  assert.equal(answer?.complete, true);
  assert.deepEqual(
    answer?.hits.map((hit) => hit.fileId),
    ['n5'],
  );
  assert.deepEqual(posted, []);
});
