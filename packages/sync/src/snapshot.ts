/**
 * Snapshot staging and ordered change download.
 *
 * The design keeps the download in three separated steps:
 *
 * - Stage the plan: start a snapshot, page every captured item, and record
 *   the token with its immutable revision IDs and cursor. Nothing local
 *   changes yet.
 * - Fetch immutable revisions by ID, never by a later current head, and
 *   store each body in the staging area.
 * - Activate only when every staged revision and its required content is
 *   present. Activation advances accepted heads and the cursor but never
 *   touches drafts, checkpoints, the queue, or a dirty working copy.
 *
 * After the snapshot cursor is known, ordered changes are pulled and applied
 * in cursor order. An expired cursor, an expired token, or a revision that
 * vanished mid-download restarts from a fresh snapshot and keeps local work.
 */
import {
  snapshotMaxPageSize,
  snapshotRevisionBatchSize,
  syncDefaultLimit,
  syncMaxLimit,
  syncProtocolVersion,
  versionCheckLimit,
  type FileVersion,
  type FrozenTaskItem,
  type VersionState,
} from '@tidynotebook/core';
import { routeNotFoundCode } from './protocol.ts';
import { bytesOfBase64 } from './bytes.ts';
import type { TaskQueueEntry } from './task-queue.ts';
import type { TaskReturnSender } from './task-returns.ts';
import {
  LocalStorageError,
  type LocalFileKind,
  type LocalStore,
  type RemoteChange,
  type SnapshotFacts,
  type SnapshotFile,
  type SnapshotRevision,
} from './local-port.ts';
import { downloadLimitCode } from './failure-codes.ts';
import {
  SnapshotRestartNeeded,
  SyncFailedError,
  type ServiceOutcome,
  type SyncContext,
} from './queue.ts';
import { readWithRetry } from './send.ts';

/** One pinned file of a snapshot page, in domain shape. */
export type SnapshotItemData = FrozenTaskItem | SnapshotFile;

/** One immutable revision body, in domain shape. */
export type RevisionData = {
  readonly fileId: string;
  readonly revisionId: string;
  readonly path: string;
  readonly fileKind: LocalFileKind;
  readonly deleted: boolean;
  readonly digest: string;
  readonly text: string | null;
  /** The whole document of the note, as base64, or `null`. */
  readonly document: string | null;
  /** The generation of that document, or `null`. */
  readonly epoch: number | null;
  /** When the server accepted the revision, or `null` when unknown. */
  readonly serverTime: string | null;
};

/**
 * One ordered change record.
 *
 * `file` names the revision that a write accepted. `purgedFileId` names a file
 * that a permanent deletion removed; such a record has no revision to read,
 * because the revisions are gone. A record with neither is a membership
 * record, which only advances the cursor.
 */
export type ChangeRecord = RemoteChange;

/** What download needs from the network. */
export type SnapshotNetwork = {
  start(signal: AbortSignal): Promise<
    ServiceOutcome<{
      readonly token: string;
      readonly cursor: string;
      readonly itemCount: number;
      /** The mark of `cursor`, when the server gives marks. */
      readonly mark?: string | undefined;
    }>
  >;
  page(
    token: string,
    position: number,
    signal: AbortSignal,
    limit: number,
  ): Promise<
    ServiceOutcome<{
      readonly token: string;
      readonly cursor: string;
      readonly items: readonly SnapshotItemData[];
      readonly nextPosition: number | null;
    }>
  >;
  revision(
    revisionId: string,
    signal: AbortSignal,
  ): Promise<ServiceOutcome<RevisionData>>;
  revisionBatch?:
    | ((
        revisionIds: readonly string[],
        signal: AbortSignal,
      ) => Promise<ServiceOutcome<readonly RevisionData[]>>)
    | undefined;
  /** `mark` is absent for a server that does not compare the history. */
  changes(
    cursor: string,
    signal: AbortSignal,
    limit: number,
    mark?: string,
  ): Promise<
    ServiceOutcome<{
      readonly changes: readonly ChangeRecord[];
      readonly nextCursor: string;
      /** The mark of `nextCursor`, when the server gave one. */
      readonly nextMark?: string | undefined;
    }>
  >;
  /**
   * Asks which versions the server has. Present only when the engine follows
   * the history of a server that can go back to an earlier state.
   */
  checkVersions?:
    | ((
        versions: readonly FileVersion[],
        signal: AbortSignal,
      ) => Promise<ServiceOutcome<readonly VersionState[]>>)
    | undefined;
  /** Gives to-dos back. It is present with `checkVersions`. */
  returnTasks?: TaskReturnSender | undefined;
};

