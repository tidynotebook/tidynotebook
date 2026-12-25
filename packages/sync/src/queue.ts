/**
 * Submission of queued mutations in parent order.
 *
 * The design fixes three rules that this module implements:
 *
 * - A mutation's identity and body freeze on first send. A retry after a lost
 *   answer repeats the same operation instead of writing a second one. The
 *   frozen request digest is recorded through `LocalStore.markSending`, which
 *   keeps the first value it sees.
 * - Checkpoints created offline form chains. The leading run of never-sent
 *   entries is submitted as one atomic changeset under the first mutation
 *   identity, so a file edited twice offline commits both revisions together
 *   instead of conflicting with itself. An entry that was already sent is
 *   always retried alone under its frozen identity.
 * - A permanent server failure is kept locally instead of being dropped or
 *   retried forever. The single-user server rebases a stale save itself. The
 *   entry is parked, and its text is also written into the account-bound
 *   recovery area, so a screen can list it and offer a retry. No later save
 *   builds on a parked one, and a later save that carries all of its work
 *   supersedes it (`parked.ts`).
 *
 * This module is transport agnostic: the caller injects `QueueNetwork`, and
 * the engine builds it from the generated client. Unit tests inject stubs.
 */
import type {
  AcceptedChangeset,
  ChangesetInput,
  NoteRefusal,
} from '@tidynotebook/core';
import { generateUUID } from '@tidynotebook/core';
import {
  LocalStorageError,
  type Draft,
  type LocalStore,
  type QueueEntry,
  type RecoveryInput,
} from './local-port.ts';
import { createNote } from './create-note.ts';
import {
  acknowledgeBatch,
  announceAppAccess,
  announceSuperseded,
  readReceipt,
  settleByFeed,
  settleByReceipt,
  settleSentBatches,
  type AppAccessNews,
} from './held-saves.ts';
import { giveFreeNames } from './name-in-use.ts';
import { sendUntilAnswer, sendWithRetry } from './send.ts';
import {
  afterFailure,
  createPassFailures,
  type Failure,
  isServerFailure,
  isSpent,
  type PassFailures,
} from './failed-tries.ts';
import type { ProtocolFit } from './protocol.ts';
import {
  batchBody,
  divideQueue,
  sentRun,
  takeBatchable,
  type DividedQueue,
} from './queue-order.ts';

/** A stable service failure: HTTP status, application code, and file IDs. */
export type Problem = {
  readonly status: number;
  readonly code: string;
  readonly fileIds: readonly string[];
  /** The limit of the grammar that refused a note. */
  readonly noteRefusal?: NoteRefusal;
  /** How long the server asks the device to wait, in milliseconds. */
  readonly retryAfterMs?: number;
};

/** The outcome of one service call: a value or a stable problem. */
export type ServiceOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problem: Problem };

/** The outcome of one changeset submission. */
export type CommitResult = ServiceOutcome<AcceptedChangeset>;

/**
 * What submission needs from the network.
 *
 * `prepareCommit` computes the request digest of the exact body that `commit`
 * sends, so the queue can freeze it before the first send. Both functions
 * must build byte-identical bodies from the same input.
 */
export type QueueNetwork = {
  prepareCommit(input: ChangesetInput): Promise<string>;
  commit(input: ChangesetInput, signal: AbortSignal): Promise<CommitResult>;
  /**
   * What the server knows about one mutation identity and request digest.
   *
   * The queue reads it before it changes work that an earlier release may
   * already have sent.
   */
  mutationReceipt(
    mutationId: string,
    digest: string,
    signal: AbortSignal,
  ): Promise<
    ServiceOutcome<{
      readonly status: 'accepted' | 'absent' | 'other_request';
      readonly accepted: AcceptedChangeset | null;
    }>
  >;
};

