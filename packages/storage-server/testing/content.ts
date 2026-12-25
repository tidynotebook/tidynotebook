import { randomUUID } from 'node:crypto';
import {
  commitChangeset,
  createFileChangeset,
  restoreRevision,
  updateFileChangeset,
  workspaceText,
  type Actor,
  type Result,
  type TaskWrite,
  type TaskWriteResult,
  type WorkspaceStore,
} from '@tidynotebook/core';
import type { TestDatabase } from './database.ts';

export const submission = () => ({
  mutationId: randomUUID(),
  deviceId: randomUUID(),
  clientTime: new Date().toISOString(),
});

/** The value of a result that must hold one. */
export function valueOf<T>(result: Result<T>): T {
  if (!result.ok)
    throw new Error(`The store answered ${JSON.stringify(result.error)}.`);
  return result.value;
}

/** The refusal of a result, or undefined for a success. */
export function refusalOf(result: Result<unknown>): string | undefined {
  return result.ok ? undefined : result.error.code;
}

export type Note = {
  readonly fileId: string;
  readonly path: string;
  readonly head: string;
};

/** The changeset of a new note, which a test can send more than one time. */
export function newNote(workspaceId: string, path: string, text: string) {
  return createFileChangeset({
    workspaceId,
    fileId: randomUUID(),
    revisionId: randomUUID(),
    path,
    content: workspaceText(text, 1),
    message: null,
    ids: submission(),
  });
}

export async function writeNote(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  path: string,
  text: string,
): Promise<Note> {
  const input = newNote(workspaceId, path, text);
  const saved = valueOf(
    await commitChangeset(store, actor, input, input.mutationId),
  );
  const revision = saved.revisions[0];
  if (revision === undefined) throw new Error('The save wrote no revision.');
  return { fileId: revision.fileId, path, head: revision.revisionId };
}

/** Saves a change of one note. A change with no text moves it to the trash. */
export function changeNote(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  note: Note,
  change: { readonly text: string; readonly path?: string } | 'delete',
) {
  const input = updateFileChangeset({
    workspaceId,
    fileId: note.fileId,
    revisionId: randomUUID(),
    expectedHead: note.head,
    path: (change === 'delete' ? undefined : change.path) ?? note.path,
    content: workspaceText(change === 'delete' ? '' : change.text, 1),
    deleted: change === 'delete',
    message: null,
    ids: submission(),
  });
  return commitChangeset(store, actor, input, input.mutationId);
}

/** Brings a version of a note back at a path, and gives the new head. */
export async function restoreNote(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  note: Note,
  version: string,
): Promise<Note> {
  const ids = submission();
  const saved = valueOf(
    await restoreRevision(
      store,
      actor,
      {
        workspaceId,
        fileId: note.fileId,
        targetRevisionId: version,
        expectedHead: note.head,
        revisionId: randomUUID(),
        path: note.path,
        message: null,
        ids,
      },
      ids.mutationId,
    ),
  );
  return movedNote(saved.revisions, note);
}

/** The note as an answer of the store left it. */
export function movedNote(
  revisions: readonly {
    readonly fileId: string;
    readonly path: string;
    readonly revisionId: string;
  }[],
  { fileId }: Note,
): Note {
  const revision = revisions.find((one) => one.fileId === fileId);
  if (revision === undefined) throw new Error('The save wrote no revision.');
  return { fileId, path: revision.path, head: revision.revisionId };
}

/** The text of each live note, by path. */
export async function textsOf(
  { admin }: TestDatabase,
  workspaceId: string,
): Promise<Record<string, string>> {
  const { rows } = await admin.query<{ path: string; text: string }>(
    `select f.path, c.markdown as text from files f
       join revisions r on r.workspace_id = f.workspace_id and r.id = f.head_revision_id
       join contents c on c.workspace_id = r.workspace_id and c.digest = r.content_digest
      where f.workspace_id = $1 and not f.deleted`,
    [workspaceId],
  );
  return Object.fromEntries(rows.map(({ path, text }) => [path, text]));
}

/** Saves a change of several notes in one changeset. */
export function changeNotes(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  changes: readonly {
    readonly note: Note;
    readonly text: string;
    readonly path: string;
    readonly restoredFrom?: string;
    readonly message?: string;
  }[],
) {
  const ids = submission();
  const inputs = changes.map((change) => {
    const { note, text, path, restoredFrom = null, message = null } = change;
    const input = updateFileChangeset({
      workspaceId,
      fileId: note.fileId,
      revisionId: randomUUID(),
      expectedHead: note.head,
      path,
      content: workspaceText(text, 1),
      deleted: false,
      message,
      ids,
    });
    return {
      ...input,
      revisions: input.revisions.map((one) => ({ ...one, restoredFrom })),
    };
  });
  const [first] = inputs;
  if (first === undefined) throw new Error('Give one change or more.');
  const input = {
    ...first,
    expectedHeads: Object.fromEntries(
      inputs.flatMap(({ expectedHeads }) => Object.entries(expectedHeads)),
    ),
    revisions: inputs.flatMap(({ revisions }) => revisions),
  };
  return commitChangeset(store, actor, input, input.mutationId);
}

export function writeTask(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  taskId: string,
  command: TaskWrite,
): Promise<Result<TaskWriteResult>> {
  const mutationId = randomUUID();
  return store.transact(actor, workspaceId, (tx) =>
    tx.tasks().write({
      taskId,
      mutationId,
      deviceId: randomUUID(),
      digest: mutationId,
      grantId: null,
      command,
    }),
  );
}

/** The number of rows that each table holds for one workspace. */
export async function rowsOf(
  { admin }: TestDatabase,
  workspaceId: string,
): Promise<Record<string, number>> {
  const { rows: tables } = await admin.query<{ name: string }>(
    `select c.relname as name from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id'
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and not a.attisdropped
      order by 1`,
  );
  const counts: Record<string, number> = {};
  for (const { name } of tables) {
    const { rows } = await admin.query<{ held: number }>(
      `select count(*)::int as held from ${name} where workspace_id = $1`,
      [workspaceId],
    );
    counts[name] = rows[0]?.held ?? 0;
  }
  return counts;
}
