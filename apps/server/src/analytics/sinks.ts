/**
 * Where checked analytics events go. A sink gets a batch of events that
 * hold a pseudonym and catalog values only.
 */
import type { AnalyticsValue } from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
import { Buffer } from 'node:buffer';
import { request } from 'node:https';

export type OutgoingEvent = {
  /** A unique id, so the service can drop a repeat of the same event. */
  readonly uuid: string;
  readonly name: string;
  readonly distinctId: string;
  readonly timestamp: string;
  readonly properties: Readonly<Record<string, AnalyticsValue>>;
};

/** A failed send. `retry` is false when the same batch can never pass. */
export class SinkError extends Error {
  readonly retry: boolean;
  readonly reason: string;
  constructor(reason: string, retry: boolean) {
    super(`The analytics sink failed: ${reason}.`);
    this.name = 'SinkError';
    this.reason = reason;
    this.retry = retry;
  }
}

export type AnalyticsSink = {
  readonly name: string;
  /** Sends one batch. The signal aborts the send at shutdown. */
  send(batch: readonly OutgoingEvent[], signal?: AbortSignal): Promise<void>;
};

/** Writes each event to the structured log, to check events or to ship logs. */
export function logSink(logger: Logger): AnalyticsSink {
  return {
    name: 'log',
    send(batch): Promise<void> {
      for (const event of batch)
        logger.emit('analytics.event', {
          name: event.name,
          distinctId: event.distinctId,
          properties: event.properties,
        });
      return Promise.resolve();
    },
  };
}

/**
 * Posts one JSON body and answers the status. The body of the answer is
 * never read, so an error text of the service cannot reach a log.
 */
export type JsonPost = (
  url: string,
  body: string,
  signal: AbortSignal,
) => Promise<number>;

export const httpsJsonPost: JsonPost = (url, body, signal) =>
  new Promise((resolve, reject) => {
    const outgoing = request(
      url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
        },
        signal,
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 500);
      },
    );
    outgoing.on('error', reject);
    outgoing.end(body);
  });

/**
 * The one ingest host of the hosted sink. PostHog Cloud EU keeps the data in
 * the EU, and no configuration can point the sink anywhere else.
 */
export const postHogEuHost = 'https://eu.i.posthog.com';

export type PostHogOptions = {
  readonly projectKey: string;
  /** Marks each event with the deployment that sent it. */
  readonly environment?: string;
  readonly post?: JsonPost;
  readonly timeoutMs?: number;
};

/**
 * Sends a batch to the PostHog batch capture API.
 *
 * Each event turns GeoIP off, because the request comes from this server
 * and the address of the person never reaches PostHog.
 */
export function postHogSink(options: PostHogOptions): AnalyticsSink {
  const post = options.post ?? httpsJsonPost;
  const endpoint = new URL('/batch/', postHogEuHost).href;
  return {
    name: 'posthog',
    async send(batch, signal): Promise<void> {
      const body = JSON.stringify({
        api_key: options.projectKey,
        batch: batch.map((event) => ({
          event: event.name,
          uuid: event.uuid,
          timestamp: event.timestamp,
          properties: {
            ...event.properties,
            distinct_id: event.distinctId,
            $geoip_disable: true,
            $lib: 'tidynotebook-server',
            ...(options.environment === undefined
              ? {}
              : { environment: options.environment }),
          },
        })),
      });
      let status: number;
      try {
        status = await post(
          endpoint,
          body,
          AbortSignal.any([
            AbortSignal.timeout(options.timeoutMs ?? 10_000),
            ...(signal === undefined ? [] : [signal]),
          ]),
        );
      } catch (error) {
        throw new SinkError(
          error instanceof Error && error.name !== '' ? error.name : 'network',
          true,
        );
      }
      if (status >= 200 && status < 300) return;
      throw new SinkError(
        `status ${String(status)}`,
        status === 429 || status >= 500,
      );
    },
  };
}