/** A state change the sync run announces. Tab messages only announce. */
export type SyncNotice =
  | {
      readonly kind: 'pushed';
      readonly mutationIds: readonly string[];
      readonly fileIds: readonly string[];
    }
  | {
      readonly kind: 'preserved';
      readonly mutationId: string;
      readonly code: string;
      readonly fileIds: readonly string[];
    }
  | {
      readonly kind: 'superseded';
      readonly fileId: string;
      readonly path: string;
    }
  /** Connected apps can change other files after a save of this device. */
  | { readonly kind: 'app-access'; readonly news: AppAccessNews }
  | {
      readonly kind: 'delete-refused';
      readonly fileId: string;
      readonly path: string;
    }
  /**
   * This device made the note `fileId` of a day that has a note already, so the
   * note has another name now. `path` is the one that it had.
   */
  | {
      readonly kind: 'second-day-note';
      readonly fileId: string;
      readonly path: string;
    }
  | {
      readonly kind: 'retry';
      readonly attempt: number;
      readonly delayMs: number;
    }
  | { readonly kind: 'snapshot-restart'; readonly reason: string }
  | { readonly kind: 'snapshot-activated'; readonly count: number }
  /**
   * The server lost accepted work of `count` notes, for example after a restore
   * from a backup. This device holds that work and sends it again.
   */
  | { readonly kind: 'work-returns'; readonly count: number }
  /**
   * The server took back the newer state of `count` to-dos that it lost. It did
   * not take `kept` other ones, which are now in Needs attention.
   */
  | {
      readonly kind: 'tasks-returned';
      readonly count: number;
      readonly kept: number;
    }
  | { readonly kind: 'changes-applied'; readonly count: number }
  /**
   * A read of the feed came back empty, so this device holds every change
   * that the server had when the read started.
   */
  | { readonly kind: 'current' }
  /** A complete pass proves the connection at start or after a retry. */
  | { readonly kind: 'connected' }
  /**
   * Sync waits for the person of this engine. `session` means the session
   * ended. `other-account` means another account signed in on this browser,
   * and the queue waits for its own account. `consent` means the person must
   * first accept the current legal documents. It repeats at each pass, so a
   * screen that could not read the account asks again.
   */
  | {
      readonly kind: 'paused';
      readonly reason: 'session' | 'other-account' | 'consent';
    }
  | { readonly kind: 'access-lost' }
  /**
   * The server refused a save because the account is locked. The save waits in
   * the queue, and the screen reads the account again.
   */
  | { readonly kind: 'account-locked' }
  /** The session serves this engine again after a pause or a lost access. */
  | { readonly kind: 'resumed' }
  | { readonly kind: 'lease-held' }
  | { readonly kind: 'lease-lost' }
  /**
   * The capability read changed how this client stands against the server.
   * Only a change is announced, so `compatible` follows an earlier misfit.
   */
  | { readonly kind: 'protocol'; readonly fit: ProtocolFit }
  | { readonly kind: 'cycle-error'; readonly code: string };

/** What an engine knows about a server that can go back to an earlier state. */
export type ServerHistory = {
  /**
   * Stays until one pull asked for the accepted saves that the feed did not
   * bring, and read the feed to its end.
   */
  isUnchecked: boolean;
  /**
   * Whether this device holds to-dos that the server lost. It is absent until
   * the first look, `found` until the pull that kept some ends, and `waits`
   * while the server did not take all of them.
   */
  lostTasks?: 'found' | 'waits' | 'none';
  /** When a busy server can be asked again to take to-dos back. */
  returnsAt?: number;
  /**
   * Whether the person can write in the workspace, or `undefined` while that
   * is not known. Yes when it is absent.
   */
  readonly mayWrite?: (() => boolean | undefined) | undefined;
};

/** The notes whose name is a day. A day has one such note. */
export type DayNotes = {
  readonly isDayPath: (path: string) => boolean;
  /**
   * The text that the app itself wrote in a note of a day when it made it, or
   * `null` when this device cannot tell.
   */
  readonly firstText: (path: string, madeAt: string) => Promise<string | null>;
  /**
   * Runs `remove` while no editor of this browser has the note open. It does not
   * run for a note that the person chose to keep, such as a favourite.
   */
  readonly whileUnused: (
    fileId: string,
    remove: () => Promise<void>,
  ) => Promise<void>;
};

/** What submission and download need from their environment. */
export type SyncContext = {
  readonly syncVersion?: number;
  /**
   * The engine that runs this pass, which owns the snapshot it stages, so a
   * staging never removes a plan of another engine.
   */
  readonly owner?: string | undefined;
  readonly signal: AbortSignal;
  /** The transport reports headers and body chunks, never a timing policy. */
  readonly watchResponse?: (
    signal: AbortSignal,
    received: () => void,
  ) => () => void;
  /** Hears each return to the page, and answers the function that stops it. */
  readonly watchReturn?: ((returned: () => void) => () => void) | undefined;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly random: () => number;
  /** Milliseconds since the Unix epoch. Defaults to the system clock. */
  readonly clock?: (() => number) | undefined;
  readonly id: () => string;
  readonly announce: (notice: SyncNotice) => void;
  /** Loads what the app knows about the notes of a day. */
  readonly dayNotes?: (() => Promise<DayNotes>) | undefined;
  /**
   * Present when the engine follows a server that can go back to an earlier
   * state.
   */
  readonly history?: ServerHistory | undefined;
};

