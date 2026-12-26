/** What the other packages use of product analytics. */
export {
  analyticsCatalog,
  analyticsCatalogVersion,
  analyticsEventNames,
  analyticsSpec,
  analyticsToolNames,
  isAnalyticsEventName,
  type AnalyticsCatalog,
  type AnalyticsEventName,
  type AnalyticsEventOf,
  type AnalyticsProperties,
} from './catalog.ts';
export {
  analyticsFeatures,
  analyticsPriorities,
  analyticsOwners,
  analyticsSources,
  type AnalyticsConsent,
  type AnalyticsFeature,
  type AnalyticsPriority,
  type AnalyticsOwner,
  type AnalyticsSource,
  type AnalyticsValue,
  type EventSpec,
  type PropertiesOf,
  type PropertySpec,
} from './model.ts';
export {
  countBucket,
  countBuckets,
  sizeBucket,
  sizeBuckets,
  type CountBucket,
  type SizeBucket,
} from './buckets.ts';
export { linkRef, noSignUpRef, readSignUpRef } from './sign-up-ref.ts';
export {
  checkAnalyticsEvent,
  type AnalyticsCheck,
  type AnalyticsEvent,
  type AnalyticsProblem,
} from './validate.ts';
export {
  analyticsAllows,
  defaultAnalyticsPolicy,
  meetsPriority,
  readAnalyticsPolicy,
  readDisabledEvents,
  type AnalyticsPolicy,
  type DisabledEventsRead,
} from './policy.ts';
