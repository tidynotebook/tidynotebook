/**
 * The browser API of product analytics.
 *
 * A feature calls `track` with a client event of the catalog. The event goes
 * to the first-party ingest of this server, never to a third party, and only
 * when every gate allows it: the installation turned analytics on, the
 * account did not turn it off, the browser sends no Do Not Track or Global
 * Privacy Control signal, and the policy of the server takes the event. An
 * event that fails a check is dropped here, and the server checks it again.
 */
import {
  createIngestTransport,
  flushWhenHidden,
  type IngestTransport,
  type PageVisibility,
} from '@notesapp/api-client';
import {
  analyticsAllows,
  checkAnalyticsEvent,
  type AnalyticsEventOf,
  type AnalyticsPolicy,
  type AnalyticsProperties,
  type AnalyticsValue,
} from '@notesapp/core';

type ClientEvent = AnalyticsEventOf<'client'>;

type QueuedEvent = {
  /** A random id that the server uses to drop a repeat of the event. */
  readonly id: string;
  readonly name: string;
  readonly properties: Readonly<Record<string, AnalyticsValue>>;
};

export type AnalyticsClient = {
  track<N extends ClientEvent>(
    name: N,
    properties: AnalyticsProperties<N>,
  ): void;
  /** Stops sending and drops what waits, for example after sign-out. */
  stop(): void;
};

/** The client of a browser that sends nothing. */
export const silentAnalytics: AnalyticsClient = Object.freeze({
  track: () => undefined,
  stop: () => undefined,
});

/** The signals of a browser that asks not to be tracked. */
export type PrivacySignals = {
  readonly doNotTrack?: string | null;
  readonly globalPrivacyControl?: boolean;
};

export function browserRefusesTracking(signals: PrivacySignals): boolean {
  return signals.doNotTrack === '1' || signals.globalPrivacyControl === true;
}

export type AnalyticsClientOptions = {
  /** The policy of the server, or `null` when analytics is off. */
  readonly policy: AnalyticsPolicy | null;
  /** The choice of the account in Settings. */
  readonly accountAllows: boolean;
  readonly signals: PrivacySignals;
  /** The page whose hiding sends the rest. Absent outside a browser. */
  readonly page?: PageVisibility;
  /** A test passes its own transport. */
  readonly transport?: IngestTransport<QueuedEvent>;
  /** Makes the id of each event. A test passes its own. */
  readonly newId?: () => string;
};

export function createAnalyticsClient(
  options: AnalyticsClientOptions,
): AnalyticsClient {
  const { policy } = options;
  if (
    policy === null ||
    !options.accountAllows ||
    browserRefusesTracking(options.signals)
  )
    return silentAnalytics;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const transport =
    options.transport ??
    createIngestTransport<QueuedEvent>({
      toBatch: (events) => ({ kind: 'analytics', events: [...events] }),
    });
  const unwatch =
    options.page === undefined
      ? () => undefined
      : flushWhenHidden(transport, options.page);
  let stopped = false;
  return {
    track(name, properties): void {
      if (stopped || !analyticsAllows(policy, name)) return;
      const check = checkAnalyticsEvent(name, properties);
      if (!check.ok || check.event.source !== 'client') return;
      transport.push({
        id: newId(),
        name: check.event.name,
        properties: check.event.properties,
      });
    },
    stop(): void {
      stopped = true;
      unwatch();
      transport.stop();
    },
  };
}
