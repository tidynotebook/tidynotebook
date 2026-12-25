/**
 * The foreground sync state machine.
 *
 * One run of the engine repeats the revision exchange of the design:
 *
 * 1. Hold the single worker lease, renewing it every cycle, or read the gate
 *    of the lease keeper that holds it for the tab. Another tab with a live
 *    lease keeps this run from starting; an expired lease is taken over. Tab
 *    messages only announce these states.
 * 2. Verify the session and the workspace membership before touching data.
 *    An expired session pauses the run with drafts kept. A session of
 *    another account pauses the run too, because one browser profile holds
 *    one session cookie and the queue of this account must not go up with
 *    the cookie of another. A lost membership stops reads and writes. A
 *    downgrade to viewer suspends writes while permitted reads continue, and
 *    resumes them when the role is restored.
 * 3. Read the sync protocol versions that the server serves. A client that
 *    does not fit sends nothing and pulls nothing, keeps every draft and
 *    queued save, and announces the misfit once.
 * 4. Submit the queued mutations in parent order through `pushQueue`, which
 *    freezes each mutation on first send, batches unsent chains atomically,
 *    branches on stale heads, and preserves anything the server refuses. A
 *    push that fails does not stop the pull of the same pass.
 * 5. Pull the server state through `pullPages`: stage a snapshot, fetch its
 *    immutable revisions, activate only when complete, then consume ordered
 *    changes until an empty page. A dirty working copy is never replaced.
 * 6. Wait for the poll interval and repeat until the abort signal fires.
 *
 * Every application HTTP call below is a direct import of a generated
 * operation function. There is no handwritten transport: this module only
 * maps domain records to generated bodies and generated answers back to
 * domain outcomes.
 */
import { base64, bytesOfBase64 } from './bytes.ts';
import { documentWorkOf } from './document-work.ts';
import {
  checkVersions,
  commitChangeset,
  getAccount,
  getChanges,
  getMutationReceipt,
  getRevision,
  getSnapshotPage,
  getSnapshotRevisions,
  getSyncProtocol,
  startSnapshot,
  observeResponseProgress,
  type AcceptedChangeset as GeneratedAccepted,
} from '@tidynotebook/api-client';
import {
  generateUUID,
  requestDigest,
  syncProtocolVersion,
  type AcceptedChangeset,
  type ChangesetInput,
  type ContentRef,
} from '@tidynotebook/core';
import type { LocalStore } from './local-port.ts';
import { startPass, type EnginePass } from './engine-pass.ts';
import { transportFailedCode } from './failure-codes.ts';
import { acquireWorkerLease, releaseWorkerLease } from './lease.ts';
import { msUntilNextSave, saveWaits, waitingWork } from './waiting-work.ts';
import { isLocalStorageError } from './local-port.ts';
import { readServedProtocol } from './served-protocol.ts';
import {
  SyncFailedError,
  type PushOutcome,
  type QueueNetwork,
  type ServerHistory,
  type ServiceOutcome,
  type SyncContext,
  type SyncNotice,
} from './queue.ts';
import { readWithRetry } from './send.ts';
import {
  isPausedSession,
  sessionCheckOf,
  createSessionNews,
  type SessionCheck,
  type SessionNetwork,
  type SessionState,
} from './session-check.ts';
import {
  pagesPerTurn,
  pullAll,
  pullPages,
  type SnapshotNetwork,
} from './snapshot.ts';
import { type ProtocolFit } from './protocol.ts';
import { pushChanges } from './push.ts';
import type { TaskSender } from './task-queue.ts';
import { taskOperations } from './task-returns.ts';
import { toProblem } from './problem.ts';

