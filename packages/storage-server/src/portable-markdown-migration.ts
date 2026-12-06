/** Data migration from version 0.1.0 application references to file paths. */
import {
  commitChangeset,
  generateUUID,
  workspaceText,
  type DocumentService,
  verifyActor,
} from '@notesapp/core';
import {
  MarkdownLimitError,
  markdownLimits,
  prepareLegacyReferenceMigration,
} from '@notesapp/markdown';
import type pg from 'pg';
import { withMigrationSession } from './migration-session.ts';
import { workspaceTransactions } from './workspace-store/index.ts';

export type PortableMarkdownMigrationResult = {
  readonly revisedNotes: number;
  readonly deadReferences: number;
};

type LiveRow = {
  readonly workspace_id: string;
  readonly account_id: string;
  readonly file_id: string;
  readonly path: string;
  readonly head_revision_id: string;
  readonly markdown: string | null;
};

type ReferenceRow = {
  readonly kind: 'note' | 'attachment';
  readonly id: string;
  readonly path: string;
};

const noteBatchSize = 16;

/**
 * The portable form of one note, or `null` when the grammar refuses it.
 *
 * This run reads every live note at each start, before the server serves. A
 * note that a release before a limit of the grammar accepted can be over that
 * limit now. The grammar cannot read its references, so the note keeps its
 * text as it is, and the run goes on to the next note. One such note never
 * stops the server from starting.
 */
function portableNote(markdown: string, path: string) {
  try {
    return prepareLegacyReferenceMigration(markdown, path);
  } catch (error) {
    if (error instanceof MarkdownLimitError) return null;
    throw error;
  }
}

/** Rewrites every live legacy reference and records each unresolved target. */
export async function migratePortableMarkdown(
  database: string | pg.PoolClient,
  documents: DocumentService,
): Promise<PortableMarkdownMigrationResult> {
  return withMigrationSession(database, async (client) => {
    const store = workspaceTransactions(client, documents);
    let revisedNotes = 0;
    let deadReferences = 0;
    let after: readonly [string | null, string | null] = [null, null];
    for (;;) {
      const live = await client.query<LiveRow>(
        `
      select f.workspace_id, owner.account_id, f.id as file_id, f.path,
             f.head_revision_id,
             case when octet_length(c.markdown) <= $4 then c.markdown end as markdown
      from files f
      join lateral (
        select m.account_id from memberships m
        where m.workspace_id = f.workspace_id and m.role = 'owner'
        order by m.account_id limit 1
      ) owner on true
      join revisions r
        on r.workspace_id = f.workspace_id and r.id = f.head_revision_id
      join contents c
        on c.workspace_id = r.workspace_id and c.digest = r.content_digest
      where f.kind = 'note' and not f.deleted
        and ($1::uuid is null or (f.workspace_id, f.id) > ($1, $2::uuid))
      order by f.workspace_id, f.id
      limit $3`,
        [...after, noteBatchSize, markdownLimits.maxInputBytes],
      );
      const last = live.rows.at(-1);
      if (last === undefined) break;
      after = [last.workspace_id, last.file_id];
      for (const row of live.rows) {
        if (row.markdown === null) continue;
        const prepared = portableNote(row.markdown, row.path);
        if (
          prepared === null ||
          prepared.noteIds.size + prepared.attachmentIds.size === 0
        )
          continue;
        const workspaceId = row.workspace_id;
        const targets = await client.query<ReferenceRow>(
          `
          select 'note' as kind, f.id, f.path
          from files f
          join revisions r on r.workspace_id = f.workspace_id and r.id = f.head_revision_id
          where f.workspace_id = $1 and f.id = any($2::uuid[])
            and f.kind = 'note' and not f.deleted
          union all
          select 'attachment', r.id, f.path
          from revisions r
          join files f on f.workspace_id = r.workspace_id and f.id = r.file_id
          where r.workspace_id = $1 and r.id = any($3::uuid[])
            and f.kind = 'attachment' and not f.deleted`,
          [workspaceId, [...prepared.noteIds], [...prepared.attachmentIds]],
        );
        const notes = new Map<string, string>();
        const attachments = new Map<string, string>();
        for (const target of targets.rows) {
          const paths = target.kind === 'note' ? notes : attachments;
          paths.set(target.id, target.path);
        }
        const migrated = prepared.rewrite({ notes, attachments });
        for (const reference of migrated.deadReferences) {
          await client.query(
            `insert into portable_markdown_migration_report
               (workspace_id, source_path, reference)
             values ($1, $2, $3)
             on conflict do nothing`,
            [workspaceId, row.path, reference],
          );
          deadReferences += 1;
        }
        if (migrated.count === 0) continue;
        const verified = verifyActor(row.account_id, [
          { workspaceId, actions: ['read', 'write', 'history', 'purge'] },
        ]);
        if (!verified.ok)
          throw new Error('Tidy Notebook: the migration owner is not valid.');
        const outcome = await commitChangeset(
          store,
          verified.value,
          {
            workspaceId,
            mutationId: generateUUID(),
            deviceId: 'portable-markdown-migration',
            expectedHeads: { [row.file_id]: row.head_revision_id },
            revisions: [
              {
                id: generateUUID(),
                fileId: row.file_id,
                parents: [row.head_revision_id],
                path: row.path,
                deleted: false,
                // The migration writes the text into the document of the
                // note, so the note keeps its identities (record 0084).
                content: workspaceText(migrated.text, 1),
                clientTime: new Date().toISOString(),
                message: 'Make links portable.',
                restoredFrom: null,
              },
            ],
          },
          `portable-markdown-${row.head_revision_id}`,
        );
        if (!outcome.ok)
          throw new Error(
            `Tidy Notebook: portable Markdown migration failed with ${outcome.error.code}.`,
          );
        revisedNotes += 1;
      }
    }
    return { revisedNotes, deadReferences };
  });
}
