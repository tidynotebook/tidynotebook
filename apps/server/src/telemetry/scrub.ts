/**
 * The scrubbing of every item that leaves the process for Sentry.
 *
 * The rules match the log (record 0020): no header, cookie, body, query
 * value, address, email or note text. An error message can hold note text,
 * so an exception keeps its type and its stack, and loses its message. The
 * project settings of Sentry scrub again on arrival, so these two layers do
 * not depend on each other.
 */
import { redactText } from '@notesapp/logging';
import { redactUrl } from '../request-log.ts';

/** The marker that replaces a message that can hold content. */
export const removedMessage = '[removed]';

const urlAttributes = new Set([
  'url',
  'url.full',
  'url.path',
  'url.query',
  'http.url',
  'http.target',
  'http.route',
]);

const queryTextAttributes = new Set(['db.statement', 'db.query.text']);

const droppedAttributes = new Set([
  'client.address',
  'http.client_ip',
  'net.peer.ip',
  'user.email',
  'user.ip_address',
  'user.name',
  'user_agent.original',
  'http.user_agent',
  'http.request.header.cookie',
  'http.request.header.authorization',
]);

/**
 * One SQL text, kept only when it holds no literal.
 *
 * The server writes parameterized SQL, so its text is code and holds no
 * value. A statement with a quoted literal keeps its first keyword only.
 */
export function scrubQueryText(text: string): string {
  if (!/['$]/.test(text.replace(/\$\d+/g, ''))) return text;
  const verb = /^\s*([a-z]+)/i.exec(text)?.[1]?.toLowerCase() ?? 'query';
  return `${verb} ${removedMessage}`;
}

function scrubAttribute(name: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (urlAttributes.has(name)) return redactUrl(value);
  if (queryTextAttributes.has(name)) return scrubQueryText(value);
  return redactText(value);
}

/** The attributes of a span, a log or a metric, scrubbed. */
export function scrubAttributes(
  attributes: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const scrubbed: Record<string, unknown> = {};
  for (const [name, raw] of Object.entries(attributes)) {
    if (droppedAttributes.has(name) || name.startsWith('http.request.header.'))
      continue;
    // A raw attribute can be a value or a typed `{ value, type }` pair.
    if (raw !== null && typeof raw === 'object' && 'value' in raw)
      scrubbed[name] = { ...raw, value: scrubAttribute(name, raw.value) };
    else scrubbed[name] = scrubAttribute(name, raw);
  }
  return scrubbed;
}

/** The shape of an error event that this module reads and writes. */
export type ScrubbableEvent = {
  message?: string;
  request?: {
    url?: string;
    method?: string;
    query_string?: unknown;
    cookies?: unknown;
    headers?: unknown;
    data?: unknown;
    env?: unknown;
  };
  user?: { id?: string | number; [key: string]: unknown };
  exception?: { values?: { type?: string; value?: string }[] };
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

/** One error event, scrubbed. */
export function scrubEvent<Event extends ScrubbableEvent>(event: Event): Event {
  const scrubbed: Event = { ...event };
  if (scrubbed.message !== undefined) scrubbed.message = removedMessage;
  if (scrubbed.request !== undefined) {
    const { url, method } = scrubbed.request;
    scrubbed.request = {
      ...(url === undefined ? {} : { url: redactUrl(url) }),
      ...(method === undefined ? {} : { method }),
    };
  }
  if (scrubbed.user !== undefined)
    scrubbed.user =
      scrubbed.user.id === undefined ? {} : { id: scrubbed.user.id };
  if (scrubbed.exception?.values !== undefined)
    scrubbed.exception = {
      values: scrubbed.exception.values.map((value) => ({
        ...value,
        ...(value.value === undefined ? {} : { value: removedMessage }),
      })),
    };
  if (scrubbed.breadcrumbs !== undefined)
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.flatMap((crumb) => {
      const kept = scrubBreadcrumb(crumb);
      return kept === null ? [] : [kept];
    });
  delete scrubbed.extra;
  delete scrubbed.server_name;
  return scrubbed;
}