/** The generated body of one submitted revision. */
function toRevisionBody(revision: ChangesetInput['revisions'][number]): {
  readonly revisionId: string;
  readonly fileId: string;
  readonly parents: string[];
  readonly path: string;
  readonly deleted: boolean;
  readonly content: ReturnType<typeof toContentBody>;
  readonly clientTime: string;
  readonly message: string | null;
  readonly restoredFrom: string | null;
} {
  const content = toContentBody(revision.content);
  return {
    revisionId: revision.id,
    fileId: revision.fileId,
    parents: [...revision.parents],
    path: revision.path,
    deleted: revision.deleted,
    content,
    clientTime: revision.clientTime,
    message: revision.message,
    restoredFrom: revision.restoredFrom,
  };
}

/**
 * The generated body of one content reference.
 *
 * A note carries the work of its save, its generation, and the complete state
 * that this device had seen. The server derives the text, so no save carries
 * text. An attachment names finalized bytes as before.
 */
function toContentBody(content: ContentRef):
  | {
      readonly kind: 'markdown';
      readonly document: {
        readonly update: string | null;
        readonly epoch: number;
        readonly observed: string;
      };
    }
  | {
      readonly kind: 'attachment';
      readonly digest: string;
      readonly attachmentObjectId: string;
    } {
  if (content.kind === 'markdown') {
    const save = content.document;
    return {
      kind: 'markdown',
      document: {
        update: save.work.kind === 'update' ? base64(save.work.update) : null,
        epoch: save.epoch,
        observed: base64(save.observed ?? new Uint8Array()),
      },
    };
  }
  return {
    kind: 'attachment',
    digest: content.digest,
    attachmentObjectId: content.objectId,
  };
}

/**
 * The capability read that runs before every push and pull.
 *
 * A failed read keeps its problem, because a legacy server is recognized by
 * the problem it answers for an unknown path.
 */
export type ProtocolNetwork = {
  syncProtocol(signal: AbortSignal): Promise<
    ServiceOutcome<{
      readonly versions: readonly number[];
      readonly snapshotRevisionBatches?: boolean;
      readonly cursorMarks?: boolean;
      readonly versionChecks?: boolean;
      readonly taskReturns?: boolean;
    }>
  >;
};

/** Every network operation the engine runs, for injection in tests. */
export type EngineOperations = QueueNetwork &
  SnapshotNetwork &
  SessionNetwork &
  ProtocolNetwork & { readonly sendTask?: TaskSender };

/** Options of one engine. Everything except the store has a default. */
export type EngineOptions = {
  /** The worker identity recorded in the lease. A fresh ID by default. */
  readonly ownerId?: string;
  /** Extra headers of every request, for example the session cookie. */
  readonly headers?: () => Record<string, string>;
  /** Milliseconds since the Unix epoch. Defaults to the system clock. */
  readonly clock?: () => number;
  /** Randomness for backoff jitter. Defaults to `Math.random`. */
  readonly random?: () => number;
  /** Client generated identifiers. Defaults to `generateUUID`. */
  readonly id?: () => string;
  /** Abortable wait. Defaults to a timer. */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Idle time between cycles. The design's value is 15 seconds. */
  readonly pollIntervalMs?: number;
  /** How long one acquired lease lasts. Defaults to 30 seconds. */
  readonly leaseTtlMs?: number;
  /** Receives every state change announcement. Silent by default. */
  readonly announce?: (notice: SyncNotice) => void;
  /** Injected operations. The generated client by default. */
  readonly operations?: EngineOperations;
  /**
   * The lease of the tab. By default the engine takes, renews and releases
   * the lease itself. The notice coordinator passes the gate of its lease
   * keeper instead, so an engine that stops releases nothing.
   */
  readonly lease?: LeaseGate;
  /**
   * The rest between two passes, read before each rest. The coordinator
   * lengthens it while a notice set is accepted. `pollIntervalMs` by default.
   */
  readonly interval?: () => number;
  /** Hears each return to the page. A request that died meanwhile ends soon. */
  readonly watchReturn?: SyncContext['watchReturn'];
  /** Loads what the app knows about the notes of a day. */
  readonly dayNotes?: SyncContext['dayNotes'];
  /**
   * Whether the engine finds out that the server went back to an earlier state
   * and lost accepted work. The device then sends that work again.
   */
  readonly followsHistory?: boolean;
  /**
   * Whether the person can write in the workspace, or `undefined` while that
   * is not known. Yes by default.
   */
  readonly mayWrite?: () => boolean | undefined;
};

