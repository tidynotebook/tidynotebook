/** Checks of what an engine announces of its session. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionNews } from './session-check.ts';

function news() {
  const heard: string[] = [];
  const session = createSessionNews((notice) =>
    heard.push(notice.kind === 'paused' ? notice.reason : notice.kind),
  );
  return { heard, session };
}

await test('a session state is news only when it changes', () => {
  const { heard, session } = news();
  session.note('ok');
  session.note('paused');
  session.note('paused');
  session.note('other-account');
  session.note('ok');
  assert.deepEqual(heard, ['session', 'other-account', 'resumed']);
});

await test('a pause is news again after the tab lost its lease', () => {
  const { heard, session } = news();
  session.note('paused');
  session.leaseLost();
  session.note('paused');
  session.note('paused');
  assert.deepEqual(heard, ['session', 'session']);
});

await test('only a pause is news again after the tab lost its lease', () => {
  const { heard, session } = news();
  session.leaseLost();
  session.note('ok');
  session.note('access-lost');
  session.leaseLost();
  session.note('access-lost');
  assert.deepEqual(heard, ['access-lost']);
});
