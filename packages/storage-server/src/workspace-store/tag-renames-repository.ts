/**
 * The repository of the renames of a tag.
 *
 * The lists are functions of the database, which check the member one time.
 * The changes of one note and of the state go through the row policies.
 */
import type {
  EarlierNote,
  EarlierUndo,
  RenamedNote,
  TagRename,
  TagRenameException,
  TagRenameNoteChange,
  TagRenameNoteState,
  TagRenameReason,
  TagRenameRefusal,
  TagRenameRepository,
  TagRenameState,
} from '@tidynotebook/core';
import { tagRenameUndoDays } from '@tidynotebook/core';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type pg from 'pg';
import { mostTagsPerNote } from '../note-tags.ts';
import { files } from '../schema.ts';
import { tagRenameNotes, tagRenames } from '../tag-renames-schema.ts';
import type { RepositoryContext } from './context.ts';

const firstFile = '00000000-0000-0000-0000-000000000000';
const mostRenames = 50;
/** The renames that a workspace can still undo, and as many undone ones. */
const mostStoredRenames = 10;
const cleanupBatch = 1000;

const states: readonly TagRenameState[] = [
  'renaming',
  'renamed',
  'undoing',
  'undone',
];

const refusals: readonly TagRenameRefusal[] = [
  'mutation_reused',
  'tag_rename_open',
  'tag_rename_limit',
  'tag_rename_newer',
  'quota',
  'managed_quota',
];

