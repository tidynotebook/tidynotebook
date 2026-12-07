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

/** The oldest client event that the recorder takes. */
export const clientEventMaxAgeMs = 24 * 60 * 60 * 1000;

/**
 * How far ahead of the server a client clock may be. A later time is the
 * time of a wrong clock, and the event takes the time of the server.
 */
export const clientClockSkewMs = 10 * 60 * 1000;

export type Analytics = {
  /** The policy that the client must follow, or `null` when analytics is off. */
  readonly policy: AnalyticsPolicy | null;
  capture<N extends AnalyticsEventOf<'server'>>(
    context: CaptureContext,
    name: N,
    properties: AnalyticsProperties<N>,
  ): void;
  /**
   * Queues one server event that a table of events produced. A `key` names
   * the fact once, so a replay of the same fact on any replica gets the same
   * outgoing id and the service keeps one event.
   */
  record(context: CaptureContext, event: CaptureRequest, key?: string): void;
  /**
   * Checks and queues one event that a client sent. The client id of the
   * event makes its outgoing id, and the client time of the event is its
   * outgoing time, so a replay on any replica and on any day gets the same
   * id and time, and the service keeps one event.
   */
  ingest(
    context: CaptureContext,
    name: string,
    properties: unknown,
    clientEventId: string,
    happenedAt: string,
  ): IngestOutcome;
  /** Queues `account.active` once per account and UTC day in this process. */
  markActive(context: CaptureContext, client: ActiveClient): void;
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
  flush: () => Promise.resolve(),
  close: () => Promise.resolve(),
});

/** The accounts of a list that allow analytics now. */
export type ConsentRead = (
  accountIds: readonly string[],
) => Promise<ReadonlySet<string>>;

export type RecorderOptions = {
  readonly policy: AnalyticsPolicy;
  readonly idKey: string;
  readonly sink: AnalyticsSink;
  /**
   * Reads the current choice of the accounts of a batch. The recorder calls
   * it before each send attempt and caches nothing, so an opt-out on any
   * replica stops the next attempt everywhere.
   */
  readonly allowed: ConsentRead;
  readonly logger: Logger;
  readonly appVersion?: string | null;
  readonly now?: () => Date;
  readonly batchSize?: number;
  readonly flushIntervalMs?: number;
  /** The most events that wait, new and failed together. */
  readonly maxQueue?: number;
  readonly maxAttempts?: number;
};

type Queued = {
  readonly accountId: string;
  readonly event: AnalyticsEvent;
  readonly uuid: string;
  readonly timestamp: string;
};

type Pending = {
  readonly items: readonly Queued[];
  readonly attempts: number;
};

