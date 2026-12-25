/** Accepted path link indexing and atomic move rewrites. */
import { createHash, randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { and, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import type { RepositoryContext } from './context.ts';
import {
  type AcceptedInput,
  type DocumentService,
  type DocumentWrite,
  type WorkspaceTransaction,
  type StoredRevisionInput,
  fail,
  ok,
  type Result,
} from '@tidynotebook/core';
import {
  MarkdownLimitError,
  type ReferenceRewrite,
  type Tag,
} from '@tidynotebook/markdown';
import { portableLinkSources } from '../key-lookup-queries.ts';
import { parseSearchableNote, rewriteMovedReferences } from '../note-parser.ts';
import { mayHoldOldLink, noteTitle, searchTextRule } from '../search-text.ts';
import { tagRow } from '../note-tags.ts';
import { noteTags } from '../note-tags-schema.ts';
import type { NoteTerms } from '../note-terms.ts';
import { noteTerms } from '../note-terms-schema.ts';
import {
  files,
  noteDocuments,
  noteLinks,
  revisions,
  searchIndex,
} from '../schema.ts';
import {
  batchesOf,
  livePathsBefore,
  movedPathsOf,
  targetsOf,
  withLivePaths,
  type PreparedNotes,
} from './prepared-notes.ts';

function markdownDigest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function tips(input: AcceptedInput): ReadonlyMap<string, StoredRevisionInput> {
  const result = new Map<string, StoredRevisionInput>();
  for (const revision of input.revisions) result.set(revision.fileId, revision);
  return result;
}

/**
 * The rewrite of a stored note that links to a moved path, or `null` when the
 * grammar refuses the note.
 *
 * A release before a limit of the grammar can have accepted the note, so it
 * can be over that limit now. The person did not send it in this changeset,
 * so it must not refuse the move of another note. The grammar cannot read its
 * links, so it keeps its text as it is. A note that the changeset sends is
 * read by `rewriteMovedReferences` alone, so its refusal refuses the
 * changeset with the typed limit failure.
 */
async function storedRewrite(
  text: string,
  path: string,
  movedPaths: ReadonlyMap<string, string>,
): Promise<ReferenceRewrite | null> {
  try {
    return await rewriteMovedReferences(text, path, movedPaths);
  } catch (error) {
    if (error instanceof MarkdownLimitError) return null;
    throw error;
  }
}

/**
 * The most links of one insert. They go as arrays, because one
 * statement takes at most 65,535 parameters. The parts keep each statement
 * below the statement timeout.
 */
const rowsPerInsert = 10_000;

/** The most text of one insert of search or tag rows, for the same reason. */
const textPerInsert = 512 * 1024;

/** Replaces search, link, tag and word rows for every accepted head in one write. */
export async function updateAcceptedIndexes(
  db: NodePgDatabase,
  client: pg.PoolClient,
  workspaceId: string,
  acceptedHeads: ReadonlyMap<string, StoredRevisionInput>,
  prepared: PreparedNotes | null = null,
): Promise<void> {
  const fileIds = [...acceptedHeads.keys()];
  if (fileIds.length === 0) return;
  await db
    .delete(searchIndex)
    .where(
      and(
        eq(searchIndex.workspaceId, workspaceId),
        inArray(searchIndex.fileId, fileIds),
      ),
    );
  await db
    .delete(noteLinks)
    .where(
      and(
        eq(noteLinks.workspaceId, workspaceId),
        inArray(noteLinks.sourceFileId, fileIds),
      ),
    );
  const searchable = [...acceptedHeads.values()].filter(
    (tip) => !tip.deleted && tip.content.kind === 'markdown',
  );
  const live = new Set(searchable.map(({ fileId }) => fileId));
  const gone = fileIds.filter((fileId) => !live.has(fileId));
  if (gone.length > 0) {
    await db
      .delete(noteTags)
      .where(
        and(
          eq(noteTags.workspaceId, workspaceId),
          inArray(noteTags.fileId, gone),
        ),
      );
    await db
      .delete(noteTerms)
      .where(
        and(
          eq(noteTerms.workspaceId, workspaceId),
          inArray(noteTerms.fileId, gone),
        ),
      );
  }
  if (searchable.length === 0) return;
  // One parse of each note gives its links, tags, text and words. The parse
  // runs under the limits of the one grammar, so a note that the renderer
  // refuses fails here, before any row is written, and no second parse
  // repeats the check (issue 207).
  const linked: {
    readonly tip: StoredRevisionInput;
    readonly body: string;
    readonly targets: ReadonlySet<string>;
    readonly tags: readonly Tag[];
    readonly terms: NoteTerms;
  }[] = [];
  for (const tip of searchable) {
    // A turn between two notes lets the server answer other requests.
    if (linked.length > 0) await nextTurn();
    const known = prepared?.indexed(tip.content.digest, tip.path);
    if (known) {
      linked.push({ tip, ...known });
      continue;
    }
    const text = tip.content.kind === 'markdown' ? tip.content.text : '';
    const indexed = await parseSearchableNote(text, tip.path);
    linked.push({
      tip,
      body: indexed.body,
      targets: targetsOf(indexed.links),
      tags: indexed.tags,
      terms: indexed.terms,
    });
  }
  const sized = linked.map((note) => ({ ...note, size: note.body.length }));
  for (const part of batchesOf(sized, textPerInsert))
    await db.insert(searchIndex).values(
      part.map(({ tip, body }) => ({
        workspaceId,
        fileId: tip.fileId,
        revisionId: tip.id,
        path: tip.path,
        title: noteTitle(tip.path),
        body,
        textRule: searchTextRule,
        oldLinks:
          tip.content.kind === 'markdown' && mayHoldOldLink(tip.content.text),
      })),
    );
  await writeTags(client, workspaceId, linked);
  await writeTerms(client, workspaceId, linked);
  const links = linked.flatMap(({ tip, targets }) =>
    [...targets].map((targetPath) => ({ tip, targetPath })),
  );
  for (let from = 0; from < links.length; from += rowsPerInsert) {
    const part = links.slice(from, from + rowsPerInsert);
    await client.query(
      `insert into note_links
         (workspace_id, source_file_id, source_revision_id, source_path, target_path)
       select $1, link.file_id, link.revision_id, link.source_path, link.target_path
       from unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[])
         as link(file_id, revision_id, source_path, target_path)`,
      [
        workspaceId,
        part.map(({ tip }) => tip.fileId),
        part.map(({ tip }) => tip.id),
        part.map(({ tip }) => tip.path),
        part.map(({ targetPath }) => targetPath),
      ],
    );
  }
}

/** Writes one row for each note, so a move costs the same with many tags. */
async function writeTags(
  client: pg.PoolClient,
  workspaceId: string,
  notes: readonly {
    readonly tip: StoredRevisionInput;
    readonly tags: readonly Tag[];
  }[],
): Promise<void> {
  const sized = notes.map(({ tip, tags }) => {
    const row = JSON.stringify(tagRow(tip.fileId, tip.id, tags));
    return { row, size: row.length };
  });
  for (const part of batchesOf(sized, textPerInsert))
    await client.query(
      `insert into note_tags (workspace_id, file_id, revision_id, keys, names)
       select $1, note.file_id, note.revision_id, note.keys, note.names
       from json_to_recordset($2)
         as note(file_id uuid, revision_id uuid, keys text[], names text[])
       on conflict (workspace_id, file_id) do update
       set revision_id = excluded.revision_id,
           keys = excluded.keys, names = excluded.names`,
      [workspaceId, `[${part.map(({ row }) => row).join()}]`],
    );
}

/** Writes the words of each note, see `note-terms.ts`. */
async function writeTerms(
  client: pg.PoolClient,
  workspaceId: string,
  notes: readonly {
    readonly tip: StoredRevisionInput;
    readonly terms: NoteTerms;
  }[],
): Promise<void> {
  const sized = notes.map(({ tip, terms }) => {
    const row = JSON.stringify({
      file_id: tip.fileId,
      revision_id: tip.id,
      ...terms,
    });
    return { row, size: row.length };
  });
  for (const part of batchesOf(sized, textPerInsert))
    await client.query(
      `insert into note_terms (workspace_id, file_id, revision_id, length, holds, terms)
       select $1, note.file_id, note.revision_id, note.length, note.holds, note.terms
       from json_to_recordset($2)
         as note(file_id uuid, revision_id uuid, length integer, holds text[], terms tsvector)
       on conflict (workspace_id, file_id) do update
       set revision_id = excluded.revision_id, length = excluded.length,
           holds = excluded.holds, terms = excluded.terms`,
      [workspaceId, `[${part.map(({ row }) => row).join()}]`],
    );
}

function preparedRewrite(
  prepared: PreparedNotes | null,
  text: string,
  path: string,
  movedPaths: ReadonlyMap<string, string>,
  nextPath?: string,
) {
  if (prepared === null) return null;
  return prepared.rewrite(
    { text, digest: markdownDigest(text), path },
    movedPaths,
    nextPath,
  );
}

/**
 * The path of each version that the changeset brings back. The links of its
 * text start at that path, and not at the path that the note has now. A caller
 * can name a version next to another text, so only the same text counts.
 */
async function restoredPaths(
  db: NodePgDatabase,
  client: pg.PoolClient,
  workspaceId: string,
  input: AcceptedInput,
): Promise<ReadonlyMap<string, string>> {
  const ids = input.revisions.flatMap(({ restoredFrom }) => restoredFrom ?? []);
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: revisions.id,
      fileId: revisions.fileId,
      digest: revisions.contentDigest,
    })
    .from(revisions)
    .where(
      and(eq(revisions.workspaceId, workspaceId), inArray(revisions.id, ids)),
    );
  const versions = new Map(rows.map((row) => [row.id, row]));
  const paths = await livePathsBefore(client, workspaceId, ids);
  return new Map(
    input.revisions.flatMap(({ id, fileId, content, restoredFrom }) => {
      const version = versions.get(restoredFrom ?? '');
      const path = paths.get(restoredFrom ?? '');
      return path !== undefined &&
        version?.fileId === fileId &&
        version.digest === content.digest
        ? [[id, path] as const]
        : [];
    }),
  );
}

