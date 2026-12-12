/**
 * The optional Sentry adapter of the server.
 *
 * Only `instrument.ts` imports this module, and the entry point loads that
 * module only when `TIDYNOTEBOOK_SENTRY_DSN` holds a value. An installation that
 * sets no DSN never loads the SDK and sends nothing.
 */
import { setTimeout as delay } from 'node:timers/promises';
import * as Sentry from '@sentry/node';
import {
  contextAttributes,
  logEventCatalog,
  type LogRecord,
} from '@tidynotebook/logging';
import type { CheckoutWindow, PoolStats } from '@tidynotebook/storage-server';
import type { Telemetry } from '../telemetry.ts';
import type { SentrySettings } from './settings.ts';
import { admitError } from './error-budget.ts';
import {
  scrubAttributes,
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  scrubSpanName,
} from './scrub.ts';
import {
  containerSaturation,
  createRequestWindow,
  processCgroup,
  type CpuReading,
} from './windows.ts';

/** How often the adapter sends the pool counts and the request window. */
const poolInterval = 60_000;

/** The fewest API requests in one window that send its ratio and percentile. */
const minimumWindowRequests = 20;

const apiRequests = createRequestWindow(minimumWindowRequests);

/**
 * The paths whose request trace is never kept: the probes, the sync poll and
 * stream, the session read, the event intake and the static files. Each
 * comes often and alone, so its trace costs span quota and shows nothing
 * that its request metric does not show.
 */
const untracedPaths: readonly RegExp[] = [
  /^\/(api\/)?(health|ready)(\/|$)/,
  /^\/api\/workspaces\/[^/]+\/sync\/changes\/?$/,
  /^\/api\/sync\/(notices|protocol)\/?$/,
  /^\/api\/auth\/get-session\/?$/,
  /^\/api\/ingest\/?$/,
  /^\/assets\//,
  /^\/[^/]+\.[A-Za-z0-9]+$/,
];

/** Whether the trace of a request to `path` is never kept. */
export function isUntracedPath(path: string): boolean {
  return untracedPaths.some((pattern) => pattern.test(path));
}

/** The longest time that one export to Sentry may take. */
const exportDeadlineMs = 5_000;

/** The time that the stop gives the pending exports before it drops them. */
const closeDeadlineMs = 2_000;

type SamplingContext = {
  readonly name: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly normalizedRequest?: { readonly url?: string };
  readonly parentSampled?: boolean;
  readonly parentSampleRate?: number;
};

/** The path of the request that a root span starts for, if it has one. */
function sampledPath(context: SamplingContext): string {
  const candidates = [
    context.normalizedRequest?.url,
    context.attributes['url.path'],
    context.attributes['http.target'],
    context.attributes['url.full'],
    context.name.split(' ')[1],
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || candidate === '') continue;
    try {
      return new URL(candidate, 'http://localhost').pathname;
    } catch {
      continue;
    }
  }
  return '';
}

/**
 * The sampling of request traces.
 *
 * A streamed request span is named by its method alone when it starts, so
 * the filter reads the path of the request. Every caller is outside this
 * installation, so neither the decision nor the random value of an incoming
 * trace header counts: a rate that the sampler answers is compared with the
 * random value of the incoming trace, so the sampler decides itself.
 */
export function createTracesSampler(
  rate: number,
  random: () => number = Math.random,
): (context: SamplingContext) => boolean {
  return (context) => !isUntracedPath(sampledPath(context)) && random() < rate;
}

type TransportFactory = NonNullable<Sentry.NodeOptions['transport']>;
type Transport = ReturnType<TransportFactory>;

// Exports to Sentry that have not ended. The stop cancels them after its
// deadline, so a stalled endpoint never holds the process open.
const pendingExports = new AbortController();

/** The pause before the second attempt of an export that failed. */
const retryPauseMs = 500;

// The SDK handles these answers itself: 413 counts the items as lost, and 429
// holds the category until the time in its headers.
const answeredBySdk = new Set([413, 429]);

function isTransient(status: number): boolean {
  return status === 408 || status >= 500;
}

