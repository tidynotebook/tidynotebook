/**
 * The context of the request or the job that runs now.
 *
 * One AsyncLocalStorage holds it, so every record that the work writes gets
 * the request id, the account, the workspace and the other fields of the
 * schema in `@tidynotebook/logging` without a call site that binds them. Each
 * value passes that schema, so a wrong value is dropped and never logged.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { trace } from '@opentelemetry/api';
import {
  contextAttributes,
  parseLogContext,
  type LogContext,
  type RouteGroup,
} from '@tidynotebook/logging';
import type {
  FastifyInstance,
  FastifyRequest,
  FastifyServerOptions,
} from 'fastify';

type MutableContext = {
  -readonly [Field in keyof LogContext]: LogContext[Field];
};

const storage = new AsyncLocalStorage<MutableContext>();

/**
 * The context of each request, also after its asynchronous scope ends.
 *
 * Fastify runs the response hook outside the scope of the request hook, so
 * the request log reads the context from here.
 */
const requestContexts = new WeakMap<FastifyRequest, MutableContext>();

/** The fields of the whole process: the release and the environment. */
let processContext: LogContext = {};

/** Sets the fields that every record of this process carries. */
export function setProcessLogContext(
  context: Readonly<Record<string, unknown>>,
): void {
  processContext = parseLogContext(context);
}

/**
 * The context of the work that runs now, with the active trace.
 *
 * The trace id comes from the OpenTelemetry API. With no telemetry SDK the
 * API has no active span, so a record has no trace id.
 */
export function currentLogContext(): LogContext {
  const span = trace.getActiveSpan()?.spanContext();
  return {
    ...processContext,
    ...storage.getStore(),
    ...(span === undefined
      ? {}
      : parseLogContext({ traceId: span.traceId, spanId: span.spanId })),
  };
}

/** The context of one request, for a hook that runs outside its scope. */
export function requestLogContext(request: FastifyRequest): LogContext {
  return { ...processContext, ...requestContexts.get(request) };
}

/**
 * Adds fields to the context of the work that runs now.
 *
 * A field that is already set stays as it is, so a later step cannot change
 * the account or the request of a record.
 */
export function addLogContext(fields: LogContext): void {
  const store = storage.getStore();
  if (store === undefined) return;
  const parsed = parseLogContext(fields);
  for (const [name, value] of Object.entries(parsed))
    if (!(name in store)) Reflect.set(store, name, value);
}

/**
 * Adds fields to the context of one request.
 *
 * The active span gets the same fields as attributes, so a trace search by
 * account or by workspace uses the names of a log search.
 */
export function addRequestLogContext(
  request: FastifyRequest,
  fields: LogContext,
): void {
  const store = requestContexts.get(request);
  if (store === undefined) return;
  const parsed = parseLogContext(fields);
  for (const [name, value] of Object.entries(parsed))
    if (!(name in store)) Reflect.set(store, name, value);
  trace.getActiveSpan()?.setAttributes(contextAttributes(store));
}

/** Runs one job in a context of its own. */
export function withJobContext<T>(
  job: string,
  run: () => Promise<T>,
): Promise<T> {
  return storage.run(
    { ...parseLogContext({ jobName: job, clientKind: 'job' }) },
    run,
  );
}

/**
 * The group of one route template.
 *
 * It decides the route label of a record and a span. The template holds no
 * identifier, so the set stays small.
 */
export function routeGroupOf(
  method: string,
  template: string | undefined,
): RouteGroup {
  if (template === undefined) return 'unmatched';
  if (
    template.startsWith('/api/health') ||
    template === '/api/ready' ||
    template.startsWith('/health/')
  )
    return 'health';
  if (
    template === '/mcp' ||
    template.startsWith('/.well-known/oauth-protected-resource')
  )
    return 'mcp';
  if (
    template.startsWith('/api/auth/') ||
    template.startsWith('/api/registrations') ||
    template.startsWith('/oauth') ||
    template.startsWith('/.well-known/')
  )
    return 'auth';
  if (template.startsWith('/api/sync/') || template.includes('/sync/'))
    return 'sync';
  if (/\/(imports|export)(\/|$)/.test(template)) return 'transfer';
  if (template.startsWith('/published')) return 'published';
  if (template.startsWith('/api/operator/')) return 'operator';
  if (template.startsWith('/api/'))
    return ['GET', 'HEAD', 'OPTIONS'].includes(method)
      ? 'api_read'
      : 'api_write';
  return 'static';
}

const workspacePattern = /^[A-Za-z0-9_-]{1,64}$/;

/** The workspace of a request from its route parameters, if it names one. */
function workspaceOf(request: FastifyRequest): string | undefined {
  const params = request.params;
  if (
    params === null ||
    typeof params !== 'object' ||
    !('workspaceId' in params)
  )
    return undefined;
  const value = params.workspaceId;
  return typeof value === 'string' && workspacePattern.test(value)
    ? value
    : undefined;
}

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The request id of a log record. The answer echoes a caller's id by
 * contract, but a caller can put words in it, so a record keeps only an id of
 * the UUID form and a new UUID for any other value.
 */
export function logRequestId(id: string): string {
  return uuidPattern.test(id) ? id.toLowerCase() : randomUUID();
}

const requestLogIds = new WeakMap<object, string>();

/**
 * The one log request id of an incoming request. The child logger of
 * Fastify and the log context both read it, so every record of the request
 * names the same id and none names the id that the caller sent.
 */
export function logRequestIdOf(raw: object, id: unknown): string {
  const known = requestLogIds.get(raw);
  if (known !== undefined) return known;
  const made = typeof id === 'string' ? logRequestId(id) : randomUUID();
  requestLogIds.set(raw, made);
  return made;
}

/**
 * The child logger of each request. Fastify binds the request id, which
 * echoes the caller's id, so the binding is the log id instead.
 */
export const requestChildLogger: NonNullable<
  FastifyServerOptions['childLoggerFactory']
> = (parent, bindings, childOptions, raw) =>
  parent.child(
    { ...bindings, reqId: logRequestIdOf(raw, bindings.reqId) },
    childOptions,
  );

/**
 * Starts the context of each request.
 *
 * The request hook runs the rest of the request in the store, which is the
 * one form of a Fastify hook that keeps an AsyncLocalStorage scope. The
 * handler hook adds the workspace of the route, after the parameters exist.
 */
export function attachLogContext(app: FastifyInstance): void {
  app.addHook('onRequest', (request, _reply, done) => {
    const operationId = request.routeOptions.config.operationId;
    const store: MutableContext = {
      ...parseLogContext({
        requestId: logRequestIdOf(request.raw, request.id),
        routeGroup: routeGroupOf(request.method, request.routeOptions.url),
        operationId,
      }),
    };
    requestContexts.set(request, store);
    storage.run(store, done);
  });
  app.addHook('preHandler', async (request) => {
    const workspaceId = workspaceOf(request);
    if (workspaceId !== undefined)
      addRequestLogContext(request, { workspaceId });
  });
}
