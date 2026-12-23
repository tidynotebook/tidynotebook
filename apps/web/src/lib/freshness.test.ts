import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkEnded,
  freshnessLine,
  freshnessPhoneLine,
  freshnessOf,
  keepsProof,
  noteCanBeBehind,
  resumeStartsCheck,
} from './freshness.ts';

const since = Date.parse('2026-12-11T10:00:00.000Z');
const before = '2026-12-08T10:00:00.000Z';
const after = '2026-12-11T10:00:02.000Z';

await test('no check means the notes are current', () => {
  assert.deepEqual(
    freshnessOf({
      checkingSince: null,
      currentAt: before,
      online: false,
      state: { kind: 'waiting' },
    }),
    { kind: 'current' },
  );
});

await test('a check ends only with an empty read after it started', () => {
  assert.equal(checkEnded(since, null), false);
  assert.equal(checkEnded(since, before), false);
  assert.equal(checkEnded(since, 'not a time'), false);
  assert.equal(checkEnded(since, after), true);
  assert.deepEqual(
    freshnessOf({
      checkingSince: since,
      currentAt: after,
      online: true,
      state: { kind: 'in-step' },
    }),
    { kind: 'current' },
  );
});

await test('an online check with old proof is checking, even when saves are in step', () => {
  for (const state of [
    { kind: 'starting' },
    { kind: 'in-step' },
    { kind: 'sending' },
  ] as const)
    assert.deepEqual(
      freshnessOf({
        checkingSince: since,
        currentAt: before,
        online: true,
        state,
      }),
      { kind: 'checking', since },
    );
});

await test('a note made while the check runs cannot be behind', () => {
  const checking = { kind: 'checking', since } as const;
  assert.equal(noteCanBeBehind(checking, null), true);
  assert.equal(noteCanBeBehind(checking, since + 1), false);
  assert.equal(noteCanBeBehind(checking, since), false);
});

await test('a check that starts after the note was made holds the note again', () => {
  const later = { kind: 'checking', since: since + 60_000 } as const;
  assert.equal(noteCanBeBehind(later, since), true);
});

await test('a note waits for no check that does not run', () => {
  assert.equal(noteCanBeBehind({ kind: 'current' }, null), false);
  assert.equal(
    noteCanBeBehind({ kind: 'stale', currentAt: before, syncing: true }, null),
    false,
  );
});

await test('a check that cannot run says when the copy was current', () => {
  assert.deepEqual(
    freshnessOf({
      checkingSince: since,
      currentAt: before,
      online: false,
      state: { kind: 'in-step' },
    }),
    { kind: 'stale', currentAt: before, syncing: false },
  );
  for (const state of [
    { kind: 'waiting' },
    { kind: 'signed-out' },
    { kind: 'stopped' },
    { kind: 'update-required' },
  ] as const)
    assert.equal(
      freshnessOf({
        checkingSince: since,
        currentAt: null,
        online: true,
        state,
      }).kind,
      'stale',
    );
});

await test('only a long time away starts a check on return', () => {
  assert.equal(resumeStartsCheck(5_000), false);
  assert.equal(resumeStartsCheck(60_000), true);
  assert.equal(resumeStartsCheck(3 * 86_400_000), true);
});

await test('a copy keeps its proof only over a short rest of the same copy', () => {
  const copy = { store: {}, accountId: 'a', workspaceId: 'w' };
  const proof = { copy, servedAt: since };
  assert.equal(keepsProof(proof, { ...copy }, since + 59_000), true);
  assert.equal(keepsProof(proof, copy, since + 60_000), false);
  assert.equal(keepsProof(null, copy, since), false);
  for (const other of [
    { ...copy, store: {} },
    { ...copy, accountId: 'b' },
    { ...copy, workspaceId: 'v' },
  ])
    assert.equal(keepsProof(proof, other, since), false);
});

await test('the header words name the state and the last update', () => {
  assert.equal(freshnessLine({ kind: 'current' }, ''), null);
  assert.equal(freshnessLine({ kind: 'checking', since }, ''), 'Updating');
  assert.equal(
    freshnessLine(
      { kind: 'stale', currentAt: before, syncing: true },
      '3 days ago',
    ),
    'Updated 3 days ago',
  );
  assert.equal(
    freshnessLine({ kind: 'stale', currentAt: null, syncing: true }, ''),
    'Still syncing',
  );
});

await test('a device that cannot reach the server does not claim to sync', () => {
  assert.equal(
    freshnessLine({ kind: 'stale', currentAt: null, syncing: false }, ''),
    'Not synced yet',
  );
});

await test('a phone says only how long ago, and the same words otherwise', () => {
  assert.equal(
    freshnessPhoneLine(
      { kind: 'stale', currentAt: before, syncing: true },
      '3d ago',
    ),
    '3d ago',
  );
  assert.equal(freshnessPhoneLine({ kind: 'checking', since }, ''), 'Updating');
  assert.equal(
    freshnessPhoneLine({ kind: 'stale', currentAt: null, syncing: true }, ''),
    'Still syncing',
  );
});

await test('a check that runs past its deadline lets the person edit', () => {
  assert.deepEqual(
    freshnessOf({
      checkingSince: since,
      currentAt: before,
      online: true,
      state: { kind: 'in-step' },
      timedOut: true,
    }),
    { kind: 'stale', currentAt: before, syncing: true },
  );
  assert.deepEqual(
    freshnessOf({
      checkingSince: since,
      currentAt: after,
      online: true,
      state: { kind: 'in-step' },
      timedOut: true,
    }),
    { kind: 'current' },
  );
});