/** How one pull run ended. `deferred` means transport failed; retry later. */
export type PullOutcome = 'done' | 'deferred' | 'paused' | 'access-lost';

/**
 * A fresh snapshot and the cursor it captured. `yield` states that a save
 * waits: the reads stopped, and the next staging keeps what they stored.
 */
type FreshSnapshot =
  | { readonly status: 'ready'; readonly cursor: string }
  | { readonly status: 'deferred' | 'paused' | 'access-lost' | 'yield' };

/**
 * Brings one workspace down to the current server state.
 *
 * Starts with a full snapshot when this device never synced, otherwise pulls
 * the ordered changes after the stored cursor. Returns `paused` when the
 * session expired and `access-lost` when reads are denied.
 */
export async function pullNew(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
): Promise<PullOutcome> {
  const taskAnswers = await readTaskAnswers(local, accountId, workspaceId, ctx);
  return (await pullPage(local, accountId, workspaceId, net, ctx, taskAnswers))
    .outcome;
}

async function readTaskAnswers(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  ctx: SyncContext,
) {
  if ((ctx.syncVersion ?? syncProtocolVersion) < 2) return [];
  // A snapshot or empty page can only confirm writes accepted before its read.
  return (await local.tasks.list(accountId, workspaceId)).filter(
    (entry) => entry.accepted !== undefined,
  );
}

/**
 * How many revisions a snapshot reads at a time.
 *
 * Half of the six connections that a browser opens to one host, as the
 * precache takes, so a screen keeps a share of them.
 */
export const snapshotFetchConcurrency = 3;

/**
 * How long one read of bodies or changes may take, in milliseconds.
 *
 * A read is stored only when its answer is complete, so a page that closes
 * loses at most this much of the download. A fast connection gets large reads
 * and few round trips, and a slow one gets small reads that it can keep.
 */
export const readTargetMs = 2000;

/** The revisions that each reader asks for before a read was measured. */
export const firstRevisionBatch = 4;

/** The most records of one page that one local transaction applies. */
export const applyBatchSize = 100;

/** The size of the next read, from what the last one brought in its time. */
export function nextReadSize(
  size: number,
  elapsedMs: number,
  most: number,
): number {
  if (elapsedMs <= 0) return most;
  const fits = Math.floor((size * readTargetMs) / elapsedMs);
  return Math.min(most, Math.max(1, fits));
}

/** The pages that one turn reads at most before it yields. */
export const pagesPerTurn = 10;

/**
 * Reads feed pages until a page is empty, or until one turn is spent.
 *
 * One wake names no cursor, so it asks for every change after the stored one.
 * A page that held changes can have a successor, so the loop reads again, and
 * an empty page proves the end of the feed. `more` is true when the turn ended
 * before that proof, and the caller schedules another turn after it yields.
 * `saveWaits` ends the turn early after a page, so a save never waits for a
 * long backlog. Each page moves the cursor in its own transaction, as before.
 * To-dos that the server lost need another turn too, because a push sends them.
 */
export async function pullPages(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  maxPages: number = pagesPerTurn,
  saveWaits: () => Promise<boolean> = () => Promise.resolve(false),
): Promise<{ readonly outcome: PullOutcome; readonly more: boolean }> {
  const taskAnswers = await readTaskAnswers(local, accountId, workspaceId, ctx);
  const feed: FeedReads = { limit: syncDefaultLimit };
  if (ctx.history?.isUnchecked && net.checkVersions !== undefined) {
    const lost = await readLostRevisions(
      await local.savesToCheck(accountId, workspaceId),
      net.checkVersions,
      ctx,
    );
    if (typeof lost === 'string') return { outcome: lost, more: false };
    if (lost.size > 0) feed.restore = 'waits';
  }
  for (let page = 0; page < maxPages; page += 1) {
    const read = await pullPage(
      local,
      accountId,
      workspaceId,
      net,
      ctx,
      taskAnswers,
      saveWaits,
      feed,
    );
    if (read.outcome !== 'done') return { outcome: read.outcome, more: false };
    if (!read.more) {
      if (ctx.history === undefined) return { outcome: 'done', more: false };
      ctx.history.isUnchecked = false;
      const isFound = ctx.history.lostTasks === 'found';
      if (isFound) ctx.history.lostTasks = 'waits';
      return { outcome: 'done', more: isFound };
    }
    // A save that waits goes first: the turn ends between two pages, and
    // the next pass pushes before it reads on.
    if (await saveWaits()) return { outcome: 'done', more: true };
  }
  return { outcome: 'done', more: true };
}

