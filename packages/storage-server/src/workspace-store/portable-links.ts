/** Accepted path link indexing and atomic move rewrites. */
import { createHash, randomUUID } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { and, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import {
  type AcceptedInput,
  type DocumentService,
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
import { noteTitle, searchTextRule } from '../search-text.ts';
import { tagRow } from '../note-tags.ts';
import { noteTags } from '../note-tags-schema.ts';
import { files, noteDocuments, noteLinks, searchIndex } from '../schema.ts';
import {
  batchesOf,
  movedPathsOf,
  targetsOf,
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

/** Replaces search, link and tag rows for every accepted head in one write. */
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
  const untagged = fileIds.filter((fileId) => !live.has(fileId));
  if (untagged.length > 0)
    await db
      .delete(noteTags)
      .where(
        and(
          eq(noteTags.workspaceId, workspaceId),
          inArray(noteTags.fileId, untagged),
        ),
      );
  if (searchable.length === 0) return;
  // One parse of each note gives its links, tags and readable text. The parse
  // runs under the limits of the one grammar, so a note that the renderer
  // refuses fails here, before any row is written, and no second parse
  // repeats the check (issue 207).
  const linked: {
    readonly tip: StoredRevisionInput;
    readonly body: string;
    readonly targets: ReadonlySet<string>;
    readonly tags: readonly Tag[];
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
      })),
    );
  await writeTags(client, workspaceId, linked);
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

function preparedRewrite(
  prepared: PreparedNotes | null,
  text: string,
  path: string,
  movedPaths: ReadonlyMap<string, string>,
) {
  if (prepared === null) return null;
  return prepared.rewrite(
    { text, digest: markdownDigest(text), path },
    movedPaths,
  );
}

/** Adds note revisions that keep portable links live after a path move. */
export async function expandMovedReferences(
  db: NodePgDatabase,
  client: pg.PoolClient,
  workspaceId: string,
  input: AcceptedInput,
  service: DocumentService,
  prepared: PreparedNotes | null = null,
): Promise<Result<AcceptedInput>> {
  const submittedTips = tips(input);
  const submittedIds = [...submittedTips.keys()];
  const current = await db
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
  const currentById = new Map(current.map((row) => [row.fileId, row]));
  const movedPaths = movedPathsOf(current, submittedTips);
  if (movedPaths.size === 0) return ok(input);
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
  const sourceRows =
    sourceIds.size === 0
      ? []
      : (await client.query(portableLinkSources, [workspaceId, [...sourceIds]]))
          .rows;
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
    const sourcePath = currentById.get(revision.fileId)?.path ?? revision.path;
    const { text } = revision.content;
    const changed =
      preparedRewrite(prepared, text, sourcePath, movedPaths) ??
      (await rewriteMovedReferences(text, sourcePath, movedPaths));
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
    const edited = service.replaceText(current.bytes, changed.text);
    if (!edited.ok) return edited;
    documents.set(revision.fileId, {
      ...current,
      bytes: edited.value.bytes,
      changed: true,
      state: edited.value.state,
      update: service.delta(edited.value.bytes, current.vectorBefore),
      vector: service.stateVector(edited.value.bytes),
    });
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
    const edited = service.replaceText(stored.bytes, changed.text);
    if (!edited.ok) return edited;
    expectedHeads[source.fileId] = source.headRevisionId;
    const vectorBefore = service.stateVector(stored.bytes);
    documents.set(source.fileId, {
      fileId: source.fileId,
      bytes: edited.value.bytes,
      changed: true,
      epoch: stored.epoch,
      state: edited.value.state,
      merged: false,
      update: service.delta(edited.value.bytes, vectorBefore),
      vectorBefore,
      vector: service.stateVector(edited.value.bytes),
    });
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
