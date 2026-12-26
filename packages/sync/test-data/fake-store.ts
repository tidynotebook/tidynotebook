/** An in-memory `LocalStore` for the tests of the sync engine. */
import type { AcceptedChangeset, FileVersion } from '@tidynotebook/core';
import type { FailedTries } from '../src/failed-tries.ts';
import {
  LocalStorageError,
  type Draft,
  type FileSaveSnapshot,
  type HeldPath,
  type LeaseState,
  type LegacyReceipt,
  type LegacySave,
  type LocalAcceptedFile,
  type LocalConflict,
  type LocalFileSummary,
  type LocalWorkspaceFiles,
  type LocalStore,
  type NoteDocument,
  type ParkedWork,
  type QueueEntry,
  type RecoveryInput,
  type RecoveryRecord,
  type RemoteChange,
  type SnapshotFacts,
  type SnapshotFile,
  type SnapshotRevision,
  type WaitingWords,
} from '../src/local-port.ts';
import type { LostTask } from '../src/task-returns.ts';

/** One staged snapshot of the fake store. */
type Staged = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly revisionIds: string[];
  readonly cursor: string;
  readonly items: Map<string, SnapshotRevision>;
  state: 'staging' | 'complete' | 'active';
};

/** An in-memory `LocalStore` with controllable time. */
export class FakeStore implements LocalStore {
  /** The to-dos that the server lost, and what the engine stored of them. */
  lostTasks: readonly LostTask[] = [];
  readonly tasks: LocalStore['tasks'] = {
    lost: () => Promise.resolve(this.lostTasks),
    settleLost: (_account, _workspace, sent, results) => {
      const answers = new Map(results.map((each) => [each.taskId, each]));
      const sentIds = new Set(
        sent.flatMap(({ completions }) => completions.map(({ id }) => id)),
      );
      this.lostTasks = this.lostTasks.flatMap((lost) => {
        const answer = answers.get(lost.task.id);
        if (answer === undefined) return [lost];
        const completions = lost.completions.filter(
          ({ id }) => !sentIds.has(id),
        );
        // As the real store, it keeps what a taken to-do did not send yet.
        return answer.task === undefined || completions.length === 0
          ? []
          : [{ ...lost, completions }];
      });
      return Promise.resolve();
    },
    showServed: () => Promise.resolve(),
    askAgain: () => Promise.resolve(false),
    readMembers: () => Promise.resolve([]),
    cacheMembers: () => Promise.resolve(),
    readList: () => Promise.resolve([]),
    cacheList: () => Promise.resolve(),
    cacheOpenTasks: () => Promise.resolve(),
    list: () => Promise.resolve([]),
    read: () => Promise.resolve({ tasks: [], completions: [] }),
    readView: () =>
      Promise.resolve({
        tasks: [],
        completions: [],
        queue: [],
        source: 'synced' as const,
      }),
    enqueue: () => {
      throw new Error('Unexpected task command');
    },
    release: () => {
      throw new Error('Unexpected task undo');
    },
    settle: () => {
      throw new Error('Unexpected task answer');
    },
    noteFailedTry: () => {
      throw new Error('Unexpected task failure');
    },
    resolve: () => {
      throw new Error('Unexpected task recovery');
    },
  };
  readonly serverOrigin = 'https://notes.test';
  readonly deviceId = 'device-test';
  nowMs = 1_000_000;
  entries = new Map<string, QueueEntry>();
  order: string[] = [];
  acks: AcceptedChangeset[] = [];
  discarded: string[] = [];
  forgotten: string[] = [];
  acceptedHeads = new Map<string, string | null>();
  cursors = new Map<string, string>();
  staged = new Map<string, Staged>();
  lease: LeaseState | null = null;
  drafts = new Map<string, Draft>();
  rebased: string[] = [];
  recovery: RecoveryRecord[] = [];
  recoverySeq = 1;
  applied: {
    readonly changes: readonly RemoteChange[];
    readonly nextCursor: string;
  }[] = [];
  readStarts: (string | undefined)[] = [];
  readonly servedCounts: number[] = [];

  private key(account: string, workspace: string): string {
    return `${account}/${workspace}`;
  }

  /** The frozen text of each local revision, as a checkpoint holds it. */
  readonly revisionTexts = new Map<string, string>();

  /** The mark of each stored cursor. */
  readonly marks = new Map<string, string>();
  /** What the reads of each activated snapshot told. */
  readonly snapshotFacts: SnapshotFacts[] = [];
  /** The accepted versions that the store asks the server for. */
  toCheck: readonly FileVersion[] = [];
  savesOnWay: readonly FileVersion[] = [];
  sentBack = 0;

