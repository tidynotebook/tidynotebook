/**
 * The analytics settings of the environment.
 *
 * Analytics is off unless `TIDYNOTEBOOK_ANALYTICS` names a sink. A self-hosted
 * installation that sets nothing sends no event anywhere. A sink that is
 * named but not complete stops startup, so a half configured sink never runs.
 *
 * The `posthog` sink is the sink of the hosted service. It sends only to
 * PostHog Cloud EU, and it runs only when `TIDYNOTEBOOK_ANALYTICS_HOSTED=true`,
 * a setting that only the cloud deployment sets, and when
 * `TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN` is one of the origins that this
 * deployment serves. Matching origins alone cannot turn it on.
 */
import {
  analyticsPriorities,
  defaultAnalyticsPolicy,
  readDisabledEvents,
  type AnalyticsPolicy,
} from '@tidynotebook/core';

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
      readonly projectKey: string;
      /** The name that marks each event of this deployment, when set. */
      readonly environment?: string;
    };

export const analyticsOff: AnalyticsConfig = Object.freeze({ sink: 'off' });

/**
 * The name of a deployment, such as `staging`. Each event of the PostHog sink
 * holds it, so one project can keep the events of two deployments apart.
 */
const environmentPattern = /^[a-z][a-z0-9-]{0,31}$/;

/** A pseudonym key shorter than this can be guessed by a search. */
export const minAnalyticsIdKeyLength = 32;

export const analyticsVariables = [
  'TIDYNOTEBOOK_ANALYTICS',
  'TIDYNOTEBOOK_ANALYTICS_MIN_PRIORITY',
  'TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS',
  'TIDYNOTEBOOK_ANALYTICS_HOSTED',
  'TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN',
  'TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY',
  'TIDYNOTEBOOK_ANALYTICS_ID_KEY',
  'TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT',
] as const;

export type AnalyticsEnvironment = Partial<
  Record<(typeof analyticsVariables)[number], string>
>;

/** The JSON Schema members of the variables, for the config schema. */
export const analyticsSchemaProperties = {
  TIDYNOTEBOOK_ANALYTICS: { type: 'string', enum: [...analyticsSinks] },
  TIDYNOTEBOOK_ANALYTICS_MIN_PRIORITY: {
    type: 'string',
    enum: [...analyticsPriorities],
  },
  TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS: { type: 'string', maxLength: 4096 },
  TIDYNOTEBOOK_ANALYTICS_HOSTED: { type: 'string', enum: ['true', 'false'] },
  TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN: { type: 'string', maxLength: 1024 },
  // A secret is checked where it is read, so no message of the schema
  // describes it.
  TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY: { type: 'string' },
  TIDYNOTEBOOK_ANALYTICS_ID_KEY: { type: 'string' },
  TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT: { type: 'string', maxLength: 1024 },
} as const;

export type AnalyticsRead =
  | { readonly ok: true; readonly config: AnalyticsConfig }
  | { readonly ok: false; readonly issues: readonly string[] };

function originOf(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    return new URL(value).origin;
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
  /** The origins that this deployment serves, `TIDYNOTEBOOK_ORIGIN` first. */
  origins: readonly string[],
): AnalyticsRead {
  const sink = analyticsSinks.find(
    (name) => name === raw.TIDYNOTEBOOK_ANALYTICS,
  );
  if (sink === undefined || sink === 'off')
    return { ok: true, config: analyticsOff };
  const issues: string[] = [];
  const disabled = readDisabledEvents(
    raw.TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS ?? '',
  );
  if (!disabled.ok)
    issues.push(
      `TIDYNOTEBOOK_ANALYTICS_DISABLED_EVENTS: ${String(disabled.unknown.length)} name(s) are not events of the catalog. See the product analytics guide for the names.`,
    );
  const minPriority =
    analyticsPriorities.find(
      (priority) => priority === raw.TIDYNOTEBOOK_ANALYTICS_MIN_PRIORITY,
    ) ?? defaultAnalyticsPolicy.minPriority;
  const idKey = raw.TIDYNOTEBOOK_ANALYTICS_ID_KEY;
  if (
    idKey === undefined ||
    idKey.length < minAnalyticsIdKeyLength ||
    idKey.length > 512 ||
    !isSecretText(idKey)
  )
    issues.push(
      `${sources.idKey}: analytics needs a pseudonym key of ${String(minAnalyticsIdKeyLength)} to 512 characters with no space, so no account id leaves the server.`,
    );
  let projectKey: string | undefined;
  let environment = '';
  if (sink === 'posthog') {
    if (raw.TIDYNOTEBOOK_ANALYTICS_HOSTED !== 'true')
      issues.push(
        'TIDYNOTEBOOK_ANALYTICS_HOSTED: the PostHog sink belongs to the hosted service and is off on a self-hosted server. Use the log sink, or turn analytics off.',
      );
    const hostedOrigin = originOf(raw.TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN);
    if (
      hostedOrigin === null ||
      !origins.some((served) => originOf(served) === hostedOrigin)
    )
      issues.push(
        'TIDYNOTEBOOK_ANALYTICS_HOSTED_ORIGIN: the PostHog sink belongs to the hosted service. Set it to an origin that this deployment serves, such as TIDYNOTEBOOK_ORIGIN.',
      );
    projectKey = raw.TIDYNOTEBOOK_ANALYTICS_POSTHOG_KEY;
    if (
      projectKey === undefined ||
      projectKey.length > 256 ||
      !isSecretText(projectKey)
    )
      issues.push(
        `${sources.projectKey}: the PostHog sink needs the project API key, up to 256 characters with no space.`,
      );
    environment = raw.TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT ?? '';
    if (environment !== '' && !environmentPattern.test(environment))
      issues.push(
        'TIDYNOTEBOOK_ANALYTICS_ENVIRONMENT: use 1 to 32 lowercase letters, digits and hyphens that start with a letter, such as staging, or leave it empty.',
      );
  }
  if (issues.length > 0 || idKey === undefined || !disabled.ok)
    return { ok: false, issues };
  const policy: AnalyticsPolicy = {
    minPriority,
    disabledEvents: disabled.events,
  };
  if (sink === 'log') return { ok: true, config: { sink, policy, idKey } };
  if (projectKey === undefined) return { ok: false, issues };
  return {
    ok: true,
    config: {
      sink,
      policy,
      idKey,
      projectKey,
      ...(environment === '' ? {} : { environment }),
    },
  };
}
