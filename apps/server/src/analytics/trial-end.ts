import type { AnalyticsProperties } from '@tidynotebook/core';
import type { Analytics } from './recorder.ts';

export type TrialEndCause = AnalyticsProperties<'trial.ended'>['cause'];

/**
 * Records the end of one trial. Each path that ends a trial calls it once,
 * and the fact key makes a repeat on any replica one event downstream. The
 * event names the account only, never the operator or the administrator who
 * ended the trial.
 */
export function recordTrialEnded(
  analytics: Pick<Analytics, 'record'> | undefined,
  accountId: string,
  cause: TrialEndCause,
  converted = false,
): void {
  analytics?.record(
    { accountId },
    { name: 'trial.ended', properties: { converted, cause } },
    'trial.ended',
  );
}
