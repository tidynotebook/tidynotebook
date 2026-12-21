/**
 * The service operations: liveness and readiness.
 *
 * The contract declares each answer at two addresses. `/api/health` and
 * `/api/ready` serve the application, and `/health` and `/ready` serve a load
 * balancer or an orchestrator that probes a fixed root path. Each pair is one
 * function under two operation ids, so the two addresses cannot drift apart.
 *
 * Readiness answers the stop of the process before it runs a probe, so a
 * process that drains reports that it accepts no new traffic and touches no
 * resource that its own stop is closing. Liveness stays at 200 through the
 * stop, because the process still runs and nothing should replace it.
 *
 * The database probes share one read through a pool reserved for readiness.
 */
import { access, constants } from 'node:fs/promises';
import type { OperationId } from '@tidynotebook/api-contract';
import type { Logger } from '@tidynotebook/logging';
import type {
  DatabaseProbeResult,
  ObjectStore,
} from '@tidynotebook/storage-server';
import { requiredSchemaVersion } from '@tidynotebook/storage-server';
import type { ServerConfig } from '../config.ts';
import type { ServiceLifecycle } from '../lifecycle.ts';
import { createServerLogger } from '../logging.ts';
import { readProperty } from '../values.ts';
import { isUntrusted } from '../edge-trust.ts';
import type {
  HandlerMap,
  HandlerResult,
  OperationHandler,
} from '../plugins/register.ts';
import { createProblem, problemMediaType } from '../plugins/problem.ts';

const jsonMediaType = 'application/json';

/** Readiness of one startup requirement. */
export type ReadinessCheck = {
  readonly name: string;
  readonly status: 'ok' | 'degraded';
  readonly detail?: string;
};

/**
 * One startup requirement that readiness reports.
 *
 * `src/composition/stores.ts` wires the default probe list at startup, and
 * that list holds the configuration probe, the storage probe, and the two
 * database probes.
 * The list stays injectable, so a test can supply its own probe and force a
 * degraded report.
 */
export type ReadinessProbe = () => Promise<ReadinessCheck>;

/** Reads the state of the database that the deployment serves from. */
export type DatabaseRead = () => Promise<DatabaseProbeResult>;

/** How long one readiness read of the database may take. */
export const databaseReadTimeoutMs = 1000;

/** How long one readiness read of the object store may take. */
export const storeReadTimeoutMs = 3000;

/** The answer of a read that did not complete. */
const unreachableDatabase: DatabaseProbeResult = {
  reachable: false,
  schemaVersion: null,
};

/** Amount of readiness information the caller asked for. */
function readDetailLevel(query: unknown): 'summary' | 'full' {
  return readProperty(query, 'detail') === 'summary' ? 'summary' : 'full';
}

/**
 * The configuration probe.
 *
 * The storage probe and the two database probes live next to it, and
 * `src/composition/stores.ts` wires them into the probe list at startup.
 */
export function configurationProbe(config: ServerConfig): ReadinessProbe {
  return () =>
    Promise.resolve(
      config.servedOrigins.length > 0
        ? {
            name: 'configuration',
            status: 'ok',
            detail: 'Configuration was validated at startup.',
          }
        : {
            name: 'configuration',
            status: 'degraded',
            detail: 'The deployment serves no origin.',
          },
    );
}

/**
 * Checks the storage of the server: the directory of the files of one
 * request, and the object store that holds every byte a later request reads
 * (record 0192). With the file store the two are one directory.
 */
export function storageProbe(
  storageRoot: string,
  objects: ObjectStore,
): ReadinessProbe {
  return async () => {
    try {
      await access(storageRoot, constants.R_OK | constants.W_OK);
    } catch {
      return {
        name: 'storage',
        status: 'degraded',
        detail: 'Storage directory is not accessible or writable.',
      };
    }
    // A store that never answers must not hold the readiness answer, as a
    // database that drops every packet does not (record 0192).
    const [available, multipart] = await Promise.all([
      withDeadline(() => objects.probe(), storeReadTimeoutMs, false),
      withDeadline(
        () =>
          objects.probeMultipartListing?.(
            AbortSignal.timeout(storeReadTimeoutMs),
          ) ?? Promise.resolve('ok' as const),
        storeReadTimeoutMs,
        'unavailable' as const,
      ),
    ]);
    if (multipart === 'denied')
      return {
        name: 's3_list_multipart_uploads_permission',
        status: 'degraded',
        detail:
          'The object store denies ListMultipartUploads. Check s3:ListBucketMultipartUploads on the bucket.',
      };
    if (!available)
      return {
        name: 'storage',
        status: 'degraded',
        detail: 'The object store does not answer.',
      };
    if (multipart === 'unavailable')
      return {
        name: 's3_list_multipart_uploads',
        status: 'degraded',
        detail:
          'The object store did not complete the ListMultipartUploads check.',
      };
    return {
      name: 'storage',
      status: 'ok',
      detail:
        objects.kind === 'filesystem'
          ? 'Storage directory is accessible and writable.'
          : 'Storage directory is accessible and writable, and the object store answers.',
    };
  };
}