/**
 * How one push run ended. `deferred` means that the connection or the server
 * failed; retry later. `held` means that the server failed to process some
 * commands, which wait, and that others can still go.
 */
export type PushOutcome =
  'done' | 'held' | 'deferred' | 'paused' | 'access-lost';

/**
 * `changed` means that refused saves have a free name or another place now and
 * can go again.
 */
type Submitted = PushOutcome | 'changed';

/**
 * Brings the local accepted state up to date.
 *
 * The engine passes its own download run. A refused precondition means that
 * the local view of the accepted heads is old, so the queue reads the server
 * again before it decides what to do with the refused mutation.
 */
export type PullChanges = () => Promise<PushOutcome>;

/**
 * A failure the engine must not swallow into a queue entry.
 *
 * Unexpected service answers and exhausted transports surface here. The
 * engine announces them and backs off; the queued work stays untouched.
 */
export class SyncFailedError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number) {
    super(`Tidy Notebook sync failed: ${code}`);
    this.name = 'SyncFailedError';
    this.code = code;
    this.status = status;
  }
}

/**
 * A download that must start over from a fresh snapshot.
 *
 * An expired snapshot token, a purged revision met mid-download, and an
 * expired change cursor all land here. Local work is never part of the
 * restart: staging and activation keep it intact.
 */
export class SnapshotRestartNeeded extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`Tidy Notebook snapshot restart: ${reason}`);
    this.name = 'SnapshotRestartNeeded';
    this.reason = reason;
  }
}

/** Whether the server refused a save because the account is locked. */
function isLockedRefusal(problem: Problem): boolean {
  return problem.status === 423 || problem.code === 'account_locked';
}

/** What one failed submission asks the queue to do next. */
type SubmissionAction = 'preserve' | 'leave' | 'paused' | 'access-lost';

/**
 * Classifies one failed submission.
 *
 * A managed account can keep a refused edit as a recovery copy and export
 * it while it is over quota. Other size refusals stay queued. A locked
 * account may become active again, so its edits also stay queued. A refused
 * precondition reaches `preserve` as well, and `submitSingle` recovers it
 * before it parks the entry.
 */
function submissionAction(problem: Problem): SubmissionAction {
  if (problem.status === 401) return 'paused';
  if (problem.status === 403 || problem.status === 404) return 'access-lost';
  if (problem.status === 413)
    return problem.code === 'managed_quota_exceeded' ? 'preserve' : 'leave';
  if (isLockedRefusal(problem)) return 'leave';
  return 'preserve';
}

/**
 * Parks one refused mutation and keeps its text where a screen can list it.
 *
 * Parking alone is not enough. A parked entry is never sent again, so its
 * text would live only in an IndexedDB row that nothing reads. The
 * account-bound recovery area is the place the Needs attention list reads,
 * so the person can retry the save, keep the text as a new note, copy it, or
 * discard it on purpose.
 *
 * The server answer code travels with the record, and so does the limit of
 * the grammar that refused a note, so the interface names that cause. The
 * interface maps a known code to one sentence and falls back to a general
 * sentence for a code it does not know, so a new refusal reason needs no
 * change here.
 *
 * The caller announces the notice, because only the caller knows which files
 * the refusal named.
 */
export async function parkRefusedSave(
  local: LocalStore,
  accountId: string,
  entry: QueueEntry,
  code: string,
  noteRefusal: NoteRefusal | null = null,
): Promise<void> {
  const workspaceId = entry.input.workspaceId;
  const recovery: RecoveryInput[] = [];
  for (const revision of entry.input.revisions) {
    if (revision.content.kind !== 'markdown') continue;
    const text = await local.readRevisionText(
      accountId,
      workspaceId,
      revision.id,
    );
    if (text === null)
      throw new LocalStorageError(
        'corrupt',
        'a refused save has no checkpoint text',
      );
    recovery.push({
      fileId: revision.fileId,
      path: revision.path,
      text,
      reason: 'save_refused',
      code,
      noteRefusal,
      mutationId: entry.input.mutationId,
    });
  }
  await local.markConflict(accountId, entry.input.mutationId, {
    errorCode: code,
    recovery,
  });
}