/** Whether this tab may send now, and what the end of a run gives back. */
export type LeaseGate = {
  /** Takes or renews the lease, or reads it, and answers whether it holds. */
  readonly hold: () => Promise<boolean>;
  /** Runs once when the engine ends. */
  readonly release: () => Promise<void>;
};

/** One foreground sync engine. */
export type SyncEngine = {
  /**
   * Runs sync cycles until the signal aborts.
   *
   * Waits and retries when another worker holds the lease, and always
   * releases an acquired lease before returning. A follower therefore takes
   * over without a reload when the active tab closes.
   */
  run(signal: AbortSignal): Promise<void>;
  /** Requests a new pass without waiting for the safety interval. */
  requestSync(): void;
  /** Stops a running engine and releases its lease. */
  stop(): void;
};

/** Waits out a delay, or rejects with an abort failure when stopped. */
function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('The sync run stopped.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('The sync run stopped.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Follows the lease, because another tab can find a loss while it has it. */
function createTurn(
  history: ServerHistory,
  clock: () => number,
  leaseTtlMs: number,
) {
  let isLost = false;
  let heldAt = clock();
  return {
    begin(): void {
      // A page that the browser paused can miss that another tab held it.
      if (isLost || clock() - heldAt > leaseTtlMs) {
        history.isUnchecked = true;
        delete history.lostTasks;
      }
      isLost = false;
      heldAt = clock();
    },
    /** Answers whether this tab had the lease until now. */
    end(): boolean {
      const isNew = !isLost;
      isLost = true;
      return isNew;
    },
  };
}

/** The shortest of these times and the one that a busy server named. */
const soonest = (
  { returnsAt = 0 }: ServerHistory,
  now: number,
  ...times: readonly number[]
): number => Math.min(...times, returnsAt > now ? returnsAt - now : Infinity);

const newHistory = ({ mayWrite }: EngineOptions): ServerHistory => ({
  isUnchecked: true,
  mayWrite,
});

/** The code of a failure that ends only one pass, or `null` for a defect. */
function cycleErrorCode(error: unknown): string | null {
  if (error instanceof SyncFailedError) return error.code;
  return isLocalStorageError(error) ? `local-${error.kind}` : null;
}

/**
 * Creates the foreground sync engine of one account and workspace.
 *
 * Local attachment bytes due for upload are handled by preservation: this
 * device has no local attachment creation flow yet, so a queued revision
 * that names an attachment submits like any other revision, and a missing
 * object answer preserves the entry instead of dropping it. Upload before
 * submit becomes possible once checkpoints can create attachment content.
 */
export function createSyncEngine(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  options: EngineOptions = {},
): SyncEngine {
  const clock = options.clock ?? Date.now;
  const random = options.random ?? Math.random;
  const newId = options.id ?? ((): string => generateUUID());
  const sleep = options.sleep ?? defaultSleep;
  const pollIntervalMs = options.pollIntervalMs ?? 15_000;
  const leaseTtlMs = options.leaseTtlMs ?? 30_000;
  const announce = options.announce ?? ((): void => {});
  const interval = options.interval ?? ((): number => pollIntervalMs);
  const extraHeaders = options.headers ?? ((): Record<string, string> => ({}));
  const operations =
    options.operations ?? createOperations(workspaceId, extraHeaders);
  const internal = new AbortController();
  let wakeRequested = false;
  // How many wakes came, and how many had come when the last feed read began.
  let wakes = 0;
  let wakesAtRead = -1;
  let wake: (() => void) | null = null;
  let connectionPending = true;
  const history = newHistory(options);
  const report = (notice: SyncNotice): void => {
    if (notice.kind === 'retry') connectionPending = history.isUnchecked = true;
    announce(notice);
  };
  const environment: Omit<SyncContext, 'signal'> = {
    sleep,
    random,
    clock,
    id: newId,
    announce: report,
    history: options.followsHistory === true ? history : undefined,
    watchResponse: observeResponseProgress,
    watchReturn: options.watchReturn,
    dayNotes: options.dayNotes,
  };

  /**
   * One session verification: whether the session serves this engine, or why
   * it does not.
   *
   * A session of another account is not a failure of the server. The person
   * of this engine signs in again and the queue goes up then, so the queue
   * stays where it is and nothing goes to recovery.
   */
  async function verifyOnce(signal: AbortSignal): Promise<SessionCheck> {
    try {
      const outcome = await readWithRetry(
        { ...environment, signal },
        (attempt) => operations.verifySession(attempt),
      );
      return outcome === null ? 'deferred' : sessionCheckOf(outcome, accountId);
    } catch (error: unknown) {
      if (signal.aborted) throw error;
      return 'deferred';
    }
  }

  /** Waits out a delay; returns `false` when the run stopped meanwhile. */
  async function rest(ms: number, signal: AbortSignal): Promise<boolean> {
    if (wakeRequested) {
      wakeRequested = false;
      return true;
    }
    // The sleep takes a signal of its own, so a wake that wins the race stops
    // the timer and takes the abort listener off the run signal. The sleep
    // used to run on to its own end: the web application asks for a pass on
    // every change of the queue, so a long writing session held one live
    // timer and one live listener for each early wake.
    const own = new AbortController();
    const stopEarly = (): void => own.abort();
    // A signal that already aborted fires no listener, so the run signal is
    // read as well as listened to. Without that read the sleep would wait on
    // a signal that never aborts and the run would never return.
    if (signal.aborted) own.abort();
    else signal.addEventListener('abort', stopEarly, { once: true });
    const sleeping = sleep(ms, own.signal);
    // The loser of the race rejects when `own` aborts below, and nothing
    // awaits it by then.
    sleeping.catch(() => undefined);
    try {
      await Promise.race([
        sleeping,
        new Promise<void>((resolve) => {
          wake = resolve;
        }),
      ]);
      wake = null;
      wakeRequested = false;
      return true;
    } catch (error: unknown) {
      if (signal.aborted) return false;
      throw error;
    } finally {
      own.abort();
      signal.removeEventListener('abort', stopEarly);
    }
  }

  const untilSave = ({ startedAt }: EnginePass): Promise<number> =>
    msUntilNextSave(local, accountId, workspaceId, startedAt, clock());

  /** A failed pass uses the polling rest even with a live notice stream. */
  const retryRest = (signal: AbortSignal): Promise<boolean> =>
    rest(soonest(history, clock(), interval(), pollIntervalMs), signal);

  /**
   * The rest of a session that serves no sync. The application must read a
   * missing consent, so the engine says it again soon.
   */
  function sessionRest(
    check: SessionState,
    signal: AbortSignal,
  ): Promise<boolean> {
    return check === 'consent' ? retryRest(signal) : rest(interval(), signal);
  }

  /**
   * States why the server refused a read or a write of this workspace, then
   * rests.
   *
   * Another account can sign in on this browser between the session check and
   * the request, and the refusal then names the other account and not a lost
   * membership. New legal documents can start to apply in the same moment. The
   * session is read again, so the person reads that cause at once and not
   * after the next pass.
   */
  async function refusedRest(
    refusal: 'paused' | 'access-lost',
    noteSession: (state: SessionState) => void,
    signal: AbortSignal,
  ): Promise<boolean> {
    const check = refusal === 'paused' ? refusal : await verifyOnce(signal);
    const cause = isPausedSession(check) ? check : 'access-lost';
    noteSession(cause);
    return sessionRest(cause, signal);
  }

  async function loop(signal: AbortSignal): Promise<void> {
    const ownerId = options.ownerId ?? newId();
    const lease: LeaseGate = options.lease ?? {
      hold: () =>
        acquireWorkerLease(local, { ownerId, ttlMs: leaseTtlMs, clock }),
      release: () => releaseWorkerLease(local, ownerId),
    };
    let held = false;
    while (!held) {
      if (signal.aborted) return;
      held = await lease.hold();
      if (held) break;
      announce({ kind: 'lease-held' });
      if (!(await rest(Math.min(interval(), leaseTtlMs), signal))) return;
    }
    try {
      const sessionNews = createSessionNews(announce);
      const noteSession = sessionNews.note;
      let lastFit: ProtocolFit = 'compatible';
      const noteFit = (fit: ProtocolFit): void => {
        if (fit === lastFit) return;
        lastFit = fit;
        announce({ kind: 'protocol', fit });
      };
      let lastCycleError = '';
      const noteCycleError = (code: string): void => {
        if (code === lastCycleError) return;
        lastCycleError = code;
        announce({ kind: 'cycle-error', code });
      };
      // The changes that the last pass left in the queue.
      let left: string | null = null;
      const turn = createTurn(history, clock, leaseTtlMs);
      for (;;) {
        if (signal.aborted) return;
        const renewed = await lease.hold();
        if (!renewed) {
          if (turn.end()) announce({ kind: 'lease-lost' });
          sessionNews.leaseLost();
          // Another tab took a lease that this engine took itself, so the run
          // ends as it always did. The keeper of a gate can take the lease
          // back for the tab, so an engine on a gate waits for it.
          if (options.lease === undefined) return;
          if (!(await rest(Math.min(interval(), leaseTtlMs), signal))) return;
          continue;
        }
        turn.begin();
        // The protocol read of this pass ends with the pass when the session
        // check stops it early.
        const pass = startPass(signal, lease, operations, clock());
        try {
          const ctx: SyncContext = {
            owner: ownerId,
            ...environment,
            signal: pass.signal,
          };
          // The session and the protocol are read at the same time, which
          // saves one round trip before a save. Nothing is sent before both
          // answered, so a session of another account and a client that does
          // not fit still send nothing.
          const protocolRead = readServedProtocol(pass.operations, ctx).then(
            (fit) => ({ read: true as const, fit }),
            (error: unknown) => ({ read: false as const, error }),
          );
          const check = await verifyOnce(signal);
          if (isPausedSession(check)) {
            pass.end();
            noteSession(check);
            if (!(await sessionRest(check, signal))) return;
            continue;
          }
          if (check !== 'ok') {
            pass.end();
            if (check === 'deferred') {
              if (!(await retryRest(signal))) return;
            } else {
              noteSession('access-lost');
              if (!(await rest(interval(), signal))) return;
            }
            continue;
          }
          noteSession('ok');
          const protocol = await protocolRead;
          if (!protocol.read) throw protocol.error;
          const served = protocol.fit;
          if (served === null) {
            if (!(await retryRest(signal))) return;
            continue;
          }
          const { fit, reads } = served;
          noteFit(fit);
          if (fit !== 'compatible') {
            if (!(await rest(interval(), signal))) return;
            continue;
          }
          // A refused precondition makes the queue read the server again
          // before it decides what to do with the refused mutation.
          const network: EngineOperations = {
            ...pass.operations,
            changes: (cursor, attempt, limit, mark) => {
              wakesAtRead = wakes;
              return operations.changes(cursor, attempt, limit, mark);
            },
            ...reads,
          };
          const pull = (): Promise<PushOutcome> =>
            pullAll(local, accountId, workspaceId, network, ctx);
          const pushed = await pushChanges(
            local,
            accountId,
            workspaceId,
            network,
            ctx,
            pull,
            async () => {
              const session = await verifyOnce(signal);
              if (session === 'other-account' || session === 'consent')
                return 'access-lost';
              return session === 'ok' ? pull() : session;
            },
          );
          if (pushed === 'paused' || pushed === 'access-lost') {
            if (!(await refusedRest(pushed, noteSession, signal))) return;
            continue;
          }
          const wakesOfPush = wakes;
          // One pass reads until an empty page proves the end of the feed. A
          // turn that ends before that proof asks for the next pass at once,
          // so a backlog drains after one wake with no later notice.
          const read = await pullPages(
            local,
            accountId,
            workspaceId,
            network,
            ctx,
            pagesPerTurn,
            // After a push that failed, only a new wake can bring a save that
            // goes. The save that failed would end each pull at its start.
            async () =>
              (pushed === 'done' ? wakeRequested : wakes !== wakesOfPush) &&
              saveWaits(local, accountId, workspaceId, clock()),
          );
          const pulled = read.outcome;
          let stuck = false;
          if (read.more) wakeRequested = true;
          else if (pulled === 'done' && wakeRequested) {
            // The empty read that ended this pass began after each wake that
            // is counted here, so it brought what those wakes announced. Only
            // work that still waits needs another pass. The queue reports its
            // own writes as wakes, and a save made each pass run twice.
            const waiting = await waitingWork(local, accountId, workspaceId);
            stuck = waiting !== null && waiting === left;
            left = waiting;
            if ((waiting === null || stuck) && wakes === wakesAtRead)
              wakeRequested = false;
          }
          if (pulled === 'paused' || pulled === 'access-lost') {
            if (!(await refusedRest(pulled, noteSession, signal))) return;
            continue;
          }
          if (pulled === 'done') {
            lastCycleError = '';
            if (!read.more) announce({ kind: 'current' });
            // An empty feed proves recovery too. It changes no file, so the
            // pull emits no notice of its own and a quiet device would keep
            // the lost-connection sentence with no browser online event.
            if (connectionPending) {
              connectionPending = false;
              announce({ kind: 'connected' });
            }
          }
          if (
            !(await (pulled === 'deferred' || pushed !== 'done' || stuck
              ? retryRest(signal)
              : rest(Math.min(interval(), await untilSave(pass)), signal)))
          )
            return;
        } catch (error: unknown) {
          if (signal.aborted) return;
          if (pass.isLeaseLost()) continue;
          const code = cycleErrorCode(error);
          if (code === null) throw error;
          if (code === transportFailedCode) connectionPending = true;
          noteCycleError(code);
          if (!(await retryRest(signal))) return;
        } finally {
          pass.end();
        }
      }
    } finally {
      await lease.release();
    }
  }

  return {
    run(signal: AbortSignal): Promise<void> {
      if (signal.aborted || internal.signal.aborted) return Promise.resolve();
      const onExternalAbort = (): void => internal.abort();
      signal.addEventListener('abort', onExternalAbort, { once: true });
      return loop(internal.signal)
        .catch((error: unknown) => {
          if (!internal.signal.aborted) throw error;
        })
        .finally(() => {
          signal.removeEventListener('abort', onExternalAbort);
        });
    },
    requestSync(): void {
      if (internal.signal.aborted) return;
      wakes += 1;
      wakeRequested = true;
      const resume = wake;
      wake = null;
      resume?.();
    },
    stop(): void {
      internal.abort();
      const resume = wake;
      wake = null;
      resume?.();
    },
  };
}

/**
 * Builds the default operations from the generated client.
 *
 * Every function below calls one generated operation with the workspace it
 * was built for. Bodies are mapped from domain records to generated shapes;
 * request digests cover exactly the body that is sent, so a retry repeats
 * the same bytes the digest names.
 */
function createOperations(
  workspaceId: string,
  extraHeaders: () => Record<string, string>,
): EngineOperations {
  return {
    ...taskOperations(workspaceId, extraHeaders),
    async prepareCommit(input: ChangesetInput): Promise<string> {
      return requestDigest(
        'commitChangeset',
        { workspaceId },
        toChangesetBody(input),
      );
    },
    async commit(
      input: ChangesetInput,
      signal: AbortSignal,
    ): Promise<ServiceOutcome<AcceptedChangeset>> {
      const body = toChangesetBody(input);
      const sent = await commitChangeset({
        headers: extraHeaders(),
        path: { workspaceId },
        body,
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return { ok: false, problem: toProblem(sent.error, sent.response) };
      return { ok: true, value: toAccepted(sent.data) };
    },
    async mutationReceipt(mutationId, digest, signal) {
      const sent = await getMutationReceipt({
        headers: extraHeaders(),
        path: { workspaceId, mutationId },
        query: { digest },
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return {
        ok: true as const,
        value: {
          status: sent.data.status,
          accepted:
            sent.data.accepted === null ? null : toAccepted(sent.data.accepted),
        },
      };
    },
    async start(signal: AbortSignal) {
      const sent = await startSnapshot({
        headers: extraHeaders(),
        path: { workspaceId },
        body: { syncVersion: syncProtocolVersion },
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return {
        ok: true as const,
        value: {
          token: sent.data.token,
          cursor: sent.data.cursor,
          itemCount: sent.data.itemCount,
          mark: sent.data.cursorMark,
        },
      };
    },
    async page(token, position, signal, limit) {
      const sent = await getSnapshotPage({
        headers: extraHeaders(),
        path: { workspaceId, token },
        query: { position, limit },
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return {
        ok: true as const,
        value: {
          token: sent.data.token,
          cursor: sent.data.cursor,
          items: sent.data.items.map((item) => {
            if (item.kind === 'task') return item;
            return {
              fileId: item.fileId,
              revisionId: item.revisionId,
              path: item.path,
              fileKind: item.kind,
              deleted: item.deleted,
            };
          }),
          nextPosition: sent.data.nextPosition,
        },
      };
    },
    async revision(revisionId, signal) {
      const sent = await getRevision({
        headers: extraHeaders(),
        path: { workspaceId, revisionId },
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return {
        ok: true as const,
        value: {
          fileId: sent.data.fileId,
          revisionId: sent.data.revisionId,
          path: sent.data.path,
          fileKind: sent.data.kind,
          deleted: sent.data.deleted,
          digest: sent.data.digest,
          text: sent.data.text,
          document: sent.data.document,
          epoch: sent.data.epoch,
          serverTime: sent.data.serverTime,
        },
      };
    },
    async revisionBatch(revisionIds, signal) {
      const sent = await getSnapshotRevisions({
        headers: extraHeaders(),
        path: { workspaceId },
        query: { ids: revisionIds.join(',') },
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return { ok: false, problem: toProblem(sent.error, sent.response) };
      return {
        ok: true,
        value: sent.data.revisions.map(({ kind, ...revision }) => ({
          ...revision,
          fileKind: kind,
        })),
      };
    },
    checkVersions: versionChecks(workspaceId, extraHeaders),
    async changes(cursor, signal, limit, mark) {
      const sent = await getChanges({
        headers: extraHeaders(),
        path: { workspaceId },
        query: feedQuery(cursor, limit, mark),
        signal,
      });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return {
        ok: true as const,
        value: {
          // The feed states everything a reader needs: the accepted work of a
          // note, a whole document at a new generation, a note that the
          // workspace removed for good, or a membership change that only
          // moves the cursor.
          changes: sent.data.changes.map((change) => {
            const at = change.cursor;
            if (change.kind === 'purge')
              return { file: null, purgedFileId: change.fileId, cursor: at };
            if (change.kind === 'membership')
              return { file: null, purgedFileId: null, cursor: at };
            if (change.kind !== 'document' && change.kind !== 'update')
              return {
                file: null,
                purgedFileId: null,
                taskRecord: change,
                cursor: at,
              };
            return {
              file: {
                fileId: change.fileId,
                revisionId: change.revisionId,
                path: change.path,
                fileKind:
                  change.kind === 'update' && change.kindOfFile === 'attachment'
                    ? ('attachment' as const)
                    : ('note' as const),
                deleted: change.deleted,
                digest: change.digest,
                document: documentWorkOf(change),
                text: null,
              },
              purgedFileId: null,
              cursor: at,
            };
          }),
          nextCursor: sent.data.nextCursor,
          nextMark: sent.data.nextCursorMark,
        },
      };
    },
    async syncProtocol(signal: AbortSignal) {
      const sent = await getSyncProtocol({ headers: extraHeaders(), signal });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return {
        ok: true as const,
        value: sent.data,
      };
    },
    async verifySession(signal: AbortSignal) {
      const sent = await getAccount({ headers: extraHeaders(), signal });
      if (sent.error !== undefined || sent.data === undefined)
        return {
          ok: false as const,
          problem: toProblem(sent.error, sent.response),
        };
      return { ok: true as const, value: sent.data };
    },
  };
}

const versionChecks =
  (
    workspaceId: string,
    headers: () => Record<string, string>,
  ): NonNullable<SnapshotNetwork['checkVersions']> =>
  async (versions, signal) => {
    const sent = await checkVersions({
      headers: headers(),
      path: { workspaceId },
      body: { versions: [...versions] },
      signal,
    });
    return sent.error !== undefined || sent.data === undefined
      ? { ok: false, problem: toProblem(sent.error, sent.response) }
      : { ok: true, value: sent.data.states };
  };

/** Earlier version 1 servers accept only the cursor parameter. */
const feedQuery = (cursor: string, limit: number, mark: string | undefined) =>
  syncProtocolVersion >= 2
    ? {
        cursor,
        version: syncProtocolVersion,
        limit,
        ...(mark !== undefined && { cursorMark: mark }),
      }
    : { cursor };

/** The domain shape of one accepted changeset that the server answered. */
function toAccepted(data: GeneratedAccepted): AcceptedChangeset {
  return {
    mutationId: data.mutationId,
    revisionIds: [...data.revisionIds],
    cursor: data.cursor,
    revisions: data.revisions.map((revision) => ({
      epoch: revision.epoch,
      acceptedState:
        revision.acceptedState === null || revision.acceptedState === undefined
          ? null
          : bytesOfBase64(revision.acceptedState),
      merged: revision.merged,
      revisionId: revision.revisionId,
      fileId: revision.fileId,
      parents: [...revision.parents],
      path: revision.path,
      deleted: revision.deleted,
      digest: revision.digest,
      size: revision.size,
      actorAccountId: revision.actorAccountId,
      serverTime: revision.serverTime,
      message: revision.message,
    })),
    superseded: data.superseded.map((entry) => ({
      fileId: entry.fileId,
      previousHeadRevisionId: entry.previousHeadRevisionId,
      acceptedRevisionId: entry.acceptedRevisionId,
    })),
    ...(data.appAccess === undefined ? {} : { appAccess: data.appAccess }),
  };
}

/** The generated body of one atomic changeset. */
function toChangesetBody(input: ChangesetInput): {
  readonly mutationId: string;
  readonly deviceId: string;
  readonly expectedHeads: Record<string, string | null>;
  readonly revisions: ReturnType<typeof toRevisionBody>[];
} {
  return {
    mutationId: input.mutationId,
    deviceId: input.deviceId,
    expectedHeads: { ...input.expectedHeads },
    revisions: input.revisions.map(toRevisionBody),
  };
}
