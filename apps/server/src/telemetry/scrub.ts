/**
 * The scrubbing of every item that leaves the process for Sentry.
 *
 * The rules match the log (record 0020): no header, cookie, body, query
 * value, address, email or note text. An error message can hold note text,
 * so an exception keeps its type and its stack, and loses its message. The
 * project settings of Sentry scrub again on arrival, so these two layers do
 * not depend on each other.
 */
import {
  logContextSchema,
  logEventCatalog,
  redactText,
} from '@tidynotebook/logging';
import { redactPath } from '../request-log.ts';

/** The marker that replaces a message that can hold content. */
export const removedMessage = '[removed]';

// The statement text never leaves as an attribute. The Sentry project scrubs
// a value whose name holds "text" to "[Filtered]", so every statement would
// look the same, and the N+1 detector would group them. The scrubbed text
// becomes the name of the span instead.
const queryTextAttributes = ['db.query.text', 'db.statement'] as const;

// Without a statement attribute, Relay gives a database span no description,
// and Queries insights and the N+1 detector read the description only. The
// scrubbed text goes to this attribute. A value that the SDK or an
// integration sets here is never kept, because it can hold the raw text.
const descriptionAttribute = 'sentry.description';

// Each attribute that may leave the process. The SDK and its integrations add
// new attributes in each release, such as a full URL, a peer address or the
// hardware of the host, so every name outside this list is dropped.
const keptAttributes: ReadonlySet<string> = new Set([
  'http.request.method',
  'http.response.status_code',
  'http.route',
  'url.scheme',
  'network.protocol.name',
  'network.protocol.version',
  'fastify.type',
  'hook.name',
  'hook.callback.name',
  'db.system',
  'db.system.name',
  'db.operation',
  'db.operation.name',
  'db.namespace',
  'db.name',
  'db.collection.name',
  'pool',
  'cause',
  'kind',
  'job',
  'http.status_class',
  ...Object.values(logContextSchema).map((field) => field.attribute),
  ...Object.values(logEventCatalog).flatMap(
    (definition): readonly string[] => definition.fields,
  ),
]);

// The SDK attributes that leave. Each other `sentry.` attribute stays out,
// because an SDK release can add one that holds a value, as
// `sentry.status.message` holds the text of an error.
const keptSdkAttributes = new Set([
  'sentry.op',
  'sentry.origin',
  'sentry.source',
  'sentry.environment',
  'sentry.release',
  'sentry.sample_rate',
  'sentry.segment.id',
  'sentry.segment.name',
  'sentry.sdk.name',
  'sentry.sdk.version',
  'sentry.exclusive_time',
  'sentry.parent_span_already_sent',
  'sentry.idle_span_finish_reason',
  'sentry.link.type',
  'sentry.measurement_unit',
  'sentry.measurement_value',
]);

function isKeptAttribute(name: string): boolean {
  return keptSdkAttributes.has(name) || keptAttributes.has(name);
}

// The status codes of a span. A status can also be free text, such as the
// message of an error, so any other value becomes the general error code.
const spanStatusCodes = new Set([
  'ok',
  'error',
  'cancelled',
  'unknown',
  'unknown_error',
  'invalid_argument',
  'deadline_exceeded',
  'not_found',
  'already_exists',
  'permission_denied',
  'resource_exhausted',
  'failed_precondition',
  'aborted',
  'out_of_range',
  'unimplemented',
  'internal_error',
  'unavailable',
  'data_loss',
  'unauthenticated',
]);

function statusCode(status: unknown): string {
  return typeof status === 'string' && spanStatusCodes.has(status)
    ? status
    : 'internal_error';
}