/** The path that one queued mutation gave the named file. */
function pathOf(input: ChangesetInput, fileId: string): string {
  const revisions = input.revisions.filter(
    (revision) => revision.fileId === fileId,
  );
  return revisions[revisions.length - 1]?.path ?? '';
}

/** The files of one entry that the server named in its refusal. */
function refusedFiles(entry: QueueEntry, problem: Problem): readonly string[] {
  const own = new Set(entry.input.revisions.map((revision) => revision.fileId));
  const named = problem.fileIds.filter((fileId) => own.has(fileId));
  return named.length > 0 ? named : [...own];
}

/**
 * A free path for a recovered note, beside the note it came from.
 *
 * The path keeps the folder and the `.md` suffix and adds `(recovered)` to the
 * name. When that name is taken, a number is added, so the recovered note never
 * lands on a live note. `taken` holds every path that the server holds or may
 * hold, and two paths that differ only in case are one name, as every other
 * free name of the application reads them.
 */
export function recoveredNotePath(
  path: string,
  taken: readonly string[],
): string {
  const held = new Set(taken.map((candidate) => candidate.toLowerCase()));
  const suffix = path.endsWith('.md') ? '.md' : '';
  const stem = path.slice(0, path.length - suffix.length);
  for (let attempt = 1; ; attempt += 1) {
    const label =
      attempt === 1 ? ' (recovered)' : ` (recovered ${String(attempt)})`;
    const candidate = `${stem}${label}${suffix}`;
    if (!held.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Keeps the text of a refused save as a new note.
 *
 * A save is refused for good when the note it edits was deleted on another
 * device. The edit is the later write, so it is kept as a separate note rather
 * than lost or parked in a second inbox. The new note is a normal local save,
 * so the engine sends it like any other.
 */
async function keepAsRecoveredNote(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  path: string,
  text: string,
): Promise<void> {
  const held = await local.listHeldPaths(accountId, workspaceId);
  const taken = held.map((entry) => entry.path);
  const draft: Draft = {
    accountId,
    workspaceId,
    workingCopyId: generateUUID(),
    fileId: generateUUID(),
    baseRevisionId: null,
    text,
    path: recoveredNotePath(path, taken),
    deleted: false,
    sequence: 1,
  };
  await createNote(local, draft);
}

/**
 * What a read of the server did to a refused save. A restored server makes the
 * device put its waiting saves on the state that the server has now, and such
 * a save goes again.
 */
async function savedAfterPull(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  { input }: QueueEntry,
  { history }: SyncContext,
): Promise<'same' | 'done' | 'changed'> {
  if (history === undefined) return 'same';
  const now = (await local.pending(accountId, workspaceId)).find(
    (entry) => entry.input.mutationId === input.mutationId,
  );
  if (now === undefined) return 'done';
  return now.digest === null ? 'changed' : 'same';
}

/**
 * Recovers one queued mutation that the server refused with a stale head.
 *
 * The accepted state is read again first, because a refused precondition
 * means the local view of the heads is old. Then the shape of the refusal
 * decides, and each case ends the recovery of this entry:
 *
 * - The mutation deletes the file. The server refuses a stale deletion so
 *   that it cannot remove text that this device never saw. Repeating it can
 *   never help, so the entry and its local tombstone are dropped and the
 *   person is told that the note stays.
 * - The mutation updates a file that already had an accepted head. The
 *   workspace rebases every other stale update, so the only remaining reason
 *   is a head that is now a tombstone. The entry is parked as a conflict with
 *   the reason `deleted_remotely`, so the text is kept for the person to
 *   place again.
 * - Anything else, for example a create that found an existing head. The
 *   precondition moves to the current accepted head and the mutation is sent
 *   once more.
 */
async function recoverStaleHead(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: QueueNetwork,
  ctx: SyncContext,
  pull: PullChanges,
  entry: QueueEntry,
  problem: Problem,
  failures: PassFailures,
): Promise<Submitted> {
  const pulled = await pull();
  if (pulled !== 'done') return pulled;
  const after = await savedAfterPull(local, accountId, workspaceId, entry, ctx);
  if (after !== 'same') return after;
  const files = refusedFiles(entry, problem);
  const tips = new Map<string, boolean>();
  for (const revision of entry.input.revisions)
    tips.set(revision.fileId, revision.deleted);

  const deletion = files.find((fileId) => tips.get(fileId) === true);
  if (deletion !== undefined) {
    await local.discardQueueEntry(accountId, entry.input.mutationId);
    ctx.announce({
      kind: 'delete-refused',
      fileId: deletion,
      path: pathOf(entry.input, deletion),
    });
    return 'done';
  }

  const updated = files.find(
    (fileId) => (entry.input.expectedHeads[fileId] ?? null) !== null,
  );
  if (updated !== undefined) {
    // The note was deleted on another device, so this edit cannot apply to it.
    // The edit is the later write, so it is kept as a new note rather than
    // parked in a second inbox. A markdown revision carries the text; any other
    // kind holds none to keep.
    const revision = entry.input.revisions.find(
      (candidate) => candidate.fileId === updated,
    );
    if (revision !== undefined && revision.content.kind === 'markdown') {
      const text = await local.readRevisionText(
        accountId,
        workspaceId,
        revision.id,
      );
      if (text !== null)
        await keepAsRecoveredNote(
          local,
          accountId,
          workspaceId,
          revision.path,
          text,
        );
    }
    await local.discardQueueEntry(accountId, entry.input.mutationId);
    ctx.announce({
      kind: 'preserved',
      mutationId: entry.input.mutationId,
      code: 'deleted_remotely',
      fileIds: [...files],
    });
    return 'done';
  }

  const heads: Record<string, string | null> = {};
  for (const fileId of files) {
    const snapshot = await local.readFileSaveSnapshot(
      accountId,
      workspaceId,
      fileId,
    );
    heads[fileId] = snapshot.acceptedHeadRevisionId;
  }
  const moved = await local.reparentQueueEntry(
    accountId,
    entry.input.mutationId,
    heads,
  );
  if (moved === null) return 'done';
  return submitSingle(
    local,
    accountId,
    workspaceId,
    net,
    ctx,
    pull,
    moved,
    failures,
    {
      recoverStale: false,
    },
  );
}

/**
 * Places the work of release 0.4, or states why the queue must wait.
 *
 * Work that may already have committed must not change, so each moved save that
 * 0.4 sent is settled by its receipt first: an accepted save is never sent
 * again, and an absent one becomes unsent work. The store then places what it
 * can. A note that only this device holds needs nothing from the server. Any
 * other note needs its document, which only a snapshot brings after the
 * upgrade, so the queue reads the server and places again. The answer is
 * `waiting` while any moved work remains, and the caller then sends nothing,
 * because a later save can depend on an earlier one.
 */
async function placeEarlierWork(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: QueueNetwork,
  ctx: SyncContext,
  pull: PullChanges,
): Promise<PushOutcome | 'waiting'> {
  const moved = await local.legacySaves(accountId, workspaceId);
  for (const save of moved) {
    if (save.state !== 'sending' || save.digest === null) continue;
    const { digest } = save;
    const answer = await sendWithRetry(ctx, (signal) =>
      net.mutationReceipt(save.mutationId, digest, signal),
    );
    if (answer === null) return 'deferred';
    if (!answer.ok) {
      if (answer.problem.status === 401) return 'paused';
      if (answer.problem.status === 403 || answer.problem.status === 404)
        return 'access-lost';
      throw new SyncFailedError(answer.problem.code, answer.problem.status);
    }
    const { status, accepted } = answer.value;
    await local.settleLegacySave(
      accountId,
      save.mutationId,
      status === 'accepted' && accepted !== null
        ? { kind: 'accepted', result: accepted }
        : status === 'other_request'
          ? { kind: 'other-request' }
          : { kind: 'absent' },
    );
  }
  let placed = await local.placeLegacyWork(accountId, workspaceId);
  if (
    placed.waiting > 0 &&
    (await local.readCursor(accountId, workspaceId)) === null
  ) {
    const pulled = await pull();
    if (pulled !== 'done') return pulled;
    placed = await local.placeLegacyWork(accountId, workspaceId);
  }
  return placed.waiting > 0 ? 'waiting' : 'done';
}

/**
 * Submits every queued mutation of one workspace, in parent order.
 *
 * Returns `paused` when the session expired and `access-lost` when the
 * workspace no longer accepts this account's writes. Both stop the cycle;
 * the engine decides whether reads may continue. A save that the server
 * fails to process waits with the later saves of its notes, and the others go.
 */
export async function pushQueue(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: QueueNetwork,
  ctx: SyncContext,
  pull: PullChanges,
  failures: PassFailures = createPassFailures(),
): Promise<PushOutcome> {
  const placed = await placeEarlierWork(
    local,
    accountId,
    workspaceId,
    net,
    ctx,
    pull,
  );
  if (placed === 'waiting') return 'done';
  if (placed !== 'done') return placed;
  const divide = async (): Promise<DividedQueue<QueueEntry>> =>
    divideQueue(
      await local.pending(accountId, workspaceId),
      failures,
      nowOf(ctx),
    );
  let pushed: PushOutcome = 'done';
  for (;;) {
    const { clear } = await divide();
    const head = clear[0];
    if (head === undefined) break;
    const batch =
      head.state === 'sending'
        ? await sentRun(net, workspaceId, clear, head)
        : takeBatchable(clear);
    const sent =
      batch.length <= 1
        ? await submitSingle(
            local,
            accountId,
            workspaceId,
            net,
            ctx,
            pull,
            head,
            failures,
          )
        : await submitBatch(
            local,
            accountId,
            workspaceId,
            net,
            ctx,
            pull,
            batch,
            failures,
          );
    if (sent === 'done') break;
    if (sent === 'changed') {
      if (failures.tried.size > 0) pushed = 'held';
      continue;
    }
    if (sent !== 'held') return sent;
    pushed = 'held';
  }
  for (;;) {
    const { again } = await divide();
    const entry = again[0];
    if (entry === undefined) return pushed;
    failures.tried.add(entry.input.mutationId);
    const sent = await submitSingle(
      local,
      accountId,
      workspaceId,
      net,
      ctx,
      pull,
      entry,
      failures,
    );
    if (sent === 'changed') failures.tried.delete(entry.input.mutationId);
    else if (sent === 'held') pushed = 'held';
    else if (sent !== 'done') return sent;
  }
}

const nowOf = (ctx: SyncContext): number => (ctx.clock ?? Date.now)();

/**
 * Keeps one save that the server failed to process, or parks it with its text
 * after its last try.
 */
async function countFailedSave(
  local: LocalStore,
  accountId: string,
  ctx: SyncContext,
  entry: QueueEntry,
  code: string,
  failure: Failure,
): Promise<void> {
  const { mutationId, revisions } = entry.input;
  const failed = afterFailure(entry.failed, failure, nowOf(ctx));
  if (!isSpent(failed)) {
    await local.noteFailedTry(accountId, mutationId, failed);
    return;
  }
  await parkRefusedSave(local, accountId, entry, code);
  ctx.announce({
    kind: 'preserved',
    mutationId,
    code,
    fileIds: [...new Set(revisions.map((revision) => revision.fileId))],
  });
}

/** Keeps one save whose request or receipt failed, and counts the try. */
function keepFailed(
  local: LocalStore,
  accountId: string,
  ctx: SyncContext,
  entry: QueueEntry,
  failures: PassFailures,
  { problem }: { readonly problem: Problem | null },
): Promise<PushOutcome> {
  failures.tried.add(entry.input.mutationId);
  return failures.failed(problem, (failure) =>
    countFailedSave(local, accountId, ctx, entry, problem?.code ?? '', failure),
  );
}

/**
 * Submits a run of entries as one atomic changeset.
 *
 * The combined body travels under the first mutation identity with the
 * first entry's preconditions per file, and the revisions stay in parent
 * order. When the server accepts, every entry is acknowledged with its exact
 * accepted revision IDs, all in one transaction. When the combined write
 * fails for a reason that names no single entry, each entry is submitted alone
 * so the healthy ones still commit and only the true conflict branches.
 */
async function submitBatch(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: QueueNetwork,
  ctx: SyncContext,
  pull: PullChanges,
  batch: readonly QueueEntry[],
  failures: PassFailures,
): Promise<Submitted> {
  const first = batch[0];
  if (first === undefined) return 'done';
  const body = batchBody(workspaceId, first, batch);
  const digest = await net.prepareCommit(body);
  await local.markSending(accountId, first.input.mutationId, digest);
  const sent = await sendUntilAnswer(ctx, (signal) => net.commit(body, signal));
  let outcome = sent.answer;
  if (outcome === null && 'problem' in sent) {
    if (!isServerFailure(sent.problem)) return 'deferred';
    // The server can hold a batch whose answer failed, and it refuses a part
    // of the batch under the same identity.
    const { mutationId } = first.input;
    const receipt = await readReceipt({ net, ctx }, mutationId, digest);
    if ('problem' in receipt)
      return keepFailed(local, accountId, ctx, first, failures, receipt);
    if (receipt.accepted !== null)
      outcome = { ok: true, value: receipt.accepted };
  }
  if (outcome?.ok) {
    await failures.accepted();
    await acknowledgeBatch(local, accountId, ctx, body, batch, outcome.value);
    return 'done';
  }
  if (outcome !== null) {
    const action = submissionAction(outcome.problem);
    if (action === 'paused' || action === 'access-lost') return action;
    if (isLockedRefusal(outcome.problem))
      ctx.announce({ kind: 'account-locked' });
    if (action === 'leave') return 'done';
    const queue = { local, accountId, workspaceId, ctx, failures, pull };
    const named = await giveFreeNames(queue, batch, outcome.problem);
    if (named !== 'refused') return named;
  }
  let pushed: PushOutcome = 'done';
  for (const { input } of batch) {
    // Each entry is read again, because the answer to the one before it can
    // change it: a parked save moves its unsent children to its own parent,
    // and an accepted save removes the parked saves it carries. A save that
    // failed holds back the later saves of its notes.
    const { clear } = divideQueue(
      await local.pending(accountId, workspaceId),
      failures,
      nowOf(ctx),
    );
    const entry = clear.find(
      (candidate) => candidate.input.mutationId === input.mutationId,
    );
    if (entry === undefined) continue;
    const single = await submitSingle(
      local,
      accountId,
      workspaceId,
      net,
      ctx,
      pull,
      entry,
      failures,
    );
    if (single === 'held') pushed = 'held';
    else if (single !== 'done') return single;
  }
  return pushed;
}

/**
 * Ends the wait of a save whose note is deleted on the server.
 *
 * A purged file is gone for good, so its queued mutation can never apply. The
 * store forgets the file, and it keeps the words that only this device holds as
 * one kept text, unless the person deleted the file here.
 *
 * Only a restore brings a note back from Trash, so its words wait on this
 * device. The deletion can be news here, and so can a restore after it, which
 * makes the save go one more time.
 */
async function settleDeletedNote(
  {
    local,
    accountId,
    workspaceId,
    ctx,
  }: Parameters<typeof settleSentBatches>[0],
  entry: QueueEntry,
  problem: Problem,
  pull: PullChanges,
  isSecondTime: boolean,
  resend: () => Promise<Submitted>,
): Promise<Submitted | 'refused'> {
  const files = refusedFiles(entry, problem);
  if (problem.code === 'purged') {
    await local.forgetPurgedFiles(accountId, workspaceId, files);
    return 'done';
  }
  if (problem.code !== 'in_trash') return 'refused';
  const pulled = isSecondTime ? 'done' : await pull();
  if (pulled !== 'done') return pulled;
  const isKept = await local.keepInTrash(
    accountId,
    workspaceId,
    files,
    isSecondTime,
  );
  const now = (await local.pending(accountId, workspaceId)).find(
    ({ input }) => input.mutationId === entry.input.mutationId,
  );
  if (now === undefined) return 'done';
  if (isKept) return 'refused';
  // The read can put the save on the state of a restored server.
  return ctx.history !== undefined && now.digest === null
    ? 'changed'
    : resend();
}

/**
 * Recovers one save that the server refused for the versions or the words that
 * it names. `refused` means that the refusal stands.
 */
async function recoverGraph(
  queue: Parameters<typeof settleSentBatches>[0],
  pull: PullChanges,
  entry: QueueEntry,
  code: string,
): Promise<Submitted | 'refused'> {
  const { local, accountId, workspaceId, ctx, failures } = queue;
  // The work builds on words that the server does not have. After a restore of
  // the server, the read below puts the save on the words that it has.
  const lacksWords =
    ctx.history !== undefined && code === 'document_dependency_missing';
  // The server refuses a revision that it holds already. A batch that it stored
  // late can hold this one, and so can a request whose answer is lost.
  if (code !== 'invalid_graph' && !lacksWords) return 'refused';
  const after = lacksWords ? 'waits' : await settleSentBatches(queue, entry);
  if (after === 'gone') return 'done';
  const pulled = await pull();
  if (pulled !== 'done') return pulled;
  const read = await savedAfterPull(local, accountId, workspaceId, entry, ctx);
  if (read !== 'same') return read;
  if (lacksWords) return 'refused';
  if (await settleByFeed(queue, entry)) return 'done';
  // An editor can save on a lost version while the device follows the server.
  if (
    ctx.history !== undefined &&
    (await local.followServedHead(
      accountId,
      workspaceId,
      entry.input.mutationId,
    ))
  )
    return 'changed';
  return after === 'waits'
    ? 'refused'
    : keepFailed(local, accountId, ctx, entry, failures, after);
}

/**
 * Submits one entry under its own identity and acknowledges it exactly.
 *
 * An entry that already froze its digest is retried with the same body, so a
 * lost answer replays the same operation and the server answers from its
 * stored receipt.
 */
async function submitSingle(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: QueueNetwork,
  ctx: SyncContext,
  pull: PullChanges,
  entry: QueueEntry,
  failures: PassFailures,
  options: {
    readonly recoverStale: boolean;
  } = { recoverStale: true },
): Promise<Submitted> {
  const input = entry.input;
  const queue = { local, accountId, workspaceId, net, ctx, failures };
  const before = await settleSentBatches(queue, entry);
  if (before === 'gone') return 'done';
  if (before !== 'waits' && !isServerFailure(before.problem)) return 'deferred';
  const digest = entry.digest ?? (await net.prepareCommit(input));
  await local.markSending(accountId, input.mutationId, digest);
  const sent = await sendUntilAnswer(ctx, (signal) =>
    net.commit(input, signal),
  );
  if (sent.answer === null)
    return keepFailed(local, accountId, ctx, entry, failures, sent);
  const outcome = sent.answer;
  if (outcome.ok) {
    await failures.accepted();
    announceAppAccess(ctx, outcome.value);
    await local.acknowledge(accountId, [
      {
        mutationId: input.mutationId,
        revisionIds: [...outcome.value.revisionIds],
        revisions: [...outcome.value.revisions],
        cursor: outcome.value.cursor,
        superseded: [...outcome.value.superseded],
      },
    ]);
    announceSuperseded(ctx, input, outcome.value);
    ctx.announce({
      kind: 'pushed',
      mutationIds: [input.mutationId],
      fileIds: [...new Set(input.revisions.map((revision) => revision.fileId))],
    });
    return 'done';
  }
  const action = submissionAction(outcome.problem);
  if (action === 'paused') return 'paused';
  if (action === 'access-lost') return 'access-lost';
  if (isLockedRefusal(outcome.problem))
    ctx.announce({ kind: 'account-locked' });
  if (action === 'leave') return 'done';
  if (outcome.problem.code === 'mutation_reused') {
    const settled = await settleByReceipt(queue, input.mutationId, digest);
    if (settled === 'settled') return 'done';
    if (settled !== 'absent')
      return keepFailed(local, accountId, ctx, entry, failures, settled);
  }
  const reread = await recoverGraph(queue, pull, entry, outcome.problem.code);
  if (reread !== 'refused') return reread;
  const deleted = await settleDeletedNote(
    queue,
    entry,
    outcome.problem,
    pull,
    !options.recoverStale,
    () =>
      submitSingle(
        local,
        accountId,
        workspaceId,
        net,
        ctx,
        pull,
        entry,
        failures,
        { recoverStale: false },
      ),
  );
  if (deleted !== 'refused') return deleted;
  // A refused precondition is not a permanent failure. The workspace refuses
  // it only where a rebase would remove content, so the client reads the
  // accepted state and decides per case. One recovery per entry per run: a
  // resent mutation is never recovered again in the same pass.
  if (outcome.problem.code === 'stale_head' && options.recoverStale)
    return recoverStaleHead(
      local,
      accountId,
      workspaceId,
      net,
      ctx,
      pull,
      entry,
      outcome.problem,
      failures,
    );
  const named = await giveFreeNames(
    { ...queue, pull },
    [entry],
    outcome.problem,
  );
  if (named !== 'refused') return named;
  await parkRefusedSave(
    local,
    accountId,
    entry,
    outcome.problem.code,
    outcome.problem.noteRefusal ?? null,
  );
  ctx.announce({
    kind: 'preserved',
    mutationId: input.mutationId,
    code: outcome.problem.code,
    fileIds: [...new Set(input.revisions.map((revision) => revision.fileId))],
  });
  return 'done';
}
