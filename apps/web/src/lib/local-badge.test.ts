import assert from 'node:assert/strict';
import test from 'node:test';
import { syncWaitCapMs, syncWaitGraceMs } from './calm-sync-status.ts';
import {
  followLocalWaits,
  nextLocalDue,
  noteIsLocal,
  shownLocalNotes,
  syncHoldsSaves,
  type LocalWaits,
} from './local-badge.ts';
import type { NoteSummary } from './note-list.ts';

function note(
  fileId: string,
  facts: Partial<Pick<NoteSummary, 'localOnly' | 'unsent' | 'updatedAt'>>,
): NoteSummary {
  return {
    fileId,
    path: `${fileId}.md`,
    createdAt: '2026-12-17T10:00:00.000Z',
    updatedAt: facts.updatedAt ?? '2026-12-17T10:00:00.000Z',
    localOnly: facts.localOnly ?? false,
    unsent: facts.unsent ?? false,
  };
}

const none: LocalWaits = new Map();

await test('a note is local while it is new or holds an unsent save', () => {
  assert.equal(noteIsLocal(note('a', {})), false);
  assert.equal(noteIsLocal(note('a', { unsent: true })), true);
  assert.equal(noteIsLocal(note('a', { localOnly: true })), true);
});

await test('sync holds saves when it cannot send them', () => {
  assert.equal(syncHoldsSaves({ kind: 'in-step' }, true), false);
  assert.equal(syncHoldsSaves({ kind: 'sending' }, true), false);
  assert.equal(syncHoldsSaves({ kind: 'starting' }, true), false);
  assert.equal(syncHoldsSaves({ kind: 'in-step' }, false), true);
  assert.equal(syncHoldsSaves({ kind: 'waiting' }, true), true);
  assert.equal(syncHoldsSaves({ kind: 'stopped' }, true), true);
  assert.equal(syncHoldsSaves({ kind: 'attention', parked: 1 }, true), true);
  assert.equal(syncHoldsSaves({ kind: 'signed-out' }, true), true);
});

await test('a save that reaches the server in time never shows Local', () => {
  const saving = followLocalWaits(
    none,
    [note('a', { unsent: true })],
    0,
    false,
  );
  assert.deepEqual([...shownLocalNotes(saving)], []);
  assert.equal(nextLocalDue(saving), syncWaitGraceMs);
  const sent = followLocalWaits(saving, [note('a', {})], 600, false);
  assert.equal(sent.size, 0);
  assert.equal(nextLocalDue(sent), null);
});

await test('a save that waits past the grace period shows Local', () => {
  const notes = [note('a', { unsent: true })];
  const saving = followLocalWaits(none, notes, 0, false);
  const waited = followLocalWaits(saving, notes, syncWaitGraceMs, false);
  assert.deepEqual([...shownLocalNotes(waited)], ['a']);
  assert.equal(nextLocalDue(waited), null);
});

await test('a lost connection shows Local at once', () => {
  const waits = followLocalWaits(
    none,
    [note('a', { localOnly: true }), note('b', {})],
    0,
    true,
  );
  assert.deepEqual([...shownLocalNotes(waits)], ['a']);
});

await test('each new save starts the grace period again, up to the cap', () => {
  let waits = followLocalWaits(none, [note('a', { unsent: true })], 0, false);
  let at = 0;
  while (at + syncWaitGraceMs - 1 < syncWaitCapMs) {
    at += syncWaitGraceMs - 1;
    waits = followLocalWaits(
      waits,
      [note('a', { unsent: true, updatedAt: String(at) })],
      at,
      false,
    );
    assert.deepEqual([...shownLocalNotes(waits)], [], `at ${String(at)} ms`);
  }
  assert.equal(nextLocalDue(waits), syncWaitCapMs);
  waits = followLocalWaits(
    waits,
    [note('a', { unsent: true, updatedAt: String(at) })],
    syncWaitCapMs,
    false,
  );
  assert.deepEqual([...shownLocalNotes(waits)], ['a']);
});

await test('Local stays until the server has the note', () => {
  const offline = followLocalWaits(
    none,
    [note('a', { unsent: true })],
    0,
    true,
  );
  const online = followLocalWaits(
    offline,
    [note('a', { unsent: true, updatedAt: 'later' })],
    1,
    false,
  );
  assert.deepEqual([...shownLocalNotes(online)], ['a']);
  assert.equal(followLocalWaits(online, [note('a', {})], 2, false).size, 0);
});

await test('unchanged facts keep the same waits', () => {
  const notes = [note('a', { unsent: true }), note('b', {})];
  const waits = followLocalWaits(none, notes, 0, false);
  assert.equal(followLocalWaits(waits, notes, 1, false), waits);
  assert.equal(followLocalWaits(none, [note('b', {})], 0, false), none);
});