/**
 * Reads the feed to its end, for a queue that must decide what to do with a
 * refused change. What it decides from an old state can be wrong, so one page
 * is not sufficient.
 */
export async function pullAll(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
): Promise<PullOutcome> {
  return (await pullPages(local, accountId, workspaceId, net, ctx, Infinity))
    .outcome;
}

/**
 * Reads the feed to its end before a to-do command goes to a server that can
 * have lost its to-do. `held` means that a new save must go first or that the
 * read failed: the later read of the pass then gives the same failure.
 */
export async function readHistory(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  saveWaits: () => Promise<boolean>,
): Promise<PullOutcome | 'held'> {
  try {
    const { outcome } = await pullPages(
      local,
      accountId,
      workspaceId,
      net,
      ctx,
      Infinity,
      saveWaits,
    );
    return outcome === 'done' && ctx.history?.isUnchecked ? 'held' : outcome;
  } catch (error: unknown) {
    if (!(error instanceof SyncFailedError)) throw error;
    // A device whose downloads reached their limit still sends.
    return isDownloadLimit(error) ? 'done' : 'held';
  }
}

/** What the reads of one pull learn. */
type FeedReads = {
  /** The size of the next feed page, which each page measures again. */
  limit: number;
  /** Whether the server refused the mark, as an older one does. */
  refusesMarks?: boolean;
  /** Present when the server went back to an earlier state: its snapshot. */
  restore?: 'waits' | 'read';
};

/** One page of the feed, and whether it held changes. */
async function pullPage(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  taskAnswers: readonly TaskQueueEntry[],
  saveWaits: () => Promise<boolean> = () => Promise.resolve(false),
  feed: FeedReads = { limit: syncDefaultLimit },
): Promise<{ readonly outcome: PullOutcome; readonly more: boolean }> {
  let keepHeld = true;
  const readCursor = () =>
    local.readCursor(
      accountId,
      workspaceId,
      ctx.syncVersion ?? syncProtocolVersion,
    );
  const readFeed = (from: string, states: 'compare' | 'ignore') =>
    fetchAndApply(
      local,
      accountId,
      workspaceId,
      net,
      ctx,
      from,
      taskAnswers,
      feed,
      states,
    );
  let base = await readCursor();
  let cursor = feed.restore === 'waits' ? null : base;
  let hasGap = false;
  for (let round = 0; round < 2; round += 1) {
    try {
      if (cursor === null) {
        const fresh = await fullSnapshot(
          local,
          accountId,
          workspaceId,
          net,
          ctx,
          taskAnswers,
          saveWaits,
          keepHeld,
          base,
          feed.restore === 'waits',
        );
        // A save that waits goes first, and a later pass stages a new plan
        // that keeps every revision this one read.
        if (fresh.status === 'yield') return { outcome: 'done', more: true };
        if (fresh.status !== 'ready')
          return { outcome: fresh.status, more: false };
        cursor = fresh.cursor;
        if (feed.restore === 'waits') feed.restore = 'read';
      }
      return await readFeed(cursor, 'compare');
    } catch (error: unknown) {
      if (hasGap && base !== null && isDownloadLimit(error))
        return await readFeed(base, 'ignore').catch((later: unknown) => {
          throw later instanceof SnapshotRestartNeeded ? error : later;
        });
      if (!(error instanceof SnapshotRestartNeeded)) throw error;
      hasGap = error.reason === documentGap;
      ctx.announce({ kind: 'snapshot-restart', reason: error.reason });
      cursor = null;
      if (error.reason === replacedHistory) {
        feed.restore = 'waits';
        // Every device of the server finds the restore at the same time.
        await ctx.sleep(ctx.random() * restoreSpreadMs, ctx.signal);
      }
      const stored = await readCursor();
      if (error.reason === incompleteSnapshot) {
        keepHeld = false;
        // Another engine can move on first. The feed then goes on from the
        // cursor that it stored.
        if (stored !== base) cursor = stored;
      }
      base = stored;
    }
  }
  // Another device can write a note again and again while its copy arrives.
  // The next pass tries again after a rest, and it keeps what this one read.
  return { outcome: 'deferred', more: false };
}

