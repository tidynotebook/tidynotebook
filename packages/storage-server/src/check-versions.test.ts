import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { checkVersions, purgeFiles } from '@tidynotebook/core';
import { actorOf, addMember, signUp } from '../testing/accounts.ts';
import {
  changeNote,
  refusalOf,
  valueOf,
  writeNote,
} from '../testing/content.ts';
import { openTestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import { openWorkspaceStore } from './workspace-store/index.ts';

void test('the server tells which versions it has, and nothing of another workspace', async (t) => {
  await using database = await openTestDatabase();
  const owner = await signUp(database, 'owner');
  const viewer = await signUp(database, 'viewer');
  const other = await signUp(database, 'other');
  const { workspaceId } = owner;
  await addMember(database, workspaceId, viewer, 'viewer');
  const store = openWorkspaceStore(database.appUrl, createDocumentService());
  t.after(() => store.close());
  const me = actorOf(owner, workspaceId, 'owner');
  const note = await writeNote(store, me, workspaceId, 'a.md', 'First\n');
  valueOf(await changeNote(store, me, workspaceId, note, { text: 'Second\n' }));
  const gone = await writeNote(store, me, workspaceId, 'b.md', 'Gone\n');
  valueOf(await changeNote(store, me, workspaceId, gone, 'delete'));
  valueOf(
    await purgeFiles(
      store,
      me,
      workspaceId,
      [gone.fileId],
      randomUUID(),
      'purge',
    ),
  );
  const foreign = await writeNote(
    store,
    actorOf(other, other.workspaceId, 'owner'),
    other.workspaceId,
    'c.md',
    'Foreign\n',
  );
  const versions = [
    { fileId: note.fileId, revisionId: note.head },
    { fileId: note.fileId, revisionId: randomUUID() },
    { fileId: gone.fileId, revisionId: gone.head },
    { fileId: foreign.fileId, revisionId: foreign.head },
    { fileId: randomUUID(), revisionId: randomUUID() },
  ];
  assert.deepEqual(
    valueOf(
      await checkVersions(
        store,
        actorOf(viewer, workspaceId, 'viewer'),
        workspaceId,
        versions,
      ),
    ),
    ['known', 'unknown', 'purged', 'unknown', 'unknown'],
  );
  assert.equal(
    refusalOf(
      await checkVersions(
        store,
        actorOf(other, workspaceId, 'owner'),
        workspaceId,
        versions,
      ),
    ),
    'forbidden',
  );
});
