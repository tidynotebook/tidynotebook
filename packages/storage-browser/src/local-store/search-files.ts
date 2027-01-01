/**
 * The note bodies of one workspace with the current drafts applied, for the
 * search, the tags and the backlinks of the device.
 *
 * A read of every note goes in parts, each in its own transaction. One
 * transaction would keep the writes of a person who types waiting until its
 * end, and one answer with every text would hold the page for its whole length.
 * A part holds the row, the drafts and the text of each of its files, so a file
 * is never read half before and half after a write.
 */
import type { LocalSearchFile } from '@tidynotebook/sync';
import { partitionRange, type DraftRow, type FileRow } from '../database.ts';
import {
  validateAcceptedFile,
  validateContent,
  validateDraft,
} from '../migrations.ts';
import { draftLeads, type LocalStoreContext } from './shared.ts';

const filesPerPart = 100;
const byFileId = '[serverOrigin+accountId+workspaceId+fileId]';

function latestDrafts(rows: readonly unknown[]): ReadonlyMap<string, DraftRow> {
  const latest = new Map<string, DraftRow>();
  for (const raw of rows) {
    const draft = validateDraft(raw);
    const seen = latest.get(draft.fileId);
    if (seen === undefined || seen.sequence < draft.sequence)
      latest.set(draft.fileId, draft);
  }
  return latest;
}

/** The searchable files of these rows. The caller holds the transaction. */
async function searchable(
  { serverOrigin, tables }: LocalStoreContext,
  acceptedRows: readonly unknown[],
  drafts: ReadonlyMap<string, DraftRow>,
  draftsOnly: boolean,
): Promise<readonly LocalSearchFile[]> {
  const result = new Map<string, LocalSearchFile>();
  const accepted = new Map<string, FileRow>();
  const notes = acceptedRows.flatMap((raw) => {
    if (raw === undefined) return [];
    const file = validateAcceptedFile(raw);
    accepted.set(file.fileId, file);
    if (
      draftsOnly ||
      file.deleted ||
      file.kind !== 'note' ||
      file.acceptedHeadRevisionId === null ||
      file.acceptedHeadDigest === null
    )
      return [];
    return [
      {
        file,
        revisionId: file.acceptedHeadRevisionId,
        digest: file.acceptedHeadDigest,
      },
    ];
  });
  const bodies =
    notes.length === 0
      ? []
      : await tables.contents.bulkGet(
          notes.map(({ file, digest }) => [
            serverOrigin,
            file.accountId,
            file.workspaceId,
            digest,
          ]),
        );
  for (const [index, { file, revisionId }] of notes.entries()) {
    const body: unknown = bodies[index];
    if (body === undefined) continue;
    const { text } = validateContent(body);
    if (text === null) continue;
    result.set(file.fileId, {
      fileId: file.fileId,
      path: file.path,
      revisionId,
      text,
    });
  }
  for (const draft of drafts.values()) {
    if (!draftLeads(accepted.get(draft.fileId), draft)) continue;
    if (draft.deleted) {
      result.delete(draft.fileId);
      continue;
    }
    result.set(draft.fileId, {
      fileId: draft.fileId,
      path: draft.path,
      revisionId:
        draft.lastCheckpointId ?? draft.baseRevisionId ?? draft.workingCopyId,
      text: draft.text,
    });
  }
  return [...result.values()];
}

/** Every searchable file, a part at a time in the order of the file IDs. */
async function readInParts(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  signal: AbortSignal | undefined,
): Promise<LocalSearchFile[]> {
  const { serverOrigin, db, tables } = ctx;
  const { lower, upper } = partitionRange(serverOrigin, accountId, workspaceId);
  const found: LocalSearchFile[] = [];
  let after: readonly unknown[] | null = lower;
  while (after !== null) {
    signal?.throwIfAborted();
    const from: readonly unknown[] = after;
    after = await db.transaction(
      'r',
      [tables.acceptedFiles, tables.contents, tables.drafts],
      async () => {
        const rows = await tables.acceptedFiles
          .where(byFileId)
          .between(from, upper, false, true)
          .limit(filesPerPart)
          .toArray();
        const last = rows.length < filesPerPart ? undefined : rows.at(-1);
        const end =
          last === undefined
            ? null
            : [serverOrigin, accountId, workspaceId, last.fileId];
        const drafts = await tables.drafts
          .where(byFileId)
          .between(from, end ?? upper, false, true)
          .toArray();
        found.push(
          ...(await searchable(ctx, rows, latestDrafts(drafts), false)),
        );
        return end;
      },
    );
  }
  return found;
}

export async function readSearchFiles(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  options: {
    readonly draftsOnly: boolean;
    readonly fileIds: readonly string[] | undefined;
    readonly signal: AbortSignal | undefined;
  },
): Promise<readonly LocalSearchFile[]> {
  const { serverOrigin, db, tables } = ctx;
  const { draftsOnly, fileIds, signal } = options;
  const keyOf = (id: string): [string, string, string, string] => [
    serverOrigin,
    accountId,
    workspaceId,
    id,
  ];
  const found =
    !draftsOnly && fileIds === undefined
      ? await readInParts(ctx, accountId, workspaceId, signal)
      : await db.transaction(
          'r',
          draftsOnly
            ? [tables.acceptedFiles, tables.drafts]
            : [tables.acceptedFiles, tables.contents, tables.drafts],
          async () => {
            const only = fileIds === undefined ? null : [...new Set(fileIds)];
            const range = partitionRange(serverOrigin, accountId, workspaceId);
            const byFile = tables.drafts.where(byFileId);
            const drafts = latestDrafts(
              await (
                only === null
                  ? byFile.between(range.lower, range.upper, true, true)
                  : byFile.anyOf(only.map(keyOf))
              ).toArray(),
            );
            const rows = await tables.acceptedFiles.bulkGet(
              [...(draftsOnly ? drafts.keys() : (only ?? []))].map(keyOf),
            );
            return [...(await searchable(ctx, rows, drafts, draftsOnly))];
          },
        );
  return found.sort((left, right) => (left.path < right.path ? -1 : 1));
}