/** The restart after the server went back to an earlier state. */
const replacedHistory = 'history-replaced';

/** The longest random wait before the snapshot of a restored server. */
export const restoreSpreadMs = 30_000;

/** The restart of a snapshot that the store refused to activate. */
const incompleteSnapshot = 'incomplete';

/** The restart after work that the documents of this device cannot take. */
const documentGap = 'document-gap';

/**
 * Whether the server gives no snapshot until the next month. It still gives
 * the feed, so one note with a gap must not stop the changes of all others:
 * the page then applies without the states, and the next change of the note
 * finds the gap again.
 */
const isDownloadLimit = (error: unknown): boolean =>
  error instanceof SyncFailedError && error.code === downloadLimitCode;

/** The changes without the states that show a gap. */
const withoutStates = (
  changes: readonly RemoteChange[],
): readonly RemoteChange[] =>
  changes.map((change) =>
    change.file?.document == null
      ? change
      : {
          ...change,
          file: {
            ...change.file,
            document: { ...change.file.document, stateVector: null },
          },
        },
  );

/** Turns the refusal of a plan into the restart of the snapshot. */
async function orRestart<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error: unknown) {
    if (error instanceof LocalStorageError && error.kind === 'aborted')
      throw new SnapshotRestartNeeded(incompleteSnapshot);
    throw error;
  }
}

/**
 * Downloads a complete snapshot and activates it.
 *
 * Every page is read before anything is staged, so a failure leaves no
 * partial plan behind. Every revision body is stored before activation, so
 * activation either finds a complete snapshot or refuses it.
 */
