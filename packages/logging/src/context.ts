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

function pattern(expression: RegExp): (value: unknown) => string | undefined {
  return (value) =>
    typeof value === 'string' && expression.test(value) ? value : undefined;
}

function oneOf<const Values extends readonly string[]>(
  values: Values,
): (value: unknown) => Values[number] | undefined {
  return (value) => values.find((entry) => entry === value);
}

/** An opaque identifier: a UUID, a nanoid or a similar token of a record. */
const opaqueId = pattern(/^[A-Za-z0-9_-]{1,64}$/);

/** The schema of every context field, in the order of a record. */
export const logContextSchema = {
  // The server accepts the request id of a proxy in this form.
  requestId: {
    attribute: 'request.id',
    parse: pattern(/^[A-Za-z0-9._-]{1,128}$/),
  },
  traceId: { attribute: 'trace.id', parse: pattern(/^[0-9a-f]{32}$/) },
  spanId: { attribute: 'span.id', parse: pattern(/^[0-9a-f]{16}$/) },
  accountId: { attribute: 'account.id', parse: opaqueId },
  workspaceId: { attribute: 'workspace.id', parse: opaqueId },
  operationId: {
    attribute: 'operation.id',
    parse: pattern(/^[A-Za-z][A-Za-z0-9]{0,63}$/),
  },
  routeGroup: { attribute: 'route.group', parse: oneOf(routeGroups) },
  clientKind: { attribute: 'client.kind', parse: oneOf(clientKinds) },
  jobName: { attribute: 'job.name', parse: pattern(/^[a-z][a-z0-9-]{0,31}$/) },
  release: {
    attribute: 'service.version',
    parse: pattern(/^[A-Za-z0-9._+-]{1,64}$/),
  },
  environment: {
    attribute: 'deployment.environment',
    parse: pattern(/^[a-z0-9][a-z0-9-]{0,31}$/),
  },
} as const;

/** The name of one context field. */
export type LogContextField = keyof typeof logContextSchema;

/** The context that a record carries. Every field is optional. */
export type LogContext = {
  readonly [Field in LogContextField]?: Exclude<
    ReturnType<(typeof logContextSchema)[Field]['parse']>,
    undefined
  >;
};

/** The context fields in schema order. */
export const logContextFields = Object.keys(logContextSchema).filter(
  (name): name is LogContextField => name in logContextSchema,
);

/**
 * Keeps each field whose value fits its parser and drops the rest.
 *
 * Every context that reaches a record passes here, also a context that a
 * caller built by hand, so a wrong value never reaches the log.
 */
export function parseLogContext(
  input: Readonly<Record<string, unknown>>,
): LogContext {
  const parsed: Record<string, string> = {};
  for (const field of logContextFields) {
    const value = logContextSchema[field].parse(input[field]);
    if (value !== undefined) parsed[field] = value;
  }
  return parsed;
}

/**
 * The export attributes of the context fields of one record.
 *
 * A sink that sends a record to a log platform names each field by its
 * attribute, so a search by account or by workspace uses one stable name.
 */
export function contextAttributes(
  record: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> {
  const attributes: Record<string, string> = {};
  for (const field of logContextFields) {
    const value = logContextSchema[field].parse(record[field]);
    if (value !== undefined)
      attributes[logContextSchema[field].attribute] = value;
  }
  return attributes;
}
