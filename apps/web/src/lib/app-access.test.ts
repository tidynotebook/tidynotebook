import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  noAppAccess,
  parseAppAccess,
  withAppAccess,
} from './app-access-kept.ts';
import { appAccessNotices } from './app-access.ts';

const mark = (path: string, movedFrom: string | null = null) => ({
  path,
  movedFrom,
});
const file = (path: string, fileId = path) => ({ fileId, path });

await test('files that the server opened give one message', () => {
  const opened = [file('Open/a.md'), file('b.md')];
  assert.deepEqual(
    appAccessNotices([mark('Work')], { opened, markedFolders: [] }),
    [{ kind: 'opened', files: opened }],
  );
});

await test('a file that is in a read-only folder again gives no message', () => {
  const opened = [file('New/a.md'), file('New/deep/b.md')];
  assert.deepEqual(
    appAccessNotices([mark('New')], { opened, markedFolders: [] }),
    [],
  );
});

await test('a new folder that took the mark gives one message', () => {
  const marks = [mark('Work'), mark('New', 'Work'), mark('New/deep', 'Work')];
  assert.deepEqual(
    appAccessNotices(marks, {
      opened: [],
      markedFolders: ['New', 'New/deep'],
    }),
    [{ kind: 'copied', folder: 'New' }],
  );
});

await test('the new name of a folder gives no message', () => {
  const news = { opened: [], markedFolders: ['Job'] };
  assert.deepEqual(appAccessNotices([mark('Job')], news), []);
  // The old name has no mark any more.
  assert.deepEqual(appAccessNotices([mark('Job', 'Work')], news), []);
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
