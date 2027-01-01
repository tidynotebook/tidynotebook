/**
 * The settings of the optional Sentry adapter.
 *
 * This module loads no HTTP and no database module, because the adapter reads
 * it before the rest of the server, and the SDK must start before those. The
 * configuration reads it too, so a wrong value refuses the start in the same
 * words in both places.
 */
import {
  isEnvironmentName,
  isSampleRate,
  readDsn,
  SentrySettingsError,
} from '@tidynotebook/logging/sentry';
import { readAppBuild, unknownVersion } from '@tidynotebook/core';

export { SentrySettingsError };

/** The settings of the adapter, when the operator set a DSN. */
export type SentrySettings = {
  readonly dsn: string;
  readonly environment: string | null;
  readonly tracesSampleRate: number;
  readonly release: string | null;
  /** The version text that the page shows, for the `app_version` tag. */
  readonly appVersion: string;
};

/** The variables of the adapter, for the configuration reference. */
export const sentryVariables = [
  'TIDYNOTEBOOK_SENTRY_DSN',
  'TIDYNOTEBOOK_SENTRY_ENVIRONMENT',
  'TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE',
  'TIDYNOTEBOOK_SENTRY_WEB_DSN',
] as const;

/** The settings of the browser error reports, when the operator set a DSN. */
export type BrowserErrorSettings = {
  readonly dsn: string;
  readonly environment: string | null;
};

/** The share of request traces that the adapter keeps by default. */
export const defaultTracesSampleRate = 0.05;

function set(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

/**
 * Reads the adapter settings, or `null` when no DSN is set.
 *
 * Every other setting needs the DSN, so a setting without it is an error and
 * not a silent no-op.
 */
export function readSentrySettings(
  environment: Readonly<Record<string, string | undefined>>,
): SentrySettings | null {
  const dsn = environment['TIDYNOTEBOOK_SENTRY_DSN'];
  const name = environment['TIDYNOTEBOOK_SENTRY_ENVIRONMENT'];
  const rate = environment['TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE'];
  const issues: string[] = [];
  if (!set(dsn)) {
    if (set(name) && !set(environment['TIDYNOTEBOOK_SENTRY_WEB_DSN']))
      issues.push(
        'TIDYNOTEBOOK_SENTRY_ENVIRONMENT: set TIDYNOTEBOOK_SENTRY_DSN or TIDYNOTEBOOK_SENTRY_WEB_DSN too.',
      );
    if (set(rate))
      issues.push(
        'TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE: set TIDYNOTEBOOK_SENTRY_DSN too.',
      );
    if (issues.length > 0) throw new SentrySettingsError(issues);
    return null;
  }
  const parsedDsn = readDsn(dsn);
  if (parsedDsn === null) issues.push(dsnIssue('TIDYNOTEBOOK_SENTRY_DSN'));
  const environmentIssue = readEnvironmentName(name);
  if (environmentIssue !== null) issues.push(environmentIssue);
  const sampleRate = set(rate) ? Number(rate) : defaultTracesSampleRate;
  // Compose passes an unset variable as an empty value, so an empty rate is
  // the default rate.
  if (set(rate) && !isSampleRate(rate))
    issues.push(
      'TIDYNOTEBOOK_SENTRY_TRACES_SAMPLE_RATE: name a number from 0 to 1, such as 0.05.',
    );
  if (issues.length > 0 || parsedDsn === null)
    throw new SentrySettingsError(issues);
  return {
    dsn: parsedDsn,
    environment: set(name) ? name : null,
    tracesSampleRate: sampleRate,
    release: buildRelease(environment),
    appVersion: buildVersion(environment),
  };
}

function dsnIssue(variable: string): string {
  return `${variable}: name the DSN of a Sentry project, such as https://key@o1.ingest.de.sentry.io/2.`;
}

function readEnvironmentName(name: string | undefined): string | null {
  return set(name) && !isEnvironmentName(name)
    ? 'TIDYNOTEBOOK_SENTRY_ENVIRONMENT: use up to 32 lowercase letters, digits and hyphens.'
    : null;
}

/** The commit of the build, which names the release of the server events. */
function buildRelease(
  environment: Readonly<Record<string, string | undefined>>,
): string | null {
  const commit = environment['TIDYNOTEBOOK_BUILD_COMMIT'];
  return set(commit) && /^[a-f0-9]{40}$/.test(commit) ? commit : null;
}

/** The version text of the build, or `unknown` when it is not valid. */
export function buildVersion(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  return (
    readAppBuild(
      environment['TIDYNOTEBOOK_BUILD_VERSION'],
      environment['TIDYNOTEBOOK_BUILD_COMMIT'],
    )?.version ?? unknownVersion
  );
}

/**
 * Reads the settings of the browser error reports, or `null` when
 * `TIDYNOTEBOOK_SENTRY_WEB_DSN` is empty.
 *
 * The browser project has its own DSN, so the browser reports can be on
 * while the server sends nothing, and the other way around.
 */
export function readBrowserErrorSettings(
  environment: Readonly<Record<string, string | undefined>>,
): BrowserErrorSettings | null {
  const dsn = environment['TIDYNOTEBOOK_SENTRY_WEB_DSN'];
  if (!set(dsn)) return null;
  const name = environment['TIDYNOTEBOOK_SENTRY_ENVIRONMENT'];
  const parsedDsn = readDsn(dsn);
  const issues = [
    ...(parsedDsn === null ? [dsnIssue('TIDYNOTEBOOK_SENTRY_WEB_DSN')] : []),
    ...[readEnvironmentName(name)].filter((issue) => issue !== null),
  ];
  if (issues.length > 0 || parsedDsn === null)
    throw new SentrySettingsError(issues);
  return {
    dsn: parsedDsn,
    environment: set(name) ? name : null,
  };
}
