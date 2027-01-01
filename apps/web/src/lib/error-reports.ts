/**
 * The browser error reporter, which loads after the first paint only when the
 * server says that the reports are on.
 *
 * It uses the Sentry browser client with an explicit list of integrations:
 * the global error handlers, the causes of an error, the drop of a repeat,
 * and the filters below. There is no tracing, no session replay, no
 * session, no breadcrumb and no user feedback, so each report is one error
 * event and nothing else uses the quota.
 *
 * A report goes to the first-party ingest of this server, never to Sentry,
 * through the transport that product analytics uses. The server keeps a
 * closed list of fields, adds the account, checks the build that the page
 * names, and applies the daily limits. This module drops the message and the context of each error
 * before it leaves, so the two layers do not depend on each other.
 */
import {
  createIngestTransport,
  flushWhenHidden,
  getSetupStatus,
} from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import {
  BrowserClient,
  captureException,
  dedupeIntegration,
  defaultStackParser,
  eventFiltersIntegration,
  globalHandlersIntegration,
  linkedErrorsIntegration,
  setCurrentClient,
  type BrowserOptions,
  type ErrorEvent,
} from '@sentry/browser';
import { takeErrorBuffer, dropErrorBuffer } from './error-reports-start.ts';
import { pageBuild } from './page-build.ts';

/** The marker that replaces an error message, as on the server. */
const removedMessage = '[removed]';

/** The reports of one error that one page sends. */
const perIssueLimit = 3;

/** The reports that one page sends. */
const perPageLimit = 10;

/**
 * Errors that hold no fault of the application. Each one has a reason, and
 * a new entry needs one too: a real fault is repaired, not hidden.
 */
export const ignoredErrors: readonly (string | RegExp)[] = [
  // The browser reports a layout loop that it already resolved itself.
  'ResizeObserver loop limit exceeded',
  'ResizeObserver loop completed with undelivered notifications',
  // A request that a navigation or a closed page stopped.
  /^AbortError\b/,
];

/** Frames of browser extensions, which run in the page but are not ours. */
export const deniedUrls: readonly RegExp[] = [
  /^(?:chrome|moz|safari|safari-web)-extension:\/\//,
  /^webkit-masked-url:\/\//,
];

// A path segment that holds no value: a word of lowercase letters. Each other
// segment can be an id or a token, so it becomes a parameter.
const wordSegment = /^[a-z]+(?:[-_.][a-z]+)*$/;

/** The path of a page with each value segment replaced, and no query. */
export function routeTemplate(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) =>
      segment === '' || wordSegment.test(segment) ? segment : ':id',
    )
    .join('/');
}

/** The key that tells one error apart from another for the page limit. */
function issueKey(event: ErrorEvent): string {
  const value = event.exception?.values?.at(-1);
  const frame = value?.stacktrace?.frames?.at(-1);
  return [
    value?.type ?? '',
    frame?.filename ?? '',
    String(frame?.lineno ?? ''),
    String(frame?.colno ?? ''),
  ].join(':');
}

/** One event, reduced to what the report needs, with no message. */
export function scrubReport(
  event: ErrorEvent,
  pathname: string,
  build: ReturnType<typeof pageBuild>,
): ErrorEvent {
  return {
    ...(build.commit ? { release: `core@${build.commit}` } : {}),
    ...(build.version ? { tags: { app_version: build.version } } : {}),
    ...(event.event_id === undefined ? {} : { event_id: event.event_id }),
    ...(event.timestamp === undefined ? {} : { timestamp: event.timestamp }),
    ...(event.sdk === undefined ? {} : { sdk: event.sdk }),
    type: undefined,
    request: { url: routeTemplate(pathname) },
    exception: {
      values: (event.exception?.values ?? []).map((value) => ({
        ...(value.type === undefined ? {} : { type: value.type }),
        ...(value.value === undefined ? {} : { value: removedMessage }),
        ...(value.mechanism === undefined
          ? {}
          : {
              mechanism: {
                type: value.mechanism.type,
                ...(value.mechanism.handled === undefined
                  ? {}
                  : { handled: value.mechanism.handled }),
              },
            }),
        ...(value.stacktrace === undefined
          ? {}
          : { stacktrace: value.stacktrace }),
      })),
    },
  };
}

/** Counts the reports of one page and refuses those over the limits. */
export function createPageLimit(): (event: ErrorEvent) => boolean {
  const counts = new Map<string, number>();
  let total = 0;
  return (event) => {
    const key = issueKey(event);
    const count = counts.get(key) ?? 0;
    if (total >= perPageLimit || count >= perIssueLimit) return false;
    counts.set(key, count + 1);
    total += 1;
    return true;
  };
}

type Transport = ReturnType<NonNullable<BrowserOptions['transport']>>;

type QueuedReport = {
  readonly id: string;
  readonly event: Readonly<Record<string, unknown>>;
};

function isEventPayload(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return (
    typeof value === 'object' && value !== null && !ArrayBuffer.isView(value)
  );
}

/** A Sentry transport that pushes each error event into the ingest. */
function ingestTransport(): Transport {
  const ingest = createIngestTransport<QueuedReport>({
    toBatch: (events) => ({ kind: 'errors', events: [...events] }),
    maxItems: 10,
    maxQueue: perPageLimit,
    flushIntervalMs: 2_000,
  });
  flushWhenHidden(ingest, document);
  return {
    send: (envelope) => {
      for (const [header, payload] of envelope[1])
        if (header.type === 'event' && isEventPayload(payload))
          ingest.push({ id: generateUUID(), event: payload });
      return Promise.resolve({});
    },
    flush: async () => {
      await ingest.flush();
      return true;
    },
  };
}

/** Starts the reporter when the server takes the reports. */
export async function startErrorReports(): Promise<void> {
  const { data } = await getSetupStatus();
  if (data?.errorReports !== true) {
    dropErrorBuffer();
    return;
  }
  const transport = ingestTransport();
  const withinPageLimit = createPageLimit();
  const client = new BrowserClient({
    // The client sends only when it has a DSN. The transport ignores the
    // address, and the server sends each report to its own DSN.
    dsn: `https://browser@${location.hostname}/1`,
    transport: () => transport,
    stackParser: defaultStackParser,
    integrations: [
      eventFiltersIntegration(),
      dedupeIntegration(),
      globalHandlersIntegration(),
      linkedErrorsIntegration(),
    ],
    // Every distinct error counts, so no share is sampled out. The page
    // limit here and the daily limits of the server bound the volume.
    sampleRate: 1,
    maxBreadcrumbs: 0,
    sendClientReports: false,
    enhanceFetchErrorMessages: false,
    ignoreErrors: [...ignoredErrors],
    denyUrls: [...deniedUrls],
    allowUrls: [location.origin],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    beforeSend: (event) =>
      withinPageLimit(event)
        ? scrubReport(event, location.pathname, pageBuild())
        : null,
  });
  setCurrentClient(client);
  client.init();
  for (const error of takeErrorBuffer((error) => captureException(error)))
    captureException(error);
}
