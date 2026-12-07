/**
 * The shapes of the product analytics catalog.
 *
 * A property can only be an enum, a boolean or a bounded integer. No free
 * text can pass, so an event can never carry note or task content, a title, a
 * file name, an address or any other value that a person typed.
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
  'editor',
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
 * `client` events from the web application, and `billing` events from the
 * hosted billing service, which reads Paddle.
 */
export const analyticsSources = ['server', 'client', 'billing'] as const;

export type AnalyticsSource = (typeof analyticsSources)[number];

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

export type PropertySpec = EnumProperty | BooleanProperty | IntegerProperty;

export type EventSpec = {
  readonly feature: AnalyticsFeature;
  readonly priority: AnalyticsPriority;
  readonly source: AnalyticsSource;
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
    : number;

/** The properties that one event spec needs. Every property is required. */
export type PropertiesOf<S extends EventSpec> = {
  readonly [K in keyof S['properties']]: PropertyValue<S['properties'][K]>;
};

/** A property value after validation. */
export type AnalyticsValue = string | number | boolean;

/** Count ranges, so an event never carries an exact count of private data. */
export const countBuckets = ['0', '1', '2-10', '11-100', '101+'] as const;

export type CountBucket = (typeof countBuckets)[number];

export function countBucket(count: number): CountBucket {
  if (count <= 0) return '0';
  if (count === 1) return '1';
  if (count <= 10) return '2-10';
  if (count <= 100) return '11-100';
  return '101+';
}

/** Size ranges of a file. */
export const sizeBuckets = ['<100KB', '<1MB', '<10MB', '10MB+'] as const;

export type SizeBucket = (typeof sizeBuckets)[number];

export function sizeBucket(bytes: number): SizeBucket {
  if (bytes < 100_000) return '<100KB';
  if (bytes < 1_000_000) return '<1MB';
  if (bytes < 10_000_000) return '<10MB';
  return '10MB+';
}