  readCursorMark(account: string, workspace: string): Promise<string | null> {
    return Promise.resolve(
      this.marks.get(this.key(account, workspace)) ?? null,
    );
  }

  versionsToCheck(): Promise<readonly FileVersion[]> {
    return Promise.resolve(this.toCheck);
  }

  savesToCheck(): Promise<readonly FileVersion[]> {
    return Promise.resolve(this.savesOnWay);
  }

  /** Whether the save names a version that the server lost. */
  followsHead: (mutationId: string) => Promise<boolean> = () =>
    Promise.resolve(false);

  followServedHead(
    _account: string,
    _workspace: string,
    mutationId: string,
  ): Promise<boolean> {
    return this.followsHead(mutationId);
  }

  private keepMark(key: string, mark: string | undefined): void {
    if (mark === undefined) this.marks.delete(key);
    else this.marks.set(key, mark);
  }

  readCurrentAt(): Promise<string | null> {
    return Promise.resolve(null);
  }

  readRevisionText(
    _account: string,
    _workspace: string,
    revisionId: string,
  ): Promise<string | null> {
    return Promise.resolve(this.revisionTexts.get(revisionId) ?? null);
  }

  /** The document of each note, as this fake device holds it. */
  readonly noteDocuments = new Map<string, Uint8Array>();

  waitingWords(): Promise<readonly WaitingWords[]> {
    return Promise.resolve([]);
  }

  unlistedNotes(): Promise<readonly string[]> {
    return Promise.resolve([]);
  }

  readNoteDocument(
    _account: string,
    _workspace: string,
    fileId: string,
  ): Promise<NoteDocument | null> {
    const bytes = this.noteDocuments.get(fileId);
    return Promise.resolve(bytes === undefined ? null : { bytes, epoch: 1 });
  }

  appendNoteWork(
    _account: string,
    _workspace: string,
    fileId: string,
    _epoch: number,
    update: Uint8Array,
  ): Promise<void> {
    this.noteDocuments.set(fileId, update);
    return Promise.resolve();
  }

  keepNoteWork(): Promise<void> {
    return Promise.resolve();
  }

  keepNoteName(): () => void {
    return () => {};
  }

  mergeNoteWork(
    _account: string,
    _workspace: string,
    fileId: string,
    _epoch: number,
    update: Uint8Array,
  ): Promise<NoteDocument> {
    this.noteDocuments.set(fileId, update);
    return Promise.resolve({ bytes: update, epoch: 1 });
  }

  subscribe(): () => void {
    return () => {};
  }

  enqueue(entry: QueueEntry): void {
    // The fake writes the text of a save as its update, so the frozen text of
    // each revision is what a checkpoint of this device would hold.
    for (const revision of entry.input.revisions)
      if (
        revision.content.kind === 'markdown' &&
        revision.content.document.work.kind === 'update'
      )
        this.revisionTexts.set(
          revision.id,
          new TextDecoder().decode(revision.content.document.work.update),
        );
    this.entries.set(entry.input.mutationId, entry);
    this.order.push(entry.input.mutationId);
  }

  queued(): QueueEntry | null {
    const id = this.order[0];
    if (id === undefined) return null;
    return this.entries.get(id) ?? null;
  }

  async saveDraft(draft: Draft): Promise<void> {
    this.drafts.set(draft.workingCopyId, draft);
  }

  readDraft(
    account: string,
    workspace: string,
    workingCopyId: string,
  ): Promise<Draft | null> {
    const draft = this.drafts.get(workingCopyId) ?? null;
    if (
      draft === null ||
      draft.accountId !== account ||
      draft.workspaceId !== workspace
    )
      return Promise.resolve(null);
    return Promise.resolve(draft);
  }

