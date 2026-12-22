/**
 * The one schema of the context that every record can carry.
 *
 * A context field is not an event field: the server adds it from the request
 * or the job that runs, and no call site writes it. Each entry names its
 * parser and its export attribute. To add a field, add one entry here. The
 * type of `LogContext`, the validation and the attribute map follow from it.
 *
 * A parser returns `undefined` for a value that does not fit, so a wrong
 * value is dropped and never logged. No field can hold free text.
 */
import { defineContext, oneOf, pattern, type ContextOf } from './define.ts';

/** The groups of routes. It is a metric and search label, so the set is closed. */
export const routeGroups = [
  'api_read',
  'api_write',
  'auth',
  'sync',
  'mcp',
  'transfer',
  'published',
  'operator',
  'health',
  'static',
  'unmatched',
] as const;

/** One group of routes. */
export type RouteGroup = (typeof routeGroups)[number];

/** How the caller reached the server. */
export const clientKinds = [
  'web',
  'api_key',
  'mcp',
  'operator',
  // The deploy tool, over the private network.
  'deploy',
  'anonymous',
  'job',
  'system',
] as const;

/** One kind of caller. */
export type ClientKind = (typeof clientKinds)[number];

/** An opaque identifier: a UUID, a nanoid or a similar token of a record. */
const opaqueId = pattern(/^[A-Za-z0-9_-]{1,64}$/);

/** The fields of one request that every service names in the same way. */
export const requestFields = {
  // The server accepts the request id of a proxy in this form.
  requestId: {
    attribute: 'request.id',
    parse: pattern(/^[A-Za-z0-9._-]{1,128}$/),
  },
  traceId: { attribute: 'trace.id', parse: pattern(/^[0-9a-f]{32}$/) },
  spanId: { attribute: 'span.id', parse: pattern(/^[0-9a-f]{16}$/) },
  accountId: { attribute: 'account.id', parse: opaqueId },
} as const;

/** The fields of one process that every service names in the same way. */
export const processFields = {
  release: {
    attribute: 'service.version',
    parse: pattern(/^[A-Za-z0-9._+-]{1,64}$/),
  },
  environment: {
    attribute: 'deployment.environment',
    parse: pattern(/^[a-z0-9][a-z0-9-]{0,31}$/),
  },
} as const;

/** The schema of every context field, in the order of a record. */
export const logContextSchema = {
  ...requestFields,
  workspaceId: { attribute: 'workspace.id', parse: opaqueId },
  operationId: {
    attribute: 'operation.id',
    parse: pattern(/^[A-Za-z][A-Za-z0-9]{0,63}$/),
  },
  routeGroup: { attribute: 'route.group', parse: oneOf(routeGroups) },
  clientKind: { attribute: 'client.kind', parse: oneOf(clientKinds) },
  jobName: { attribute: 'job.name', parse: pattern(/^[a-z][a-z0-9-]{0,31}$/) },
  ...processFields,
} as const;

/** The name of one context field. */
export type LogContextField = keyof typeof logContextSchema;

/** The context that a record carries. Every field is optional. */
export type LogContext = ContextOf<typeof logContextSchema>;

/** The rules of the context fields. */
export const logContextRules = defineContext(logContextSchema);

export const {
  fields: logContextFields,
  parse: parseLogContext,
  attributes: contextAttributes,
} = logContextRules;
