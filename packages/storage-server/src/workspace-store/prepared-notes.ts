/**
 * The parse of the notes of a large move before its transaction.
 *
 * A move parses its notes for the links that change and for the search index.
 * This module reads the notes in short transactions, parses them in the worker
 * with no transaction open, and keeps the results for the transaction of the
 * move, so that transaction is short.
 *
 * A result is only a saving of time. The transaction decides the access, the
 * heads and the text as before, and takes a result only for the same text at
 * the same path. It parses every other note itself.
 */
import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import {
  isOperationalError,
  maxFilesPerChangeset,
  planChangeset,
  type Actor,
  type ChangesetInput,
  type PreconditionMode,
  type RevisionInput,
  type WorkspaceStore,
  type WorkspaceTransaction,
} from '@tidynotebook/core';
import {
  MarkdownLimitError,
  moveReferences,
  type ReferenceRewrite,
  type RelativeReference,
} from '@tidynotebook/markdown';
import { movedNoteSizes, portableLinkSources } from '../key-lookup-queries.ts';
import { parseSearchableNote, readReferences } from '../note-parser.ts';
import {
  files,
  noteDocuments,
  noteLinks,
  revisionParents,
  revisions,
} from '../schema.ts';
import { WorkspaceUnavailableError } from './errors.ts';

/** The rows that the search index and the links of one note need. */
export type IndexedNote = {
  readonly body: string;
  readonly targets: ReadonlySet<string>;
};

/** The results of a preparation, by the digest of a text and its path. */
export type PreparedNotes = {
  readonly rewrite: (
    note: {
      readonly text: string;
      readonly digest: string;
      readonly path: string;
    },
    movedPaths: ReadonlyMap<string, string>,
    nextPath?: string,
  ) => ReferenceRewrite | null;
  readonly indexed: (digest: string, path: string) => IndexedNote | null;
};

/**
 * Runs `run` in one short transaction that reads one stable view, or gives
 * `null` to an actor who may not read the workspace.
 */
export type ReadNotes = <T>(
  run: (reads: {
    readonly client: pg.PoolClient;
    readonly db: NodePgDatabase;
    readonly tx: WorkspaceTransaction;
  }) => Promise<T>,
) => Promise<T | null>;

export type NotePreparation = {
  /**
   * Runs `commit` with a store that holds the parsed notes of `input`.
   *
   * `commit` always runs, with the results that exist when the time or the
   * memory of the preparation ends. Only a move that can commit is prepared,
   * so `preconditionMode` is the mode of `commit`.
   */
  readonly withPreparedNotes: <T>(
    actor: Actor,
    input: ChangesetInput,
    commit: (store: WorkspaceStore) => Promise<T>,
    preconditionMode?: PreconditionMode,
  ) => Promise<T>;
};

export type PreparationLimits = {
  /** The most text that one read of notes brings into memory, or one note. */
  readonly batchBytes: number;
  /** The most memory that the results of one preparation hold. */
  readonly preparedBytes: number;
  /** The longest time of one preparation. */
  readonly timeMs: number;
  /** The preparations that run at the same time in this process. */
  readonly places: number;
  /** The most files that one changeset writes. */
  readonly files: number;
};

export const defaultLimits: PreparationLimits = {
  batchBytes: 1024 * 1024,
  preparedBytes: 16 * 1024 * 1024,
  // The web app waits 120 seconds for an answer, and the commit follows.
  timeMs: 30_000,
  places: 3,
  files: maxFilesPerChangeset,
};

/** A move with less text than this is prepared in its transaction. */
const leastBytes = 100_000;

/**
 * A note with more links than this is not prepared, because the main thread
 * writes the new links of a prepared note.
 */
const mostReferences = 2000;

/** The estimate of the memory of one link beside its strings. */
const referenceBytes = 100;

