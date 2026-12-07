/**
 * The optional Sentry adapter of the server.
 *
 * Only `instrument.ts` imports this module, and the entry point loads that
 * module only when `NOTESAPP_SENTRY_DSN` holds a value. An installation that
 * sets no DSN never loads the SDK and sends nothing.
 */
import * as Sentry from '@sentry/node';
import {
  contextAttributes,
  logEventCatalog,
  type LogRecord,
} from '@notesapp/logging';
import type { CheckoutWindow, PoolStats } from '@notesapp/storage-server';
import type { Telemetry } from '../telemetry.ts';
import type { SentrySettings } from './settings.ts';
import { scrubAttributes, scrubBreadcrumb, scrubEvent } from './scrub.ts';

/** How often the adapter sends the pool counts. */
const poolInterval = 60_000;

/** A path whose request trace is never kept. */
const untracedPath = /^\/(api\/health|api\/ready|health\/)/;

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
  const routeGroup = String(record['routeGroup'] ?? 'unmatched');
  switch (event) {
    case 'http.request.completed': {
      const status = record['statusCode'];
      const duration = record['durationMs'];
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

const adapter: Telemetry = {
  reportFault: (error, context) => {
    Sentry.captureException(error, {
      tags: contextAttributes(context),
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
};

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
    ...(transport === undefined ? {} : { transport }),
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
    tracesSampler: ({ name, inheritOrSampleWith }) => {
      const path = name.split(' ')[1] ?? '';
      if (untracedPath.test(path)) return 0;
      return inheritOrSampleWith(settings.tracesSampleRate);
    },
    integrations: (defaults) =>
      defaults.filter((integration) => integration.name !== 'Console'),
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    beforeSendSpan: (span) => ({
      ...span,
      attributes: scrubAttributes(span.attributes),
    }),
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
    import('@notesapp/storage-server'),
  ]);
  setTelemetry(adapter);
  observeRecords(forward);
  setInterval(() => {
    sendPoolCounts(poolStats());
    sendCheckoutWindows(takeCheckoutWindows());
  }, poolInterval).unref();
}