/** Answers the work, or refuses when the signal aborts first. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('Aborted.'));
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => {
      reject(new Error('Aborted.'));
    };
    signal.addEventListener('abort', abort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error instanceof Error ? error : new Error('Failed.'));
      },
    );
  });
}

export function createAnalyticsRecorder(options: RecorderOptions): Analytics {
  const now = options.now ?? (() => new Date());
  const batchSize = options.batchSize ?? 50;
  const maxQueue = options.maxQueue ?? 2000;
  const maxAttempts = options.maxAttempts ?? 3;
  const queue: Queued[] = [];
  const retries: Pending[] = [];
  const activeDays = new Map<string, string>();
  const drops = new Map<string, number>();
  const stop = new AbortController();
  let running: Promise<void> | null = null;
  let closed = false;
  /** The events of the attempt that runs now. They keep their place in the bound. */
  let sending = 0;

  /** Every event that the recorder holds: queued, sending, or waiting to retry. */
  function waiting(): number {
    return (
      queue.length +
      sending +
      retries.reduce((total, pending) => total + pending.items.length, 0)
    );
  }

  function drop(reason: string, count = 1): void {
    if (count === 0) return;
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
    if (waiting() >= maxQueue) {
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

  function outgoing(item: Queued): OutgoingEvent {
    return {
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
    };
  }

  function failed(pending: Pending, reason: string, retry: boolean): void {
    options.logger.emit('analytics.sink_failed', {
      sink: options.sink.name,
      cause: reason,
      events: pending.items.length,
    });
    const attempts = pending.attempts + 1;
    if (!retry || attempts >= maxAttempts || closed) {
      drop('sink_failed', pending.items.length);
      return;
    }
    // A failed batch counts against the same bound as new events, so an
    // outage of the service cannot grow the memory of the process.
    const room = maxQueue - waiting();
    if (room < pending.items.length) {
      drop('queue_full', pending.items.length);
      return;
    }
    retries.push({ items: pending.items, attempts });
  }

  /**
   * One send attempt. It reads the current choice of each account first, so
   * an account that turned analytics off since the event was queued, or
   * since the last failed attempt, sends nothing. The events stay counted
   * while the attempt runs, so a batch that comes back for a retry has its
   * room. Shutdown cuts the consent read and the delivery at its deadline.
   */
  async function attempt(pending: Pending): Promise<void> {
    sending += pending.items.length;
    let failure: {
      readonly pending: Pending;
      readonly reason: string;
      readonly retry: boolean;
    } | null = null;
    try {
      let permitted: ReadonlySet<string>;
      try {
        permitted = await untilAborted(
          options.allowed([
            ...new Set(pending.items.map((item) => item.accountId)),
          ]),
          stop.signal,
        );
      } catch {
        failure = { pending, reason: 'consent_unknown', retry: true };
        return;
      }
      const items = pending.items.filter((item) =>
        permitted.has(item.accountId),
      );
      if (items.length === 0) return;
      try {
        await options.sink.send(items.map(outgoing), stop.signal);
      } catch (error) {
        failure = {
          pending: { items, attempts: pending.attempts },
          reason: error instanceof SinkError ? error.reason : 'unknown',
          retry: error instanceof SinkError ? error.retry : true,
        };
      }
    } finally {
      sending -= pending.items.length;
      if (failure !== null) {
        if (stop.signal.aborted) drop('closed', failure.pending.items.length);
        else failed(failure.pending, failure.reason, failure.retry);
      }
    }
  }

  async function flushOnce(): Promise<void> {
    // A batch that fails in this run waits for the next run.
    let due = retries.length;
    while (due > 0 && !stop.signal.aborted) {
      due -= 1;
      const pending = retries.shift();
      if (pending !== undefined) await attempt(pending);
    }
    while (queue.length > 0 && !stop.signal.aborted)
      await attempt({ items: queue.splice(0, batchSize), attempts: 0 });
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
    record(context, request, key): void {
      const event = checked(request.name, request.properties, 'server');
      if (event === null) return;
      enqueue(
        context,
        event,
        key === undefined
          ? randomUUID()
          : stableEventId(options.idKey, `fact:${context.accountId}:${key}`),
        now().toISOString(),
      );
    },
    ingest(
      context,
      name,
      properties,
      clientEventId,
      happenedAt,
    ): IngestOutcome {
      const event = checked(name, properties, 'client');
      if (event === null) return 'dropped';
      const current = now();
      const happened = Date.parse(happenedAt);
      if (
        !Number.isFinite(happened) ||
        happened < current.getTime() - clientEventMaxAgeMs
      )
        return 'dropped';
      return enqueue(
        context,
        event,
        stableEventId(
          options.idKey,
          `client:${context.accountId}:${clientEventId}`,
        ),
        happened > current.getTime() + clientClockSkewMs
          ? current.toISOString()
          : new Date(happened).toISOString(),
      );
    },
    markActive(context, client): void {
      if (context.doNotTrack === true) return;
      const day = now().toISOString().slice(0, 10);
      if (activeDays.get(context.accountId) === day) return;
      if (activeDays.size > 100_000) activeDays.clear();
      activeDays.set(context.accountId, day);
      const name: AnalyticsEventName = 'account.active';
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
    flush,
    async close(deadlineMs = 5000): Promise<void> {
      clearInterval(timer);
      let deadline: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        flush(),
        new Promise<void>((resolve) => {
          // The deadline keeps the process alive, so a stuck delivery
          // cannot leave shutdown waiting on nothing.
          deadline = setTimeout(resolve, deadlineMs);
        }),
      ]);
      clearTimeout(deadline);
      closed = true;
      // A delivery that is still running stops here, so shutdown never waits
      // for the service past its deadline.
      stop.abort();
      await running?.catch(() => undefined);
      drop('closed', waiting());
      queue.length = 0;
      retries.length = 0;
      reportDrops();
    },
  };
}
