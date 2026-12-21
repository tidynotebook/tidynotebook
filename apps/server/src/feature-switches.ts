/**
 * The switches that an operator sets in the database, as one process obeys
 * them. Each process reads them on a short interval, so a change needs no
 * restart. A read that fails keeps the last known switches, and before the
 * first read the environment decides.
 */
import {
  featureSwitches,
  type DisabledFeatures,
  type FeatureSwitch,
  type FeatureSwitchStore,
  type RegistrationPolicy,
  type RegistrationStore,
} from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
import type { ServerConfig } from './config.ts';

export const featureSwitchReadMs = 5000;

export type FeatureSwitches = {
  isOff(feature: FeatureSwitch): boolean;
  refresh(): Promise<void>;
  /** Reads the switches once, then again on each interval. */
  start(): Promise<void>;
  close(): void;
};

export function createFeatureSwitches(input: {
  readonly store: Pick<FeatureSwitchStore, 'disabledFeatures'>;
  readonly logger: Logger;
}): FeatureSwitches {
  let disabled: DisabledFeatures = new Map();
  let failing = false;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  async function read(): Promise<void> {
    let next: DisabledFeatures;
    try {
      next = await input.store.disabledFeatures();
    } catch {
      if (!failing && !closed) input.logger.emit('feature.read_failed', {});
      failing = true;
      return;
    }
    failing = false;
    const before = disabled;
    disabled = next;
    for (const feature of featureSwitches) {
      const entry = next.get(feature);
      if (before.has(feature) !== next.has(feature))
        input.logger.emit('feature.switched', {
          feature,
          switch: entry === undefined ? 'removed' : 'off',
          ...(entry === undefined ? {} : { reason: entry.reason }),
        });
    }
  }

  const refresh = (): Promise<void> =>
    (running ??= read().finally(() => {
      running = null;
    }));

  return {
    isOff: (feature) => disabled.has(feature),
    refresh,
    start: async () => {
      await refresh();
      if (closed) return;
      timer = setInterval(() => void refresh(), featureSwitchReadMs);
      timer.unref();
    },
    close: () => {
      closed = true;
      clearInterval(timer);
    },
  };
}

/** The store of the public sign-ups, which the `sign-up` switch closes. */
export function switchedSignUp<Store extends RegistrationStore>(
  store: Store,
  switches: Pick<FeatureSwitches, 'isOff'>,
): Store {
  return {
    ...store,
    registrationPolicy: async (): Promise<RegistrationPolicy> =>
      switches.isOff('sign-up') ? 'invitation' : store.registrationPolicy(),
    register: async (request) =>
      request.ground.kind === 'open' && switches.isOff('sign-up')
        ? null
        : store.register(request),
  };
}

/** What each feature is with no switch. */
export function permittedFeatures(
  config: Pick<
    ServerConfig,
    'turnstile' | 'analytics' | 'archiveIntakeV2' | 'archiveInactivityCleanup'
  >,
  registrationPolicy: RegistrationPolicy,
): Readonly<Record<FeatureSwitch, boolean>> {
  return {
    'sign-up': registrationPolicy === 'open',
    'sign-up-turnstile': config.turnstile !== null,
    'product-analytics': config.analytics.sink !== 'off',
    'archive-intake': config.archiveIntakeV2,
    'archive-cleanup': config.archiveInactivityCleanup,
  };
}