/**
 * A transport whose every export ends at its deadline or at the stop.
 *
 * The SDK takes every HTTP answer as a delivery, so an answer such as 502
 * from the ingest lost a whole batch of logs with no retry and no client
 * report. A failed connection or a transient answer gets one more attempt
 * within the same deadline. An answer that still refuses the export throws,
 * so the SDK sends the lost items in its next client report.
 */
export function createDeadlineTransport(
  deadlineMs: number,
  stop: AbortSignal,
  pauseMs: number = retryPauseMs,
): TransportFactory {
  return (options) =>
    Sentry.createTransport(options, async (request) =>
      Sentry.suppressTracing(async () => {
        const signal = AbortSignal.any([stop, AbortSignal.timeout(deadlineMs)]);
        const post = async (): Promise<Response> => {
          const response = await fetch(options.url, {
            method: 'POST',
            body: request.body,
            signal,
          });
          await response.body?.cancel();
          return response;
        };
        let response = await post().catch((error: unknown) => {
          if (signal.aborted) throw error;
          return null;
        });
        if (response === null || isTransient(response.status)) {
          await delay(pauseMs, undefined, { signal });
          response = await post();
        }
        if (
          (response.status < 200 || response.status >= 300) &&
          !answeredBySdk.has(response.status)
        )
          throw new Error(
            `Sentry refused the export: ${String(response.status)}`,
          );
        return {
          statusCode: response.status,
          headers: {
            'x-sentry-rate-limits': response.headers.get(
              'x-sentry-rate-limits',
            ),
            'retry-after': response.headers.get('retry-after'),
          },
        };
      }),
    );
}

/**
 * The transport, with the trace name of each envelope header scrubbed.
 *
 * The header repeats the name of the trace for dynamic sampling, outside
 * every item that the callbacks below see.
 */
function scrubbingTransport(transport: Transport): Transport {
  return {
    send: (envelope) => {
      const trace = envelope[0].trace;
      if (
        typeof trace === 'object' &&
        trace !== null &&
        'transaction' in trace &&
        typeof trace.transaction === 'string'
      )
        trace.transaction = scrubSpanName(trace.transaction);
      return transport.send(envelope);
    },
    flush: (timeout) => transport.flush(timeout),
  };
}

function statusClass(status: unknown): string {
  return typeof status === 'number'
    ? `${String(Math.floor(status / 100))}xx`
    : 'unknown';
}

function isLogEvent(name: unknown): name is keyof typeof logEventCatalog {
  return typeof name === 'string' && name in logEventCatalog;
}

/**
 * Sends one record to Sentry logs and its metric, if it has one.
 *
 * A successful request record stays on stdout, because the request span
 * already holds it. Its duration still becomes one metric, which counts
 * every request, also when its trace is not kept.
 */
function forward(record: LogRecord): void {
  const event = record['event'];
  if (!isLogEvent(event)) return;
  const fields: Record<string, unknown> = {};
  for (const name of logEventCatalog[event].fields)
    if (name in record) fields[name] = record[name];
  const attributes = scrubAttributes({
    ...contextAttributes(record),
    ...fields,
  });
  const group = record['routeGroup'];
  const routeGroup = typeof group === 'string' ? group : 'unmatched';
  switch (event) {
    case 'http.request.completed': {
      const status = record['statusCode'];
      const duration = record['durationMs'];
      if (
        typeof status === 'number' &&
        typeof duration === 'number' &&
        (routeGroup === 'api_read' || routeGroup === 'api_write')
      )
        apiRequests.add(status, duration);
      if (typeof duration === 'number')
        Sentry.metrics.distribution('http.request.duration', duration, {
          unit: 'millisecond',
          attributes: {
            'route.group': routeGroup,
            'http.status_class': statusClass(status),
          },
        });
      if (
        typeof status === 'number' &&
        status < 500 &&
        (typeof duration !== 'number' || duration < 1000)
      )
        return;
      break;
    }
    case 'database.query_failed':
      Sentry.metrics.count('db.query.fault', 1, {
        attributes: {
          pool: String(record['pool']),
          kind: String(record['kind']),
          verb: String(record['verb']),
        },
      });
      break;
    case 'database.checkout_failed':
      Sentry.metrics.count('db.checkout.failure', 1, {
        attributes: {
          pool: String(record['pool']),
          cause: String(record['cause']),
        },
      });
      break;
    case 'maintenance.completed': {
      const duration = record['durationMs'];
      if (typeof duration === 'number')
        Sentry.metrics.distribution('job.duration', duration, {
          unit: 'millisecond',
          attributes: { job: String(record['job']) },
        });
      break;
    }
    case 'maintenance.failed':
      Sentry.metrics.count('job.failure', 1, {
        attributes: { job: String(record['job']) },
      });
      break;
    default:
      break;
  }
  const level = logEventCatalog[event].level;
  if (level === 'debug') return;
  if (level === 'error') Sentry.logger.error(event, attributes);
  else if (level === 'warn') Sentry.logger.warn(event, attributes);
  else Sentry.logger.info(event, attributes);
}

