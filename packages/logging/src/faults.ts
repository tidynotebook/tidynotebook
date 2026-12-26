/**
 * What an error report may say about its fault, and when a fault is reported.
 *
 * An error message can hold note text, an address or a credential, so no
 * message is read here. A report names a fault only by a code of a closed set.
 */

/** The code of a fault, and whether it is an outage of a connection. */
export type FaultCode = {
  readonly code: string;
  /**
   * One outage fails the work of many places at once, so its reports are one
   * issue for each type of error. Any other code can come from two faults.
   */
  readonly outage: boolean;
};

// The error classes of PostgreSQL, and the class NA of our own functions. Five
// letters or digits of another class are no SQLSTATE.
const sqlState =
  /^(?:0[1-389ABFLPZ]|2[0-8BDF]|3[489BDF]|4[024]|5[34578]|72|F0|HV|P0|XX|NA)[0-9A-Z]{3}$/;

// Connection, authorization, resources, and a server that stops or starts.
const outageState = /^(?:08|28|53|57P0[1-5])/;

/** The codes of a connection that failed. */
export const networkCodes: ReadonlySet<string> = new Set([
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
  'ETIMEDOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const severities: ReadonlySet<unknown> = new Set(['ERROR', 'FATAL', 'PANIC']);

function sharedCode(error: object): FaultCode | null {
  const code = 'code' in error ? error.code : undefined;
  const state = 'sqlState' in error ? error.sqlState : undefined;
  for (const value of [state, code])
    if (typeof value === 'string' && networkCodes.has(value))
      return { code: value, outage: true };
  // Another library can use `code` for its own value, and only the driver of
  // PostgreSQL adds the severity.
  const fromDriver = 'severity' in error && severities.has(error.severity);
  const found = state ?? (fromDriver ? code : undefined);
  return typeof found === 'string' && sqlState.test(found)
    ? { code: found, outage: outageState.test(found) }
    : null;
}

/** The errors that `error` holds, itself first, with a bound on the walk. */
function errorsOf(error: unknown): readonly object[] {
  const found: object[] = [];
  const pending: unknown[] = [error];
  while (pending.length > 0 && found.length < 8) {
    const next = pending.shift();
    if (typeof next !== 'object' || next === null || found.includes(next))
      continue;
    found.push(next);
    if ('cause' in next) pending.push(next.cause);
    if (next instanceof AggregateError) pending.push(...next.errors);
  }
  return found;
}

/**
 * The code of a fault, or `null` when it has none that can leave the process.
 *
 * `own` names the faults of one service. It answers a code that the service
 * writes itself, never a value that it reads from the error.
 */
export function faultCode(
  error: unknown,
  own: (error: object) => FaultCode | null = () => null,
): FaultCode | null {
  const errors = errorsOf(error);
  for (const read of [sharedCode, own])
    for (const next of errors) {
      const found = read(next);
      if (found !== null) return found;
    }
  return null;
}

const minuteMs = 60_000;

/** The shortest time in which failures are more than one short outage. */
export const lastingMs = 3 * minuteMs;

const watchedMs = 60 * minuteMs;

/**
 * Tells a short outage from one that lasts or comes back.
 *
 * `failed` answers true when an earlier failure came more than `lastingMs`
 * ago, and in the last hour. A success does not end an outage here: other
 * requests can succeed while one kind of request always fails.
 */
export function createOutageWatch(): {
  readonly failed: (now: number) => boolean;
} {
  let failures: readonly number[] = [];
  return {
    failed: (now) => {
      failures = failures.filter((time) => now - time < watchedMs);
      const lasts = failures.some((time) => now - time >= lastingMs);
      const last = failures.at(-1);
      if (last === undefined || now - last >= lastingMs)
        failures = [...failures, now];
      return lasts;
    },
  };
}

/**
 * Tells a job that one run repairs from a job that does not recover.
 *
 * `failed` answers true when the job has failed for `lastingMs` without a
 * success. A job with a long interval reaches that at its second failure.
 */
export function createFailureStreaks<Job extends string>(): {
  readonly failed: (job: Job, now: number) => boolean;
  readonly succeeded: (job: Job) => void;
} {
  const started = new Map<Job, number>();
  return {
    failed: (job, now) => {
      const start = started.get(job) ?? now;
      started.set(job, start);
      return now - start >= lastingMs;
    },
    succeeded: (job) => {
      started.delete(job);
    },
  };
}

/** The most faults that a limit remembers. */
const rememberedFaults = 100;

/**
 * Admits each fault one time an hour, and `daily` faults a day.
 *
 * The SDK drops an event that equals the one before it, for as long as the
 * process runs. So a fault that comes back after its issue was resolved would
 * stay silent. This limit replaces that rule.
 */
export function createRepeatLimit(
  daily: number = Number.POSITIVE_INFINITY,
): (fault: string, now: number) => boolean {
  const admitted = new Map<string, number>();
  let dayStart = Number.NEGATIVE_INFINITY;
  let used = 0;
  return (fault, now) => {
    const last = admitted.get(fault);
    if (last !== undefined && now - last < 60 * minuteMs) return false;
    if (now - dayStart >= 24 * 60 * minuteMs) {
      dayStart = now;
      used = 0;
    }
    if (used >= daily) return false;
    used += 1;
    admitted.delete(fault);
    admitted.set(fault, now);
    const [oldest] = admitted.keys();
    if (admitted.size > rememberedFaults && oldest !== undefined)
      admitted.delete(oldest);
    return true;
  };
}
