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
  type RegistrationRequest,
  type RegistrationStore,
} from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
import type { ServerConfig } from './config.ts';

export const featureSwitchReadMs = 5000;

/** The settings that a switch can turn off. */
type SwitchedSettings = Pick<
  ServerConfig,
  'turnstile' | 'archiveIntakeV2' | 'archiveInactivityCleanup'
>;

export type FeatureSwitches<Config, Store> = {
  isOff(feature: FeatureSwitch): boolean;
  /**
   * The configuration with each switched setting read at the moment of its
   * use. A copy or a destructured value keeps the state of that moment.
   */
  readonly config: Config;
  /** The store of the public sign-ups, which the `sign-up` switch closes. */
  readonly signUpStore: Store;
  refresh(): Promise<void>;
  /** Reads the switches once, then again on each interval. */
  start(): Promise<void>;
  close(): void;
};

export function createFeatureSwitches<
  Config extends SwitchedSettings,
  Store extends RegistrationStore &
    Pick<FeatureSwitchStore, 'disabledFeatures'>,
>(input: {
  readonly config: Config;
  readonly store: Store;
  readonly logger: Logger;
}): FeatureSwitches<Config, Store> {
  const { config, store, logger } = input;
  let disabled: DisabledFeatures = new Map();
  let failing = false;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  async function read(): Promise<void> {
    let next: DisabledFeatures;
    try {
      next = await store.disabledFeatures();
    } catch {
      if (!failing && !closed) logger.emit('feature.read_failed', {});
      failing = true;
      return;
    }
    failing = false;
    const before = disabled;
    disabled = next;
    for (const feature of featureSwitches) {
      const entry = next.get(feature);
      if (before.has(feature) !== next.has(feature))
        logger.emit('feature.switched', {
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

  const isOff = (feature: FeatureSwitch): boolean => disabled.has(feature);
  return {
    isOff,
    config: {
      ...config,
      get turnstile() {
        return isOff('sign-up-turnstile') ? null : config.turnstile;
      },
      get archiveIntakeV2() {
        return config.archiveIntakeV2 && !isOff('archive-intake');
      },
      get archiveInactivityCleanup() {
        return config.archiveInactivityCleanup && !isOff('archive-cleanup');
      },
    },
    signUpStore: {
      ...store,
      registrationPolicy: async (): Promise<RegistrationPolicy> =>
        isOff('sign-up') ? 'invitation' : store.registrationPolicy(),
      register: async (request: RegistrationRequest) =>
        request.ground.kind === 'open' && isOff('sign-up')
          ? null
          : store.register(request),
    },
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

/** What each feature is with no switch. */
export function permittedFeatures(
  config: SwitchedSettings & Pick<ServerConfig, 'analytics'>,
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