function refusalOf(value: string | null | undefined): TagRenameRefusal | null {
  if (value === null || value === undefined) return null;
  const refusal = refusals.find((known) => known === value);
  if (refusal === undefined)
    throw new Error('Tidy Notebook: a rename has an unknown refusal.');
  return refusal;
}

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
    ...earlierRenames(context),

    async start(renameId, from, to): Promise<TagRenameRefusal | null> {
      const { rows } = await client.query(
        'select public.notesapp_start_tag_rename($1, $2, $3, $4, $5, $6, $7, $8, $9) as refusal',
        [
          workspaceId,
          renameId,
          from.name,
          from.key,
          to.name,
          to.key,
          mostTagsPerNote,
          tagRenameUndoDays,
          mostStoredRenames,
        ],
      );
      return refusalOf(rows[0]?.refusal);
    },

    async room(key): Promise<{ bytes: number; enough: boolean }> {
      const { rows } = await client.query(
        `select bytes, enough
           from public.notesapp_tag_rename_room($1, $2, $3)
           /* not null: bytes, enough */`,
        [workspaceId, key, mostTagsPerNote],
      );
      return {
        bytes: Number(rows[0]?.bytes ?? 0),
        enough: rows[0]?.enough ?? false,
      };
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
          places: tagRenameNotes.places,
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

    async fileIds(
      renameId: string,
      state: TagRenameNoteState,
    ): Promise<readonly string[]> {
      const rows = await db
        .select({ fileId: tagRenameNotes.fileId })
        .from(tagRenameNotes)
        .where(
          and(
            eq(tagRenameNotes.workspaceId, workspaceId),
            eq(tagRenameNotes.renameId, renameId),
            eq(tagRenameNotes.state, state),
          ),
        );
      return rows.map(({ fileId }) => fileId);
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

const sameBranch = (one: string, other: string): boolean =>
  one === other || one.startsWith(`${other}/`) || other.startsWith(`${one}/`);

/** The undo work of the other renames, which a new rename makes fit again. */
function earlierRenames({
  db,
  workspaceId,
}: RepositoryContext): Pick<
  TagRenameRepository,
  'hasEarlier' | 'earlierNotes' | 'setUndoWork'
> {
  const canBeUndone = and(
    eq(tagRenames.workspaceId, workspaceId),
    eq(tagRenames.state, 'renamed'),
    gt(tagRenames.expiresAt, sql`now()`),
  );
  return {
    async hasEarlier(renameId: string): Promise<boolean> {
      const found = await db
        .select({ id: tagRenames.id })
        .from(tagRenames)
        .where(and(canBeUndone, ne(tagRenames.id, renameId)))
        .limit(1);
      return found.length > 0;
    },

    async earlierNotes(
      renameId: string,
      fileId: string,
    ): Promise<readonly EarlierNote[]> {
      const [own] = await db
        .select({ fromKey: tagRenames.fromKey })
        .from(tagRenames)
        .where(
          and(
            eq(tagRenames.workspaceId, workspaceId),
            eq(tagRenames.id, renameId),
          ),
        );
      if (own === undefined) return [];
      const rows = await db
        .select({
          renameId: tagRenames.id,
          from: tagRenames.fromName,
          fromKey: tagRenames.fromKey,
          to: tagRenames.toName,
          toKey: tagRenames.toKey,
          undoWork: tagRenameNotes.undoWork,
          undoEpoch: tagRenameNotes.undoEpoch,
          places: tagRenameNotes.places,
        })
        .from(tagRenames)
        .innerJoin(
          tagRenameNotes,
          and(
            eq(tagRenameNotes.workspaceId, tagRenames.workspaceId),
            eq(tagRenameNotes.renameId, tagRenames.id),
          ),
        )
        .where(
          and(
            canBeUndone,
            ne(tagRenames.id, renameId),
            eq(tagRenameNotes.fileId, fileId),
            eq(tagRenameNotes.state, 'renamed'),
          ),
        )
        .orderBy(desc(tagRenames.startedAt), asc(tagRenames.id));
      const newer = [{ renameId, fromKey: own.fromKey }];
      return rows.map(({ fromKey, toKey, ...note }) => {
        const waitsFor = newer
          .filter((rename) => sameBranch(rename.fromKey, toKey))
          .map((rename) => rename.renameId);
        newer.push({ renameId: note.renameId, fromKey });
        return { ...note, waitsFor };
      });
    },

    async setUndoWork(
      fileId: string,
      { renameId, undoWork }: EarlierUndo,
    ): Promise<void> {
      await db
        .update(tagRenameNotes)
        .set({ undoWork })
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

/** The changes of the state of a rename and of its notes. */
function tagRenameChanges({
  client,
  db,
  workspaceId,
}: RepositoryContext): Pick<
  TagRenameRepository,
  'move' | 'hold' | 'release' | 'claim' | 'setNote'
> {
  return {
    async move(
      renameId: string,
      state: TagRenameState,
      days: number,
    ): Promise<TagRenameRefusal | null> {
      const { rows } = await client.query(
        'select public.notesapp_move_tag_rename($1, $2, $3, $4) as refusal',
        [workspaceId, renameId, state, days],
      );
      return refusalOf(rows[0]?.refusal);
    },

    async hold(
      renameId: string,
      stepId: string,
      seconds: number,
    ): Promise<boolean> {
      const held = await db
        .update(tagRenames)
        .set({
          stepId,
          stepUntil: sql`now() + make_interval(secs => ${seconds})`,
        })
        .where(
          and(
            eq(tagRenames.workspaceId, workspaceId),
            eq(tagRenames.id, renameId),
            or(
              isNull(tagRenames.stepUntil),
              lte(tagRenames.stepUntil, sql`now()`),
              eq(tagRenames.stepId, stepId),
            ),
          ),
        )
        .returning({ id: tagRenames.id });
      return held.length > 0;
    },

    async release(renameId: string, stepId: string): Promise<void> {
      await db
        .update(tagRenames)
        .set({ stepId: null, stepUntil: null })
        .where(
          and(
            eq(tagRenames.workspaceId, workspaceId),
            eq(tagRenames.id, renameId),
            eq(tagRenames.stepId, stepId),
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
      {
        state,
        reason,
        undoWork = null,
        undoEpoch = null,
        places = null,
      }: TagRenameNoteChange,
    ): Promise<void> {
      await db
        .update(tagRenameNotes)
        .set({ state, reason, undoWork, undoEpoch, places })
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
