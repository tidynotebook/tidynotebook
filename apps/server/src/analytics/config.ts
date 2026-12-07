/**
 * The analytics settings of the environment.
 *
 * Analytics is off unless `NOTESAPP_ANALYTICS` names a sink. A self-hosted
 * installation that sets nothing sends no event anywhere. A sink that is
 * named but not complete stops startup, so a half configured sink never runs.
 */
import {
  analyticsPriorities,
  defaultAnalyticsPolicy,
  readDisabledEvents,
  type AnalyticsPolicy,
} from '@notesapp/core';

export const analyticsSinks = ['off', 'log', 'posthog'] as const;

export type AnalyticsSinkName = (typeof analyticsSinks)[number];

export type AnalyticsConfig =
  | { readonly sink: 'off' }
  | {
      readonly sink: 'log';
      readonly policy: AnalyticsPolicy;
      readonly idKey: string;
    }
  | {
      readonly sink: 'posthog';
      readonly policy: AnalyticsPolicy;
      readonly idKey: string;
      /** The ingest origin, for example `https://eu.i.posthog.com`. */
      readonly host: string;
      readonly projectKey: string;
    };

export const analyticsOff: AnalyticsConfig = Object.freeze({ sink: 'off' });

/** A pseudonym key shorter than this can be guessed by a search. */
export const minAnalyticsIdKeyLength = 32;

export const analyticsVariables = [
  'NOTESAPP_ANALYTICS',
  'NOTESAPP_ANALYTICS_MIN_PRIORITY',
  'NOTESAPP_ANALYTICS_DISABLED_EVENTS',
  'NOTESAPP_ANALYTICS_POSTHOG_HOST',
  'NOTESAPP_ANALYTICS_POSTHOG_KEY',
  'NOTESAPP_ANALYTICS_ID_KEY',
  'NOTESAPP_ANALYTICS_RATE_LIMIT_MAX',
] as const;

export type AnalyticsEnvironment = Partial<
  Record<(typeof analyticsVariables)[number], string>
>;

/** The JSON Schema members of the variables, for the config schema. */
export const analyticsSchemaProperties = {
  NOTESAPP_ANALYTICS: { type: 'string', enum: [...analyticsSinks] },
  NOTESAPP_ANALYTICS_MIN_PRIORITY: {
    type: 'string',
    enum: [...analyticsPriorities],
  },
  NOTESAPP_ANALYTICS_DISABLED_EVENTS: { type: 'string', maxLength: 4096 },
  NOTESAPP_ANALYTICS_POSTHOG_HOST: { type: 'string', maxLength: 1024 },
  // A secret is checked where it is read, so no message of the schema
  // describes it.
  NOTESAPP_ANALYTICS_POSTHOG_KEY: { type: 'string' },
  NOTESAPP_ANALYTICS_ID_KEY: { type: 'string' },
  NOTESAPP_ANALYTICS_RATE_LIMIT_MAX: {
    type: 'string',
    pattern: '^[1-9][0-9]{0,9}$',
  },
} as const;

export type AnalyticsRead =
  | { readonly ok: true; readonly config: AnalyticsConfig }
  | { readonly ok: false; readonly issues: readonly string[] };

function readHost(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search !== '')
      return null;
    if (url.username !== '' || url.password !== '') return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isSecretText(value: string): boolean {
  return /^[\x21-\x7e]+$/.test(value);
}

/**
 * Reads the analytics variables. `sources` names the variable that the
 * operator set for each secret, its `_FILE` variable or itself, so a message
 * names what the operator wrote. A message never holds a value.
 */
export function readAnalyticsConfig(
  raw: AnalyticsEnvironment,
  sources: { readonly projectKey: string; readonly idKey: string },
): AnalyticsRead {
  const sink = analyticsSinks.find((name) => name === raw.NOTESAPP_ANALYTICS);
  if (sink === undefined || sink === 'off')
    return { ok: true, config: analyticsOff };
  const issues: string[] = [];
  const disabled = readDisabledEvents(
    raw.NOTESAPP_ANALYTICS_DISABLED_EVENTS ?? '',
  );
  if (!disabled.ok)
    issues.push(
      `NOTESAPP_ANALYTICS_DISABLED_EVENTS: ${String(disabled.unknown.length)} name(s) are not events of the catalog. See the product analytics guide for the names.`,
    );
  const minPriority =
    analyticsPriorities.find(
      (priority) => priority === raw.NOTESAPP_ANALYTICS_MIN_PRIORITY,
    ) ?? defaultAnalyticsPolicy.minPriority;
  const idKey = raw.NOTESAPP_ANALYTICS_ID_KEY;
  if (
    idKey === undefined ||
    idKey.length < minAnalyticsIdKeyLength ||
    idKey.length > 512 ||
    !isSecretText(idKey)
  )
    issues.push(
      `${sources.idKey}: analytics needs a pseudonym key of ${String(minAnalyticsIdKeyLength)} to 512 characters with no space, so no account id leaves the server.`,
    );
  let host: string | null = null;
  let projectKey: string | undefined;
  if (sink === 'posthog') {
    host = readHost(raw.NOTESAPP_ANALYTICS_POSTHOG_HOST);
    if (host === null)
      issues.push(
        'NOTESAPP_ANALYTICS_POSTHOG_HOST: name the https origin of the PostHog ingest service, for example https://eu.i.posthog.com.',
      );
    projectKey = raw.NOTESAPP_ANALYTICS_POSTHOG_KEY;
    if (
      projectKey === undefined ||
      projectKey.length > 256 ||
      !isSecretText(projectKey)
    )
      issues.push(
        `${sources.projectKey}: the PostHog sink needs the project API key, up to 256 characters with no space.`,
      );
  }
  if (issues.length > 0 || idKey === undefined || !disabled.ok)
    return { ok: false, issues };
  const policy: AnalyticsPolicy = {
    minPriority,
    disabledEvents: disabled.events,
  };
  if (sink === 'log') return { ok: true, config: { sink, policy, idKey } };
  if (host === null || projectKey === undefined) return { ok: false, issues };
  return { ok: true, config: { sink, policy, idKey, host, projectKey } };
}
