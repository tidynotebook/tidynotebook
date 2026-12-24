import assert from 'node:assert/strict';
import test from 'node:test';
import { createFactStore } from '../../lib/fact-store.ts';
import { createLiveNoteJoin } from './live-note-join.ts';

await test('an offline note joins when its first upload is accepted', () => {
  const accepted = createFactStore<boolean>(false, Object.is);
  let online = false;
  let attempts = 0;
  const room = createLiveNoteJoin(
    accepted,
    () => online,
    () => {
      attempts += 1;
    },
  );
  const stopWatching = room.watch(() => () => {});

  room.tryJoin();
  online = true;
  room.tryJoin();
  assert.equal(attempts, 0);

  accepted.set(true);
  assert.equal(attempts, 1);
  room.markJoined();
  room.tryJoin();
  assert.equal(attempts, 1);
  stopWatching();
});

await test('a live access refusal stops retries even after reconnecting', () => {
  const accepted = createFactStore(true, Object.is);
  let attempts = 0;
  const room = createLiveNoteJoin(
    accepted,
    () => true,
    () => {
      attempts += 1;
    },
  );

  room.tryJoin();
  assert.equal(attempts, 1);
  room.retire();
  room.reset();
  room.tryJoin();
  assert.equal(room.joined, false);
  assert.equal(attempts, 1);
});

await test('a retired note joins again when the account changes', () => {
  const accepted = createFactStore(true, Object.is);
  let attempts = 0;
  const room = createLiveNoteJoin(
    accepted,
    () => true,
    () => {
      attempts += 1;
    },
  );

  let changeAccount = (): void => {};
  const stopWatching = room.watch((listener) => {
    changeAccount = listener;
    return () => {
      changeAccount = () => {};
    };
  });

  room.retire();
  changeAccount();
  assert.equal(attempts, 1);
  room.markJoined();
  changeAccount();
  assert.equal(attempts, 1);
  room.retire();
  stopWatching();
  changeAccount();
  assert.equal(attempts, 1);
});
