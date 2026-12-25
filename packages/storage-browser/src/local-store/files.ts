/**
 * The reads over the cached mirror of server state.
 *
 * These queries read the accepted files, the drafts overlay, and the stored
 * content that the snapshot area maintains. They never write, so they hold no
 * transaction boundary of their own beyond the read transaction each opens:
 * the local files with the draft overlay, the save state of one file, the
 * search bodies, and content presence.
 */
import { syncProtocolVersion } from '@tidynotebook/core';
import type {
  FileSaveSnapshot,
  HeldPath,
  LocalAcceptedFile,
  LocalFileSummary,
  LocalStore,
  LocalWorkspaceFiles,
} from '@tidynotebook/sync';
import {
  guard,
  partitionRange,
  type DraftRow,
  type FileRow,
} from '../database.ts';
import {
  validateAcceptedFile,
  validateContent,
  validateDraft,
  validateQueueRow,
  validateRecovery,
} from '../migrations.ts';
import {
  draftHoldsWork,
  draftLeads,
  pathOfDraft,
  pathOfFile,
  savedPath,
  storedCursor,
  type LocalStoreContext,
} from './shared.ts';

type FilesSlice = Pick<
  LocalStore,
  | 'listAcceptedFiles'
  | 'listLocalFiles'
  | 'listHeldPaths'
  | 'readWorkspaceFiles'
  | 'readFileSaveSnapshot'
  | 'listSearchFiles'
  | 'hasContent'
>;

/** The newest draft of each file. */
function newestDrafts(rows: readonly unknown[]): Iterable<DraftRow> {
  const newest = new Map<string, DraftRow>();
  for (const raw of rows) {
    const draft = validateDraft(raw);
    const previous = newest.get(draft.fileId);
    if (
      previous === undefined ||
      draft.savedAt > previous.savedAt ||
      (draft.savedAt === previous.savedAt && draft.sequence > previous.sequence)
    )
      newest.set(draft.fileId, draft);
  }
  return newest.values();
}

/**
 * The path of each file whose row still names an earlier one, and of its newest
 * draft. A wait for every file would end a large transaction, so the other
 * files make no wait.
 */
async function movedPaths(
  ctx: LocalStoreContext,
  fileRows: readonly unknown[],
  draftRows: readonly unknown[],
): Promise<{
  readonly files: ReadonlyMap<string, string>;
  readonly drafts: ReadonlyMap<string, string>;
}> {
  const moved = new Map<string, FileRow>();
  const files = new Map<string, string>();
  for (const raw of fileRows) {
    const file = validateAcceptedFile(raw);
    if (file.acceptedPath === null || file.acceptedPath === file.path) continue;
    moved.set(file.fileId, file);
    files.set(file.fileId, await pathOfFile(ctx, file));
  }
  const drafts = new Map<string, string>();
  if (moved.size > 0)
    for (const draft of newestDrafts(draftRows)) {
      const file = moved.get(draft.fileId);
      if (file !== undefined)
        drafts.set(draft.fileId, await pathOfDraft(ctx, file, draft));
    }
  return { files, drafts };
}

/** The queued saves of one file, the oldest first. */
const savesOf = (rows: readonly unknown[], fileId: string) =>
  rows
    .map((row) => validateQueueRow(row))
    .filter(({ input }) =>
      input.revisions.some((revision) => revision.fileId === fileId),
    );

/** Whether the server has the file in Trash, or gets its deletion first. */
const awaitsRestore = (
  file: FileRow | null,
  saves: ReturnType<typeof savesOf>,
): boolean =>
  (file !== null &&
    file.acceptedHeadRevisionId !== null &&
    file.acceptedPath === null) ||
  saves.some(
    ({ state, input }) =>
      state !== 'conflict' &&
      input.revisions.some(
        (revision) => revision.fileId === file?.fileId && revision.deleted,
      ),
  );

/** The paths that some stored rows hold. */
type RowsOf = (
  rows: readonly unknown[],
  read: (row: unknown) => readonly HeldPath[],
) => readonly HeldPath[];

/** Stops at a row that cannot be read. */
const everyRow: RowsOf = (rows, read) => rows.flatMap((row) => read(row));

/** Leaves out a row that cannot be read. */
const readableRows: RowsOf = (rows, read) =>
  rows.flatMap((row) => {
    try {
      return read(row);
    } catch {
      return [];
    }
  });

/**
 * The paths of the queued saves and the kept texts of one partition. The
 * caller runs inside a transaction that covers the queue and the recovery
 * area. `rowsOf` decides what a row that cannot be read does.
 */