async function fullSnapshot(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  taskAnswers: readonly TaskQueueEntry[],
  saveWaits: () => Promise<boolean>,
  keepHeld: boolean,
  baseCursor: string | null,
  isReplaced: boolean,
): Promise<FreshSnapshot> {
  const started = await readWithRetry(ctx, (signal) => net.start(signal));
  if (started === null) return { status: 'deferred' };
  if (!started.ok) {
    if (started.problem.status === 401) return { status: 'paused' };
    if (started.problem.status === 403 || started.problem.status === 404)
      return { status: 'access-lost' };
    throw new SyncFailedError(started.problem.code, started.problem.status);
  }
  const token = started.value.token;
  const files: SnapshotFile[] = [];
  const taskItems: FrozenTaskItem[] = [];
  let position = 0;
  for (;;) {
    const page = await readWithRetry(ctx, (signal) =>
      net.page(token, position, signal, snapshotMaxPageSize),
    );
    if (page === null) return { status: 'deferred' };
    if (!page.ok) {
      if (page.problem.status === 401) return { status: 'paused' };
      if (page.problem.status === 403 || page.problem.status === 404)
        return { status: 'access-lost' };
      if (page.problem.status === 410)
        throw new SnapshotRestartNeeded('page-expired');
      throw new SyncFailedError(page.problem.code, page.problem.status);
    }
    for (const item of page.value.items) {
      if ('task' in item) taskItems.push(item);
      else files.push(item);
    }
    if (page.value.nextPosition === null) break;
    position = page.value.nextPosition;
  }
  const missing = await orRestart(
    local.stageSnapshot(
      accountId,
      workspaceId,
      token,
      files.map((file) => file.revisionId),
      started.value.cursor,
      baseCursor,
      ctx.owner ?? '',
      taskItems,
      ctx.syncVersion ?? syncProtocolVersion,
      keepHeld ? files : [],
    ),
  );
  // Reserve a group per reader. If the byte bound returns only part of
  // it, the same reader keeps the rest in order. A save can go first after
  // any response. A later pass reuses the staged bodies.
  let next = 0;
  let stop: FreshSnapshot | null = null;
  let failure: unknown = null;
  let batch = net.revisionBatch;
  let batchSize = firstRevisionBatch;
  const reader = async (): Promise<void> => {
    let remaining: readonly string[] = [];
    while (stop === null && failure === null) {
      if (remaining.length === 0) {
        remaining = missing.slice(next, next + (batch ? batchSize : 1));
        next += remaining.length;
      }
      const revisionId = remaining[0];
      if (revisionId === undefined) return;
      if (await saveWaits()) {
        stop ??= { status: 'yield' };
        return;
      }
      try {
        const readBatch = batch;
        const askedAt = performance.now();
        const fetched = await readWithRetry(ctx, async (signal) => {
          if (readBatch !== undefined) return readBatch(remaining, signal);
          const single = await net.revision(revisionId, signal);
          return single.ok ? { ok: true, value: [single.value] } : single;
        });
        if (fetched === null) {
          stop ??= { status: 'deferred' };
          return;
        }
        if (!fetched.ok) {
          // A request can reach an older replica during a rolling update.
          // The old server's route refusal is distinct from a missing revision.
          if (
            readBatch !== undefined &&
            fetched.problem.status === 404 &&
            fetched.problem.code === routeNotFoundCode
          ) {
            batch = undefined;
            continue;
          }
          if (fetched.problem.status === 401) {
            stop ??= { status: 'paused' };
            return;
          }
          if (fetched.problem.status === 403) {
            stop ??= { status: 'access-lost' };
            return;
          }
          if (fetched.problem.status === 404 || fetched.problem.status === 410)
            throw new SnapshotRestartNeeded('revision-purged');
          throw new SyncFailedError(
            fetched.problem.code,
            fetched.problem.status,
          );
        }
        if (
          fetched.value.length === 0 ||
          fetched.value.some(
            (revision, index) => revision.revisionId !== remaining[index],
          )
        )
          throw new SyncFailedError('snapshot_failed', 0);
        batchSize = nextReadSize(
          fetched.value.length,
          performance.now() - askedAt,
          snapshotRevisionBatchSize,
        );
        await local.storeSnapshotRevisions(
          accountId,
          workspaceId,
          fetched.value.map((revision) => stagedRevision(token, revision)),
        );
        remaining = remaining.slice(fetched.value.length);
      } catch (error: unknown) {
        failure ??= error;
        return;
      }
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(snapshotFetchConcurrency, missing.length) },
      reader,
    ),
  );
  if (failure !== null) throw failure;
  if (stop !== null) return stop;
  return activate(local, accountId, workspaceId, net, ctx, {
    started: started.value,
    files,
    taskAnswers,
    baseCursor,
    isReplaced,
  });
}

function stagedRevision(
  token: string,
  { fileKind, document, ...revision }: RevisionData,
): SnapshotRevision {
  return {
    token,
    revisionId: revision.revisionId,
    fileId: revision.fileId,
    path: revision.path,
    kind: fileKind,
    deleted: revision.deleted,
    digest: revision.digest,
    text: revision.text,
    document: document === null ? null : bytesOfBase64(document),
    epoch: revision.epoch,
    serverTime: revision.serverTime,
  };
}

/** Activates a complete snapshot, and keeps the words that the server lost. */
async function activate(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  snapshot: {
    readonly started: {
      readonly token: string;
      readonly cursor: string;
      readonly mark?: string | undefined;
    };
    readonly files: readonly SnapshotFile[];
    readonly taskAnswers: readonly TaskQueueEntry[];
    readonly baseCursor: string | null;
    readonly isReplaced: boolean;
  },
): Promise<FreshSnapshot> {
  const { started, files, taskAnswers, baseCursor, isReplaced } = snapshot;
  let facts: SnapshotFacts = {};
  if (net.checkVersions !== undefined) {
    const lostRevisions = await readLostRevisions(
      await local.versionsToCheck(accountId, workspaceId, files),
      net.checkVersions,
      ctx,
    );
    if (typeof lostRevisions === 'string') return { status: lostRevisions };
    const isRestored =
      isReplaced ||
      lostRevisions.size > 0 ||
      (baseCursor !== null && BigInt(baseCursor) > BigInt(started.cursor));
    facts = { mark: started.mark, isRestored, lostRevisions };
  }
  const sentBack = await orRestart(
    local.activateSnapshot(started.token, taskAnswers, facts),
  );
  if (facts.isRestored && net.returnTasks && ctx.history)
    ctx.history.lostTasks = 'found';
  ctx.announce({ kind: 'snapshot-activated', count: files.length });
  if (sentBack > 0) ctx.announce({ kind: 'work-returns', count: sentBack });
  return { status: 'ready', cursor: started.cursor };
}

