/** When this process stops: at a signal, and when it answers nothing. */

export type StopSettings = {
  /**
   * The stop of this process.
   *
   * `gracePeriodMs` is the wait between the moment the readiness answer
   * reports the stop and the moment the listener closes. A proxy reads that
   * answer inside the window and sends the next request elsewhere. A
   * deployment with no proxy in front sets it to zero.
   *
   * `deadlineMs` is the whole budget from the stop signal to a forced exit, so
   * one request that never completes cannot hold the process. It must be
   * longer than the grace period. The stop of the container platform must
   * allow at least this much time.
   */
  readonly shutdown: {
    readonly gracePeriodMs: number;
    readonly deadlineMs: number;
  };
  /**
   * How long the main thread may answer nothing before the server ends its
   * process. Zero never ends it.
   */
  readonly stallLimitMs: number;
};

/** The time without an answer of the main thread after which the log names it. */
export const stallReportMs = 10_000;

/**
 * The stop of a deployment that names no value of its own.
 *
 * Five seconds covers the readiness interval of a common reverse proxy, so the
 * proxy reads the stop before the listener closes. Twenty seconds is longer
 * than the grace period plus the idle bound of an upload, so a stop never ends
 * before the upload route itself would have refused a body that stopped
 * arriving. A body that is still arriving can meet the deadline, because a
 * deadline is what bounds the stop. Both values stay well inside the stop
 * period that `docker-compose.yml` gives the container.
 */
const defaultShutdownGraceMs = 5000;
const defaultShutdownDeadlineMs = 20000;

/**
 * Several times the longest correct step that was measured. The step takes
 * longer when the container has a small share of a processor, so the default
 * leaves room for one, and a fast installation can set less.
 */
const defaultStallLimitMs = 120_000;

/**
 * Reads the settings from values that the schema of the configuration
 * accepted, with one issue for each pair of values that cannot work.
 */
export function readStopSettings(
  raw: Readonly<
    Partial<
      Record<
        | 'TIDYNOTEBOOK_SHUTDOWN_GRACE_MS'
        | 'TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS'
        | 'TIDYNOTEBOOK_STALL_LIMIT_MS',
        string
      >
    >
  >,
): { readonly settings: StopSettings; readonly issues: readonly string[] } {
  const shutdown = {
    gracePeriodMs: Number(
      raw.TIDYNOTEBOOK_SHUTDOWN_GRACE_MS ?? defaultShutdownGraceMs,
    ),
    deadlineMs: Number(
      raw.TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS ?? defaultShutdownDeadlineMs,
    ),
  };
  const stallLimitMs = Number(
    raw.TIDYNOTEBOOK_STALL_LIMIT_MS ?? defaultStallLimitMs,
  );
  const issues: string[] = [];
  if (shutdown.deadlineMs <= shutdown.gracePeriodMs)
    issues.push(
      'TIDYNOTEBOOK_SHUTDOWN_DEADLINE_MS: the stop deadline must be longer than TIDYNOTEBOOK_SHUTDOWN_GRACE_MS.',
    );
  if (stallLimitMs !== 0 && stallLimitMs <= stallReportMs)
    issues.push(
      `TIDYNOTEBOOK_STALL_LIMIT_MS: name 0, or a time longer than ${String(stallReportMs)}.`,
    );
  return { settings: { shutdown, stallLimitMs }, issues };
}