  checkpoint(draft: Draft, message: string | null): Promise<QueueEntry | null> {
    this.revisionTexts.set(`rev-${draft.workingCopyId}`, draft.text);
    const entry: QueueEntry = {
      accountId: draft.accountId,
      input: {
        workspaceId: draft.workspaceId,
        mutationId: `checkpoint-${draft.workingCopyId}`,
        deviceId: this.deviceId,
        expectedHeads: { [draft.fileId]: draft.baseRevisionId },
        revisions: [
          {
            id: `revision-${draft.workingCopyId}`,
            fileId: draft.fileId,
            parents:
              draft.baseRevisionId === null ? [] : [draft.baseRevisionId],
            path: draft.path,
            deleted: draft.deleted,
            content: {
              kind: 'markdown',
              document: {
                work: {
                  kind: 'update',
                  update: new TextEncoder().encode(draft.text),
                },
                epoch: 1,
                observed: new Uint8Array(),
              },
            },
            clientTime: new Date(this.nowMs).toISOString(),
            message,
            restoredFrom: null,
          },
        ],
      },
      state: 'pending',
      digest: null,
      errorCode: null,
    };
    this.enqueue(entry);
    return Promise.resolve(entry);
  }

  /** The engine never caches a read of a screen. */
  cacheServerNote(): Promise<void> {
    throw new Error('the engine must not cache a note of the server');
  }

  /** The engine runs no whole-file action, so both stop the test at once. */
  moveFiles(): Promise<readonly QueueEntry[]> {
    throw new Error('the engine must not move a file');
  }

  trashFiles(): Promise<readonly QueueEntry[]> {
    throw new Error('the engine must not trash a file');
  }

  restoreFile(): Promise<QueueEntry | null> {
    throw new Error('the engine must not restore a file');
  }

  rebaseDraft(
    _account: string,
    _workspace: string,
    workingCopyId: string,
  ): Promise<void> {
    this.rebased.push(workingCopyId);
    return Promise.resolve();
  }

  dropDraft(
    _account: string,
    _workspace: string,
    workingCopyId: string,
  ): Promise<void> {
    this.drafts.delete(workingCopyId);
    return Promise.resolve();
  }

  pending(account: string, workspace: string): Promise<readonly QueueEntry[]> {
    const found: QueueEntry[] = [];
    for (const id of this.order) {
      const entry = this.entries.get(id);
      if (
        entry !== undefined &&
        entry.accountId === account &&
        entry.input.workspaceId === workspace
      )
        found.push(entry);
    }
    return Promise.resolve(found);
  }

  acceptedSaves(
    _account: string,
    _workspace: string,
    mutationIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    return Promise.resolve(
      new Set(mutationIds.filter((id) => !this.entries.has(id))),
    );
  }

  queuedWorkspaces(account: string): Promise<readonly string[]> {
    const found = new Set<string>();
    for (const entry of this.entries.values())
      if (entry.accountId === account) found.add(entry.input.workspaceId);
    return Promise.resolve([...found]);
  }

  markSending(
    _account: string,
    mutationId: string,
    digest: string,
  ): Promise<void> {
    const entry = this.entries.get(mutationId);
    if (entry !== undefined)
      this.entries.set(mutationId, {
        ...entry,
        state: 'sending',
        digest: entry.digest ?? digest,
      });
    return Promise.resolve();
  }

  noteFailedTry(
    _account: string,
    mutationId: string,
    failed: FailedTries,
  ): Promise<void> {
    const entry = this.entries.get(mutationId);
    if (entry !== undefined) this.entries.set(mutationId, { ...entry, failed });
    return Promise.resolve();
  }

  async markConflict(
    account: string,
    mutationId: string,
    details?: Parameters<LocalStore['markConflict']>[2],
  ): Promise<void> {
    const entry = this.entries.get(mutationId);
    if (entry === undefined) return;
    for (const copy of details?.recovery ?? [])
      await this.addRecovery(account, entry.input.workspaceId, copy);
    this.entries.set(mutationId, {
      ...entry,
      state: 'conflict',
      errorCode: details?.errorCode ?? entry.errorCode,
    });
  }

  discardQueueEntry(_account: string, mutationId: string): Promise<void> {
    this.discarded.push(mutationId);
    this.entries.delete(mutationId);
    this.order = this.order.filter((id) => id !== mutationId);
    return Promise.resolve();
  }

  takeParked(): Promise<ParkedWork> {
    return Promise.resolve({ kind: 'text' });
  }

  reparentQueueEntry(
    _account: string,
    mutationId: string,
    expectedHeads: Readonly<Record<string, string | null>>,
  ): Promise<QueueEntry | null> {
    const entry = this.entries.get(mutationId);
    if (entry === undefined || entry.state === 'conflict')
      return Promise.resolve(null);
    const moved: QueueEntry = {
      ...entry,
      state: 'pending',
      digest: null,
      input: {
        ...entry.input,
        expectedHeads: { ...entry.input.expectedHeads, ...expectedHeads },
      },
    };
    this.entries.set(mutationId, moved);
    return Promise.resolve(moved);
  }

