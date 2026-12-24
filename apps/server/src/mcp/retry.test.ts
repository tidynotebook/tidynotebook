import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContractAnswer, ContractInput } from './registry.ts';
import { withWriteRetries } from './retry.ts';

const unavailable = { status: 503, body: { code: 'storage_unavailable' } };
const saved = { status: 200, body: {} };
const write = { body: { mutationId: 'one', text: 'A line.' } };

/** Answers each call with the next answer, which takes `callMs`. */
function rig(
  answers: readonly ContractAnswer[],
  callMs = 0,
  clientLeft = () => false,
) {
  let clock = 0;
  const sent: (ContractInput | undefined)[] = [];
  const pauses: number[] = [];
  const call = withWriteRetries(
    (_id, input) => {
      const answer = answers[sent.length];
      assert.ok(answer, 'The write was sent too many times.');
      sent.push(input);
      clock += callMs;
      return Promise.resolve(answer);
    },
    clientLeft,
    () => clock,
    (ms) => {
      pauses.push(ms);
      clock += ms;
      return Promise.resolve();
    },
  );
  return { call, sent, pauses };
}

await test('a write that finds no storage is sent again with the same body', async () => {
  const { call, sent, pauses } = rig([unavailable, unavailable, saved]);
  assert.equal(await call('commitChangeset', write), saved);
  assert.deepEqual(sent, [write, write, write]);
  assert.deepEqual(pauses, [250, 1000]);
});

await test('a write gets two new tries at most', async () => {
  const { call, sent } = rig([unavailable, unavailable, unavailable]);
  assert.equal(await call('commitChangeset', write), unavailable);
  assert.equal(sent.length, 3);
});

await test('only a write with an identity and an unavailable storage is sent again', async () => {
  for (const [input, answer] of [
    [write, saved],
    [write, { status: 409, body: { code: 'path_conflict' } }],
    [write, { status: 503, body: { code: 'storage_busy' } }],
    [write, { status: 503, body: undefined }],
    [{ body: { text: 'A line.' } }, unavailable],
    [undefined, unavailable],
  ] as const) {
    const { call, sent } = rig([answer]);
    assert.equal(await call('commitChangeset', input), answer);
    assert.equal(sent.length, 1);
  }
});

await test('a write whose client left is not sent again', async () => {
  const { call, sent } = rig([unavailable], 0, () => true);
  assert.equal(await call('commitChangeset', write), unavailable);
  assert.equal(sent.length, 1);
});

await test('the writes of one tool call share one time limit', async () => {
  const { call, sent } = rig(
    [unavailable, unavailable, unavailable, unavailable],
    4500,
  );
  assert.equal(await call('commitChangeset', write), unavailable);
  assert.equal(sent.length, 3);
  assert.equal(await call('commitChangeset', write), unavailable);
  assert.equal(sent.length, 4);
});