function digestOf(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** The engine keeps a text in one byte for each character when it can. */
function memoryOf(text: string): number {
  return /[\u0100-\uffff]/.test(text) ? 2 * text.length : text.length;
}

const keyOf = (digest: string, path: string): string => `${digest}\0${path}`;

type Results = PreparedNotes & {
  readonly references: Map<string, readonly RelativeReference[]>;
  readonly notes: Map<string, IndexedNote>;
  bytes: number;
};

function emptyResults(): Results {
  const references = new Map<string, readonly RelativeReference[]>();
  const notes = new Map<string, IndexedNote>();
  return {
    references,
    notes,
    bytes: 0,
    rewrite({ text, digest, path }, movedPaths, nextPath) {
      const found = references.get(keyOf(digest, path));
      return found === undefined
        ? null
        : moveReferences(text, path, found, movedPaths, nextPath);
    },
    indexed: (digest, path) => notes.get(keyOf(digest, path)) ?? null,
  };
}

/** Whether the workspace, and not the device, holds the text of a revision. */
function keepsText(revision: RevisionInput): boolean {
  return (
    !revision.deleted &&
    revision.content.kind === 'markdown' &&
    revision.content.document.work.kind === 'none'
  );
}

type CurrentFile = {
  readonly fileId: string;
  readonly path: string;
  readonly deleted: boolean;
};

/** More deletions than this in a row give no path, so the links stay. */
const mostDeletions = 100;

/**
 * The path that each revision has, or the last live path before it when it is
 * a deletion. A deletion can name a path that the note never had.
 */
export async function livePathsBefore(
  db: NodePgDatabase,
  workspaceId: string,
  revisionIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (revisionIds.length === 0) return new Map();
  const { rows } = await db.execute<{ id: string; path: string }>(sql`
    with recursive line as (
      select r.id as start, r.id, r.path, r.deleted, 0 as step
      from ${revisions} r
      where r.workspace_id = ${workspaceId}::uuid
        and r.id = any(${sql.param(revisionIds)}::uuid[])
      union all
      select l.start, p.id, p.path, p.deleted, l.step + 1
      from line l
      join ${revisionParents} e
        on e.workspace_id = ${workspaceId}::uuid and e.child_id = l.id and e.ordinal = 0
      join ${revisions} p on p.workspace_id = e.workspace_id and p.id = e.parent_id
      where l.deleted and l.step < ${mostDeletions}
    )
    select start as id, path from line where not deleted`);
  return new Map(rows.map(({ id, path }) => [id, path]));
}

/** The files, where each file in Trash has the last path that it lived at. */
export async function withLivePaths<File extends CurrentFile>(
  db: NodePgDatabase,
  workspaceId: string,
  current: readonly File[],
): Promise<readonly File[]> {
  const gone = current.filter(({ deleted }) => deleted);
  if (gone.length === 0) return current;
  const heads = await db
    .select({ fileId: files.id, head: files.headRevisionId })
    .from(files)
    .where(
      and(
        eq(files.workspaceId, workspaceId),
        inArray(
          files.id,
          gone.map(({ fileId }) => fileId),
        ),
      ),
    );
  const headOf = new Map(heads.map(({ fileId, head }) => [fileId, head]));
  const paths = await livePathsBefore(
    db,
    workspaceId,
    heads.flatMap(({ head }) => head ?? []),
  );
  return current.map((file) => ({
    ...file,
    path: paths.get(headOf.get(file.fileId) ?? '') ?? file.path,
  }));
}

/**
 * The new path of each file that lives at another path after the changeset.
 *
 * A note that comes back from Trash at another path moves too, so the links to
 * its path in Trash follow it. When another file has or had that path, a link
 * can mean that file, so the links stay as they are.
 */
export async function movedPathsOf(
  db: NodePgDatabase,
  workspaceId: string,
  current: readonly CurrentFile[],
  tips: ReadonlyMap<
    string,
    { readonly path: string; readonly deleted: boolean }
  >,
): Promise<Map<string, string>> {
  const moves = current.flatMap(({ fileId, path, deleted }) => {
    const tip = tips.get(fileId);
    return tip === undefined || tip.deleted || tip.path === path
      ? []
      : { fileId, from: path, to: tip.path, fromTrash: deleted };
  });
  const trashPaths = moves
    .filter(({ fromTrash }) => fromTrash)
    .map(({ from }) => from);
  const holders =
    trashPaths.length === 0
      ? []
      : await db
          .select({ fileId: files.id, path: files.path })
          .from(files)
          .where(
            and(
              eq(files.workspaceId, workspaceId),
              // Both values let the read use the index of the paths.
              inArray(files.deleted, [true, false]),
              inArray(files.path, trashPaths),
            ),
          );
  const taken = new Set([...tips.values()].map(({ path }) => path));
  return new Map(
    moves
      .filter(
        ({ fileId, from, fromTrash }) =>
          !fromTrash ||
          (!taken.has(from) &&
            holders.every(
              (holder) => holder.path !== from || holder.fileId === fileId,
            )),
      )
      .map(({ from, to }) => [from, to]),
  );
}

type Plan = {
  readonly movedPaths: ReadonlyMap<string, string>;
  readonly notes: readonly {
    readonly fileId: string;
    readonly size: number;
  }[];
};

/** Whether a revision names another generation than the stored document. */
async function namesOtherGeneration(
  db: NodePgDatabase,
  workspaceId: string,
  revisions: readonly RevisionInput[],
): Promise<boolean> {
  const rows = await db
    .select({ fileId: noteDocuments.fileId, epoch: noteDocuments.epoch })
    .from(noteDocuments)
    .where(
      and(
        eq(noteDocuments.workspaceId, workspaceId),
        inArray(
          noteDocuments.fileId,
          revisions.map(({ fileId }) => fileId),
        ),
      ),
    );
  const epochs = new Map(rows.map(({ fileId, epoch }) => [fileId, epoch]));
  return revisions.some(({ fileId, content }) => {
    if (content.kind !== 'markdown') return false;
    const { epoch } = content.document;
    return (epochs.get(fileId) ?? epoch) !== epoch;
  });
}

/** Finds the notes that a large move will parse, without their text. */
async function planOf(
  read: ReadNotes,
  actor: Actor,
  input: ChangesetInput,
  preconditionMode: PreconditionMode,
  mostFiles: number,
): Promise<Plan | null> {
  const { workspaceId } = input;
  return read(async ({ client, db, tx }) => {
    const planned = await planChangeset(tx, actor, input, preconditionMode);
    if (planned === null) return null;
    const tips = new Map(planned.revisions.map((tip) => [tip.fileId, tip]));
    const current = await withLivePaths(
      db,
      workspaceId,
      [...planned.heads].map(([fileId, head]) => ({ fileId, ...head })),
    );
    const movedPaths = await movedPathsOf(db, workspaceId, current, tips);
    if (movedPaths.size === 0) return null;
    if (await namesOtherGeneration(db, workspaceId, planned.revisions))
      return null;
    const linking = await db
      .selectDistinct({ fileId: noteLinks.sourceFileId })
      .from(noteLinks)
      .where(
        and(
          eq(noteLinks.workspaceId, workspaceId),
          inArray(noteLinks.targetPath, [...movedPaths.keys()]),
        ),
      );
    const linkingIds = linking
      .map(({ fileId }) => fileId)
      .filter((fileId) => !tips.has(fileId));
    // The transaction refuses a move that writes more files.
    if (tips.size + linkingIds.length > mostFiles) return null;
    const wanted = new Set([
      ...[...tips.values()].filter(keepsText).map(({ fileId }) => fileId),
      ...linkingIds,
    ]);
    if (wanted.size === 0) return null;
    const { rows } = await client.query(movedNoteSizes, [
      workspaceId,
      [...wanted],
    ]);
    const notes = rows.map(({ fileId, size }) => ({
      fileId,
      size: Number(size),
    }));
    const total = notes.reduce((sum, { size }) => sum + size, 0);
    return total < leastBytes ? null : { movedPaths, notes };
  });
}

/** Splits notes into parts of a bounded size. A larger note is its own part. */
export function batchesOf<T extends { readonly size: number }>(
  notes: readonly T[],
  mostSize: number,
): T[][] {
  const batches: T[][] = [];
  let size = Number.POSITIVE_INFINITY;
  for (const note of notes) {
    if (size + note.size > mostSize) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)?.push(note);
    size += note.size;
  }
  return batches;
}

