/** The checks of the Sentry settings that every service shares. */

/** One refused setting, in the words of the configuration errors. */
export class SentrySettingsError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(issues.join('\n'));
    this.issues = issues;
    this.name = 'SentrySettingsError';
  }
}

/** The normal form of the DSN of a project, or `null` for any other text. */
export function readDsn(value: string): string | null {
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

/** Whether a text can name an environment of Sentry. */
export function isEnvironmentName(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(name);
}

/** Whether a text is a number from 0 to 1. */
export function isSampleRate(rate: string): boolean {
  return /^(0(\.\d{1,4})?|1(\.0{1,4})?)$/.test(rate);
}