/** Whether a version comes back at another path than it was written at. */
function bringsLinks(
  input: AcceptedInput,
  restored: ReadonlyMap<string, string>,
): boolean {
  return input.revisions.some(
    ({ id, path }) => (restored.get(id) ?? path) !== path,
  );
}

/** Where the links of a version start, and the moves that they follow. */
function linkOrigin(
  revision: StoredRevisionInput,
  currentPath: string | undefined,
  restored: ReadonlyMap<string, string>,
  movedPaths: ReadonlyMap<string, string>,
): { sourcePath: string; moves: ReadonlyMap<string, string> } {
  const written = restored.get(revision.id);
  if (written === undefined)
    return { sourcePath: currentPath ?? revision.path, moves: movedPaths };
  // In the text of a version, the path of that version is this note, and the
  // path that this note has now was free or was another note. So the move of
  // this note does not count, and the moves of the other notes do.
  const moves = new Map(
    [...movedPaths].filter(([, to]) => to !== revision.path),
  );
  if (written === revision.path) moves.delete(written);
  else moves.set(written, revision.path);
  return { sourcePath: written, moves };
}

/** The notes with a link to a path that moves. */
async function linkingNotes(
  db: NodePgDatabase,
  client: pg.PoolClient,
  workspaceId: string,
  movedPaths: ReadonlyMap<string, string>,
) {
  if (movedPaths.size === 0) return [];
  const inboundRows = await db
    .select({ sourceFileId: noteLinks.sourceFileId })
    .from(noteLinks)
    .where(
      and(
        eq(noteLinks.workspaceId, workspaceId),
        inArray(noteLinks.targetPath, [...movedPaths.keys()]),
      ),
    );
  const sourceIds = new Set(inboundRows.map((row) => row.sourceFileId));
  if (sourceIds.size === 0) return [];
  const { rows } = await client.query(portableLinkSources, [
    workspaceId,
    [...sourceIds],
  ]);
  return rows;
}