  renameUnsentNote(
    _account: string,
    _workspace: string,
    fileId: string,
    toPath: string,
  ): Promise<boolean> {
    let isRenamed = false;
    for (const [mutationId, entry] of this.entries) {
      if (
        entry.state === 'conflict' ||
        !entry.input.revisions.some((revision) => revision.fileId === fileId)
      )
        continue;
      isRenamed = true;
      this.entries.set(mutationId, {
        ...entry,
        state: 'pending',
        digest: null,
        input: {
          ...entry.input,
          revisions: entry.input.revisions.map((revision) =>
            revision.fileId === fileId
              ? { ...revision, path: toPath }
              : revision,
          ),
        },
      });
    }
    return Promise.resolve(isRenamed);
  }

  /** Moved saves of release 0.4, and how placement answers. */
  legacy: LegacySave[] = [];
  settled: { readonly mutationId: string; readonly receipt: LegacyReceipt }[] =
    [];
  waitingWork = 0;
  applyFailure: LocalStorageError | null = null;

  legacySaves(): Promise<readonly LegacySave[]> {
    return Promise.resolve([...this.legacy]);
  }

  settleLegacySave(
    _account: string,
    mutationId: string,
    receipt: LegacyReceipt,
  ): Promise<void> {
    this.settled.push({ mutationId, receipt });
    this.legacy = this.legacy.flatMap((save) =>
      save.mutationId !== mutationId
        ? [save]
        : receipt.kind === 'absent'
          ? [{ ...save, state: 'pending' as const, digest: null }]
          : [],
    );
    return Promise.resolve();
  }

  placeLegacyWork(): Promise<{ readonly waiting: number }> {
    return Promise.resolve({ waiting: this.waitingWork });
  }

  acknowledge(
    _account: string,
    results: readonly AcceptedChangeset[],
  ): Promise<void> {
    for (const result of results) this.applyResult(result);
    return Promise.resolve();
  }

  protected applyResult(result: AcceptedChangeset): void {
    if (!this.entries.has(result.mutationId)) return;
    this.entries.delete(result.mutationId);
    this.order = this.order.filter((id) => id !== result.mutationId);
    this.acks.push(result);
  }

  listCheckpoints(): Promise<readonly []> {
    return Promise.resolve([]);
  }

  recover(): Promise<readonly []> {
    return Promise.resolve([]);
  }

  addRecovery(
    account: string,
    workspace: string,
    entry: RecoveryInput,
  ): Promise<RecoveryRecord> {
    const record: RecoveryRecord = {
      serverOrigin: this.serverOrigin,
      accountId: account,
      workspaceId: workspace,
      recoveryId: entry.recoveryId ?? `recovery-${String(this.recoverySeq++)}`,
      fileId: entry.fileId,
      path: entry.path,
      text: entry.text,
      reason: entry.reason,
      code: entry.code ?? null,
      noteRefusal: entry.noteRefusal ?? null,
      mutationId: entry.mutationId ?? null,
      createdAt: entry.createdAt ?? new Date(this.nowMs).toISOString(),
    };
    this.recovery.push(record);
    return Promise.resolve(record);
  }

  removeRecovery(
    _account: string,
    _workspace: string,
    recoveryId: string,
  ): Promise<void> {
    this.recovery = this.recovery.filter(
      (entry) => entry.recoveryId !== recoveryId,
    );
    return Promise.resolve();
  }

  listReviews(): Promise<readonly []> {
    return Promise.resolve([]);
  }

  clearReview(): Promise<void> {
    return Promise.resolve();
  }

  listAcceptedFiles(): Promise<readonly LocalAcceptedFile[]> {
    return Promise.resolve([]);
  }

  async listHeldPaths(): Promise<readonly HeldPath[]> {
    const files = await this.listLocalFiles();
    return files.map((file) => ({ fileId: file.fileId, path: file.path }));
  }

  async readWorkspaceFiles(
    account: string,
    workspace: string,
  ): Promise<LocalWorkspaceFiles> {
    return {
      files: await this.listLocalFiles(),
      heldPaths: await this.listHeldPaths(),
      synced: (await this.readCursor(account, workspace)) !== null,
    };
  }

  keepListedDates(): Promise<void> {
    return Promise.resolve();
  }

  readListedDates(): Promise<null> {
    return Promise.resolve(null);
  }