// One gauge set for each pool and interval, not one metric for each checkout,
// so a busy pool costs the same quota as an idle one.
function sendCheckoutWindows(windows: readonly CheckoutWindow[]): void {
  for (const window of windows) {
    if (window.checkouts === 0) continue;
    const attributes = { pool: window.name };
    Sentry.metrics.gauge('db.checkout.wait_max', window.waitMaxMs, {
      unit: 'millisecond',
      attributes,
    });
    Sentry.metrics.gauge(
      'db.checkout.wait_mean',
      window.waitTotalMs / window.checkouts,
      { unit: 'millisecond', attributes },
    );
    Sentry.metrics.gauge(
      'db.checkout.queued_ratio',
      window.queued / window.checkouts,
      { unit: 'ratio', attributes },
    );
  }
}

function sendApiWindow(): void {
  const window = apiRequests.take();
  if (window === null) return;
  Sentry.metrics.gauge('http.request.failure_ratio', window.failureRatio, {
    unit: 'ratio',
  });
  Sentry.metrics.gauge('http.request.duration_p95', window.durationP95Ms, {
    unit: 'millisecond',
  });
}

let lastCpu: CpuReading | null = null;

async function sendSaturation(): Promise<void> {
  const { reading, ratio } = await containerSaturation(
    processCgroup,
    lastCpu,
    Date.now(),
  );
  lastCpu = reading;
  if (ratio !== null)
    Sentry.metrics.gauge('container.saturation', ratio, { unit: 'ratio' });
}

function sendPoolCounts(pools: readonly PoolStats[]): void {
  for (const pool of pools) {
    const attributes = { pool: pool.name };
    Sentry.metrics.gauge('db.pool.in_use', pool.total - pool.idle, {
      attributes,
    });
    Sentry.metrics.gauge('db.pool.idle', pool.idle, { attributes });
    Sentry.metrics.gauge('db.pool.waiting', pool.waiting, { attributes });
    Sentry.metrics.gauge('db.pool.max', pool.max, { attributes });
  }
}

/**
 * Removes a header from the request copy that the SDK takes when the request
 * starts, before any hook of the server runs.
 */
export function forgetCapturedRequestHeader(name: string): void {
  const scope = Sentry.getIsolationScope();
  const { normalizedRequest } = scope.getScopeData().sdkProcessingMetadata;
  const headers = normalizedRequest?.headers;
  if (headers === undefined || !Object.hasOwn(headers, name)) return;
  const kept = Object.fromEntries(
    Object.entries(headers).filter(([key]) => key !== name),
  );
  scope.setSDKProcessingMetadata({
    normalizedRequest: { ...normalizedRequest, headers: kept },
  });
}

