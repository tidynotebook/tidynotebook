/**
 * The background erasure of deleted workspaces.
 *
 * A workspace delete hides the workspace and queues it in one short
 * transaction. This run then erases the queued rows in bounded batches, each
 * in its own transaction, so a workspace of any size goes without one long
 * statement. A batch that fails is counted and tried again by a later run.
 */

/** The state of the erasure queue. */
export type WorkspaceErasureQueue = {
  /** The workspace that the next batch erases, or `null` when none waits. */
  readonly nextWorkspaceId: string | null;
  readonly queued: number;
  readonly oldestRequestedAt: Date | null;
};

/** What the erasure run needs from storage. */
export type WorkspaceErasureStore = {
  erasureQueue(): Promise<WorkspaceErasureQueue>;
  /** Erases at most `limit` rows, and answers true once the rows of the workspace are gone. */
  eraseWorkspaceBatch(workspaceId: string, limit: number): Promise<boolean>;
  /** Counts a failed batch, and answers the attempts so far. */
  noteErasureFailure(workspaceId: string): Promise<number>;
};

/** What one run reports, with no workspace identifier and no error text. */
export type WorkspaceErasureReport = {
  queue(queued: number, oldestAgeSeconds: number): void;
  overdue(oldestAgeSeconds: number, boundSeconds: number): void;
  /**
   * `attempts` is 0 when the failure count could not be read or written.
   * `failure` can hold a message, so it goes to no log.
   */
  failed(errorClass: string, attempts: number, failure: unknown): void;
};

export type WorkspaceErasureOptions = {
  readonly batchRows: number;
  /** How long one run may erase before it yields to the next run. */
  readonly budgetMs: number;
  /** The longest time from a delete request to a complete erasure. */
  readonly boundMs: number;
  readonly now: () => Date;
};

/**
 * The time within which a deleted workspace is completely erased.
 *
 * The job runs each minute and a large workspace takes minutes, so a day
 * leaves room for an outage and for retries. The privacy notice and the
 * account removal promise name this bound.
 */
export const workspaceErasureBoundMs = 24 * 60 * 60 * 1000;

export const defaultWorkspaceErasureOptions: WorkspaceErasureOptions = {
  // Small enough that one batch stays well under the 850 ms standard limit.
  batchRows: 500,
  budgetMs: 20_000,
  boundMs: workspaceErasureBoundMs,
  now: () => new Date(),
};

/** The class of a failure: its error kind or name, never its message. */
export function erasureErrorClass(error: unknown): string {
  if (error instanceof Error) {
    const kind: unknown = Reflect.get(error, 'kind');
    return typeof kind === 'string' ? `${error.name}:${kind}` : error.name;
  }
  return typeof error;
}

/** `failed` when a batch failed and was recorded, so the run did not complete. */
export type WorkspaceErasureOutcome = 'completed' | 'failed';

/**
 * Erases queued workspaces until the queue is empty or the budget is spent.
 *
 * Each run reports the queue once. When a queue read or a failure record
 * throws, the run still reports the last queue state that it read before it
 * throws, so the age signal does not go missing while storage fails.
 */
export async function runWorkspaceErasure(
  store: WorkspaceErasureStore,
  report: WorkspaceErasureReport,
  options: WorkspaceErasureOptions = defaultWorkspaceErasureOptions,
): Promise<WorkspaceErasureOutcome> {
  const started = options.now().getTime();
  let last: { queued: number; oldestRequestedAt: Date | null } | undefined;
  const finish = () => {
    if (last === undefined) return;
    const oldestAgeSeconds =
      last.oldestRequestedAt === null
        ? 0
        : Math.max(
            0,
            Math.floor(
              (options.now().getTime() - last.oldestRequestedAt.getTime()) /
                1000,
            ),
          );
    report.queue(last.queued, oldestAgeSeconds);
    if (oldestAgeSeconds * 1000 > options.boundMs)
      report.overdue(oldestAgeSeconds, Math.floor(options.boundMs / 1000));
  };
  for (;;) {
    let queue: WorkspaceErasureQueue;
    try {
      queue = await store.erasureQueue();
    } catch (error) {
      report.failed(erasureErrorClass(error), 0, error);
      finish();
      throw error;
    }
    last = queue;
    // A queued workspace with no next batch waits for its object cleanup.
    if (
      queue.nextWorkspaceId === null ||
      options.now().getTime() - started >= options.budgetMs
    ) {
      finish();
      return 'completed';
    }
    try {
      await store.eraseWorkspaceBatch(queue.nextWorkspaceId, options.batchRows);
    } catch (error) {
      let attempts = 0;
      try {
        attempts = await store.noteErasureFailure(queue.nextWorkspaceId);
      } finally {
        report.failed(erasureErrorClass(error), attempts, error);
        finish();
      }
      return 'failed';
    }
  }
}
