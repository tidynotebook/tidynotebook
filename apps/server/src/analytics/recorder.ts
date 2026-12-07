/**
 * The server API of product analytics.
 *
 * `capture` never waits and never throws, so analytics cannot slow or fail a
 * request. Events wait in a bounded queue. A flush checks the choice of each
 * account, turns each account id into its pseudonym and sends one batch. An
 * event that fails a check is dropped and counted. A log record names only
 * the reason and the count.
 */
import { randomUUID } from 'node:crypto';
import {
  analyticsAllows,
  analyticsCatalogVersion,
  checkAnalyticsEvent,
  type AnalyticsEvent,
  type AnalyticsEventName,
  type AnalyticsEventOf,
  type AnalyticsPolicy,
  type AnalyticsProperties,
  type AnalyticsSource,
} from '@notesapp/core';
import type { Logger } from '@notesapp/logging';
import { pseudonymOf, stableEventId } from './pseudonym.ts';
import { SinkError, type AnalyticsSink, type OutgoingEvent } from './sinks.ts';

/** Who an event is about, and whether the request asked not to be tracked. */
export type CaptureContext = {
  readonly accountId: string;
  /** True when the request carried `DNT: 1` or `Sec-GPC: 1`. */
  readonly doNotTrack?: boolean;
};

export type ActiveClient = 'web' | 'mcp' | 'api';

type ServerEvent = AnalyticsEventOf<'server'>;

/** One server event with its properties, as one value. */
export type CaptureRequest = {
  [N in ServerEvent]: {
    readonly name: N;
    readonly properties: AnalyticsProperties<N>;
  };
}[ServerEvent];

export type IngestOutcome = 'accepted' | 'dropped';

export type Analytics = {
  /** The policy that the client must follow, or `null` when analytics is off. */
  readonly policy: AnalyticsPolicy | null;
  capture<N extends AnalyticsEventOf<'server'>>(
    context: CaptureContext,
    name: N,
    properties: AnalyticsProperties<N>,
  ): void;
  /** Queues one server event that a table of events produced. */
  record(context: CaptureContext, event: CaptureRequest): void;
  /** Checks and queues one event that a client sent. */
  ingest(
    context: CaptureContext,
    name: string,
    properties: unknown,
  ): IngestOutcome;
  /** Queues `user.active` once per account and UTC day in this process. */
  markActive(context: CaptureContext, client: ActiveClient): void;
  /** Forgets the cached choice of an account after it changed. */
  forget(accountId: string): void;
  flush(): Promise<void>;
  /** Stops the timer and sends what is queued, within the deadline. */
  close(deadlineMs?: number): Promise<void>;
};

/** The recorder of an installation with analytics off. It holds nothing. */
export const analyticsOffRecorder: Analytics = Object.freeze({
  policy: null,
  capture: () => undefined,
  record: () => undefined,
  ingest: () => 'dropped',
  markActive: () => undefined,
  forget: () => undefined,
  flush: () => Promise.resolve(),
  close: () => Promise.resolve(),
});

export type RecorderOptions = {
  readonly policy: AnalyticsPolicy;
  readonly idKey: string;
  readonly sink: AnalyticsSink;
  /** Whether an account allows analytics now. */
  readonly allowed: (accountId: string) => Promise<boolean>;
  readonly logger: Logger;
  readonly appVersion?: string | null;
  readonly now?: () => Date;
  readonly batchSize?: number;
  readonly flushIntervalMs?: number;
  readonly maxQueue?: number;
  readonly choiceTtlMs?: number;
  readonly maxAttempts?: number;
};

type Queued = {
  readonly accountId: string;
  readonly event: AnalyticsEvent;
  readonly uuid: string;
  readonly timestamp: string;
};

type Pending = {
  readonly batch: readonly OutgoingEvent[];
  attempts: number;
};

