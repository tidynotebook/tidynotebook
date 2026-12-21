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
  type AnalyticsConsent,
  checkAnalyticsEvent,
  type AnalyticsEvent,
  type AnalyticsEventName,
  type AnalyticsEventOf,
  type AnalyticsPolicy,
  type AnalyticsProperties,
  type AnalyticsSource,
} from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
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
 * How far ahead of the server a client clock may be. The server drops an
 * event with a later time.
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
   * outgoing id and the service keeps one event. A caller that made the key
   * from a clock reading gives the same reading as `at`, so the key and the
   * event time cannot fall in different periods.
   */
  record(
    context: CaptureContext,
    event: CaptureRequest,
    key?: string,
    at?: Date,
  ): void;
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
    /** The consent period that the browser saw, from its preferences. */
    consentPeriod: string,
  ): IngestOutcome;
  /**
   * Checks and queues one event that the billing service of the operator
   * sent (record 0263). The key names the billing fact once, so a retry of
   * the same fact on any replica gets the same outgoing id. `at` is the time
   * of the fact, and the consent of the account must cover that time.
   */
  recordBilling(
    accountId: string,
    name: string,
    properties: unknown,
    key: string,
    at: Date,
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
  recordBilling: () => 'dropped',
  markActive: () => undefined,
  flush: () => Promise.resolve(),
  close: () => Promise.resolve(),
});

/**
 * The accounts of a list that allow analytics now, each with its current
 * consent period. The read stops after `timeoutMs`.
 */
export type ConsentRead = (
  accountIds: readonly string[],
  options: { readonly timeoutMs: number },
) => Promise<ReadonlyMap<string, AnalyticsConsent>>;

/** How long one consent read may take outside shutdown. */
export const consentReadTimeoutMs = 10_000;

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
  /** Whether the operator switched analytics off while the server runs. */
  readonly switchedOff?: () => boolean;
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
  /** When this server took the event, which the consent period must cover. */
  readonly capturedMs: number;
  /** The consent period that a browser named for its event, or null. */
  readonly consentPeriod: string | null;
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
  const switchedOff = options.switchedOff ?? (() => false);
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
  /** The wall clock time when shutdown stops waiting, once it started. */
  let closeBy: number | null = null;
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
    consentPeriod: string | null = null,
    capturedMs: number = now().getTime(),
  ): IngestOutcome {
    if (closed || switchedOff()) return 'dropped';
    if (context.doNotTrack === true) return 'dropped';
    if (!analyticsAllows(options.policy, event.name)) return 'dropped';
    if (waiting() >= maxQueue) {
      drop('queue_full');
      return 'dropped';
    }
    queue.push({
      accountId: context.accountId,
      event,
      uuid,
      timestamp,
      capturedMs,
      consentPeriod,
    });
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
      let permitted: ReadonlyMap<string, AnalyticsConsent>;
      try {
        permitted = await untilAborted(
          options.allowed(
            [...new Set(pending.items.map((item) => item.accountId))],
            {
              timeoutMs:
                closeBy === null
                  ? consentReadTimeoutMs
                  : Math.max(1, closeBy - Date.now()),
            },
          ),
          stop.signal,
        );
      } catch {
        failure = { pending, reason: 'consent_unknown', retry: true };
        return;
      }
      if (switchedOff()) {
        drop('switched_off', pending.items.length);
        return;
      }
      // An event that the server took before the account last turned
      // analytics on belongs to a period without consent.
      const items = pending.items.filter((item) => {
        const consent = permitted.get(item.accountId);
        if (consent === undefined) return false;
        // A browser event names the period that the browser saw when it
        // recorded the event. The id belongs to one period of one account,
        // so a stale tab cannot carry an event of an opt-out period into a
        // later one, or an event of a former account into the session of
        // another. A server event has its capture time.
        if (item.consentPeriod !== null)
          return item.consentPeriod === consent.period;
        return consent.since === null || item.capturedMs >= consent.since;
      });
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
    get policy() {
      return switchedOff() ? null : options.policy;
    },
    capture(context, name, properties): void {
      const event = checked(name, properties, 'server');
      if (event === null) return;
      enqueue(context, event, randomUUID(), now().toISOString());
    },
    record(context, request, key, at): void {
      const event = checked(request.name, request.properties, 'server');
      if (event === null) return;
      enqueue(
        context,
        event,
        key === undefined
          ? randomUUID()
          : stableEventId(options.idKey, `fact:${context.accountId}:${key}`),
        (at ?? now()).toISOString(),
      );
    },
    ingest(
      context,
      name,
      properties,
      clientEventId,
      happenedAt,
      consentPeriod,
    ): IngestOutcome {
      const event = checked(name, properties, 'client');
      if (event === null) return 'dropped';
      // The client time is the outgoing time, unchanged, so every replica
      // of a replay sends the same time. A time outside the window drops the
      // event, which every replica decides the same way while the replay
      // stays inside the window.
      const current = now().getTime();
      const happened = Date.parse(happenedAt);
      if (
        !Number.isFinite(happened) ||
        happened < current - clientEventMaxAgeMs ||
        happened > current + clientClockSkewMs
      )
        return 'dropped';
      return enqueue(
        context,
        event,
        stableEventId(
          options.idKey,
          `client:${context.accountId}:${clientEventId}`,
        ),
        happenedAt,
        consentPeriod,
      );
    },
    recordBilling(accountId, name, properties, key, at): IngestOutcome {
      const event = checked(name, properties, 'billing');
      if (event === null) return 'dropped';
      const happened = at.getTime();
      if (
        !Number.isFinite(happened) ||
        happened > now().getTime() + clientClockSkewMs
      )
        return 'dropped';
      // The fact time stands for the capture time, so an account that turned
      // analytics on after the fact sends nothing about it.
      return enqueue(
        { accountId },
        event,
        stableEventId(options.idKey, `billing:${accountId}:${key}`),
        at.toISOString(),
        null,
        happened,
      );
    },
    markActive(context, client): void {
      if (context.doNotTrack === true || switchedOff()) return;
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
      closeBy = Date.now() + deadlineMs;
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