  listLocalFiles(): Promise<readonly LocalFileSummary[]> {
    return Promise.resolve(
      [...this.drafts.values()].map((draft) => ({
        fileId: draft.fileId,
        path: draft.path,
        kind: 'note' as const,
        deleted: draft.deleted,
        updatedAt: new Date(this.nowMs).toISOString(),
        acceptedHeadRevisionId: null,
        localHeadRevisionId: null,
        localOnly: true,
      })),
    );
  }

  readFileSaveSnapshot(
    _account: string,
    _workspace: string,
    fileId: string,
  ): Promise<FileSaveSnapshot> {
    return Promise.resolve({
      fileId,
      path: null,
      deleted: false,
      latestDraftSequence: null,
      latestMutationId: null,
      queueState: null,
      acceptedHeadRevisionId: this.acceptedHeads.get(fileId) ?? null,
      localHeadRevisionId: null,
      awaitsRestore: false,
      hasUncheckpointedDraft: false,
    });
  }

  listLocalConflicts(): Promise<readonly LocalConflict[]> {
    return Promise.resolve([]);
  }

  readCachedNote(): Promise<null> {
    return Promise.resolve(null);
  }

  listSearchFiles(): Promise<readonly []> {
    return Promise.resolve([]);
  }

  hasContent(): Promise<boolean> {
    return Promise.resolve(false);
  }

  clearIdleAccounts(): Promise<readonly string[]> {
    return Promise.reject(new Error('the engine never clears other accounts'));
  }

  workspaceAccessCopies = (): never => {
    throw new Error('Access recovery is not part of this engine test.');
  };
  clearWorkspaceAccess = this.workspaceAccessCopies;

  clearPrivateData(account: string, workspace?: string): Promise<void> {
    if (workspace === undefined) {
      this.entries.clear();
      this.order = [];
      this.drafts.clear();
      this.recovery = this.recovery.filter(
        (entry) => entry.accountId !== account,
      );
      return Promise.resolve();
    }
    for (const [id, entry] of [...this.entries]) {
      if (
        entry.accountId === account &&
        entry.input.workspaceId === workspace
      ) {
        this.entries.delete(id);
        this.order = this.order.filter((kept) => kept !== id);
      }
    }
    for (const [id, draft] of [...this.drafts]) {
      if (draft.accountId === account && draft.workspaceId === workspace)
        this.drafts.delete(id);
    }
    this.recovery = this.recovery.filter(
      (entry) =>
        !(entry.accountId === account && entry.workspaceId === workspace),
    );
    return Promise.resolve();
  }

  acquireLease(
    ownerId: string,
    expiresAt: number,
    options: { provable?: boolean; from?: LeaseState | undefined } = {},
  ): Promise<boolean> {
    if (
      this.lease !== null &&
      this.lease.ownerId !== ownerId &&
      this.lease.expiresAt > this.nowMs &&
      (this.lease.ownerId !== options.from?.ownerId ||
        this.lease.expiresAt !== options.from.expiresAt)
    )
      return Promise.resolve(false);
    this.lease = { ownerId, expiresAt, provable: options.provable ?? false };
    return Promise.resolve(true);
  }

  releaseLease(ownerId: string): Promise<void> {
    if (this.lease?.ownerId === ownerId) this.lease = null;
    return Promise.resolve();
  }

  readLeaseState(): Promise<LeaseState | null> {
    return Promise.resolve(this.lease);
  }

  stageSnapshot(
    account: string,
    workspace: string,
    token: string,
    revisionIds: readonly string[],
    cursor: string,
    baseCursor: string | null,
    _owner: string,
    _taskItems?: unknown,
    _syncVersion?: number,
    served?: readonly SnapshotFile[],
  ): Promise<readonly string[]> {
    const stored = this.cursors.get(this.key(account, workspace)) ?? null;
    if (
      stored !== null &&
      stored !== baseCursor &&
      BigInt(stored) > BigInt(cursor)
    )
      return Promise.reject(new LocalStorageError('aborted', 'a later state'));
    this.servedCounts.push(served?.length ?? 0);
    // As the browser store does, an earlier plan of the workspace gives this
    // one the revisions it stored, and goes.
    const items = new Map<string, SnapshotRevision>();
    for (const [earlierToken, earlier] of [...this.staged]) {
      if (
        earlier.state !== 'staging' ||
        earlier.accountId !== account ||
        earlier.workspaceId !== workspace
      )
        continue;
      for (const [id, item] of earlier.items)
        if (revisionIds.includes(id)) items.set(id, { ...item, token });
      if (earlierToken !== token) this.staged.delete(earlierToken);
    }
    this.staged.set(token, {
      accountId: account,
      workspaceId: workspace,
      revisionIds: [...revisionIds],
      cursor,
      items,
      state: 'staging',
    });
    return Promise.resolve(revisionIds.filter((id) => !items.has(id)));
  }

