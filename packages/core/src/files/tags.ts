/** Permission checked reads of the tags of the accepted live notes. */
import type { Actor } from '../identity/actor.ts';
import { ok, type Result } from './model.ts';
import { permitRead, stableRead } from './permit.ts';
import type { TransactOptions, WorkspaceTransaction } from './ports.ts';

/** One tag and how many live notes have it or a tag below it. */
export type TagCount = {
  /** The form of the name that decides whether two tags are one. */
  readonly key: string;
  /** The spelling that most of these notes use, without `#`. */
  readonly name: string;
  readonly notes: number;
};

export type TaggedNote = {
  readonly fileId: string;
  readonly path: string;
  readonly revisionId: string;
};

export type TaggedNoteBoundary = Pick<TaggedNote, 'path' | 'fileId'>;

/** The part of a transaction that these reads use. */
export type TagReads = Pick<
  WorkspaceTransaction,
  'role' | 'tags' | 'taggedNotes' | 'notesToRead'
>;

/** A live note whose tags no server read yet. */
export type UnreadNote = {
  readonly fileId: string;
  readonly revisionId: string;
  readonly text: string;
};

export type TagFill = {
  /**
   * Reads the tags of the notes that have none in the index yet, with the
   * rights of the actor. The answer comes at the end or after a short time,
   * and the work then goes on.
   */
  readonly fillTags: (actor: Actor, workspaceId: string) => Promise<void>;
};

/** A `WorkspaceStore`, for these reads alone. */
export type TagStore = Partial<TagFill> & {
  readonly transact: <T>(
    actor: Actor,
    workspaceId: string,
    run: (tx: TagReads) => Promise<T>,
    options?: TransactOptions,
  ) => Promise<T>;
};

export const maxTagPageSize = 500;
export const maxTaggedNotePageSize = 100;

type TagListing = {
  /** The live notes that are not in the answer yet. 0 for a complete answer. */
  readonly notesToRead: number;
};

type Position<After> = {
  readonly limit?: number | undefined;
  readonly after?: After | undefined;
};

type Page<Row> = {
  readonly rows: readonly Row[];
  readonly last: Row | null;
  readonly notesToRead: number;
};

/**
 * Reads one row more than a page holds, which tells whether a page follows.
 * When the server did not read the tags of each note yet, the page starts that
 * work, waits for it for a short time, and then reads again.
 */
async function readPage<Row>(
  store: TagStore,
  actor: Actor,
  workspaceId: string,
  size: { readonly asked: number | undefined; readonly most: number },
  read: (tx: TagReads, limit: number) => Promise<readonly Row[]>,
  options: TransactOptions = stableRead,
): Promise<Result<Page<Row>>> {
  const limit = Math.max(
    1,
    Math.min(Math.trunc(size.asked ?? size.most), size.most),
  );
  const once = () =>
    store.transact<Result<Page<Row>>>(
      actor,
      workspaceId,
      async (tx) => {
        const permitted = await permitRead(tx, actor, workspaceId);
        if (!permitted.ok) return permitted;
        const notesToRead = await tx.notesToRead();
        const found = await read(tx, limit + 1);
        const rows = found.slice(0, limit);
        const last = found.length > limit ? (rows.at(-1) ?? null) : null;
        return ok({ rows, last, notesToRead });
      },
      options,
    );
  const page = await once();
  if (!page.ok || page.value.notesToRead === 0 || store.fillTags === undefined)
    return page;
  await store.fillTags(actor, workspaceId);
  return once();
}

/** Lists the tags in the order of their keys, after the key `after`. */
export async function listTags(
  store: TagStore,
  actor: Actor,
  workspaceId: string,
  { limit, after }: Position<string> = {},
): Promise<
  Result<TagListing & { tags: readonly TagCount[]; next: string | null }>
> {
  const page = await readPage(
    store,
    actor,
    workspaceId,
    { asked: limit, most: maxTagPageSize },
    (tx, count) => tx.tags(count, after),
    // The list counts the tags of all notes for each page.
    { ...stableRead, workload: 'bulkRead' },
  );
  if (!page.ok) return page;
  const { rows, last, notesToRead } = page.value;
  return ok({ tags: rows, next: last === null ? null : last.key, notesToRead });
}

/** Lists the live notes that have the tag `key` or a tag below it, by path. */
export async function listTaggedNotes(
  store: TagStore,
  actor: Actor,
  workspaceId: string,
  key: string,
  { limit, after }: Position<TaggedNoteBoundary> = {},
): Promise<
  Result<
    TagListing & {
      notes: readonly TaggedNote[];
      next: TaggedNoteBoundary | null;
    }
  >
> {
  const page = await readPage(
    store,
    actor,
    workspaceId,
    { asked: limit, most: maxTaggedNotePageSize },
    (tx, count) => tx.taggedNotes(key, count, after),
  );
  if (!page.ok) return page;
  const { rows, last, notesToRead } = page.value;
  return ok({ notes: rows, next: last, notesToRead });
}