async function pathsOfWork(
  { serverOrigin, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  rowsOf: RowsOf,
): Promise<readonly HeldPath[]> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const queued: unknown[] = await tables.queue
    .where('[serverOrigin+accountId+workspaceId+sequence]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  const kept: unknown[] = await tables.recovery
    .where('[serverOrigin+accountId+workspaceId+recoveryId]')
    .between(range.lower, range.upper, true, true)
    .toArray();
  return [
    ...rowsOf(queued, (row) =>
      validateQueueRow(row)
        .input.revisions.filter((revision) => !revision.deleted)
        .map(({ fileId, path }) => ({ fileId, path })),
    ),
    ...rowsOf(kept, (row) => {
      const { fileId, path } = validateRecovery(row);
      return [{ fileId, path }];
    }),
  ];
}

/** The entries without a repeat of the same path of the same file. */
function distinctPaths(held: readonly HeldPath[]): readonly HeldPath[] {
  const seen = new Set<string>();
  return held.filter((entry) => {
    const key = `${entry.fileId}\n${entry.path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The accepted rows and the drafts of the named files, or of all files. */
async function fileRowsOf(
  { serverOrigin, tables }: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds: readonly string[] | undefined,
): Promise<readonly [readonly unknown[], readonly unknown[]]> {
  const range = partitionRange(serverOrigin, accountId, workspaceId);
  const accepted = tables.acceptedFiles.where(
    '[serverOrigin+accountId+workspaceId+fileId]',
  );
  const drafts = tables.drafts.where(
    '[serverOrigin+accountId+workspaceId+fileId]',
  );
  if (fileIds !== undefined) {
    const keys = fileIds.map((id) => [
      serverOrigin,
      accountId,
      workspaceId,
      id,
    ]);
    return [
      await accepted.anyOf(keys).toArray(),
      await drafts.anyOf(keys).toArray(),
    ];
  }
  return [
    await accepted.between(range.lower, range.upper, true, true).toArray(),
    await drafts.between(range.lower, range.upper, true, true).toArray(),
  ];
}

/**
 * The files of one partition as navigation shows them: each accepted row,
 * with the newest leading draft of its file over it. The accepted rows come
 * too, so one read of the table serves both. The caller runs inside a
 * transaction that covers the files, the drafts and the checkpoints.
 */
async function localSummaries(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileIds?: readonly string[],
): Promise<{
  readonly files: readonly LocalFileSummary[];
  readonly accepted: Iterable<FileRow>;
}> {
  const [acceptedRows, draftRows] = await fileRowsOf(
    ctx,
    accountId,
    workspaceId,
    fileIds,
  );
  const result = new Map<string, LocalFileSummary>();
  const accepted = new Map<string, FileRow>();
  const moved = await movedPaths(ctx, acceptedRows, draftRows);
  for (const raw of acceptedRows) {
    const file = validateAcceptedFile(raw);
    accepted.set(file.fileId, file);
    result.set(file.fileId, {
      fileId: file.fileId,
      path: moved.files.get(file.fileId) ?? file.path,
      kind: file.kind,
      deleted: file.deleted,
      updatedAt: file.updatedAt,
      acceptedHeadRevisionId: file.acceptedHeadRevisionId,
      localHeadRevisionId: file.localHeadRevisionId,
      localOnly: file.acceptedHeadRevisionId === null,
    });
  }
  for (const draft of newestDrafts(draftRows)) {
    const known = result.get(draft.fileId);
    if (!draftLeads(accepted.get(draft.fileId), draft)) continue;
    result.set(draft.fileId, {
      fileId: draft.fileId,
      path: moved.drafts.get(draft.fileId) ?? draft.path,
      kind: known?.kind ?? 'note',
      deleted: draft.deleted,
      updatedAt: draft.savedAt,
      acceptedHeadRevisionId: known?.acceptedHeadRevisionId ?? null,
      localHeadRevisionId: known?.localHeadRevisionId ?? draft.lastCheckpointId,
      localOnly: known?.acceptedHeadRevisionId == null,
    });
  }
  return {
    files: [...result.values()].sort((left, right) =>
      left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
    ),
    accepted: accepted.values(),
  };
}

/** Every path that the files and the waiting work of one partition hold. */
function heldPathsOf(
  files: readonly LocalFileSummary[],
  accepted: Iterable<FileRow>,
  work: readonly HeldPath[],
): readonly HeldPath[] {
  // A note in Trash holds no live path on the server, and a restore takes a
  // free one there. While its deletion waits, its accepted path below still
  // holds the name.
  const held: HeldPath[] = [];
  for (const file of files)
    if (!file.deleted) held.push({ fileId: file.fileId, path: file.path });
  for (const file of accepted)
    if (file.acceptedPath !== null)
      held.push({ fileId: file.fileId, path: file.acceptedPath });
  return distinctPaths([...held, ...work]);
}

export function createFilesSlice(ctx: LocalStoreContext): FilesSlice {
  const { serverOrigin, db, tables } = ctx;
  const summaryTables = [
    tables.acceptedFiles,
    tables.drafts,
    tables.checkpoints,
  ];

  const pathTables = [...summaryTables, tables.queue, tables.recovery];

  /**
   * The local files and the held paths of one partition. The caller runs
   * inside a transaction that covers `pathTables`.
   */
  const filesWithPaths = async (
    accountId: string,
    workspaceId: string,
    rowsOf: RowsOf,
    fileIds?: readonly string[],
  ): Promise<Pick<LocalWorkspaceFiles, 'files' | 'heldPaths'>> => {
    const { files, accepted } = await localSummaries(
      ctx,
      accountId,
      workspaceId,
      fileIds,
    );
    const work = await pathsOfWork(ctx, accountId, workspaceId, rowsOf);
    const own =
      fileIds === undefined
        ? work
        : work.filter((entry) => fileIds.includes(entry.fileId));
    return { files, heldPaths: heldPathsOf(files, accepted, own) };
  };

  return {
    listAcceptedFiles(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly LocalAcceptedFile[]> {
      return guard('reading accepted files', () =>
        db.transaction('r', tables.acceptedFiles, async () => {
          const range = partitionRange(serverOrigin, accountId, workspaceId);
          const rows: unknown[] = await tables.acceptedFiles
            .where('[serverOrigin+accountId+workspaceId+fileId]')
            .between(range.lower, range.upper, true, true)
            .toArray();
          return rows
            .map((row: unknown) => validateAcceptedFile(row))
            .sort((left, right) => (left.path < right.path ? -1 : 1));
        }),
      );
    },

    listLocalFiles(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly LocalFileSummary[]> {
      return guard('reading local files', () =>
        db.transaction(
          'r',
          summaryTables,
          async () => (await localSummaries(ctx, accountId, workspaceId)).files,
        ),
      );
    },

    listHeldPaths(
      accountId: string,
      workspaceId: string,
    ): Promise<readonly HeldPath[]> {
      return guard('reading the paths in use', () =>
        db.transaction(
          'r',
          pathTables,
          async () =>
            (await filesWithPaths(accountId, workspaceId, everyRow)).heldPaths,
        ),
      );
    },

    readWorkspaceFiles(
      accountId: string,
      workspaceId: string,
      fileIds?: readonly string[],
    ): Promise<LocalWorkspaceFiles> {
      return guard('reading the note list', () =>
        db.transaction('r', [...pathTables, tables.cursors], async () => {
          const cursor = await storedCursor(
            ctx,
            accountId,
            workspaceId,
            syncProtocolVersion,
          );
          return {
            // One damaged row must not hide every note.
            ...(await filesWithPaths(
              accountId,
              workspaceId,
              readableRows,
              fileIds,
            )),
            synced: cursor !== null,
          };
        }),
      );
    },

    readFileSaveSnapshot(
      accountId: string,
      workspaceId: string,
      fileId: string,
    ): Promise<FileSaveSnapshot> {
      return guard('reading file save state', () =>
        db.transaction(
          'r',
          [
            tables.acceptedFiles,
            tables.drafts,
            tables.checkpoints,
            tables.contents,
            tables.queue,
          ],
          async () => {
            const draftRows: unknown[] = await tables.drafts
              .where('[serverOrigin+accountId+workspaceId+fileId]')
              .equals([serverOrigin, accountId, workspaceId, fileId])
              .toArray();
            const draft = draftRows
              .map((row: unknown) => validateDraft(row))
              .sort((left, right) =>
                left.savedAt < right.savedAt
                  ? 1
                  : left.savedAt > right.savedAt
                    ? -1
                    : right.sequence - left.sequence,
              )[0];
            const queueRows: unknown[] = await tables.queue
              .where('[serverOrigin+accountId+workspaceId+sequence]')
              .between(
                partitionRange(serverOrigin, accountId, workspaceId).lower,
                partitionRange(serverOrigin, accountId, workspaceId).upper,
                true,
                true,
              )
              .toArray();
            const saves = savesOf(queueRows, fileId);
            const queue = saves.at(-1);
            const storedFile: unknown = await tables.acceptedFiles.get([
              serverOrigin,
              accountId,
              workspaceId,
              fileId,
            ]);
            const file =
              storedFile === undefined
                ? null
                : validateAcceptedFile(storedFile);
            const hasUncheckpointedDraft =
              draft !== undefined && (await draftHoldsWork(ctx, draft, file));
            // The newest statement of this device: the leading working copy,
            // else the file row. The open editor reads both, so a path or a
            // deletion that another surface wrote reaches it.
            const leading =
              draft !== undefined && draftLeads(file, draft) ? draft : null;
            return {
              fileId,
              path: await savedPath(ctx, file, leading),
              deleted: leading?.deleted ?? file?.deleted ?? false,
              latestDraftSequence: draft?.sequence ?? null,
              latestMutationId: queue?.mutationId ?? null,
              queueState: queue?.state ?? null,
              acceptedHeadRevisionId: file?.acceptedHeadRevisionId ?? null,
              awaitsRestore: awaitsRestore(file, saves),
              localHeadRevisionId: file?.localHeadRevisionId ?? null,
              hasUncheckpointedDraft,
            };
          },
        ),
      );
    },

    listSearchFiles(
      accountId: string,
      workspaceId: string,
      draftsOnly = false,
      fileIds?: readonly string[],
    ) {
      const only = fileIds === undefined ? null : new Set(fileIds);
      return guard('reading local search content', () =>
        db.transaction(
          'r',
          draftsOnly
            ? [tables.acceptedFiles, tables.drafts]
            : [tables.acceptedFiles, tables.contents, tables.drafts],
          async () => {
            const range = partitionRange(serverOrigin, accountId, workspaceId);
            const byFile = tables.drafts.where(
              '[serverOrigin+accountId+workspaceId+fileId]',
            );
            const drafts: unknown[] = await (
              only === null
                ? byFile.between(range.lower, range.upper, true, true)
                : byFile.anyOf(
                    [...only].map((id) => [
                      serverOrigin,
                      accountId,
                      workspaceId,
                      id,
                    ]),
                  )
            ).toArray();
            const latest = new Map<string, DraftRow>();
            for (const raw of drafts) {
              const draft = validateDraft(raw);
              const seen = latest.get(draft.fileId);
              if (seen === undefined || seen.sequence < draft.sequence)
                latest.set(draft.fileId, draft);
            }
            const acceptedRows: unknown[] =
              draftsOnly || only !== null
                ? await tables.acceptedFiles.bulkGet(
                    [...(draftsOnly ? latest.keys() : (only ?? []))].map(
                      (id) => [serverOrigin, accountId, workspaceId, id],
                    ),
                  )
                : await tables.acceptedFiles
                    .where('[serverOrigin+accountId+workspaceId+fileId]')
                    .between(range.lower, range.upper, true, true)
                    .toArray();
            const result = new Map<
              string,
              {
                fileId: string;
                path: string;
                revisionId: string;
                text: string;
              }
            >();
            const accepted = new Map<string, FileRow>();
            const searchable = acceptedRows.flatMap((raw) => {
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
            const bodies = draftsOnly
              ? []
              : await tables.contents.bulkGet(
                  searchable.map(({ digest }) => [
                    serverOrigin,
                    accountId,
                    workspaceId,
                    digest,
                  ]),
                );
            for (const [index, { file, revisionId }] of searchable.entries()) {
              const body: unknown = bodies[index];
              if (body === undefined) continue;
              const content = validateContent(body);
              if (content.text === null) continue;
              result.set(file.fileId, {
                fileId: file.fileId,
                path: file.path,
                revisionId,
                text: content.text,
              });
            }

            for (const draft of latest.values()) {
              if (!draftLeads(accepted.get(draft.fileId), draft)) continue;
              if (draft.deleted) {
                result.delete(draft.fileId);
                continue;
              }
              result.set(draft.fileId, {
                fileId: draft.fileId,
                path: draft.path,
                revisionId:
                  draft.lastCheckpointId ??
                  draft.baseRevisionId ??
                  draft.workingCopyId,
                text: draft.text,
              });
            }
            return [...result.values()].sort((left, right) =>
              left.path < right.path ? -1 : 1,
            );
          },
        ),
      );
    },

    hasContent(
      accountId: string,
      workspaceId: string,
      digest: string,
    ): Promise<boolean> {
      return guard('reading stored content', () =>
        db.transaction('r', tables.contents, async () => {
          const stored: unknown = await tables.contents.get([
            serverOrigin,
            accountId,
            workspaceId,
            digest,
          ]);
          return stored !== undefined;
        }),
      );
    },
  };
}
