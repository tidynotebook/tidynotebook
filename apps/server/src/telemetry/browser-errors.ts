/**
 * The browser error reports of the web application.
 *
 * The browser sends each report in an `errors` batch to the first-party
 * ingest, and this module sends it on to the browser project of Sentry. So
 * the browser never connects to Sentry, the network address of the person
 * never reaches it, and the content policy of the shell keeps
 * `connect-src 'self'`.
 *
 * The browser is not trusted. A report keeps only the fields of the server
 * scrubbing, loses every error message, and gets the account and the
 * environment from this server. The user agent comes from the request, so
 * that Sentry can name the browser and its legacy browser and web crawler
 * filters apply.
 *
 * The release and the version come from the page, because an open page can be
 * older than this server. The server checks their form. A report with a wrong
 * or a missing one gets no release and the version `unknown`, and never the
 * release of this server.
 *
 * Each report counts against the one error budget of the installation
 * (`error-budget.ts`), with the server faults, because a key rate limit of
 * Sentry needs a paid plan.
 */
import {
  developmentVersion,
  readAppBuild,
  unknownVersion,
  type AppBuild,
} from '@tidynotebook/core';
import type { ScrubbableEvent } from '@tidynotebook/logging/sentry';
import { telemetry } from '../telemetry.ts';
import { scriptName, type DebugIds } from './debug-ids.ts';
import { admitError, type ErrorRefusal } from './error-budget.ts';
import { scrubEvent, scrubSpanName } from './scrub.ts';
import type { BrowserErrorSettings } from './settings.ts';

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

const releasePrefix = 'core@';

/** The build of the page that made a report, or `null` when it is not valid. */
function pageBuild(event: Record<string, unknown>): AppBuild | null {
  const release = event['release'];
  const version = record(event['tags'])?.['app_version'];
  if (release === undefined)
    return version === developmentVersion ? readAppBuild(version, null) : null;
  if (typeof release !== 'string' || !release.startsWith(releasePrefix))
    return null;
  const build = readAppBuild(version, release.slice(releasePrefix.length));
  return build?.commit == null ? null : build;
}

/**
 * The debug images of the frames of a scrubbed event: one for each script of
 * this build that a frame names. A frame of another path or of an unknown
 * script gets none. The name of a script holds a hash of its content, so a
 * script of an older page that has the name of one of this build is the same
 * script.
 */
function debugImages(
  event: Record<string, unknown>,
  debugIds: DebugIds,
): { type: 'sourcemap'; code_file: string; debug_id: string }[] {
  const images = new Map<string, string>();
  const values = record(event['exception'])?.['values'];
  for (const value of Array.isArray(values) ? values : []) {
    const frames = record(record(value)?.['stacktrace'])?.['frames'];
    for (const frame of Array.isArray(frames) ? frames : []) {
      const filename = record(frame)?.['filename'];
      if (typeof filename !== 'string' || images.has(filename)) continue;
      let path: string;
      try {
        path = new URL(filename).pathname;
      } catch {
        continue;
      }
      const name = path.startsWith('/assets/') ? path.slice(8) : '';
      const id = scriptName.test(name) ? debugIds.get(name) : undefined;
      if (id !== undefined) images.set(filename, id);
    }
  }
  return [...images].map(([code_file, debug_id]) => ({
    type: 'sourcemap',
    code_file,
    debug_id,
  }));
}

/**
 * One report of the browser, reduced to the kept fields, with the account
 * and the environment of this server and the checked build of the page. The
 * debug images come from the build of this server, never from the browser.
 */
export function browserErrorEvent(
  report: BrowserErrorReport,
  settings: BrowserErrorSettings,
  debugIds: DebugIds = new Map(),
): Record<string, unknown> | null {
  const raw = record(report.event);
  if (raw === null) return null;
  const exception = record(raw['exception']);
  if (!Array.isArray(exception?.['values'])) return null;
  const route = pageRoute(raw);
  const build = pageBuild(raw);
  const event: ScrubbableEvent & Record<string, unknown> = {
    ...raw,
    event_id: report.id.replaceAll('-', ''),
    platform: 'javascript',
    level: 'error',
    tags: {
      app_version: build?.version ?? unknownVersion,
      ...(route === undefined ? {} : { 'http.route': route }),
    },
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
  const images = debugImages(scrubbed, debugIds);
  return {
    ...scrubbed,
    ...(images.length === 0 ? {} : { debug_meta: { images } }),
    ...(settings.environment === null
      ? {}
      : { environment: settings.environment }),
    ...(build === null || build.commit === null
      ? {}
      : { release: `${releasePrefix}${build.commit}` }),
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
    auth: `Sentry sentry_version=7, sentry_key=${parsed.username}, sentry_client=tidynotebook-ingest/1`,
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
  /** The debug IDs of the scripts that this server serves. */
  readonly debugIds?: DebugIds;
  /** Admits one report against the error budget of the installation. */
  readonly admit?: (now: number, accountId: string) => Promise<ErrorRefusal>;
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
  const admit = options.admit ?? admitError;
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
      const event = browserErrorEvent(
        report,
        options.settings,
        options.debugIds,
      );
      if (event === null) {
        dropped('invalid');
        return;
      }
      const time = now();
      if (time < pausedUntil) {
        dropped('sentry_rate_limit');
        return;
      }
      const refusal = await admit(time, report.accountId);
      if (refusal !== null) {
        dropped(refusal);
        return;
      }
      void forward(event);
    },
  };
}
