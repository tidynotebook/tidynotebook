import assert from 'node:assert/strict';
import test from 'node:test';
import type { ArchivePlanRow, ObjectStore } from '@tidynotebook/storage-server';
import { AttemptCounters } from '../plugins/attempt-store.ts';
import {
  checkedLooksPerHour,
  exportLooks,
  isCheckedWhole,
  looksPerHour,
} from './export-looks.ts';

const signal = new AbortController().signal;
const picture: ArchivePlanRow = {
  fileId: 'picture',
  path: 'attachments/roof.png',
  kind: 'attachment',
  headRevisionId: 'picture-1',
  size: 3,
  updatedAt: new Date('2026-12-26T00:00:00Z'),
  image: { digest: 'd', objectId: 'o' },
};
const note: ArchivePlanRow = { ...picture, kind: 'note', image: null };

const gone = new Set(['picture']);
const looksOf = (kind: ObjectStore['kind']) =>
  exportLooks(
    { objects: { kind }, missingImages: () => Promise.resolve(gone) },
    new AttemptCounters(),
  );

await test('an account that used its looks gets its export with no look', async () => {
  const look = looksOf('s3');
  const check = (account: string) =>
    look(account, 'w', [picture], false, signal);
  const download = () => look('a', 'w', [picture], true, signal);
  // An export with no picture asks the storage nothing, so it is no look.
  assert.equal(await look('a', 'w', [note], false, signal), gone);
  for (let count = 0; count < looksPerHour; count += 1)
    assert.equal(await check('a'), gone);
  assert.equal(await check('a'), 'look_limit');
  assert.equal(await check('b'), gone);
  // The download of each checked part still looks as its check did.
  for (let count = 0; count < checkedLooksPerHour; count += 1)
    assert.equal(await download(), gone);
  assert.equal(await download(), 'look_limit');
});

await test('a storage in a folder has no limit of looks', async () => {
  const look = looksOf('filesystem');
  for (let count = 0; count <= checkedLooksPerHour; count += 1)
    assert.equal(await look('a', 'w', [picture], false, signal), gone);
});

await test('a download needs no look when its check named no missing picture', () => {
  const whole = (cursor: string) => `${cursor}-whole`;
  const part = { cursor: 'start', digest: 'start-whole' };
  assert.equal(isCheckedWhole('GET', part, whole), true);
  assert.equal(isCheckedWhole('HEAD', part, whole), false);
  assert.equal(isCheckedWhole('GET', null, whole), false);
  for (const digest of [undefined, 'start-without-one'])
    assert.equal(isCheckedWhole('GET', { ...part, digest }, whole), false);
});