/** Asks the server for the versions, and answers those that it lost. */
async function readLostRevisions(
  versions: readonly FileVersion[],
  check: NonNullable<SnapshotNetwork['checkVersions']>,
  ctx: SyncContext,
): Promise<ReadonlySet<string> | 'deferred' | 'paused' | 'access-lost'> {
  const lost = new Set<string>();
  for (let start = 0; start < versions.length; start += versionCheckLimit) {
    const asked = versions.slice(start, start + versionCheckLimit);
    const read = await readWithRetry(ctx, (signal) => check(asked, signal));
    if (read === null) return 'deferred';
    if (!read.ok) {
      const { status, code } = read.problem;
      if (status === 401) return 'paused';
      // A request can reach an older replica during a rolling update.
      if (code === routeNotFoundCode) return 'deferred';
      if (status === 403 || status === 404) return 'access-lost';
      throw new SyncFailedError(code, status);
    }
    if (read.value.length !== asked.length)
      throw new SyncFailedError('snapshot_failed', 0);
    for (const [index, { revisionId }] of asked.entries())
      if (read.value[index] === 'unknown') lost.add(revisionId);
  }
  return lost;
}

/**
 * Splits one page into parts that each end with a whole commit.
 *
 * Each part moves the cursor in its own short transaction, so a page that
 * closes keeps the parts that it applied and reads on after the last one.
 *
 * One page can contain a note deletion and its later permanent deletion. The
 * purge removes the deletion revision before this device can fetch it, so the
 * earlier records of that file are left out and the purge stands for them. No
 * part ends between them: its cursor would pass a deletion that the device
 * did not apply.
 */
export function applyBatches(
  changes: readonly RemoteChange[],
  nextCursor: string,
): readonly {
  readonly changes: readonly RemoteChange[];
  readonly cursor: string;
}[] {
  const purgedAt = new Map<string, number>();
  for (const [index, { purgedFileId }] of changes.entries())
    if (purgedFileId !== null) purgedAt.set(purgedFileId, index);
  const kept = (start: number, end?: number): readonly RemoteChange[] =>
    changes
      .slice(start, end)
      .filter(({ file }) => file === null || !purgedAt.has(file.fileId));
  const parts: { changes: readonly RemoteChange[]; cursor: string }[] = [];
  let start = 0;
  let purgeToReach = -1;
  for (let end = 1; end < changes.length; end += 1) {
    const last = changes[end - 1];
    if (last?.file)
      purgeToReach = Math.max(
        purgeToReach,
        purgedAt.get(last.file.fileId) ?? -1,
      );
    const cursor = last?.cursor;
    if (
      end - start < applyBatchSize ||
      end <= purgeToReach ||
      cursor === undefined ||
      cursor === changes[end]?.cursor
    )
      continue;
    parts.push({ changes: kept(start, end), cursor });
    start = end;
  }
  parts.push({ changes: kept(start), cursor: nextCursor });
  return parts;
}

/** Reads one page of the feed, with the mark when the server compares it. */
async function readFeed(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  cursor: string,
  feed: FeedReads,
) {
  const read = (mark?: string) =>
    readWithRetry(ctx, (signal) =>
      net.changes(cursor, signal, feed.limit, mark),
    );
  if (net.checkVersions === undefined || feed.refusesMarks === true)
    return read();
  const mark = await local.readCursorMark(accountId, workspaceId);
  const fed = await read(mark ?? 'none');
  // A request can reach an older replica during a rolling update.
  if (fed?.ok !== false || fed.problem.status !== 400) return fed;
  feed.refusesMarks = true;
  return read();
}