/**
 * Bounds a read with a deadline.
 *
 * A database that refuses a connection answers at once, but a host that drops
 * every packet answers never. The probe must still report, so a read that
 * passes its deadline gives the late answer instead. The answer always
 * arrives, and the timer is cleared as soon as the read wins, so the deadline
 * bounds the answer. The read must set its own I/O deadlines.
 */
export function withDeadline<T>(
  read: () => Promise<T>,
  milliseconds: number,
  late: T,
): Promise<T> {
  return new Promise<T>((accept) => {
    const timer = setTimeout(() => accept(late), milliseconds);
    const answer = (value: T): void => {
      clearTimeout(timer);
      accept(value);
    };
    void read().then(answer, () => answer(late));
  });
}

/**
 * Shares one running read between the callers that ask while it runs.
 *
 * The database check and the migration check read the same state, and
 * readiness starts them together, so one request makes one round trip over one
 * pooled connection. A caller that arrives while a read runs reads that same
 * answer, which is at most one round trip old.
 */
export function singleFlight<T>(read: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return (): Promise<T> => {
    if (pending !== null) return pending;
    const clear = (): void => {
      pending = null;
    };
    const started = read();
    pending = started;
    void started.then(clear, clear);
    return started;
  };
}

/** Reports whether the database answers at all. */
export function databaseProbe(read: DatabaseRead): ReadinessProbe {
  return async () => {
    const state = await read();
    return state.reachable
      ? {
          name: 'database',
          status: 'ok',
          detail: 'Database connection is healthy.',
        }
      : {
          name: 'database',
          status: 'degraded',
          detail: 'Database connection failed.',
        };
  };
}

/**
 * Compares the applied migration count with the version this release needs.
 *
 * A probe address takes no account, so its detail names no version number: a
 * number tells any caller which release runs here.
 */
export function migrationProbe(read: DatabaseRead): ReadinessProbe {
  return async () => {
    const state = await read();
    const version = state.schemaVersion;
    if (version === null)
      return {
        name: 'migration',
        status: 'degraded',
        detail: 'The database reports no schema version.',
      };
    if (version >= requiredSchemaVersion)
      return {
        name: 'migration',
        status: 'ok',
        detail: 'Database schema migrations are complete.',
      };
    return {
      name: 'migration',
      status: 'degraded',
      detail: 'Database schema migrations are incomplete. Run the migrations.',
    };
  };
}

/**
 * The database probe and the migration probe over one shared bounded read.
 *
 * Both answers come from one pooled read.
 */
export function databaseProbes(
  read: DatabaseRead,
  timeoutMs: number = databaseReadTimeoutMs,
): readonly ReadinessProbe[] {
  const shared = singleFlight(() =>
    withDeadline(read, timeoutMs, unreachableDatabase),
  );
  return [databaseProbe(shared), migrationProbe(shared)];
}

/** Runs every probe and combines the result. */
export async function evaluateReadiness(
  probes: readonly ReadinessProbe[],
  level: 'summary' | 'full',
  logger?: Logger,
): Promise<{ status: 'ok' | 'degraded'; checks: readonly ReadinessCheck[] }> {
  const results = await Promise.all(
    probes.map(async (probe) => {
      const startedAt = performance.now();
      const check = await probe();
      if (check.status === 'degraded')
        logger?.emit('http.readiness.failed', {
          check: check.name,
          durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
        });
      return check;
    }),
  );
  const checks = results.map((check) =>
    level === 'full' ? check : { name: check.name, status: check.status },
  );
  return {
    status: checks.some((check) => check.status === 'degraded')
      ? 'degraded'
      : 'ok',
    checks,
  };
}

/** Everything that a service answer reads from the request. */
export type ProbeRequest = {
  /** The correlation id that every answer carries. */
  readonly id: string;
  /** The requested address, which the answer reports as its instance. */
  readonly url: string;
  /** The query of the request, which states the detail level. */
  readonly query: unknown;
};

/** The path of a request, without its query. */
function instanceOf(request: ProbeRequest): string {
  return request.url.split('?')[0] ?? request.url;
}

