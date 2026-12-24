import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  SyncDocumentRecord,
  SyncUpdateRecord,
} from '@tidynotebook/api-client';
import { base64 } from './bytes.ts';
import { documentWorkOf } from './document-work.ts';

const work = new Uint8Array([1, 2]);
const state = new Uint8Array([3, 4]);
const note = {
  cursor: '7',
  fileId: 'note',
  revisionId: 'revision',
  path: 'Plan.md',
  deleted: false,
  digest: 'digest',
} as const;
const update: SyncUpdateRecord = {
  ...note,
  kind: 'update',
  kindOfFile: 'note',
  epoch: 2,
  update: base64(work),
  stateVector: base64(state),
};

await test('an update gives its work and the state of the server', () => {
  assert.deepEqual(documentWorkOf(update), {
    kind: 'update',
    bytes: work,
    epoch: 2,
    stateVector: state,
  });
  assert.equal(
    documentWorkOf({ ...update, stateVector: null })?.stateVector,
    null,
  );
});

await test('a whole document needs no state, and an attachment has no work', () => {
  const whole: SyncDocumentRecord = {
    ...note,
    kind: 'document',
    epoch: 2,
    document: base64(work),
  };
  assert.deepEqual(documentWorkOf(whole), {
    kind: 'document',
    bytes: work,
    epoch: 2,
  });
  assert.equal(
    documentWorkOf({
      ...update,
      kindOfFile: 'attachment',
      update: null,
      epoch: null,
      stateVector: null,
    }),
    null,
  );
});
