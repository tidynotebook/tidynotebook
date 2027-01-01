import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOneOpening } from './one-opening.ts';

const friday = { year: 2026, month: 12, day: 25 };
const saturday = { year: 2026, month: 12, day: 26 };

await test('a second press for the same date opens the note that is on its way', async () => {
  const opening = createOneOpening();
  const heard: string[] = [];
  const { promise: made, resolve: make } = Promise.withResolvers<void>();
  assert.equal(
    opening.join(friday, () => {}),
    null,
  );
  const first = opening.run(
    friday,
    () => {
      heard.push('first');
      return false;
    },
    async (tell) => {
      await made;
      return tell('note-1', 'Friday.md') !== false;
    },
  );
  const second = opening.join(friday, () => {
    heard.push('second');
  });
  assert.equal(await opening.join(saturday, () => {}), false);
  make();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.deepEqual(heard, ['first', 'second']);
  assert.equal(
    opening.join(friday, () => {}),
    null,
  );
});

await test('an open stops when no press wants it', async () => {
  const opening = createOneOpening();
  const opened = await opening.run(
    friday,
    () => false,
    (tell) => Promise.resolve(tell('note-1', 'Friday.md') !== false),
  );
  assert.equal(opened, false);
  assert.equal(
    opening.join(friday, () => {}),
    null,
  );
});