// A quoted literal: a standard string, an escape string or a dollar-quoted
// string. A `$` that a digit follows is a parameter, never a tag.
const quotedLiteral =
  /[eE]'(?:[^'\\]|\\.|'')*'|'(?:[^']|'')*'|\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g;

/**
 * One SQL text, with each quoted literal replaced by `'?'`.
 *
 * The server writes parameterized SQL, so its text is code. A quoted literal
 * can hold a value, so it leaves as `'?'`. The statement keeps its shape, so
 * Sentry does not group two different statements as one repeated query. A
 * text with a quote that no literal closes keeps its first keyword only.
 */
export function scrubQueryText(text: string): string {
  const masked = text.replace(quotedLiteral, "'?'");
  if (!/['$]/.test(masked.replaceAll("'?'", '').replace(/\$\d+/g, '')))
    return masked;
  const verb = /^\s*([a-z]+)/i.exec(text)?.[1]?.toLowerCase() ?? 'query';
  return `${verb} ${removedMessage}`;
}

const httpMethod = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE)$/;

// A route segment that holds no value: a parameter such as `:noteId`, or a
// word of letters. A path with any other segment, such as an id, a token or
// encoded text, is not a template.
const templateSegment = /^(:[A-Za-z][A-Za-z0-9_]*|[a-z]+([-_.][a-z]+)*)?$/;

/** A path that can leave the process, or `null` when it can hold a value. */
function templatePath(rawPath: string): string | null {
  const path = rawPath.split('?')[0] ?? rawPath;
  const redacted = redactPath(path);
  if (redacted !== path) return redacted;
  return path.split('/').every((segment) => templateSegment.test(segment))
    ? path
    : null;
}

function stringAttribute(
  attributes: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined {
  const raw = attributes[name];
  const value =
    raw !== null && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
  return typeof value === 'string' ? value : undefined;
}

/**
 * The name of a span or a trace, without a path value.
 *
 * A span that names its route keeps the route template. Any other name that
 * holds a path keeps the path only when it is a template, and otherwise
 * keeps its method alone.
 */
export function scrubSpanName(
  name: string,
  attributes: Readonly<Record<string, unknown>> = {},
): string {
  const route = stringAttribute(attributes, 'http.route');
  const method = stringAttribute(attributes, 'http.request.method');
  if (route !== undefined)
    return method === undefined ? route : `${method} ${route}`;
  const [first = '', ...rest] = name.split(' ');
  const remainder = rest.join(' ');
  if (httpMethod.test(first)) {
    if (remainder === '') return first;
    if (remainder.startsWith('/')) {
      const path = templatePath(remainder);
      return path === null ? first : `${first} ${path}`;
    }
    return /^[a-z0-9.-]+(:\d+)?$/i.test(remainder) ? name : first;
  }
  if (name.startsWith('/')) return templatePath(name) ?? removedMessage;
  return redactText(name);
}

// The release is `core@` and the 40-character build commit. The
// long-secret rule of `redactText` would replace the commit, so a value of
// exactly this form stays, and any other value is redacted as usual.
const releaseValue = /^core@[0-9a-f]{40}$/;

function scrubAttribute(name: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (name === 'http.route') return value;
  if (name === 'sentry.release' && releaseValue.test(value)) return value;
  if (name === 'url') return templatePath(value) ?? removedMessage;
  if (name === 'sentry.segment.name') return scrubSpanName(value);
  return redactText(value);
}

/** The attributes of a span, a log or a metric, reduced to the kept names. */
export function scrubAttributes(
  attributes: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const scrubbed: Record<string, unknown> = {};
  for (const [name, raw] of Object.entries(attributes)) {
    if (!isKeptAttribute(name)) continue;
    // A raw attribute can be a value or a typed `{ value, type }` pair.
    if (raw !== null && typeof raw === 'object' && 'value' in raw)
      scrubbed[name] = { ...raw, value: scrubAttribute(name, raw.value) };
    else scrubbed[name] = scrubAttribute(name, raw);
  }
  return scrubbed;
}

/** The shape of a streamed span that this module reads and writes. */
export type ScrubbableSpan = {
  name: string;
  status?: string;
  attributes: Record<string, unknown>;
  links?: { attributes?: Record<string, unknown> }[];
};

/** One span, with a template name and the kept attributes only. */
export function scrubSpan<Span extends ScrubbableSpan>(span: Span): Span {
  const scrubbed: Span = { ...span };
  const statement = queryTextAttributes
    .map((name) => stringAttribute(span.attributes, name))
    .find((text) => text !== undefined);
  scrubbed.name =
    statement === undefined
      ? scrubSpanName(span.name, span.attributes)
      : scrubQueryText(statement);
  scrubbed.attributes = scrubAttributes(span.attributes);
  if (statement !== undefined)
    scrubbed.attributes[descriptionAttribute] = scrubbed.name;
  if (span.status !== undefined)
    scrubbed.status = span.status === 'ok' ? 'ok' : 'error';
  if (scrubbed.links !== undefined)
    scrubbed.links = scrubbed.links.map((link) => ({
      ...link,
      ...(link.attributes === undefined
        ? {}
        : { attributes: scrubAttributes(link.attributes) }),
    }));
  return scrubbed;
}

/** The shape of one stack frame that this module reads and writes. */
export type ScrubbableFrame = {
  filename?: string;
  module?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};

/** The shape of an error event that this module reads and writes. */
export type ScrubbableEvent = {
  message?: string;
  transaction?: string;
  request?: {
    url?: string;
    method?: string;
    query_string?: unknown;
    cookies?: unknown;
    headers?: unknown;
    data?: unknown;
    env?: unknown;
  };
  tags?: Record<string, unknown>;
  user?: { id?: string | number; [key: string]: unknown };
  contexts?: Record<string, Record<string, unknown> | undefined>;
  exception?: {
    values?: {
      type?: string;
      value?: string;
      mechanism?: { type?: string; handled?: boolean };
      stacktrace?: { frames?: ScrubbableFrame[] };
    }[];
  };
  breadcrumbs?: ScrubbableBreadcrumb[];
  extra?: unknown;
  server_name?: string;
};

/** The shape of a breadcrumb that this module reads and writes. */
export type ScrubbableBreadcrumb = {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
};

/** One breadcrumb, scrubbed, or `null` to drop it. */
export function scrubBreadcrumb<Crumb extends ScrubbableBreadcrumb>(
  crumb: Crumb,
): Crumb | null {
  if (crumb.category === 'console') return null;
  const scrubbed = { ...crumb };
  if (scrubbed.message !== undefined)
    scrubbed.message = redactText(scrubbed.message);
  if (scrubbed.data !== undefined)
    scrubbed.data = scrubAttributes(scrubbed.data);
  return scrubbed;
}

// The parts of an error event that may leave the process. The request, the
// host contexts, the loaded modules and every extra field stay out.
const keptEventFields = new Set([
  'event_id',
  'timestamp',
  'level',
  'platform',
  'environment',
  'release',
  'dist',
  'sdk',
  'type',
  'logger',
  'fingerprint',
  'message',
  'transaction',
  'request',
  'tags',
  'user',
  'contexts',
  'exception',
  'breadcrumbs',
]);

const keptContexts: Readonly<Record<string, ReadonlySet<string>>> = {
  trace: new Set(['trace_id', 'span_id', 'parent_span_id', 'op', 'status']),
  runtime: new Set(['name', 'version']),
};

/** One stack frame, without its source lines and its variables. */
function scrubFrame(frame: ScrubbableFrame): ScrubbableFrame {
  return {
    ...(frame.filename === undefined ? {} : { filename: frame.filename }),
    ...(frame.module === undefined ? {} : { module: frame.module }),
    ...(frame.function === undefined ? {} : { function: frame.function }),
    ...(frame.lineno === undefined ? {} : { lineno: frame.lineno }),
    ...(frame.colno === undefined ? {} : { colno: frame.colno }),
    ...(frame.in_app === undefined ? {} : { in_app: frame.in_app }),
  };
}

function pick<Value>(
  record: Readonly<Record<string, Value>>,
  kept: ReadonlySet<string>,
): Record<string, Value> {
  return Object.fromEntries(
    Object.entries(record).filter(([name]) => kept.has(name)),
  );
}

/** The route of an event: the one the server gave, or the trace name. */
function eventRoute(event: ScrubbableEvent): string | undefined {
  const tagged = event.tags?.['http.route'];
  if (typeof tagged === 'string') return tagged;
  const path = event.transaction?.split(' ')[1];
  return path?.startsWith('/') ? path : undefined;
}

/**
 * One error event, reduced to the kept fields.
 *
 * The request keeps its method and its route template, never the URL that
 * the client sent, so no token, id or encoded text in a path leaves.
 */
export function scrubEvent<Event extends ScrubbableEvent>(event: Event): Event {
  const scrubbed: Event = { ...event };
  for (const key of Object.keys(scrubbed))
    if (!keptEventFields.has(key)) Reflect.deleteProperty(scrubbed, key);
  if (scrubbed.message !== undefined) scrubbed.message = removedMessage;
  if (scrubbed.transaction !== undefined)
    scrubbed.transaction = scrubSpanName(scrubbed.transaction);
  if (scrubbed.request !== undefined) {
    const route = eventRoute(event);
    const { method } = scrubbed.request;
    scrubbed.request = {
      ...(route === undefined ? {} : { url: scrubSpanName(route) }),
      ...(method === undefined ? {} : { method }),
    };
  }
  if (scrubbed.tags !== undefined)
    scrubbed.tags = scrubAttributes(scrubbed.tags);
  if (scrubbed.user !== undefined)
    scrubbed.user =
      scrubbed.user.id === undefined ? {} : { id: scrubbed.user.id };
  if (scrubbed.contexts !== undefined) {
    const contexts: Record<string, Record<string, unknown>> = {};
    for (const [name, kept] of Object.entries(keptContexts)) {
      const context = scrubbed.contexts[name];
      if (context === undefined) continue;
      const picked = pick(context, kept);
      if ('status' in picked) picked['status'] = statusCode(picked['status']);
      contexts[name] = picked;
    }
    scrubbed.contexts = contexts;
  }
  if (scrubbed.exception?.values !== undefined)
    scrubbed.exception = {
      values: scrubbed.exception.values.map((value) => ({
        ...(value.type === undefined ? {} : { type: value.type }),
        ...(value.value === undefined ? {} : { value: removedMessage }),
        ...(value.mechanism === undefined
          ? {}
          : {
              mechanism: {
                ...(value.mechanism.type === undefined
                  ? {}
                  : { type: value.mechanism.type }),
                ...(value.mechanism.handled === undefined
                  ? {}
                  : { handled: value.mechanism.handled }),
              },
            }),
        ...(value.stacktrace?.frames === undefined
          ? {}
          : {
              stacktrace: {
                frames: value.stacktrace.frames.map(scrubFrame),
              },
            }),
      })),
    };
  if (scrubbed.breadcrumbs !== undefined)
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.flatMap((crumb) => {
      const kept = scrubBreadcrumb(crumb);
      return kept === null ? [] : [kept];
    });
  return scrubbed;
}
