/**
 * The analytics settings of the environment.
 *
 * Analytics is off unless `NOTESAPP_ANALYTICS` names a sink. A self-hosted
 * installation that sets nothing sends no event anywhere. A sink that is
 * named but not complete stops startup, so a half configured sink never runs.
 *
 * The `posthog` sink is the sink of the hosted service. It sends only to
 * PostHog Cloud EU, and it runs only on a server that runs as the hosted
 * service (`NOTESAPP_HOSTED_PLAN_DISPLAY=true`, which needs the account
 * portal and the operator API), and only when
 * `NOTESAPP_ANALYTICS_HOSTED_ORIGIN` names the origin of this installation.
 * The two origins alone cannot turn it on, because an operator who copies
 * them sets both to the same value.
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
      readonly projectKey: string;
    };

export const analyticsOff: AnalyticsConfig = Object.freeze({ sink: 'off' });

/** A pseudonym key shorter than this can be guessed by a search. */
export const minAnalyticsIdKeyLength = 32;

export const analyticsVariables = [
  'NOTESAPP_ANALYTICS',
  'NOTESAPP_ANALYTICS_MIN_PRIORITY',
  'NOTESAPP_ANALYTICS_DISABLED_EVENTS',
  'NOTESAPP_ANALYTICS_HOSTED_ORIGIN',
  'NOTESAPP_ANALYTICS_POSTHOG_KEY',
  'NOTESAPP_ANALYTICS_ID_KEY',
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
  NOTESAPP_ANALYTICS_HOSTED_ORIGIN: { type: 'string', maxLength: 1024 },
  // A secret is checked where it is read, so no message of the schema
  // describes it.
  NOTESAPP_ANALYTICS_POSTHOG_KEY: { type: 'string' },
  NOTESAPP_ANALYTICS_ID_KEY: { type: 'string' },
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
  /** The origin of this installation, from `NOTESAPP_ORIGIN`. */
  origin: string,
  /** Whether this server runs as the hosted service. */
  hosted: boolean,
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
  let projectKey: string | undefined;
  if (sink === 'posthog') {
    if (!hosted)
      issues.push(
        'NOTESAPP_ANALYTICS: the PostHog sink belongs to the hosted service and is off on a self-hosted server. Use the log sink, or turn analytics off.',
      );
    const hostedOrigin = originOf(raw.NOTESAPP_ANALYTICS_HOSTED_ORIGIN);
    if (hostedOrigin === null || hostedOrigin !== originOf(origin))
      issues.push(
        'NOTESAPP_ANALYTICS_HOSTED_ORIGIN: the PostHog sink belongs to the hosted service. Set it to the same origin as NOTESAPP_ORIGIN to turn it on.',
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
  if (projectKey === undefined) return { ok: false, issues };
  return { ok: true, config: { sink, policy, idKey, projectKey } };
}
