/**
 * The browser API of product analytics.
 *
 * A feature calls `track` with a client event of the catalog. The event goes
 * to the first-party ingest of this server, never to a third party, and only
 * when every gate allows it: the installation turned analytics on, the
 * account did not turn it off, the browser sends no Do Not Track or Global
 * Privacy Control signal, and the policy of the server takes the event. An
 * event that fails a check is dropped here, and the server checks it again.
 *
 * The choice of the account is read again before each event, and a change
 * to off drops every event that waits, so a page that stays open after the
 * account turned analytics off sends nothing more. Each event also carries
 * the consent period that the page saw, and the server drops an event whose
 * period is not the current one, so an event that a page made before an
 * opt-out cannot leave after a later opt-in.
 */
import {
  createIngestTransport,
  getSetupStatus,
  flushWhenHidden,
  type IngestTransport,
  type PageVisibility,
} from '@tidynotebook/api-client';
import {
  analyticsAllows,
  checkAnalyticsEvent,
  generateUUID,
  readAnalyticsPolicy,
  type AnalyticsEventOf,
  type AnalyticsPolicy,
  type AnalyticsProperties,
  type AnalyticsValue,
} from '@tidynotebook/core';
import {
  browserRefusesTracking,
  browserSignals,
  type PrivacySignals,
} from './product-analytics.ts';

export { browserRefusesTracking, type PrivacySignals };

type ClientEvent = AnalyticsEventOf<'client'>;

type QueuedEvent = {
  /** A random id that the server uses to drop a repeat of the event. */
  readonly id: string;
  /** When the event happened. A retry sends the same time. */
  readonly at: string;
  /** The consent period of the account when the event happened. */
  readonly consent: string;
  readonly name: string;
  readonly properties: Readonly<Record<string, AnalyticsValue>>;
};

export type AnalyticsClient = {
  track<N extends ClientEvent>(
    name: N,
    properties: AnalyticsProperties<N>,
  ): void;
  /**
   * Takes a new choice of the account in Settings, and the consent period
   * that the server states with it. Off, or a new period, drops every event
   * that waits.
   */
  setAccountAllows(allows: boolean, period?: string): void;
  /** Stops sending and drops what waits, for example after sign-out. */
  stop(): void;
};

/** The client of a browser that sends nothing. */
export const silentAnalytics: AnalyticsClient = Object.freeze({
  track: () => undefined,
  setAccountAllows: () => undefined,
  stop: () => undefined,
});

export type AnalyticsClientOptions = {
  /** The policy of the server, or `null` when analytics is off. */
  readonly policy: AnalyticsPolicy | null;
  /** The choice of the account in Settings when the client starts. */
  readonly accountAllows: boolean;
  /** The consent period that the server stated with that choice. */
  readonly consentPeriod: string;
  readonly signals: PrivacySignals;
  /** The page whose hiding sends the rest. Absent outside a browser. */
  readonly page?: PageVisibility;
  /** A test passes its own transport. */
  readonly transport?: IngestTransport<QueuedEvent>;
  /** Makes the id of each event. A test passes its own. */
  readonly newId?: () => string;
  readonly now?: () => number;
};

export function createAnalyticsClient(
  options: AnalyticsClientOptions,
): AnalyticsClient {
  const { policy } = options;
  if (policy === null || browserRefusesTracking(options.signals))
    return silentAnalytics;
  // The helper works on a plain HTTP address too, where the browser has no
  // `crypto.randomUUID`.
  const newId = options.newId ?? generateUUID;
  const now = options.now ?? Date.now;
  let accountAllows = options.accountAllows;
  let consentPeriod = options.consentPeriod;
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
      if (stopped || !accountAllows || !analyticsAllows(policy, name)) return;
      const check = checkAnalyticsEvent(name, properties);
      if (!check.ok || check.event.source !== 'client') return;
      transport.push({
        id: newId(),
        at: new Date(now()).toISOString(),
        consent: consentPeriod,
        name: check.event.name,
        properties: check.event.properties,
      });
    },
    setAccountAllows(allows, period = consentPeriod): void {
      const changed = period !== consentPeriod;
      accountAllows = allows;
      consentPeriod = period;
      if (!allows || changed) transport.clear();
    },
    stop(): void {
      stopped = true;
      unwatch();
      transport.stop();
    },
  };
}

/**
 * The client of this page for an account that allows analytics, with the
 * consent period that its preferences state. The server states its policy
 * in the setup status, and no policy means a client that sends nothing.
 */
export async function startBrowserAnalytics(
  consentPeriod: string,
): Promise<AnalyticsClient> {
  const setup = await getSetupStatus();
  return createAnalyticsClient({
    policy: readAnalyticsPolicy(setup.data?.analytics ?? null),
    accountAllows: true,
    consentPeriod,
    signals: browserSignals(),
    page: document,
  });
}
