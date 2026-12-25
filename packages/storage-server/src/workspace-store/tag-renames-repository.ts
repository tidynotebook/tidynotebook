/**
 * The repository of the renames of a tag.
 *
 * The lists are functions of the database, which check the member one time.
 * The changes of one note and of the state go through the row policies.
 */
import type {
  RenamedNote,
  TagRename,
  TagRenameException,
  TagRenameNoteChange,
  TagRenameNoteState,
  TagRenameReason,
  TagRenameRepository,
  TagRenameState,
} from '@tidynotebook/core';
import { tagRenameUndoDays } from '@tidynotebook/core';
import { and, asc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type pg from 'pg';
import { mostTagsPerNote } from '../note-tags.ts';
import { files } from '../schema.ts';
import { tagRenameNotes, tagRenames } from '../tag-renames-schema.ts';
import type { RepositoryContext } from './context.ts';

const firstFile = '00000000-0000-0000-0000-000000000000';
const mostRenames = 50;
const cleanupBatch = 1000;

const states: readonly TagRenameState[] = [
  'renaming',
  'renamed',
  'undoing',
  'undone',
];

function stateOf(value: string): TagRenameState {
  const state = states.find((known) => known === value);
  if (state === undefined)
    throw new Error('Tidy Notebook: a rename has an unknown state.');
  return state;
}

export function tagRenamesRepository(
  context: RepositoryContext,
): TagRenameRepository {
  const { client, db, workspaceId } = context;
  return {
    ...tagRenameChanges(context),

    async start(renameId, from, to): Promise<void> {
      await client.query(
        'select public.notesapp_start_tag_rename($1, $2, $3, $4, $5, $6, $7)',
        [
          workspaceId,
          renameId,
          from.name,
          to.name,
          from.key,
          mostTagsPerNote,
          tagRenameUndoDays,
        ],
      );
    },

    async list(renameId?: string): Promise<readonly TagRename[]> {
      const { rows } = await client.query(
        `select id as "renameId", from_name as "from", to_name as "to", state,
                started_at as "startedAt", expires_at as "undoUntil",
                waiting, renamed, kept, undone, not_undone as "notUndone"
         from public.notesapp_tag_renames($1, $2, $3)
         /* not null: renameId, from, to, state, startedAt, undoUntil, waiting, renamed, kept, undone, notUndone */`,
        [workspaceId, renameId ?? null, mostRenames],
      );
      return rows.map((row) => ({
        ...row,
        state: stateOf(row.state),
        startedAt: new Date(row.startedAt).toISOString(),
        undoUntil: new Date(row.undoUntil).toISOString(),
      }));
    },

    async candidates(
      key: string,
      after: string | null,
      limit: number,
    ): Promise<{ fileIds: readonly string[]; left: number }> {
      const { rows } = await client.query(
        `select file_id as "fileId", remaining
         from public.notesapp_tag_rename_candidates($1, $2, $3, $4, $5)
         /* not null: fileId, remaining */`,
        [workspaceId, key, mostTagsPerNote, after ?? firstFile, limit],
      );
      return {
        fileIds: rows.map(({ fileId }) => fileId),
        left: rows[0]?.remaining ?? 0,
      };
    },

    notes(
      renameId: string,
      state: TagRenameNoteState,
      limit: number,
    ): Promise<readonly RenamedNote[]> {
      return db
        .select({
          fileId: tagRenameNotes.fileId,
          undoWork: tagRenameNotes.undoWork,
          undoEpoch: tagRenameNotes.undoEpoch,
        })
        .from(tagRenameNotes)
        .where(
          and(
            eq(tagRenameNotes.workspaceId, workspaceId),
            eq(tagRenameNotes.renameId, renameId),
            eq(tagRenameNotes.state, state),
          ),
        )
        .orderBy(asc(tagRenameNotes.fileId))
        .limit(limit);
    },

    async exceptions(
      renameId: string,
      after: string | null,
      limit: number,
    ): Promise<readonly TagRenameException[]> {
      const rows = await db
        .select({
          fileId: tagRenameNotes.fileId,
          path: files.path,
          state: tagRenameNotes.state,
          reason: tagRenameNotes.reason,
        })
        .from(tagRenameNotes)
        .innerJoin(
          files,
          and(
            eq(files.workspaceId, tagRenameNotes.workspaceId),
            eq(files.id, tagRenameNotes.fileId),
          ),
        )
        .where(
          and(
            eq(tagRenameNotes.workspaceId, workspaceId),
            eq(tagRenameNotes.renameId, renameId),
            isNotNull(tagRenameNotes.reason),
            gt(tagRenameNotes.fileId, after ?? firstFile),
          ),
        )
        .orderBy(asc(tagRenameNotes.fileId))
        .limit(limit);
      return rows.flatMap(({ fileId, path, state, reason }) =>
        reason !== null &&
        (state === 'renamed' || state === 'kept' || state === 'left')
          ? [{ fileId, path, state, reason: reason satisfies TagRenameReason }]
          : [],
      );
    },
  };
}

/** The changes of the state of a rename and of its notes. */
function tagRenameChanges({
  client,
  db,
  workspaceId,
}: RepositoryContext): Pick<
  TagRenameRepository,
  'setState' | 'claim' | 'setNote'
> {
  return {
    async setState(
      renameId: string,
      state: TagRenameState,
      days: number,
    ): Promise<void> {
      await db
        .update(tagRenames)
        .set({
          state,
          expiresAt: sql`greatest(${tagRenames.expiresAt}, now() + make_interval(days => ${days}))`,
        })
        .where(
          and(
            eq(tagRenames.workspaceId, workspaceId),
            eq(tagRenames.id, renameId),
          ),
        );
    },

    async claim(
      renameId: string,
      fileId: string,
      state: TagRenameState,
      note: TagRenameNoteState,
    ): Promise<boolean> {
      const { rows } = await client.query(
        `select n.file_id
         from tag_rename_notes n
         join tag_renames r on r.workspace_id = n.workspace_id and r.id = n.rename_id
         where n.workspace_id = $1 and n.rename_id = $2 and n.file_id = $3
           and n.state = $4 and r.state = $5
         for update of n`,
        [workspaceId, renameId, fileId, note, state],
      );
      return rows.length > 0;
    },

    async setNote(
      renameId: string,
      fileId: string,
      { state, reason, undoWork = null, undoEpoch = null }: TagRenameNoteChange,
    ): Promise<void> {
      await db
        .update(tagRenameNotes)
        .set({ state, reason, undoWork, undoEpoch })
        .where(
          and(
            eq(tagRenameNotes.workspaceId, workspaceId),
            eq(tagRenameNotes.renameId, renameId),
            eq(tagRenameNotes.fileId, fileId),
          ),
        );
    },
  };
}

/** Deletes the renames with no undo any more, some rows in each statement. */
export async function cleanupTagRenames(
  withClient: <T>(run: (client: pg.PoolClient) => Promise<T>) => Promise<T>,
): Promise<number> {
  let total = 0;
  for (;;) {
    const { rows } = await withClient((client) =>
      client.query(
        'select public.notesapp_cleanup_tag_renames($1) as removed /* not null: removed */',
        [cleanupBatch],
      ),
    );
    const count = rows[0]?.removed ?? 0;
    if (count === 0) return total;
    total += count;
  }
}