async function prepareNote(
  results: Results,
  movedPaths: ReadonlyMap<string, string>,
  note: { readonly text: string; readonly path: string },
): Promise<void> {
  const { text, path } = note;
  const digest = digestOf(text);
  const references = await readReferences(text, path);
  if (references.length > mostReferences) return;
  results.references.set(keyOf(digest, path), references);
  results.bytes += references.reduce(
    (sum, { path: target, fragment }) =>
      sum + referenceBytes + memoryOf(target) + memoryOf(fragment),
    0,
  );
  const nextPath = movedPaths.get(path) ?? path;
  const moved = moveReferences(text, path, references, movedPaths);
  // The move writes no revision of a note that keeps its path and its links.
  if (nextPath === path && moved.count === 0) return;
  const indexed = await parseSearchableNote(moved.text, nextPath, 'worker');
  const targets = targetsOf(indexed.links);
  results.notes.set(
    keyOf(moved.count === 0 ? digest : digestOf(moved.text), nextPath),
    { body: indexed.body, targets },
  );
  results.bytes += memoryOf(indexed.body);
  for (const target of targets)
    results.bytes += referenceBytes + memoryOf(target);
}

/** The paths that the links of a note name. */
export function targetsOf(
  links: readonly { readonly targetPath: string | null }[],
): ReadonlySet<string> {
  return new Set(
    links.flatMap(({ targetPath }) =>
      targetPath === null ? [] : [targetPath],
    ),
  );
}