/** The liveness answer. It inspects no dependency and never fails. */
export function livenessAnswer(): HandlerResult {
  return { status: 200, mediaType: jsonMediaType, body: { status: 'ok' } };
}

/**
 * The readiness answer.
 *
 * A process that stops reports that it is not ready before its listener
 * closes, so a proxy or an orchestrator sends the next request elsewhere while
 * the open requests complete here. This is not a degraded check: every
 * requirement can still be met, and the process stops because an operator
 * asked for it. No probe runs then, so a pool that the stop is closing
 * receives no new work. Liveness answers that the process runs, so nothing
 * restarts a container that stops on purpose.
 */
export async function readinessAnswer(
  probes: readonly ReadinessProbe[],
  lifecycle: ServiceLifecycle,
  request: ProbeRequest,
  logger?: Logger,
): Promise<HandlerResult> {
  if (lifecycle.state() === 'draining')
    return {
      status: 503,
      mediaType: problemMediaType,
      body: createProblem({
        code: 'shutting_down',
        status: 503,
        detail:
          'The server stops. It completes the open requests and accepts no new traffic.',
        instance: instanceOf(request),
        requestId: request.id,
      }),
    };
  const report = await evaluateReadiness(
    probes,
    readDetailLevel(request.query),
    logger,
  );
  if (report.status === 'ok')
    return { status: 200, mediaType: jsonMediaType, body: report };
  return {
    status: 503,
    mediaType: problemMediaType,
    body: createProblem({
      code: 'not_ready',
      status: 503,
      detail: `Degraded checks: ${report.checks
        .filter((check) => check.status === 'degraded')
        .map((check) => check.name)
        .join(', ')}.`,
      instance: instanceOf(request),
      requestId: request.id,
    }),
  };
}

/** How long a probe without the edge proof reads one shared result. */
const untrustedReadinessMs = 5000;

/**
 * The readiness answer for a probe that passed the edge gate without its
 * proof. It states only whether the server is ready, never which dependency
 * fails, and all such probes within a few seconds share one evaluation, so
 * they cannot make the server read its database or object store often.
 */
function untrustedReadiness(
  probes: readonly ReadinessProbe[],
  lifecycle: ServiceLifecycle,
): (request: ProbeRequest) => Promise<HandlerResult> {
  let last: { readonly at: number; readonly status: Promise<string> } | null =
    null;
  return async (request) => {
    if (lifecycle.state() === 'draining')
      return readinessAnswer(probes, lifecycle, request);
    const now = Date.now();
    if (last === null || now - last.at >= untrustedReadinessMs)
      last = {
        at: now,
        status: evaluateReadiness(probes, 'summary').then(
          (report) => report.status,
          () => 'degraded',
        ),
      };
    if ((await last.status) === 'ok')
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: { status: 'ok', checks: [{ name: 'service', status: 'ok' }] },
      };
    return {
      status: 503,
      mediaType: problemMediaType,
      body: createProblem({
        code: 'not_ready',
        status: 503,
        detail: 'The server is not ready.',
        instance: instanceOf(request),
        requestId: request.id,
      }),
    };
  };
}

/**
 * The four probe operations of record 0040: liveness and readiness, each at
 * its API address and at its root address.
 *
 * A platform probes a replica with a host of its own, so these operations
 * answer any host (record 0199). `src/plugins/host.ts` reads this list.
 */
export const probeOperations = [
  'getHealth',
  'getRootHealth',
  'getReadiness',
  'getRootReadiness',
] as const satisfies readonly OperationId[];

/**
 * The service handlers, one implementation for each answer.
 *
 * Each implementation is bound to the API operation id and to the root
 * operation id, so a load balancer that probes the root address reads exactly
 * what the application reads. A copied body would let the two drift apart, so
 * the two ids name one function.
 */
export function createServiceHandlers(
  probes: readonly ReadinessProbe[],
  lifecycle: ServiceLifecycle,
): HandlerMap {
  const liveness: OperationHandler = (): Promise<HandlerResult> =>
    Promise.resolve(livenessAnswer());
  const untrusted = untrustedReadiness(probes, lifecycle);
  const readiness: OperationHandler = (request): Promise<HandlerResult> =>
    isUntrusted(request.raw)
      ? untrusted(request)
      : readinessAnswer(
          probes,
          lifecycle,
          request,
          createServerLogger(request.server.log),
        );
  return {
    getHealth: liveness,
    getRootHealth: liveness,
    getReadiness: readiness,
    getRootReadiness: readiness,
  };
}
