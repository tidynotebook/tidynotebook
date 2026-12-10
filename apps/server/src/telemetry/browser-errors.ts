/**
 * The browser error reports of the web application (record 0263).
 *
 * The browser sends each report in an `errors` batch to the first-party
 * ingest, and this module sends it on to the browser project of Sentry. So
 * the browser never connects to Sentry, the network address of the person
 * never reaches it, and the content policy of the shell keeps
 * `connect-src 'self'`.
 *
 * The browser is not trusted. A report keeps only the fields of the server
 * scrubbing, loses every error message, and gets the account, the release
 * and the environment from this server. The user agent comes from the
 * request, so that Sentry can name the browser and its legacy browser and
 * web crawler filters apply.
 *
 * The limits below hold for every replica in the shared counter, because a
 * key rate limit of Sentry needs a paid plan and the Developer plan holds
 * 5,000 errors a month for every project of the organization.
 */
import type { AttemptCounter } from '../plugins/attempt-store.ts';
import { telemetry } from '../telemetry.ts';
import { scrubEvent, scrubSpanName, type ScrubbableEvent } from './scrub.ts';
import type { BrowserErrorSettings } from './settings.ts';

/**
 * The reports that leave for Sentry in each window.
 *
 * 60 a day is at most 1,800 in a month of 30 days, so the server and the
 * browser together stay under the monthly quota also when a fault never
 * stops. 10 an hour keeps room for a second fault later in the same day,
 * and 10 an account a day stops one browser in a loop from using the day.
 */
export const browserErrorLimits = {
  hour: 10,
  day: 60,
  accountDay: 10,
} as const;

const hourMs = 3_600_000;
const dayMs = 86_400_000;

/** The longest time that one send to Sentry may take. */
const sendDeadlineMs = 5_000;

/** The longest user agent that a report keeps. */
const maxUserAgentLength = 256;

/** One report of the browser, as the ingest took it. */
export type BrowserErrorReport = {
  readonly accountId: string;
  /** The id of the ingest item, a UUID. */
  readonly id: string;
  readonly event: unknown;
  readonly userAgent: string | undefined;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

/** The path of the page of a report, if it is a template. */
function pageRoute(event: Record<string, unknown>): string | undefined {
  const url = record(event['request'])?.['url'];
  if (typeof url !== 'string') return undefined;
  let path: string;
  try {
    path = new URL(url, 'http://localhost').pathname;
  } catch {
    return undefined;
  }
  const route = scrubSpanName(path);
  return route.startsWith('/') ? route : undefined;
}

/**
 * One report of the browser, reduced to the kept fields, with the account,
 * the release and the environment of this server.
 */
export function browserErrorEvent(
  report: BrowserErrorReport,
  settings: BrowserErrorSettings,
): Record<string, unknown> | null {
  const raw = record(report.event);
  if (raw === null) return null;
  const exception = record(raw['exception']);
  if (!Array.isArray(exception?.['values'])) return null;
  const route = pageRoute(raw);
  const event: ScrubbableEvent & Record<string, unknown> = {
    ...raw,
    event_id: report.id.replaceAll('-', ''),
    platform: 'javascript',
    level: 'error',
    tags: route === undefined ? {} : { 'http.route': route },
    request: {},
    user: { id: report.accountId },
    contexts: {},
  };
  delete event['environment'];
  delete event['release'];
  delete event['dist'];
  const scrubbed: Record<string, unknown> = scrubEvent(event);
  if (route === undefined) delete scrubbed['request'];
  const userAgent = report.userAgent?.slice(0, maxUserAgentLength);
  if (userAgent !== undefined && userAgent !== '')
    scrubbed['request'] = {
      ...record(scrubbed['request']),
      headers: { 'User-Agent': userAgent },
    };
  return {
    ...scrubbed,
    ...(settings.environment === null
      ? {}
      : { environment: settings.environment }),
    ...(settings.release === null
      ? {}
      : { release: `core@${settings.release}` }),
  };
}

/** The address and the auth header of the envelope endpoint of one DSN. */
export function envelopeTarget(dsn: string): {
  readonly url: string;
  readonly auth: string;
} {
  const parsed = new URL(dsn);
  const project = parsed.pathname.slice(1);
  return {
    url: `${parsed.origin}/api/${project}/envelope/`,
    auth: `Sentry sentry_version=7, sentry_key=${parsed.username}, sentry_client=notesapp-ingest/1`,
  };
}

/** One event as the body of a Sentry envelope. */
export function eventEnvelope(
  dsn: string,
  event: Record<string, unknown>,
  now: number,
): string {
  const header = {
    event_id: event['event_id'],
    sent_at: new Date(now).toISOString(),
    dsn,
  };
  return [
    JSON.stringify(header),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n');
}

export type BrowserErrorSinkOptions = {
  readonly settings: BrowserErrorSettings;
  /** The counter that every replica shares. */
  readonly attempts: AttemptCounter;
  readonly send?: typeof fetch;
  readonly now?: () => number;
};

export type BrowserErrorSink = {
  /** Sends one report within the limits. It never rejects. */
  readonly accept: (report: BrowserErrorReport) => Promise<void>;
};

function dropped(reason: string): void {
  telemetry().count('telemetry.browser_error_dropped', 1, { reason });
}

/**
 * The sink of the browser reports. A send does not hold the answer of the
 * ingest, and a 429 of Sentry stops each send of this process for the time
 * that its `Retry-After` names.
 */
export function createBrowserErrorSink(
  options: BrowserErrorSinkOptions,
): BrowserErrorSink {
  const send = options.send ?? fetch;
  const now = options.now ?? Date.now;
  const target = envelopeTarget(options.settings.dsn);
  let pausedUntil = 0;

  async function forward(event: Record<string, unknown>): Promise<void> {
    try {
      const response = await send(target.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-sentry-envelope',
          'x-sentry-auth': target.auth,
        },
        body: eventEnvelope(options.settings.dsn, event, now()),
        signal: AbortSignal.timeout(sendDeadlineMs),
      });
      await response.body?.cancel();
      if (response.status === 429) {
        const seconds = Number(response.headers.get('retry-after'));
        pausedUntil =
          now() +
          (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
        dropped('sentry_rate_limit');
      } else if (!response.ok) dropped('sentry_refused');
    } catch {
      dropped('sentry_unreachable');
    }
  }

  return {
    accept: async (report) => {
      const event = browserErrorEvent(report, options.settings);
      if (event === null) {
        dropped('invalid');
        return;
      }
      const time = now();
      if (time < pausedUntil) {
        dropped('sentry_rate_limit');
        return;
      }
      const daily = await options.attempts.admit(
        [
          { key: 'browser-errors:day', max: browserErrorLimits.day },
          {
            key: `browser-errors-account:${report.accountId}`,
            max: browserErrorLimits.accountDay,
          },
        ],
        dayMs,
        time,
      );
      if (!daily.admitted) {
        dropped('daily_limit');
        return;
      }
      const hourly = await options.attempts.admit(
        [{ key: 'browser-errors:hour', max: browserErrorLimits.hour }],
        hourMs,
        time,
      );
      if (!hourly.admitted) {
        dropped('hourly_limit');
        return;
      }
      void forward(event);
    },
  };
}