const adapter: Telemetry = {
  reportFault: (error, context, request) => {
    Sentry.captureException(error, {
      tags: {
        ...contextAttributes(context),
        ...(request === undefined
          ? {}
          : {
              'http.route': request.route,
              'http.request.method': request.method,
            }),
      },
      ...(context.accountId === undefined
        ? {}
        : { user: { id: context.accountId } }),
    });
  },
  checkIn: (job, status, runId) => {
    if (status === 'in_progress')
      return Sentry.captureCheckIn({ monitorSlug: job, status });
    if (runId === undefined) return undefined;
    return Sentry.captureCheckIn({
      monitorSlug: job,
      status,
      checkInId: runId,
    });
  },
  count: (name, value, attributes) => {
    Sentry.metrics.count(name, value, { attributes });
  },
  gauge: (name, value, attributes) => {
    Sentry.metrics.gauge(name, value, { attributes });
  },
  distribution: (name, value, unit, attributes) => {
    Sentry.metrics.distribution(name, value, {
      ...(unit === 'none' ? {} : { unit }),
      attributes,
    });
  },
  forgetRequestHeader: forgetCapturedRequestHeader,
  // The SDK applies its limit to the event processing and to the flush
  // apart, so one deadline covers the whole stop.
  close: async () => {
    clearInterval(poolTimer);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Sentry.close(closeDeadlineMs).catch(() => false),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, closeDeadlineMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      pendingExports.abort();
    }
  },
};

let poolTimer: ReturnType<typeof setInterval> | undefined;

/**
 * Starts the SDK, the record export and the pool counts.
 *
 * The modules that load the database driver load after the SDK starts, so
 * that the SDK can trace each query.
 */
export async function startSentry(
  settings: SentrySettings,
  transport?: Sentry.NodeOptions['transport'],
): Promise<void> {
  Sentry.init({
    transport: (options) =>
      scrubbingTransport(
        (
          transport ??
          createDeadlineTransport(exportDeadlineMs, pendingExports.signal)
        )(options),
      ),
    dsn: settings.dsn,
    ...(settings.environment === null
      ? {}
      : { environment: settings.environment }),
    ...(settings.release === null
      ? {}
      : { release: `core@${settings.release}` }),
    // Every default of the SDK collects data that can hold note text or a
    // credential, such as a body, a tool argument or a stack variable. Each
    // category is off, and the scrubbing below is the second layer.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    tracesSampler: createTracesSampler(settings.tracesSampleRate),
    // The Fastify integration captures a handler error before the error
    // handler of the server classifies it, so a handled client error such as
    // a missing note would arrive as a fault. The server reports its own
    // faults, and the integration keeps only its request spans.
    integrations: (defaults) => [
      ...defaults.filter(
        (integration) =>
          integration.name !== 'Console' && integration.name !== 'Fastify',
      ),
      Sentry.fastifyIntegration({ shouldHandleError: () => false }),
    ],
    // The server faults and the browser reports share one budget of the
    // installation (`error-budget.ts`), so the replicas do not multiply it.
    beforeSend: async (event) => {
      const refusal = await admitError(Date.now());
      if (refusal === null) return scrubEvent(event);
      Sentry.metrics.count('telemetry.error_dropped', 1, {
        attributes: { reason: refusal },
      });
      return null;
    },
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    beforeSendSpan: (span) => scrubSpan(span),
    beforeSendLog: (log) => ({
      ...log,
      ...(log.attributes === undefined
        ? {}
        : { attributes: scrubAttributes(log.attributes) }),
    }),
    beforeSendMetric: (metric) => ({
      ...metric,
      ...(metric.attributes === undefined
        ? {}
        : { attributes: scrubAttributes(metric.attributes) }),
    }),
  });
  const [
    { setTelemetry },
    { observeRecords },
    { poolStats, takeCheckoutWindows },
  ] = await Promise.all([
    import('../telemetry.ts'),
    import('../logging.ts'),
    import('@tidynotebook/storage-server'),
  ]);
  setTelemetry(adapter);
  observeRecords(forward);
  poolTimer = setInterval(() => {
    sendPoolCounts(poolStats());
    sendCheckoutWindows(takeCheckoutWindows());
    sendApiWindow();
    void sendSaturation();
  }, poolInterval);
  poolTimer.unref();
}
