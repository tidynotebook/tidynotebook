/**
 * The check of one event against the catalog. The server checks every
 * event, also one that typed code made, because a client can send anything.
 */
import {
  analyticsSpec,
  isAnalyticsEventName,
  type AnalyticsEventName,
} from './catalog.ts';
import {
  analyticsTagPattern,
  type AnalyticsFeature,
  type AnalyticsPriority,
  type AnalyticsSource,
  type AnalyticsValue,
  type PropertySpec,
} from './model.ts';

/** One event that passed the check, with the facts of its catalog entry. */
export type AnalyticsEvent = {
  readonly name: AnalyticsEventName;
  readonly feature: AnalyticsFeature;
  readonly priority: AnalyticsPriority;
  readonly source: AnalyticsSource;
  readonly properties: Readonly<Record<string, AnalyticsValue>>;
};

/**
 * Why an event failed. A problem never repeats a received name or value,
 * so a log line about it can hold no private text.
 */
export type AnalyticsProblem =
  | 'unknown_event'
  | 'not_an_object'
  | 'unknown_property'
  | 'missing_property'
  | 'invalid_value';

export type AnalyticsCheck =
  | { readonly ok: true; readonly event: AnalyticsEvent }
  | { readonly ok: false; readonly problem: AnalyticsProblem };

function accepts(spec: PropertySpec, value: unknown): value is AnalyticsValue {
  switch (spec.kind) {
    case 'boolean':
      return typeof value === 'boolean';
    case 'integer':
      return (
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= spec.min &&
        value <= spec.max
      );
    case 'enum':
      return (
        typeof value === 'string' &&
        spec.values.some((entry) => entry === value)
      );
    case 'tag':
      return typeof value === 'string' && analyticsTagPattern.test(value);
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function checkAnalyticsEvent(
  name: string,
  properties: unknown,
): AnalyticsCheck {
  if (!isAnalyticsEventName(name))
    return { ok: false, problem: 'unknown_event' };
  if (!isRecord(properties)) return { ok: false, problem: 'not_an_object' };
  const spec = analyticsSpec(name);
  for (const key of Object.keys(properties))
    if (!Object.hasOwn(spec.properties, key))
      return { ok: false, problem: 'unknown_property' };
  const checked: Record<string, AnalyticsValue> = {};
  for (const [key, propertySpec] of Object.entries(spec.properties)) {
    if (!Object.hasOwn(properties, key))
      return { ok: false, problem: 'missing_property' };
    const value = properties[key];
    if (!accepts(propertySpec, value))
      return { ok: false, problem: 'invalid_value' };
    checked[key] = value;
  }
  return {
    ok: true,
    event: {
      name,
      feature: spec.feature,
      priority: spec.priority,
      source: spec.source,
      properties: checked,
    },
  };
}
