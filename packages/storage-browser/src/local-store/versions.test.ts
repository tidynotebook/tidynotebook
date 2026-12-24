import assert from 'node:assert/strict';
import test from 'node:test';
import { contentDigest } from '@tidynotebook/core';
import {
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import type { Draft } from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;

await test('a version is created while each read of the note is followed by a key', async (t) => {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  t.after(() => store.close());
  const served = startDocument('Text');
  await store.cacheServerNote(...place, {
    fileId: 'note',
    path: 'Plan.md',
    kind: 'note',
    revisionId: 'head',
    digest: await contentDigest('Text'),
    text: 'Text',
    document: served,
    epoch: 1,
  });
  let mine = served;
  const type = (text: string): Promise<unknown> => {
    const next = replaceDocumentText(mine, text);
    assert.ok(next.ok);
    const work = encodeDocumentDelta(
      next.value.document,
      documentStateVector(mine),
    );
    mine = next.value.document;
    return store.appendNoteWork(...note, 1, work, 'copy');
  };
  await type('Text 0');

  // The digest runs between the read of the text and the write.
  const keys: Promise<unknown>[] = [];
  const digestOf = crypto.subtle.digest.bind(crypto.subtle);
  t.mock.method(
    crypto.subtle,
    'digest',
    (...input: Parameters<SubtleCrypto['digest']>) => {
      keys.push(type(`Text ${'1'.repeat(keys.length + 1)}`));
      return digestOf(...input);
    },
  );
  const draft: Draft = {
    accountId: 'me',
    workspaceId: 'area',
    workingCopyId: 'copy',
    fileId: 'note',
    baseRevisionId: 'head',
    text: 'Text 0',
    path: 'Plan.md',
    deleted: false,
    sequence: 1,
  };
  const entry = await store.checkpoint(draft, null, {
    kind: 'document',
    epoch: 1,
  });
  t.mock.restoreAll();
  await Promise.all(keys);

  const revision = entry?.input.revisions[0];
  assert.ok(revision?.content.kind === 'markdown');
  const { work } = revision.content.document;
  assert.ok(work.kind === 'update');
  const sent = applyDocumentUpdate(served, work.update);
  assert.ok(sent.ok);
  const text = readDocumentText(sent.value.document);
  assert.match(text, /^Text 1+$/);
  assert.equal(await store.readRevisionText(...place, revision.id), text);

  const held = await store.readNoteDocument(...note);
  assert.ok(held);
  assert.equal(readDocumentText(held.bytes), readDocumentText(mine));
  const [waiting] = await store.waitingWords(...place);
  assert.equal(waiting?.fileId, 'note');
});
