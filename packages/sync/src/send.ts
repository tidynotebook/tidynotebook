/**
 * One service call with a bound on silence and a bounded backoff.
 */
import { downloadLimitCode } from './failure-codes.ts';
import type { Problem, ServiceOutcome, SyncContext } from './queue.ts';

/** The base delay of the backoff schedule, in milliseconds. */
export const backoffBaseMs = 500;

/** The largest single backoff delay, in milliseconds. */
export const backoffCapMs = 8000;

/** How many times one service call is attempted before a cycle gives up. */
export const maxAttempts = 4;

/**
 * The longest gap without a sync response, in milliseconds.
 *
 * Before headers, allow the server's default receive window and its answer.
 * After headers, each received chunk starts the bound again. A large slow
 * download can take as long as it needs while data continues to arrive.
 */
export const requestIdleTimeoutMs = 120_000;

/**
 * How long the first try of a read may wait for any answer, in milliseconds.
 *
 * A connection between the proxies in front of a server can stall. The
 * request then never reaches the server, while a new request answers at once.
 * Only the first try has this bound, so a slow network still gets the whole
 * idle bound on the next one. A save keeps the idle bound on every try.
 */
export const stalledReadTimeoutMs = 5_000;

/**
 * The longest wait for the next response data after a return to the page.
 *
 * A phone can end the connection of a suspended page without an error, and
 * the request then never answers. A request that still lives gets its usual
 * bound back with its next chunk.
 */
export const returnedRequestTimeoutMs = 10_000;

/**
 * One bounded exponential backoff delay with jitter.
 *
 * `attempt` counts the failures so far, starting at zero. The delay doubles
 * per attempt from the base, never passes the cap, and carries up to 500 ms
 * of jitter so two devices do not retry in lockstep.
 */
export function backoffDelay(attempt: number, random: () => number): number {
  const grown = backoffBaseMs * 2 ** Math.max(0, attempt);
  return Math.min(backoffCapMs, grown) + Math.floor(random() * 500);
}

/** Whether an HTTP status is worth retrying within one run. */
export function isRetryableStatus(status: number): boolean {
  return (
    status === 0 ||
    status === 408 ||
    status === 429 ||
    (status >= 500 && status <= 599)
  );
}

/**
 * Bounds inactivity and stops the transport when the bound or caller ends.
 *
 * The race also ends an adapter that does not settle after an abort. A lost
 * answer can still mean an accepted save, so the caller retries its frozen
 * body. Only the run signal cancels the caller, not a request's error name.
 */
async function requestWithinBound<T>(
  ctx: SyncContext,
  run: (signal: AbortSignal) => Promise<ServiceOutcome<T>>,
  firstAnswerMs: number,
): Promise<ServiceOutcome<T>> {
  const { signal } = ctx;
  signal.throwIfAborted();
  const attempt = new AbortController();
  const cancel = (): void => {
    attempt.abort(signal.reason);
  };
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = (): void => {
    attempt.abort(
      new DOMException('The sync request did not answer.', 'TimeoutError'),
    );
  };
  let active = true;
  let timer = setTimeout(timeout, firstAnswerMs);
  const waitFor = (ms: number): void => {
    if (!active) return;
    clearTimeout(timer);
    timer = setTimeout(timeout, ms);
  };
  const received = (): void => {
    waitFor(requestIdleTimeoutMs);
  };
  let unwatch: (() => void) | undefined;
  let unwatchReturn: (() => void) | undefined;
  let onAbort: () => void = () => {};
  const ended = new Promise<never>((_resolve, reject) => {
    onAbort = (): void => {
      reject(attempt.signal.reason);
    };
    attempt.signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    unwatch = ctx.watchResponse?.(attempt.signal, received);
    unwatchReturn = ctx.watchReturn?.(() => {
      waitFor(returnedRequestTimeoutMs);
    });
    return await Promise.race([run(attempt.signal), ended]);
  } finally {
    active = false;
    clearTimeout(timer);
    unwatch?.();
    unwatchReturn?.();
    signal.removeEventListener('abort', cancel);
    attempt.signal.removeEventListener('abort', onAbort);
  }
}

/** Runs one read, whose first try gives up early on a stalled connection. */
export function readWithRetry<T>(
  ctx: SyncContext,
  run: (signal: AbortSignal) => Promise<ServiceOutcome<T>>,
): Promise<ServiceOutcome<T> | null> {
  return sendWithRetry(ctx, run, stalledReadTimeoutMs);
}

/**
 * Runs one service call with bounded backoff for transport failures.
 *
 * A retryable HTTP status and a thrown transport failure both wait out a
 * bounded delay and try again. A cancellation propagates at once. Returns
 * `null` when every attempt failed without an answer the caller can act on,
 * so the cycle ends and a later cycle retries.
 */
export async function sendWithRetry<T>(
  ctx: SyncContext,
  run: (signal: AbortSignal) => Promise<ServiceOutcome<T>>,
  firstAnswerMs: number = requestIdleTimeoutMs,
): Promise<ServiceOutcome<T> | null> {
  const { answer } = await sendUntilAnswer(ctx, run, firstAnswerMs);
  return answer;
}

/**
 * `sendWithRetry` that also states how the last try failed: the problem that
 * the server answered, or `null` when no answer came.
 */
export async function sendUntilAnswer<T>(
  ctx: SyncContext,
  run: (signal: AbortSignal) => Promise<ServiceOutcome<T>>,
  firstAnswerMs: number = requestIdleTimeoutMs,
): Promise<
  | { readonly answer: ServiceOutcome<T> }
  | { readonly answer: null; readonly problem: Problem | null }
> {
  for (let attempt = 0; ; attempt += 1) {
    let outcome: ServiceOutcome<T>;
    try {
      outcome = await requestWithinBound(
        ctx,
        run,
        attempt === 0 ? firstAnswerMs : requestIdleTimeoutMs,
      );
    } catch (error: unknown) {
      if (ctx.signal.aborted) throw error;
      if (attempt + 1 >= maxAttempts) return { answer: null, problem: null };
      const delayMs = backoffDelay(attempt, ctx.random);
      ctx.announce({ kind: 'retry', attempt: attempt + 1, delayMs });
      await ctx.sleep(delayMs, ctx.signal);
      continue;
    }
    if (outcome.ok) return { answer: outcome };
    if (
      !isRetryableStatus(outcome.problem.status) ||
      outcome.problem.code === downloadLimitCode
    )
      return { answer: outcome };
    if (attempt + 1 >= maxAttempts)
      return { answer: null, problem: outcome.problem };
    const delayMs = backoffDelay(attempt, ctx.random);
    ctx.announce({ kind: 'retry', attempt: attempt + 1, delayMs });
    await ctx.sleep(delayMs, ctx.signal);
  }
}
