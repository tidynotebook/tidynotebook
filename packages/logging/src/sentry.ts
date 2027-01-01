/**
 * The scrubbing of every item that a service sends to Sentry.
 *
 * The rules match the log: no header, cookie, body, query value, address,
 * email or note text. An error message can hold any of them, so an exception
 * keeps its type and its stack, and loses its message. A code of a closed set
 * (`faults.ts`) takes the place of the message. The project settings of
 * Sentry scrub again on arrival, so these two layers do not depend on each
 * other.
 *
 * Each service gives the names of its own attributes and the rule for its own
 * paths. This module does not import the SDK.
 */
import { faultCode, type FaultCode } from './faults.ts';
import { redactText } from './redact.ts';

export {
  createFailureStreaks,
  createOutageWatch,
  createRepeatLimit,
  driverFailureCode,
  faultCode,
  lastingMs,
  networkCodes,
  readSafely,
  type FaultCode,
} from './faults.ts';

export {
  isEnvironmentName,
  isSampleRate,
  readDsn,
  SentrySettingsError,
} from './sentry-settings.ts';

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

/**
 * The attributes that leave every service. The SDK and its integrations add new
 * ones in each release, such as a full URL, a peer address or the hardware of
 * the host, so a name that no list here and no list of the service holds is
 * dropped.
 */
const sharedAttributes = [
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
] as const;

// The SDK attributes that leave. Each other `sentry.` attribute stays out,
// because an SDK release can add one that holds a value, as
// `sentry.status.message` holds the text of an error.
const sdkAttributes = [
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
] as const;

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

