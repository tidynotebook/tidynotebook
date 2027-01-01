/**
 * The export of the stall records to Sentry, from the watch thread.
 *
 * It starts while the main thread holds the memory of its work, so it loads
 * the core of the SDK only: no trace, no integration and no error report.
 */
import {
  getCurrentScope,
  logger,
  metrics,
  setCurrentClient,
} from '@sentry/core';
import { ServerRuntimeClient } from '@sentry/core/server';
import { logEventCatalog, type LogRecord } from '@tidynotebook/logging';
import { noDataCollection } from '@tidynotebook/logging/sentry';
import { scrubAttributes, scrubItem, scrubTransport } from './scrub.ts';
import type { SentrySettings } from './settings.ts';
import { createDeadlineTransport, exportDeadlineMs } from './transport.ts';

/** Starts the client and gives the export of one record. */
export function startStallExport(
  settings: SentrySettings,
): (record: LogRecord) => Promise<void> {
  const client = new ServerRuntimeClient({
    dsn: settings.dsn,
    ...(settings.environment === null
      ? {}
      : { environment: settings.environment }),
    ...(settings.release === null
      ? {}
      : { release: `core@${settings.release}` }),
    dataCollection: noDataCollection,
    integrations: [],
    stackParser: () => [],
    transport: (options) =>
      scrubTransport(
        createDeadlineTransport(
          exportDeadlineMs,
          new AbortController().signal,
        )(options),
      ),
    beforeSendLog: (log) => scrubItem(log),
    beforeSendMetric: (metric) => scrubItem(metric),
  });
  setCurrentClient(client);
  client.init();
  getCurrentScope().setAttributes({ app_version: settings.appVersion });
  return async (record) => {
    const event = record['event'];
    if (event !== 'process.stalled' && event !== 'process.stall_ended') return;
    const attributes: Record<string, unknown> = {};
    for (const name of logEventCatalog[event].fields)
      attributes[name] = record[name];
    logger.error(event, scrubAttributes(attributes));
    metrics.count('process.stall', 1, {
      attributes: {
        outcome:
          event === 'process.stalled' ? 'detected' : String(record['outcome']),
      },
    });
    await client.flush(exportDeadlineMs);
  };
}
