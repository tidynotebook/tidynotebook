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
  /** Erases at most `limit` rows, and answers true once the workspace is gone. */
  eraseWorkspaceBatch(workspaceId: string, limit: number): Promise<boolean>;
  /** Counts a failed batch, and answers the attempts so far. */
  noteErasureFailure(workspaceId: string): Promise<number>;
};

/** What one run reports, with no workspace identifier and no error text. */
export type WorkspaceErasureReport = {
  queue(queued: number, oldestAgeSeconds: number): void;
  overdue(oldestAgeSeconds: number, boundSeconds: number): void;
  failed(errorClass: string, attempts: number): void;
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
  batchRows: 2000,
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

/** Erases queued workspaces until the queue is empty or the budget is spent. */
export async function runWorkspaceErasure(
  store: WorkspaceErasureStore,
  report: WorkspaceErasureReport,
  options: WorkspaceErasureOptions = defaultWorkspaceErasureOptions,
): Promise<void> {
  const started = options.now().getTime();
  for (;;) {
    const queue = await store.erasureQueue();
    const oldestAgeSeconds =
      queue.oldestRequestedAt === null
        ? 0
        : Math.max(
            0,
            Math.floor(
              (options.now().getTime() - queue.oldestRequestedAt.getTime()) /
                1000,
            ),
          );
    if (queue.nextWorkspaceId === null) {
      report.queue(queue.queued, oldestAgeSeconds);
      return;
    }
    if (options.now().getTime() - started >= options.budgetMs) {
      report.queue(queue.queued, oldestAgeSeconds);
      if (oldestAgeSeconds * 1000 > options.boundMs)
        report.overdue(oldestAgeSeconds, Math.floor(options.boundMs / 1000));
      return;
    }
    try {
      await store.eraseWorkspaceBatch(queue.nextWorkspaceId, options.batchRows);
    } catch (error) {
      const attempts = await store.noteErasureFailure(queue.nextWorkspaceId);
      report.failed(erasureErrorClass(error), attempts);
      report.queue(queue.queued, oldestAgeSeconds);
      if (oldestAgeSeconds * 1000 > options.boundMs)
        report.overdue(oldestAgeSeconds, Math.floor(options.boundMs / 1000));
      return;
    }
  }
}
