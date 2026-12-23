/**
 * The shapes of the product analytics catalog.
 *
 * A property can only be an enum, a boolean, a bounded integer or a tag. No
 * free text can pass, so an event can never carry note or task content, a
 * title, a file name, an address or any other value that a person typed.
 */

/**
 * How important an event is. An installation drops the events below its
 * minimum priority, so the platform limit and cost stay under control.
 *
 * - `p0`: business facts, such as a sign-up or a subscription change.
 * - `p1`: core actions and the daily active event.
 * - `p2`: secondary features.
 * - `p3`: high volume interface detail.
 */
export const analyticsPriorities = ['p0', 'p1', 'p2', 'p3'] as const;

export type AnalyticsPriority = (typeof analyticsPriorities)[number];

/** The product areas that the feature adoption reports group events by. */
export const analyticsFeatures = [
  'account',
  'billing',
  'notes',
  'tasks',
  'workspaces',
  'publishing',
  'assistants',
  'search',
  'daily_notes',
  'templates',
  'history',
  'export_import',
  'attachments',
  'reminders',
  'api',
  'settings',
  'navigation',
] as const;

export type AnalyticsFeature = (typeof analyticsFeatures)[number];

/**
 * Where an event starts. `server` events come from the core server,
 * `client` events from the web application, `billing` events from the
 * hosted billing service, which reads Paddle, and `site` events from the
 * server of the public site of the hosted service.
 */
export const analyticsSources = [
  'server',
  'client',
  'billing',
  'site',
] as const;

export type AnalyticsSource = (typeof analyticsSources)[number];

/**
 * The code that owns an event and answers for its meaning: `core` for the
 * core server, `web` for the web application, `billing` for the hosted
 * billing service and `site` for the public site of the hosted service.
 */
export const analyticsOwners = ['core', 'web', 'billing', 'site'] as const;

export type AnalyticsOwner = (typeof analyticsOwners)[number];

export type EnumProperty = {
  readonly kind: 'enum';
  readonly values: readonly [string, ...string[]];
};

export type BooleanProperty = { readonly kind: 'boolean' };

export type IntegerProperty = {
  readonly kind: 'integer';
  readonly min: number;
  readonly max: number;
};

/**
 * A short label that the author of a link wrote, such as `hn`. It is the one
 * kind whose values the catalog cannot list, because a new link must need no
 * release. Use it only for a value that comes from a link and never for a
 * value that a person typed into the application.
 */
export type TagProperty = { readonly kind: 'tag' };

export type PropertySpec =
  EnumProperty | BooleanProperty | IntegerProperty | TagProperty;

/**
 * The shape of a tag. An address does not fit, because it needs `@` and a dot.
 * A phone number or a numeric ID does not fit, because a tag starts with a
 * letter. The contract states the same pattern in `SignUpRef.yaml`.
 */
export const analyticsTagPattern = /^[a-z][a-z0-9-]{0,31}$/;

export type EventSpec = {
  readonly feature: AnalyticsFeature;
  readonly priority: AnalyticsPriority;
  readonly source: AnalyticsSource;
  readonly owner: AnalyticsOwner;
  readonly description: string;
  readonly properties: Readonly<Record<string, PropertySpec>>;
};

/** The value that one property spec accepts. */
export type PropertyValue<S extends PropertySpec> = S extends {
  readonly kind: 'enum';
  readonly values: readonly (infer V)[];
}
  ? V
  : S extends BooleanProperty
    ? boolean
    : S extends TagProperty
      ? string
      : number;

/**
 * The properties that one event spec needs. Every property is required. An
 * event with no property takes an object with no member, never any object.
 * A union of specs gives the union of their properties, one spec at a time.
 */
export type PropertiesOf<S extends EventSpec> = S extends EventSpec
  ? keyof S['properties'] extends never
    ? Readonly<Record<string, never>>
    : {
        readonly [K in keyof S['properties']]: PropertyValue<
          S['properties'][K]
        >;
      }
  : never;

/** A property value after validation. */
export type AnalyticsValue = string | number | boolean;

/** Count ranges, so an event never carries an exact count of private data. */
export const countBuckets = ['0', '1', '2-10', '11-100', '101+'] as const;

export type CountBucket = (typeof countBuckets)[number];

/** A count that is not a finite number counts as `0`. */
export function countBucket(count: number): CountBucket {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count === 1) return '1';
  if (count <= 10) return '2-10';
  if (count <= 100) return '11-100';
  return '101+';
}

/** Size ranges of a file. */
export const sizeBuckets = ['<100KB', '<1MB', '<10MB', '10MB+'] as const;

export type SizeBucket = (typeof sizeBuckets)[number];

/** A size that is not a finite number counts as the smallest range. */
export function sizeBucket(bytes: number): SizeBucket {
  if (!Number.isFinite(bytes) || bytes < 100_000) return '<100KB';
  if (bytes < 1_000_000) return '<1MB';
  if (bytes < 10_000_000) return '<10MB';
  return '10MB+';
}

/**
 * The current consent period of an account that allows analytics. A period
 * starts each time the account turns analytics on. `since` is that start in
 * milliseconds, or null for the period that ran from the start of the
 * account, and a server event must be captured in the period. `period` is a
 * random id of the period that no other account or period shares, and a
 * browser sends the id that it saw with each event.
 */
export type AnalyticsConsent = {
  readonly since: number | null;
  readonly period: string;
};
