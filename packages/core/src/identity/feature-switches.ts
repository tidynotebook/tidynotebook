/**
 * The features that an operator can turn off while the server runs.
 *
 * A switch can only turn a feature off. The environment of the server decides
 * what is permitted, so a switch never turns on what it does not permit.
 */
export const featureSwitches = [
  'sign-up',
  'sign-up-turnstile',
  'product-analytics',
  'archive-intake',
  'archive-cleanup',
] as const;

export type FeatureSwitch = (typeof featureSwitches)[number];

/** Why and since when a feature is off. */
export type DisabledFeature = {
  readonly reason: string;
  readonly at: Date;
};

/** The features that are off. Every other feature follows the environment. */
export type DisabledFeatures = ReadonlyMap<FeatureSwitch, DisabledFeature>;

export type FeatureSwitchStore = {
  disabledFeatures(): Promise<DisabledFeatures>;
  /**
   * Turns a feature off for the reason, or removes its switch for `null`.
   * Only the operator command calls it.
   */
  operatorSwitchFeature(
    feature: FeatureSwitch,
    reason: string | null,
  ): Promise<void>;
};