  storeSnapshotRevision(
    _account: string,
    _workspace: string,
    revision: SnapshotRevision,
  ): Promise<void> {
    const staged = this.staged.get(revision.token);
    if (staged === undefined)
      throw new LocalStorageError('corrupt', 'no staged snapshot');
    staged.items.set(revision.revisionId, revision);
    return Promise.resolve();
  }

  async storeSnapshotRevisions(
    account: string,
    workspace: string,
    revisions: readonly SnapshotRevision[],
  ): Promise<void> {
    for (const revision of revisions)
      await this.storeSnapshotRevision(account, workspace, revision);
  }

  activateSnapshot(
    token: string,
    _taskAnswers?: unknown,
    facts: SnapshotFacts = {},
  ): Promise<number> {
    const staged = this.staged.get(token);
    if (staged === undefined)
      throw new LocalStorageError('corrupt', 'no staged snapshot');
    for (const id of staged.revisionIds) {
      const item = staged.items.get(id);
      if (item === undefined)
        throw new LocalStorageError('aborted', 'the snapshot is incomplete');
      if (!item.deleted && item.kind === 'note' && item.text === null)
        throw new LocalStorageError('aborted', 'the snapshot is incomplete');
    }
    staged.state = 'active';
    this.cursors.set(
      this.key(staged.accountId, staged.workspaceId),
      staged.cursor,
    );
    this.keepMark(this.key(staged.accountId, staged.workspaceId), facts.mark);
    this.snapshotFacts.push(facts);
    return Promise.resolve(this.sentBack);
  }

  readCursor(account: string, workspace: string): Promise<string | null> {
    return Promise.resolve(
      this.cursors.get(this.key(account, workspace)) ?? null,
    );
  }

  applyRemoteChanges(
    account: string,
    workspace: string,
    changes: readonly RemoteChange[],
    nextCursor: string,
    fromCursor: string | null,
    _syncVersion?: number,
    _taskAnswers?: unknown,
    readStartedAt?: string,
    mark?: string,
  ): Promise<boolean> {
    if (this.applyFailure !== null) {
      const failure = this.applyFailure;
      this.applyFailure = null;
      return Promise.reject(failure);
    }
    const key = this.key(account, workspace);
    if ((this.cursors.get(key) ?? null) !== fromCursor)
      return Promise.resolve(false);
    this.applied.push({ changes, nextCursor });
    this.readStarts.push(readStartedAt);
    this.cursors.set(key, nextCursor);
    this.keepMark(key, mark);
    return Promise.resolve(true);
  }

  setDeletedHere(
    _account: string,
    _workspace: string,
    fileIds: readonly string[],
  ): Promise<readonly string[]> {
    return Promise.resolve(fileIds);
  }

  keepInTrash(
    _account: string,
    _workspace: string,
    fileIds: readonly string[],
    _unknownDeletion: boolean,
  ): Promise<boolean> {
    for (const [id, entry] of this.entries)
      if (
        entry.state !== 'conflict' &&
        entry.input.revisions.every(({ fileId }) => fileIds.includes(fileId))
      ) {
        this.entries.delete(id);
        this.order = this.order.filter((queued) => queued !== id);
      }
    return Promise.resolve(true);
  }

  /** The text that a test gives to the notes that it can drop. */
  droppable: string | null = null;

  async dropUnsentNote(
    account: string,
    workspace: string,
    {
      fileId,
      madeText,
    }: { readonly fileId: string; readonly madeText: string | null },
  ): Promise<boolean> {
    if (this.droppable === null || this.droppable !== (madeText ?? ''))
      return false;
    await this.forgetPurgedFiles(account, workspace, [fileId]);
    return true;
  }

  forgetPurgedFiles(
    _account: string,
    _workspace: string,
    fileIds: readonly string[],
  ): Promise<void> {
    for (const fileId of fileIds) {
      this.forgotten.push(fileId);
      for (const [id, entry] of this.entries)
        if (
          entry.input.revisions.some((revision) => revision.fileId === fileId)
        ) {
          this.entries.delete(id);
          this.order = this.order.filter((queued) => queued !== id);
        }
      this.recovery = this.recovery.filter((entry) => entry.fileId !== fileId);
    }
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}
