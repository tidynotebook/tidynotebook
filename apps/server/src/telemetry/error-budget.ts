/**
 * The one error budget of the installation for Sentry.
 *
 * The server faults and the browser reports count against the same keys of
 * the counter that every replica shares, so the number of replicas does not
 * change the total. The Developer plan holds 5,000 errors a month for every
 * project of the organization, and the billing service and the jobs use the
 * same quota.
 *
 * 50 a day is at most 1,550 in a month of 31 days, so two installations of one
 * organization leave 1,900 errors for the other projects also when a fault
 * never stops. 15 an hour keeps room for a second fault later in the same day.
 * One account sends at most 10 browser reports a day, so one browser in a loop
 * cannot use the day.
 *
 * This module imports no SDK, because the adapter reads it before the server
 * modules load. Until the server shares its counter, and when the counter
 * fails, each process counts alone with the same limits.
 */
import type { AttemptCounter } from '../plugins/attempt-store.ts';

export const errorBudget = {
  hour: 15,
  day: 50,
  accountDay: 10,
} as const;

const hourMs = 3_600_000;
const dayMs = 86_400_000;

/** Why the budget refused an error, or `null` when it took it. */
export type ErrorRefusal = 'hourly_limit' | 'daily_limit' | null;

/**
 * Counts the errors of one process and refuses those over the limit. It is
 * the fallback of a process that has no shared counter.
 */
export function createErrorBudget(
  limit: number,
  windowMs: number,
): (now: number) => boolean {
  let windowStart = Number.NEGATIVE_INFINITY;
  let used = 0;
  return (now) => {
    if (now - windowStart >= windowMs) {
      windowStart = now;
      used = 0;
    }
    used += 1;
    return used <= limit;
  };
}

/**
 * The budget of one process, for a process without a shared counter. The hour
 * comes first, because an error that it refuses must not use the day.
 */
export function createLocalBudget(): (now: number) => ErrorRefusal {
  const withinDay = createErrorBudget(errorBudget.day, dayMs);
  const withinHour = createErrorBudget(errorBudget.hour, hourMs);
  return (now) => {
    if (!withinHour(now)) return 'hourly_limit';
    return withinDay(now) ? null : 'daily_limit';
  };
}

/**
 * The budget in a shared counter. An account counts only for a browser
 * report, because a server fault of one account is not a browser in a loop. It
 * comes first, so such a browser cannot use the hour of the other errors.
 */
export function createSharedBudget(
  counter: AttemptCounter,
): (now: number, accountId?: string) => Promise<ErrorRefusal> {
  return async (now, accountId) => {
    const admits = async (key: string, max: number, windowMs: number) =>
      (await counter.admit([{ key, max }], windowMs, now)).admitted;
    if (
      accountId !== undefined &&
      !(await admits(
        `sentry-errors-account:${accountId}`,
        errorBudget.accountDay,
        dayMs,
      ))
    )
      return 'daily_limit';
    if (!(await admits('sentry-errors:hour', errorBudget.hour, hourMs)))
      return 'hourly_limit';
    return (await admits('sentry-errors:day', errorBudget.day, dayMs))
      ? null
      : 'daily_limit';
  };
}

const local = createLocalBudget();
let shared: ReturnType<typeof createSharedBudget> | null = null;

/** Shares the counter of the installation, or `null` to count alone. */
export function shareErrorBudget(counter: AttemptCounter | null): void {
  shared = counter === null ? null : createSharedBudget(counter);
}

/** Admits one error of this process against the budget of the installation. */
export async function admitError(
  now: number,
  accountId?: string,
): Promise<ErrorRefusal> {
  if (shared === null) return local(now);
  try {
    return await shared(now, accountId);
  } catch {
    return local(now);
  }
}
