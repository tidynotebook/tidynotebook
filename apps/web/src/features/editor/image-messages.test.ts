import assert from 'node:assert/strict';
import test from 'node:test';
import { missingImages } from './image-messages.ts';
import type { WaitingImage } from './image-jobs.ts';

const failed = (
  fileName: string,
  problem = 'Too large.',
  canRetry = false,
): WaitingImage => ({
  id: fileName,
  note: { accountId: 'me', workspaceId: 'area', fileId: 'n', name: 'Plan' },
  fileName,
  state: 'failed',
  problem,
  canRetry,
  isKept: true,
});

await test('the messages name the files, the note and the cause', () => {
  const images = [
    failed('a.png'),
    { ...failed('up.png'), state: 'uploading' as const },
    failed('b.png', 'No connection.', true),
    failed('c.png'),
  ];
  assert.deepEqual(missingImages(images, true), [
    {
      ids: ['a.png', 'c.png'],
      message: '“a.png” and “c.png” are not in this note. Too large.',
      canRetry: false,
    },
    {
      ids: ['b.png'],
      message: '“b.png” is not in this note. No connection.',
      canRetry: true,
    },
  ]);
  assert.equal(
    missingImages([failed('a.png')], false)[0]?.message,
    '“a.png” is not in the note “Plan”. Too large.',
  );
});

await test('an image that only this page has says so', () => {
  const [message] = missingImages(
    [{ ...failed('a.png', 'No connection.', true), isKept: false }],
    true,
  );
  assert.equal(
    message?.message,
    '“a.png” is not in this note. No connection. This device could not store the file, so keep this page open.',
  );
});

await test('a long list of files is one short message', () => {
  const images = ['1', '2', '3', '4', '5'].map((name) => failed(name));
  const [message, ...others] = missingImages(images, true);
  assert.equal(others.length, 0);
  assert.equal(
    message?.message,
    '“1”, “2”, “3” and 2 more are not in this note. Too large.',
  );
  assert.equal(message.ids.length, 5);
});
