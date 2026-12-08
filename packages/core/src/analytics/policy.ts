/**
 * Which catalog events an installation sends. The operator sets a minimum
 * priority and can turn off single events, so a high volume event can stop
 * without a release.
 */
import {
  analyticsSpec,
  isAnalyticsEventName,
  type AnalyticsEventName,
} from './catalog.ts';
import { analyticsPriorities, type AnalyticsPriority } from './model.ts';

export type AnalyticsPolicy = {
  readonly minPriority: AnalyticsPriority;
  readonly disabledEvents: readonly AnalyticsEventName[];
};

export const defaultAnalyticsPolicy: AnalyticsPolicy = Object.freeze({
  minPriority: 'p2',
  disabledEvents: Object.freeze([]),
});

/** Whether `priority` is at least as important as `minimum`. */
export function meetsPriority(
  priority: AnalyticsPriority,
  minimum: AnalyticsPriority,
): boolean {
  return (
    analyticsPriorities.indexOf(priority) <=
    analyticsPriorities.indexOf(minimum)
  );
}

export function analyticsAllows(
  policy: AnalyticsPolicy,
  name: AnalyticsEventName,
): boolean {
  return (
    meetsPriority(analyticsSpec(name).priority, policy.minPriority) &&
    !policy.disabledEvents.includes(name)
  );
}

/**
 * Reads the policy that the server states, or `null` when analytics is off
 * or the value is not a policy. A name that this catalog does not know is
 * left out, so a newer server cannot stop an older browser.
 */
export function readAnalyticsPolicy(value: unknown): AnalyticsPolicy | null {
  if (value === null || typeof value !== 'object') return null;
  const minPriority: unknown = Reflect.get(value, 'minPriority');
  const disabled: unknown = Reflect.get(value, 'disabledEvents');
  const priority = analyticsPriorities.find((entry) => entry === minPriority);
  if (priority === undefined || !Array.isArray(disabled)) return null;
  return {
    minPriority: priority,
    disabledEvents: disabled.filter(
      (entry): entry is AnalyticsEventName =>
        typeof entry === 'string' && isAnalyticsEventName(entry),
    ),
  };
}

export type DisabledEventsRead =
  | { readonly ok: true; readonly events: readonly AnalyticsEventName[] }
  | { readonly ok: false; readonly unknown: readonly string[] };

/**
 * Reads a comma separated list of event names. An unknown name fails, so a
 * mistyped name cannot leave an event on that the operator meant to stop.
 */
export function readDisabledEvents(text: string): DisabledEventsRead {
  const names = text
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const unknown = names.filter((entry) => !isAnalyticsEventName(entry));
  if (unknown.length > 0) return { ok: false, unknown };
  return {
    ok: true,
    events: [...new Set(names.filter(isAnalyticsEventName))],
  };
}