function stringAttribute(
  attributes: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined {
  const raw = attributes[name];
  const value =
    raw !== null && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
  return typeof value === 'string' ? value : undefined;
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

function scrubContexts(
  contexts: NonNullable<ScrubbableEvent['contexts']>,
): Record<string, Record<string, unknown>> {
  const scrubbed: Record<string, Record<string, unknown>> = {};
  for (const [name, kept] of Object.entries(keptContexts)) {
    const context = contexts[name];
    if (context === undefined) continue;
    const picked = pick(context, kept);
    if ('status' in picked) picked['status'] = statusCode(picked['status']);
    scrubbed[name] = picked;
  }
  return scrubbed;
}

/** One exception, with its type and its stack, and `text` for its message. */
function scrubException(
  value: ScrubbableException,
  text: string,
): ScrubbableException {
  const { type, mechanism, stacktrace } = value;
  return {
    ...(type === undefined ? {} : { type }),
    ...(value.value === undefined ? {} : { value: text }),
    ...(mechanism === undefined
      ? {}
      : {
          mechanism: {
            ...(mechanism.type === undefined ? {} : { type: mechanism.type }),
            ...(mechanism.handled === undefined
              ? {}
              : { handled: mechanism.handled }),
          },
        }),
    ...(stacktrace?.frames === undefined
      ? {}
      : { stacktrace: { frames: stacktrace.frames.map(scrubFrame) } }),
  };
}

/** Scrubs the trace name in the header of an envelope. */
function scrubTraceName(header: object, scrub: (name: string) => string): void {
  const trace: unknown = 'trace' in header ? header.trace : undefined;
  if (
    typeof trace === 'object' &&
    trace !== null &&
    'transaction' in trace &&
    typeof trace.transaction === 'string'
  )
    trace.transaction = scrub(trace.transaction);
}

/** The route of an event: the one the server gave, or the trace name. */
function eventRoute(event: ScrubbableEvent): string | undefined {
  const tagged = event.tags?.['http.route'];
  if (typeof tagged === 'string') return tagged;
  const path = event.transaction?.split(' ')[1];
  return path?.startsWith('/') ? path : undefined;
}

/**
 * The data collection of the SDK, all off. Each default collects data that can
 * hold note text, personal data or a credential, such as a body, a tool
 * argument or a stack variable. The scrubbing is the second layer.
 */
export const noDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
  hostName: false,
};

/** The shape of one stack frame that this module reads and writes. */
export type ScrubbableFrame = {
  filename?: string;
  module?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};

type ScrubbableException = {
  type?: string;
  value?: string;
  mechanism?: { type?: string; handled?: boolean };
  stacktrace?: { frames?: ScrubbableFrame[] };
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
    values?: ScrubbableException[];
  };
  fingerprint?: string[];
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

/** The shape of a streamed span that this module reads and writes. */
export type ScrubbableSpan = {
  name: string;
  status?: string;
  attributes: Record<string, unknown>;
  links?: { attributes?: Record<string, unknown> }[];
};

/** What one service lets out of the process beside the shared rules. */
export type ScrubRules = {
  /** The names of its attributes. Every other name is dropped. */
  readonly attributes: readonly string[];
  /** The part of a path that can leave, or `null` when none can. */
  readonly path: (path: string) => string | null;
  /**
   * The exact form of its release. The long-secret rule of `redactText` would
   * replace a build commit, so a value of this form stays.
   */
  readonly release?: RegExp;
  /**
   * The exact form of each attribute that names a build. A value of the form
   * stays, also when `redactText` takes it for a secret. Each other value of
   * the attribute is removed, so no token can leave in it.
   */
  readonly buildForms?: Readonly<Record<string, RegExp>>;
  /**
   * The code of a fault that only this service knows. It answers a code that
   * the service writes itself, never a value that it reads from the error.
   */
  readonly faultCode?: (error: object) => FaultCode | null;
};

/**
 * The scrubbed exceptions of an event, with the code of its fault in place of
 * the last message. The last exception is the one that was thrown, and it
 * names the issue.
 */
function nameFault(
  values: readonly ScrubbableException[] | undefined,
  fault: FaultCode | null,
): Pick<ScrubbableEvent, 'exception' | 'fingerprint'> {
  if (values === undefined) return {};
  const thrown = values.length - 1;
  const exception = {
    values: values.map((value, index) =>
      scrubException(
        value,
        index === thrown && fault !== null ? fault.code : removedMessage,
      ),
    ),
  };
  if (fault === null) return { exception };
  return {
    exception,
    fingerprint: fault.outage
      ? [values[thrown]?.type ?? 'Error', fault.code]
      : ['{{ default }}', fault.code],
  };
}

/** The text that two scrubbed events of one fault share. */
export function faultKey(event: ScrubbableEvent): string {
  const { fingerprint } = event;
  return JSON.stringify(
    fingerprint !== undefined && fingerprint[0] !== '{{ default }}'
      ? fingerprint
      : [fingerprint, event.message, event.exception],
  );
}

/** What leaves of an attribute that names a build, or `undefined` for each
 * other attribute. */
function buildAttribute(
  service: ScrubRules,
  name: string,
  value: string,
): string | undefined {
  const form = service.buildForms?.[name];
  if (form !== undefined) return form.test(value) ? value : removedMessage;
  return name === 'sentry.release' && service.release?.test(value) === true
    ? value
    : undefined;
}

/** Builds the scrubbing of one service. */
export function createScrubber(service: ScrubRules) {
  const names: ReadonlySet<string> = new Set([
    ...sharedAttributes,
    ...sdkAttributes,
    ...service.attributes,
  ]);

  function scrubAttribute(name: string, value: unknown): unknown {
    if (typeof value !== 'string') return value;
    if (name === 'http.route') return value;
    const build = buildAttribute(service, name, value);
    if (build !== undefined) return build;
    if (name === 'url') return service.path(value) ?? removedMessage;
    if (name === 'sentry.segment.name') return scrubSpanName(value);
    return redactText(value);
  }

  /** The attributes of a span, a log or a metric, reduced to the kept names. */
  function scrubAttributes(
    attributes: Readonly<Record<string, unknown>>,
  ): Record<string, unknown> {
    const scrubbed: Record<string, unknown> = {};
    for (const [name, raw] of Object.entries(attributes)) {
      if (!names.has(name)) continue;
      // A raw attribute can be a value or a typed `{ value, type }` pair.
      if (raw !== null && typeof raw === 'object' && 'value' in raw)
        scrubbed[name] = { ...raw, value: scrubAttribute(name, raw.value) };
      else scrubbed[name] = scrubAttribute(name, raw);
    }
    return scrubbed;
  }

  /**
   * The name of a span or a trace, without a path value.
   *
   * A span that names its route keeps the route template. Any other name that
   * holds a path keeps what the service lets out of that path, and
   * otherwise keeps its method alone.
   */
  function scrubSpanName(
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
        const path = service.path(remainder);
        return path === null ? first : `${first} ${path}`;
      }
      return /^[a-z0-9.-]+(:\d+)?$/i.test(remainder) ? name : first;
    }
    if (name.startsWith('/')) return service.path(name) ?? removedMessage;
    return redactText(name);
  }

  /** One span, with a template name and the kept attributes only. */
  function scrubSpan<Span extends ScrubbableSpan>(span: Span): Span {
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

  /** One breadcrumb, scrubbed, or `null` to drop it. */
  function scrubBreadcrumb<Crumb extends ScrubbableBreadcrumb>(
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

  /**
   * One error event, reduced to the kept fields.
   *
   * The request keeps its method and its route template, never the URL that
   * the client sent, so no token, id or encoded text in a path leaves.
   *
   * `error` is the thrown value of the event. Its code names the issue, and
   * two codes are two issues. An event without `error` keeps no code.
   */
  function scrubEvent<Event extends ScrubbableEvent>(
    event: Event,
    error?: unknown,
  ): Event {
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
      scrubbed.contexts = scrubContexts(scrubbed.contexts);
    }
    const fault = faultCode(error, service.faultCode);
    Object.assign(scrubbed, nameFault(event.exception?.values, fault));
    if (scrubbed.breadcrumbs !== undefined)
      scrubbed.breadcrumbs = scrubbed.breadcrumbs.flatMap((crumb) => {
        const kept = scrubBreadcrumb(crumb);
        return kept === null ? [] : [kept];
      });
    return scrubbed;
  }

  /** One log or one metric, with the kept attributes only. */
  function scrubItem<Item extends { attributes?: Record<string, unknown> }>(
    item: Item,
  ): Item {
    return item.attributes === undefined
      ? item
      : { ...item, attributes: scrubAttributes(item.attributes) };
  }

  /**
   * A transport that scrubs the trace name of each envelope header. The header
   * repeats the name for dynamic sampling, outside every item that the
   * callbacks of the SDK see.
   */
  function scrubTransport<
    Envelope extends { readonly 0: object },
    Sent,
    Flushed,
  >(transport: {
    readonly send: (envelope: Envelope) => Sent;
    readonly flush: (timeout?: number) => Flushed;
  }) {
    return {
      send: (envelope: Envelope): Sent => {
        scrubTraceName(envelope[0], scrubSpanName);
        return transport.send(envelope);
      },
      flush: (timeout?: number): Flushed => transport.flush(timeout),
    };
  }

  return {
    scrubAttributes,
    scrubBreadcrumb,
    scrubEvent,
    scrubItem,
    scrubSpan,
    scrubSpanName,
    scrubTransport,
  };
}