export function createAnalyticsRecorder(options: RecorderOptions): Analytics {
  const now = options.now ?? (() => new Date());
  const batchSize = options.batchSize ?? 50;
  const maxQueue = options.maxQueue ?? 2000;
  const choiceTtlMs = options.choiceTtlMs ?? 60_000;
  const maxAttempts = options.maxAttempts ?? 3;
  const queue: Queued[] = [];
  const retries: Pending[] = [];
  const choices = new Map<string, { allowed: boolean; until: number }>();
  const activeDays = new Map<string, string>();
  const drops = new Map<string, number>();
  let running: Promise<void> | null = null;
  let closed = false;

  function drop(reason: string, count = 1): void {
    drops.set(reason, (drops.get(reason) ?? 0) + count);
  }

  function reportDrops(): void {
    for (const [reason, count] of drops)
      options.logger.emit('analytics.dropped', { reason, count });
    drops.clear();
  }

  function enqueue(
    context: CaptureContext,
    event: AnalyticsEvent,
    uuid: string,
    timestamp: string,
  ): IngestOutcome {
    if (closed) return 'dropped';
    if (context.doNotTrack === true) return 'dropped';
    if (!analyticsAllows(options.policy, event.name)) return 'dropped';
    if (queue.length >= maxQueue) {
      drop('queue_full');
      return 'dropped';
    }
    queue.push({ accountId: context.accountId, event, uuid, timestamp });
    if (queue.length >= batchSize) void flush();
    return 'accepted';
  }

  function checked(
    name: string,
    properties: unknown,
    source: AnalyticsSource,
  ): AnalyticsEvent | null {
    const check = checkAnalyticsEvent(name, properties);
    if (!check.ok) {
      drop(check.problem);
      return null;
    }
    if (check.event.source !== source) {
      drop('wrong_source');
      return null;
    }
    return check.event;
  }

  async function allowed(accountId: string): Promise<boolean> {
    const cached = choices.get(accountId);
    const at = now().getTime();
    if (cached !== undefined && cached.until > at) return cached.allowed;
    const answer = await options.allowed(accountId);
    if (choices.size > 10_000) choices.clear();
    choices.set(accountId, { allowed: answer, until: at + choiceTtlMs });
    return answer;
  }

  async function outgoing(
    items: readonly Queued[],
  ): Promise<readonly OutgoingEvent[]> {
    const result: OutgoingEvent[] = [];
    for (const item of items) {
      let permitted: boolean;
      try {
        permitted = await allowed(item.accountId);
      } catch {
        drop('choice_unknown');
        continue;
      }
      if (!permitted) continue;
      result.push({
        uuid: item.uuid,
        name: item.event.name,
        distinctId: pseudonymOf(options.idKey, item.accountId),
        timestamp: item.timestamp,
        properties: {
          ...item.event.properties,
          feature: item.event.feature,
          priority: item.event.priority,
          source: item.event.source,
          catalog_version: analyticsCatalogVersion,
          ...(options.appVersion == null
            ? {}
            : { app_version: options.appVersion }),
        },
      });
    }
    return result;
  }

  async function deliver(pending: Pending): Promise<void> {
    try {
      await options.sink.send(pending.batch);
    } catch (error) {
      const reason = error instanceof SinkError ? error.reason : 'unknown';
      const retry = error instanceof SinkError ? error.retry : true;
      options.logger.emit('analytics.sink_failed', {
        sink: options.sink.name,
        cause: reason,
        events: pending.batch.length,
      });
      pending.attempts += 1;
      if (retry && pending.attempts < maxAttempts && !closed)
        retries.push(pending);
      else drop('sink_failed', pending.batch.length);
    }
  }

  async function flushOnce(): Promise<void> {
    const waiting = retries.splice(0);
    for (const pending of waiting) await deliver(pending);
    while (queue.length > 0) {
      const batch = await outgoing(queue.splice(0, batchSize));
      if (batch.length > 0) await deliver({ batch, attempts: 0 });
    }
    reportDrops();
  }

  function flush(): Promise<void> {
    running ??= flushOnce().finally(() => {
      running = null;
    });
    return running;
  }

  const timer = setInterval(() => {
    void flush();
  }, options.flushIntervalMs ?? 5000);
  timer.unref();

  return {
    policy: options.policy,
    capture(context, name, properties): void {
      const event = checked(name, properties, 'server');
      if (event === null) return;
      enqueue(context, event, randomUUID(), now().toISOString());
    },
    record(context, request): void {
      const event = checked(request.name, request.properties, 'server');
      if (event === null) return;
      enqueue(context, event, randomUUID(), now().toISOString());
    },
    ingest(context, name, properties): IngestOutcome {
      const event = checked(name, properties, 'client');
      if (event === null) return 'dropped';
      return enqueue(context, event, randomUUID(), now().toISOString());
    },
    markActive(context, client): void {
      const day = now().toISOString().slice(0, 10);
      if (activeDays.get(context.accountId) === day) return;
      if (activeDays.size > 100_000) activeDays.clear();
      activeDays.set(context.accountId, day);
      const name: AnalyticsEventName = 'user.active';
      const event = checked(name, { client }, 'server');
      if (event === null) return;
      // Each replica reports the first request that it sees, so every replica
      // sends the same id and time, and the service keeps one event.
      enqueue(
        context,
        event,
        stableEventId(options.idKey, `active:${context.accountId}:${day}`),
        `${day}T00:00:00.000Z`,
      );
    },
    forget(accountId): void {
      choices.delete(accountId);
    },
    flush,
    async close(deadlineMs = 5000): Promise<void> {
      clearInterval(timer);
      let stop: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        flush(),
        new Promise<void>((resolve) => {
          stop = setTimeout(resolve, deadlineMs);
          stop.unref();
        }),
      ]);
      clearTimeout(stop);
      closed = true;
    },
  };
}
