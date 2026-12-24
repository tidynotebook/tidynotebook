import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { commitChangeset, type ChangesetInput } from '@tidynotebook/core';
import { updateActors } from '@tidynotebook/note-document';
import { actorOf, addMember, signUp } from '../../testing/accounts.ts';
import { refusalOf, valueOf, writeNote } from '../../testing/content.ts';
import { openTestDatabase } from '../../testing/database.ts';
import { createDocumentService } from '../document-service.ts';
import { openWorkspaceStore } from './index.ts';

const documents = createDocumentService();

void test('one statement names the authors of each revision of a changeset', async (t) => {
  await using database = await openTestDatabase();
  const store = openWorkspaceStore(database.appUrl, documents);
  t.after(() => store.close());
  const owner = await signUp(database, 'owner');
  const { workspaceId } = owner;
  const member = await signUp(database, 'member');
  await addMember(database, workspaceId, member, 'editor');
  const actor = actorOf(owner, workspaceId, 'owner');

  /** The next save of two notes, where the member wrote the second text. */
  const saveOf = async (round: string, canWrite: boolean) => {
    const revisions: ChangesetInput['revisions'][number][] = [];
    const heads: Record<string, string> = {};
    for (const name of ['mine', 'theirs']) {
      const note = await writeNote(
        store,
        actor,
        workspaceId,
        `${name} ${round}.md`,
        'Start.',
      );
      const { rows } = await database.admin.query<{ bytes: Uint8Array }>(
        'select bytes from note_documents where workspace_id = $1 and file_id = $2',
        [workspaceId, note.fileId],
      );
      const bytes = rows[0]?.bytes;
      assert.ok(bytes);
      const vector = documents.stateVector(bytes);
      const edited = valueOf(documents.replaceText(bytes, `Start. ${name}`));
      const update = documents.delta(edited.bytes, vector);
      const observed = documents.observe(bytes);
      if (name === 'theirs')
        for (const client of updateActors(update, vector, observed).clientIds)
          await database.admin.query(
            `insert into note_client_bindings
               (workspace_id, file_id, epoch, client_id, account_id, can_write)
             values ($1, $2, 1, $3, $4, $5)`,
            [workspaceId, note.fileId, client, member.accountId, canWrite],
          );
      heads[note.fileId] = note.head;
      revisions.push({
        id: randomUUID(),
        fileId: note.fileId,
        parents: [note.head],
        path: note.path,
        deleted: false,
        content: {
          kind: 'markdown',
          document: { work: { kind: 'update', update }, epoch: 1, observed },
        },
        clientTime: new Date().toISOString(),
        message: null,
        restoredFrom: null,
      });
    }
    return {
      workspaceId,
      mutationId: randomUUID(),
      deviceId: randomUUID(),
      expectedHeads: heads,
      revisions,
    };
  };
  const authorsOf = async (input: ChangesetInput) => {
    const { rows } = await database.admin.query<{ account_id: string }>(
      `select account_id from revision_contributors
        where workspace_id = $1 and revision_id = any($2::uuid[])
        order by array_position($2::uuid[], revision_id)`,
      [workspaceId, input.revisions.map(({ id }) => id)],
    );
    return rows.map((row) => row.account_id);
  };

  const good = await saveOf('one', true);
  const query = t.mock.method(pg.Client.prototype, 'query');
  valueOf(await commitChangeset(store, actor, good, 'one'));
  const inserts = query.mock.calls.filter(({ arguments: [text] }) =>
    String(text).startsWith('insert into revision_contributors'),
  );
  query.mock.restore();
  assert.equal(inserts.length, 1);
  assert.deepEqual(await authorsOf(good), [owner.accountId, member.accountId]);

  const refused = await saveOf('two', false);
  assert.equal(
    refusalOf(await commitChangeset(store, actor, refused, 'two')),
    'invalid_content',
  );
  assert.deepEqual(await authorsOf(refused), []);
});