/**
 * Whether the feed ended without the state that an accepted command gave a
 * to-do. The local store then compares it with the state that it holds.
 */
async function hasUnreadAnswer(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  taskAnswers: readonly TaskQueueEntry[],
): Promise<boolean> {
  if (taskAnswers.length === 0) return false;
  const read = new Set(taskAnswers.map(({ mutationId }) => mutationId));
  return (await local.tasks.list(accountId, workspaceId)).some(
    ({ accepted, mutationId }) =>
      accepted !== undefined && 'task' in accepted && read.has(mutationId),
  );
}

/**
 * Pulls one page of ordered changes and applies it.
 *
 * File changes resolve their immutable revision before anything is stored;
 * a revision that vanished since the change was recorded restarts from a
 * fresh snapshot. Records without a file only move the cursor.
 */
async function fetchAndApply(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  net: SnapshotNetwork,
  ctx: SyncContext,
  cursor: string,
  taskAnswers: readonly TaskQueueEntry[],
  feed: FeedReads,
  states: 'compare' | 'ignore',
): Promise<{ readonly outcome: PullOutcome; readonly more: boolean }> {
  const readStartedAt = new Date().toISOString();
  const askedAt = performance.now();
  const fed = await readFeed(
    local,
    accountId,
    workspaceId,
    net,
    ctx,
    cursor,
    feed,
  );
  if (fed === null) return { outcome: 'deferred', more: false };
  if (!fed.ok) {
    if (fed.problem.status === 401) return { outcome: 'paused', more: false };
    if (fed.problem.status === 403 || fed.problem.status === 404)
      return { outcome: 'access-lost', more: false };
    if (fed.problem.status === 410)
      throw new SnapshotRestartNeeded(
        fed.problem.code === 'history_replaced'
          ? replacedHistory
          : 'cursor-expired',
      );
    throw new SyncFailedError(fed.problem.code, fed.problem.status);
  }
  // A page with few records says nothing about the time of a full one.
  if (fed.value.changes.length * 2 >= feed.limit)
    feed.limit = nextReadSize(
      fed.value.changes.length,
      performance.now() - askedAt,
      syncMaxLimit,
    );
  const isEnd = fed.value.changes.length === 0;
  const isTaskLost =
    isEnd &&
    net.checkVersions !== undefined &&
    (await hasUnreadAnswer(local, accountId, workspaceId, taskAnswers));
  const parts = applyBatches(fed.value.changes, fed.value.nextCursor);
  let applied = 0;
  let fromCursor = cursor;
  try {
    for (const part of parts) {
      const written = await local.applyRemoteChanges(
        accountId,
        workspaceId,
        states === 'compare' ? part.changes : withoutStates(part.changes),
        part.cursor,
        fromCursor,
        ctx.syncVersion ?? syncProtocolVersion,
        isEnd ? taskAnswers : [],
        readStartedAt,
        part.cursor === fed.value.nextCursor ? fed.value.nextMark : undefined,
        isTaskLost,
      );
      // Another engine moved the cursor, so the rest of this page is old.
      if (!written) break;
      applied += 1;
      fromCursor = part.cursor;
    }
  } catch (error: unknown) {
    // Accepted work that does not fit the document this device holds cannot
    // be repaired from the feed, which states only the work. The transaction
    // wrote nothing, and a snapshot carries the whole document of every note.
    if (error instanceof LocalStorageError && error.kind === 'stale')
      throw new SnapshotRestartNeeded(documentGap);
    throw error;
  }
  if (isTaskLost && applied > 0 && ctx.history) ctx.history.lostTasks = 'found';
  const fileCount = parts
    .slice(0, applied)
    .flatMap((part) => part.changes)
    .filter(
      (change) => change.file !== null || change.purgedFileId !== null,
    ).length;
  if (fileCount > 0)
    ctx.announce({ kind: 'changes-applied', count: fileCount });
  // A page that held a record, a membership record too, can have a successor.
  // A refused part leaves the next read to the cursor of the other engine.
  return {
    outcome: 'done',
    more: applied < parts.length || fed.value.changes.length > 0,
  };
}