/** The work of the request that a changeset belongs to. */
export type LinkWork = Parameters<WorkspaceTransaction['accept']>[4];

/**
 * Writes new links into documents. Each note has a limit of its own. One that
 * takes no more work gives `null` and keeps its text, and the move goes on.
 */
function linkWriter(service: DocumentService, work: LinkWork) {
  return async (
    fileId: string,
    { bytes }: { readonly bytes: Uint8Array },
    { text }: { readonly text: string },
  ): Promise<ReturnType<DocumentService['replaceText']> | null> => {
    await work?.start(fileId);
    const edited = service.replaceText(bytes, text, work);
    return !edited.ok && edited.error.code === 'document_too_complex'
      ? null
      : edited;
  };
}

/** The document of a note after its links changed. */
function afterRewrite(
  service: DocumentService,
  before: Pick<DocumentWrite, 'fileId' | 'epoch' | 'merged' | 'vectorBefore'>,
  { bytes, state }: Pick<DocumentWrite, 'bytes' | 'state'>,
): DocumentWrite {
  const update = service.delta(bytes, before.vectorBefore);
  const vector = service.stateVector(bytes);
  return { ...before, bytes, state, changed: true, update, vector };
}

/** Adds note revisions that keep portable links live after a path move. */
export async function expandMovedReferences(
  context: Pick<
    RepositoryContext,
    'client' | 'db' | 'documents' | 'prepared' | 'workspaceId'
  >,
  input: AcceptedInput,
  work?: LinkWork,
): Promise<Result<AcceptedInput>> {
  const { db, client, workspaceId, documents: service } = context;
  const prepared = context.prepared ?? null;
  const rewrite = linkWriter(service, work);
  const submittedTips = tips(input);
  const submittedIds = [...submittedTips.keys()];
  const stored = await db
    .select({
      fileId: files.id,
      path: files.path,
      headRevisionId: files.headRevisionId,
      kind: files.kind,
      deleted: files.deleted,
    })
    .from(files)
    .where(
      and(eq(files.workspaceId, workspaceId), inArray(files.id, submittedIds)),
    );
  const current = await withLivePaths(
    db,
    client,
    workspaceId,
    stored,
    submittedTips,
  );
  const currentById = new Map(current.map((row) => [row.fileId, row]));
  const movedPaths = await movedPathsOf(
    db,
    workspaceId,
    current,
    submittedTips,
  );
  const restored = await restoredPaths(db, client, workspaceId, input);
  if (movedPaths.size === 0 && !bringsLinks(input, restored)) return ok(input);
  const sourceRows = await linkingNotes(db, client, workspaceId, movedPaths);
  const rewritten: StoredRevisionInput[] = [];
  // The documents that this changeset writes, by file. A rewrite edits the
  // document that the changeset already accepted, so the two never disagree.
  const documents = new Map(
    input.documents.map((document) => [document.fileId, document]),
  );
  for (const revision of input.revisions) {
    await nextTurn();
    if (
      submittedTips.get(revision.fileId)?.id !== revision.id ||
      revision.content.kind !== 'markdown'
    ) {
      rewritten.push(revision);
      continue;
    }
    const { sourcePath, moves } = linkOrigin(
      revision,
      currentById.get(revision.fileId)?.path,
      restored,
      movedPaths,
    );
    const { text } = revision.content;
    const changed =
      preparedRewrite(prepared, text, sourcePath, moves, revision.path) ??
      (await rewriteMovedReferences(text, sourcePath, moves, revision.path));
    // A folder that moves as a whole keeps the links between its notes.
    if (changed.text === text) {
      rewritten.push(revision);
      continue;
    }
    // The rewrite is a document edit, so the note keeps its identities and
    // every device merges it like any other work.
    const current = documents.get(revision.fileId);
    if (current === undefined) {
      rewritten.push(revision);
      continue;
    }
    const edited = await rewrite(revision.fileId, current, changed);
    if (edited === null) {
      rewritten.push(revision);
      continue;
    }
    if (!edited.ok) return edited;
    documents.set(
      revision.fileId,
      afterRewrite(service, current, edited.value),
    );
    rewritten.push({
      ...revision,
      content: {
        kind: 'markdown',
        digest: markdownDigest(changed.text),
        text: changed.text,
      },
    });
  }
  const expectedHeads: Record<string, string | null> = {
    ...input.expectedHeads,
  };
  for (const source of sourceRows) {
    if (
      submittedTips.has(source.fileId) ||
      source.headRevisionId === null ||
      source.text === null
    )
      continue;
    const { text, path } = source;
    const changed =
      preparedRewrite(prepared, text, path, movedPaths) ??
      (await storedRewrite(text, path, movedPaths));
    if (changed === null || changed.count === 0) continue;
    const stored = await readDocument(db, workspaceId, source.fileId);
    if (stored === null) continue;
    const edited = await rewrite(source.fileId, stored, changed);
    if (edited === null) continue;
    if (!edited.ok) return edited;
    expectedHeads[source.fileId] = source.headRevisionId;
    const vectorBefore = service.stateVector(stored.bytes);
    const before = {
      fileId: source.fileId,
      epoch: stored.epoch,
      merged: false,
      vectorBefore,
    };
    documents.set(source.fileId, afterRewrite(service, before, edited.value));
    rewritten.push({
      id: randomUUID(),
      fileId: source.fileId,
      parents: [source.headRevisionId],
      path: source.path,
      deleted: false,
      content: {
        kind: 'markdown',
        digest: markdownDigest(changed.text),
        text: changed.text,
      },
      clientTime: new Date().toISOString(),
      message: 'Keep links after move.',
      restoredFrom: null,
    });
  }
  const fileIds = [...new Set(rewritten.map((revision) => revision.fileId))];
  if (fileIds.length > 1000) return fail('invalid_graph', fileIds);
  return ok({
    ...input,
    expectedHeads,
    revisions: rewritten,
    documents: [...documents.values()],
  });
}

/** The stored document of one note, or null when it has none yet. */
async function readDocument(
  db: NodePgDatabase,
  workspaceId: string,
  fileId: string,
): Promise<{ bytes: Uint8Array; epoch: number } | null> {
  const rows = await db
    .select({ bytes: noteDocuments.bytes, epoch: noteDocuments.epoch })
    .from(noteDocuments)
    .where(
      and(
        eq(noteDocuments.workspaceId, workspaceId),
        eq(noteDocuments.fileId, fileId),
      ),
    );
  return rows[0] ?? null;
}
