/**
 * The settings of the optional Sentry adapter.
 *
 * This module imports nothing, because the adapter reads it before any other
 * module of the server loads. The configuration reads it too, so a wrong
 * value refuses the start in the same words in both places.
 */

/** The settings of the adapter, when the operator set a DSN. */
export type SentrySettings = {
  readonly dsn: string;
  readonly environment: string | null;
  readonly tracesSampleRate: number;
  readonly release: string | null;
};

/** The variables of the adapter, for the configuration reference. */
export const sentryVariables = [
  'NOTESAPP_SENTRY_DSN',
  'NOTESAPP_SENTRY_ENVIRONMENT',
  'NOTESAPP_SENTRY_TRACES_SAMPLE_RATE',
] as const;

/** The share of request traces that the adapter keeps by default. */
export const defaultTracesSampleRate = 0.05;

/** One refused setting, in the words of the configuration errors. */
export class SentrySettingsError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(issues.join('\n'));
    this.issues = issues;
    this.name = 'SentrySettingsError';
  }
}

function set(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

function readDsn(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.username !== '' &&
      url.password === '' &&
      /^\/\d+$/.test(url.pathname) &&
      url.search === '' &&
      url.hash === ''
      ? url.href
      : null;
  } catch {
    return null;
  }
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
  const dsn = environment['NOTESAPP_SENTRY_DSN'];
  const name = environment['NOTESAPP_SENTRY_ENVIRONMENT'];
  const rate = environment['NOTESAPP_SENTRY_TRACES_SAMPLE_RATE'];
  const commit = environment['NOTESAPP_BUILD_COMMIT'];
  const issues: string[] = [];
  if (!set(dsn)) {
    for (const [variable, value] of [
      ['NOTESAPP_SENTRY_ENVIRONMENT', name],
      ['NOTESAPP_SENTRY_TRACES_SAMPLE_RATE', rate],
    ] as const)
      if (set(value)) issues.push(`${variable}: set NOTESAPP_SENTRY_DSN too.`);
    if (issues.length > 0) throw new SentrySettingsError(issues);
    return null;
  }
  const parsedDsn = readDsn(dsn);
  if (parsedDsn === null)
    issues.push(
      'NOTESAPP_SENTRY_DSN: name the DSN of a Sentry project, such as https://key@o1.ingest.de.sentry.io/2.',
    );
  if (set(name) && !/^[a-z0-9][a-z0-9-]{0,31}$/.test(name))
    issues.push(
      'NOTESAPP_SENTRY_ENVIRONMENT: use up to 32 lowercase letters, digits and hyphens.',
    );
  const sampleRate = set(rate) ? Number(rate) : defaultTracesSampleRate;
  // Compose passes an unset variable as an empty value, so an empty rate is
  // the default rate.
  if (set(rate) && !/^(0(\.\d{1,4})?|1(\.0{1,4})?)$/.test(rate))
    issues.push(
      'NOTESAPP_SENTRY_TRACES_SAMPLE_RATE: name a number from 0 to 1, such as 0.05.',
    );
  if (issues.length > 0 || parsedDsn === null)
    throw new SentrySettingsError(issues);
  return {
    dsn: parsedDsn,
    environment: set(name) ? name : null,
    tracesSampleRate: sampleRate,
    release: set(commit) && /^[a-f0-9]{40}$/.test(commit) ? commit : null,
  };
}
