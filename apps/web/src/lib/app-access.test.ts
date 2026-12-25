import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  noAppAccess,
  parseAppAccess,
  withAppAccess,
  withoutAppAccess,
} from './app-access-kept.ts';
import { openedNow, trueAppAccess } from './app-access.ts';

const mark = (path: string, movedFrom: string | null = null) => ({
  path,
  movedFrom,
});
const file = (path: string, fileId = path) => ({ fileId, path });

await test('a file that is in a read-only folder again is no news', () => {
  const news = {
    opened: [file('New/a.md'), file('New/deep/b.md'), file('Open/c.md')],
    markedFolders: [],
  };
  assert.deepEqual(trueAppAccess([mark('New')], news), {
    opened: [file('Open/c.md')],
    markedFolders: [],
  });
});

await test('only the highest new folder that took the mark is news', () => {
  const marks = [mark('Work'), mark('New', 'Work'), mark('New/deep', 'Work')];
  assert.deepEqual(
    trueAppAccess(marks, {
      opened: [],
      markedFolders: ['New', 'New/deep'],
    }),
    { opened: [], markedFolders: ['New'] },
  );
});

await test('the new name of a folder is no news', () => {
  const news = { opened: [], markedFolders: ['Job'] };
  assert.deepEqual(trueAppAccess([mark('Job')], news), noAppAccess);
  // The old name has no mark any more.
  assert.deepEqual(trueAppAccess([mark('Job', 'Work')], news), noAppAccess);
});

await test('an open message names each file where it is now', () => {
  const opened = [file('Open/a.md', 'one'), file('Open/b.md', 'two')];
  const shown = (paths: Readonly<Record<string, string>>) =>
    openedNow([mark('Work')], opened, new Map(Object.entries(paths)));
  assert.deepEqual(shown({}), opened);
  assert.deepEqual(shown({ one: 'Work/a.md', two: 'Open/new.md' }), [
    file('Open/new.md', 'two'),
  ]);
});

await test('a closed message takes only its own news away', () => {
  const first = { opened: [file('Open/a.md', 'one')], markedFolders: [] };
  const second = {
    opened: [file('Open/b.md', 'two')],
    markedFolders: ['New'],
  };
  const both = withAppAccess(first, second);
  assert.equal(both.opened.length, 2);
  assert.deepEqual(withoutAppAccess(both, first), second);
  assert.deepEqual(
    withoutAppAccess(both, { opened: [], markedFolders: ['New'] }),
    { opened: both.opened, markedFolders: [] },
  );
  assert.deepEqual(withoutAppAccess(both, both), noAppAccess);
});

await test('news of a file that moved again has its last path', () => {
  const kept = withAppAccess(
    { opened: [file('a.md', 'one')], markedFolders: ['New'] },
    {
      opened: [file('Open/a.md', 'one'), file('b.md', 'two')],
      markedFolders: ['New', 'Next'],
    },
  );
  assert.deepEqual(kept, {
    opened: [file('Open/a.md', 'one'), file('b.md', 'two')],
    markedFolders: ['New', 'Next'],
  });
  assert.deepEqual(parseAppAccess(JSON.stringify(kept)), kept);
});

await test('a kept text of another shape gives no news', () => {
  for (const source of [null, '', 'x', '[]', '{}', '{"opened":[1,{"path":2}]}'])
    assert.deepEqual(parseAppAccess(source), noAppAccess);
});
