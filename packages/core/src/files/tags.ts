/** Permission checked reads of the tags of the accepted live notes. */
import type { Actor } from '../identity/actor.ts';
import { ok, type Result } from './model.ts';
import { permitRead } from './permit.ts';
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
  'role' | 'tags' | 'taggedNotes'
>;

/** A `WorkspaceStore`, for these reads alone. */
export type TagStore = {
  readonly transact: <T>(
    actor: Actor,
    workspaceId: string,
    run: (tx: TagReads) => Promise<T>,
    options?: TransactOptions,
  ) => Promise<T>;
};

export const maxTagPageSize = 500;
export const maxTaggedNotePageSize = 100;

type Position<After> = {
  readonly limit?: number | undefined;
  readonly after?: After | undefined;
};

/** Reads one row more than a page holds, which tells whether a page follows. */
async function readPage<Row>(
  store: TagStore,
  actor: Actor,
  workspaceId: string,
  size: { readonly asked: number | undefined; readonly most: number },
  read: (tx: TagReads, limit: number) => Promise<readonly Row[]>,
): Promise<Result<{ rows: readonly Row[]; last: Row | null }>> {
  const limit = Math.max(
    1,
    Math.min(Math.trunc(size.asked ?? size.most), size.most),
  );
  return store.transact<Result<{ rows: readonly Row[]; last: Row | null }>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const found = await read(tx, limit + 1);
      const rows = found.slice(0, limit);
      const last = found.length > limit ? (rows.at(-1) ?? null) : null;
      return ok({ rows, last });
    },
    { readOnly: true },
  );
}

/** Lists the tags in the order of their keys, after the key `after`. */
export async function listTags(
  store: TagStore,
  actor: Actor,
  workspaceId: string,
  { limit, after }: Position<string> = {},
): Promise<Result<{ tags: readonly TagCount[]; next: string | null }>> {
  const page = await readPage(
    store,
    actor,
    workspaceId,
    { asked: limit, most: maxTagPageSize },
    (tx, count) => tx.tags(count, after),
  );
  if (!page.ok) return page;
  const { rows, last } = page.value;
  return ok({ tags: rows, next: last === null ? null : last.key });
}

/** Lists the live notes that have the tag `key` or a tag below it, by path. */
export async function listTaggedNotes(
  store: TagStore,
  actor: Actor,
  workspaceId: string,
  key: string,
  { limit, after }: Position<TaggedNoteBoundary> = {},
): Promise<
  Result<{ notes: readonly TaggedNote[]; next: TaggedNoteBoundary | null }>
> {
  const page = await readPage(
    store,
    actor,
    workspaceId,
    { asked: limit, most: maxTaggedNotePageSize },
    (tx, count) => tx.taggedNotes(key, count, after),
  );
  if (!page.ok) return page;
  const { rows, last } = page.value;
  return ok({ notes: rows, next: last });
}