/** A failure that the transaction of the move meets and answers itself. */
function isExpected(error: unknown): boolean {
  return (
    isOperationalError(error) ||
    error instanceof WorkspaceUnavailableError ||
    error instanceof MarkdownLimitError
  );
}

/** The value of `run`, or `null` after a failure that the move answers. */
async function unlessExpected<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (isExpected(error)) return null;
    throw error;
  }
}

/** Parses the notes of the plan until the end, the abort or the maximum. */
async function prepare(
  read: ReadNotes,
  workspaceId: string,
  plan: Plan,
  results: Results,
  limits: PreparationLimits,
  signal: AbortSignal,
): Promise<void> {
  for (const batch of batchesOf(plan.notes, limits.batchBytes)) {
    if (signal.aborted) return;
    const found = await unlessExpected(() =>
      read(({ client }) =>
        client.query(portableLinkSources, [
          workspaceId,
          batch.map(({ fileId }) => fileId),
        ]),
      ),
    );
    for (const { path, text } of found?.rows ?? []) {
      if (signal.aborted || results.bytes >= limits.preparedBytes) return;
      if (text !== null)
        await unlessExpected(() =>
          prepareNote(results, plan.movedPaths, { text, path }),
        );
    }
  }
}

/** Waits for `run` until the time ends. `run` then stops at its next step. */
async function within(
  timeMs: number,
  run: (signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const limit = new AbortController();
  const ended = Promise.withResolvers<void>();
  const timer = setTimeout(() => {
    limit.abort();
    ended.resolve();
  }, timeMs);
  try {
    await Promise.race([run(limit.signal), ended.promise]);
  } finally {
    clearTimeout(timer);
  }
}

/** Gives a place with free keys and its release, or `null` when none is free. */
function createPlaces(
  most: number,
): (keys: readonly string[]) => (() => void) | null {
  const held = new Set<string>();
  let running = 0;
  return (keys) => {
    if (running >= most || keys.some((key) => held.has(key))) return null;
    running += 1;
    for (const key of keys) held.add(key);
    return () => {
      running -= 1;
      for (const key of keys) held.delete(key);
    };
  };
}

/** Builds the preparation over the reads and the commits of one store. */
export function notePreparation(
  readerOf: (actor: Actor, workspaceId: string) => ReadNotes,
  storeWith: (prepared: PreparedNotes | null) => WorkspaceStore,
  given: Partial<PreparationLimits> = {},
): NotePreparation {
  const limits = { ...defaultLimits, ...given };
  const take = createPlaces(limits.places);
  return {
    async withPreparedNotes(actor, input, commit, preconditionMode = 'rebase') {
      const { workspaceId } = input;
      const read = readerOf(actor, workspaceId);
      const plan = input.revisions.some(keepsText)
        ? await unlessExpected(() =>
            planOf(read, actor, input, preconditionMode, limits.files),
          )
        : null;
      const release =
        plan === null
          ? null
          : take([`account ${actor.accountId}`, `workspace ${workspaceId}`]);
      if (plan === null || release === null) return commit(storeWith(null));
      try {
        const results = emptyResults();
        await within(limits.timeMs, (signal) =>
          prepare(read, workspaceId, plan, results, limits, signal),
        );
        return await commit(storeWith(results));
      } finally {
        release();
      }
    },
  };
}
