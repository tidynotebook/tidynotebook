/** The transport of every export to Sentry. */
import { setTimeout as delay } from 'node:timers/promises';
import { createTransport, suppressTracing } from '@sentry/core';
import type { ServerRuntimeClientOptions } from '@sentry/core/server';

/** The longest time that one export to Sentry may take. */
export const exportDeadlineMs = 5_000;

type TransportFactory = NonNullable<ServerRuntimeClientOptions['transport']>;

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
    createTransport(options, async (request) =>
      suppressTracing(async () => {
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
